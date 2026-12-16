import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { checkContract, sum } from '@lupa/core';
import { clients, contacts, contracts, projects } from '../db/schema.js';
import { Area, AuditService, type AuthUser, type Db, fail, notFound, RuleException } from '../common/common.js';
import { Cur, DayStr, Money } from '../common/ledger.js';

const ClientIn = z.object({
  name: z.string().trim().min(2).max(160),
  taxId: z.string().trim().max(40).nullish(),
  sector: z.string().trim().max(80).nullish(),
  city: z.string().trim().max(80).nullish(),
  address: z.string().trim().max(200).nullish(),
  notes: z.string().max(2000).nullish(),
});
const ContactIn = z.object({
  name: z.string().trim().min(2).max(120),
  position: z.string().trim().max(120).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  isPrimary: z.boolean().optional(),
});

const isUnique = (e: unknown) => (e as { cause?: { code?: string }; code?: string })?.cause?.code === '23505' || (e as { code?: string })?.code === '23505';

@Area('clients')
@Controller('clients')
export class ClientsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  @Get()
  list() {
    return this.db
      .select({
        id: clients.id, name: clients.name, taxId: clients.taxId, sector: clients.sector, city: clients.city,
        contracts: sql<number>`(select count(*)::int from ${contracts} where ${contracts.clientId} = ${clients.id})`,
        projects: sql<number>`(select count(*)::int from ${projects} where ${projects.clientId} = ${clients.id})`,
      })
      .from(clients)
      .orderBy(asc(clients.name));
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const [c] = await this.db.select().from(clients).where(eq(clients.id, id));
    if (!c) throw notFound();
    const [cs, ks, ps] = await Promise.all([
      this.db.select().from(contacts).where(eq(contacts.clientId, id)).orderBy(asc(contacts.name)),
      this.db.select().from(contracts).where(eq(contracts.clientId, id)).orderBy(asc(contracts.startDate)),
      this.db.select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status, currency: projects.currency, amount: projects.amount }).from(projects).where(eq(projects.clientId, id)),
    ]);
    return { ...c, contacts: cs, contracts: ks, projects: ps };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body({ schema: ClientIn }) b: z.infer<typeof ClientIn>) {
    try {
      const [c] = await this.db.insert(clients).values(b).returning();
      await this.audit.log(u, 'create', 'client', c.id, c.name);
      return c;
    } catch (e) {
      if (isUnique(e)) throw new RuleException('duplicateClient');
      throw e;
    }
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: ClientIn.partial() }) b: Partial<z.infer<typeof ClientIn>>) {
    try {
      const [c] = await this.db.update(clients).set(b).where(eq(clients.id, id)).returning();
      if (!c) throw notFound();
      await this.audit.log(u, 'update', 'client', id, c.name, b);
      return c;
    } catch (e) {
      if (isUnique(e)) throw new RuleException('duplicateClient');
      throw e;
    }
  }

  @Post(':id/contacts')
  async addContact(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: ContactIn }) b: z.infer<typeof ContactIn>) {
    const [c] = await this.db.insert(contacts).values({ ...b, email: b.email || null, clientId: id }).returning();
    await this.audit.log(u, 'create', 'contact', c.id, c.name);
    return c;
  }

  @Patch(':id/contacts/:cid')
  async editContact(@Param('cid') cid: string, @Body({ schema: ContactIn.partial() }) b: Partial<z.infer<typeof ContactIn>>) {
    const [c] = await this.db.update(contacts).set({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) }).where(eq(contacts.id, cid)).returning();
    if (!c) throw notFound();
    return c;
  }

  @Delete(':id/contacts/:cid')
  @HttpCode(204)
  async removeContact(@CurrentUser() u: AuthUser, @Param('cid') cid: string) {
    await this.db.delete(contacts).where(eq(contacts.id, cid));
    await this.audit.log(u, 'delete', 'contact', cid);
  }
}

const ContractIn = z.object({
  clientId: z.uuid(),
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(200),
  type: z.enum(['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPORT', 'OTHER']),
  currency: Cur,
  amount: Money,
  startDate: DayStr,
  endDate: DayStr.nullish(),
  status: z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED', 'CLOSED']).optional(),
  supervisor: z.string().trim().max(120).nullish(),
  notes: z.string().max(2000).nullish(),
});

@Area('contracts')
@Controller('contracts')
export class ContractsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  @Get()
  async list() {
    const rows = await this.db
      .select({ c: contracts, clientName: clients.name })
      .from(contracts).innerJoin(clients, eq(clients.id, contracts.clientId))
      .orderBy(asc(contracts.startDate));
    const ps = await this.db.select({ contractId: projects.contractId, amount: projects.amount }).from(projects);
    return rows.map(({ c, clientName }) => {
      const allocated = sum(ps.filter((p) => p.contractId === c.id), (p) => p.amount);
      return { ...c, clientName, allocated: allocated.toFixed(2), available: new Decimal(c.amount).minus(allocated).toFixed(2) };
    });
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const [row] = await this.db.select({ c: contracts, clientName: clients.name }).from(contracts).innerJoin(clients, eq(clients.id, contracts.clientId)).where(eq(contracts.id, id));
    if (!row) throw notFound();
    const ps = await this.db.select().from(projects).where(eq(projects.contractId, id));
    const allocated = sum(ps, (p) => p.amount);
    return { ...row.c, clientName: row.clientName, projects: ps, allocated: allocated.toFixed(2), available: new Decimal(row.c.amount).minus(allocated).toFixed(2) };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body({ schema: ContractIn }) b: z.infer<typeof ContractIn>) {
    fail(checkContract(b));
    try {
      const [c] = await this.db.insert(contracts).values(b).returning();
      await this.audit.log(u, 'create', 'contract', c.id, `${c.code} · ${c.name}`);
      return c;
    } catch (e) {
      if (isUnique(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: ContractIn.partial() }) b: Partial<z.infer<typeof ContractIn>>) {
    const [cur] = await this.db.select().from(contracts).where(eq(contracts.id, id));
    if (!cur) throw notFound();
    const next = { ...cur, ...b };
    fail(checkContract(next));
    const ps = await this.db.select().from(projects).where(eq(projects.contractId, id));
    if (b.amount && sum(ps, (p) => p.amount).gt(new Decimal(b.amount))) fail('contractExceeded');
    if ((b.currency && b.currency !== cur.currency) || (b.clientId && b.clientId !== cur.clientId)) {
      if (ps.length) fail('contractMismatch');
    }
    const [c] = await this.db.update(contracts).set(b).where(eq(contracts.id, id)).returning();
    await this.audit.log(u, 'update', 'contract', id, `${c.code} · ${c.name}`, b);
    return c;
  }
}

@Module({ controllers: [ClientsController, ContractsController] })
export class ClientsModule {}
