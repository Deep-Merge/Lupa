import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { checkContract, inCompany, sum, type CompanyScope } from '@lupa/core';
import { clients, companies, contacts, contracts, projects } from '../db/schema.js';
import {
  Area, AuditService, InScope, type AuthUser, type Db, fail, inScope, notFound, RuleException, targetCompany, uniqueViolation,
} from '../common/common.js';
import { Cur, DayStr, Money } from '../common/ledger.js';

const ClientIn = z.object({
  companyId: z.uuid().nullish(),
  name: z.string().trim().min(2).max(160),
  taxId: z.string().trim().max(40).nullish(),
  sector: z.string().trim().max(80).nullish(),
  city: z.string().trim().max(80).nullish(),
  address: z.string().trim().max(200).nullish(),
  notes: z.string().max(2000).nullish(),
});
/** A client never moves to another company. */
const ClientPatch = ClientIn.omit({ companyId: true }).partial();
const ContactIn = z.object({
  name: z.string().trim().min(2).max(120),
  position: z.string().trim().max(120).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  isPrimary: z.boolean().optional(),
});

/** The client, if it belongs to a company in scope. Otherwise 404. */
export async function clientInScope(db: Db, scope: CompanyScope, id: string | null | undefined) {
  if (!id) throw notFound();
  const [c] = await db.select().from(clients).where(eq(clients.id, id));
  if (!c || !inCompany(scope, c.companyId)) throw notFound();
  return c;
}

export async function activeCompany(db: Db, id: string) {
  const [c] = await db.select({ id: companies.id, active: companies.active }).from(companies).where(eq(companies.id, id));
  if (!c) throw notFound();
  if (!c.active) fail('companyInactive');
}

@Area('clients')
@Controller('clients')
export class ClientsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  @Get()
  list(@InScope() scope: CompanyScope) {
    return this.db
      .select({
        id: clients.id, companyId: clients.companyId, name: clients.name, taxId: clients.taxId, sector: clients.sector, city: clients.city,
        // Qualified by hand: in a one-table query drizzle prints bare column names, which the subquery would misread.
        contracts: sql<number>`(select count(*)::int from contracts k where k.client_id = clients.id)`,
        projects: sql<number>`(select count(*)::int from projects k where k.client_id = clients.id)`,
      })
      .from(clients)
      .where(inScope(clients.companyId, scope))
      .orderBy(asc(clients.name));
  }

  @Get(':id')
  async get(@InScope() scope: CompanyScope, @Param('id') id: string) {
    const c = await clientInScope(this.db, scope, id);
    const [cs, ks, ps] = await Promise.all([
      this.db.select().from(contacts).where(eq(contacts.clientId, id)).orderBy(asc(contacts.name)),
      this.db.select().from(contracts).where(eq(contracts.clientId, id)).orderBy(asc(contracts.startDate)),
      this.db.select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status, currency: projects.currency, amount: projects.amount }).from(projects).where(eq(projects.clientId, id)),
    ]);
    return { ...c, contacts: cs, contracts: ks, projects: ps };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: ClientIn }) b: z.infer<typeof ClientIn>) {
    const companyId = targetCompany(scope, b.companyId);
    await activeCompany(this.db, companyId);
    try {
      const [c] = await this.db.insert(clients).values({ ...b, companyId }).returning();
      await this.audit.log(u, 'create', 'client', c.id, c.name, undefined, { companyId });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateClient');
      throw e;
    }
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ClientPatch }) b: z.infer<typeof ClientPatch>) {
    const cur = await clientInScope(this.db, scope, id);
    try {
      const [c] = await this.db.update(clients).set(b).where(eq(clients.id, id)).returning();
      await this.audit.log(u, 'update', 'client', id, c.name, b, { companyId: cur.companyId });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateClient');
      throw e;
    }
  }

  @Post(':id/contacts')
  async addContact(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ContactIn }) b: z.infer<typeof ContactIn>) {
    const cl = await clientInScope(this.db, scope, id);
    const [c] = await this.db.insert(contacts).values({ ...b, email: b.email || null, clientId: id }).returning();
    await this.audit.log(u, 'create', 'contact', c.id, c.name, undefined, { companyId: cl.companyId });
    return c;
  }

  @Patch(':id/contacts/:cid')
  async editContact(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('cid') cid: string, @Body({ schema: ContactIn.partial() }) b: Partial<z.infer<typeof ContactIn>>) {
    const cl = await clientInScope(this.db, scope, id);
    const [c] = await this.db.update(contacts).set({ ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) })
      .where(and(eq(contacts.id, cid), eq(contacts.clientId, id))).returning();
    if (!c) throw notFound();
    await this.audit.log(u, 'update', 'contact', cid, c.name, b, { companyId: cl.companyId });
    return c;
  }

  @Delete(':id/contacts/:cid')
  @HttpCode(204)
  async removeContact(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Param('cid') cid: string) {
    const cl = await clientInScope(this.db, scope, id);
    const gone = await this.db.delete(contacts).where(and(eq(contacts.id, cid), eq(contacts.clientId, id))).returning({ id: contacts.id });
    if (!gone.length) throw notFound();
    await this.audit.log(u, 'delete', 'contact', cid, undefined, undefined, { companyId: cl.companyId });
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
  async list(@InScope() scope: CompanyScope) {
    const rows = await this.db
      .select({ c: contracts, clientName: clients.name })
      .from(contracts).innerJoin(clients, eq(clients.id, contracts.clientId))
      .where(inScope(contracts.companyId, scope))
      .orderBy(asc(contracts.startDate));
    const ps = await this.db.select({ contractId: projects.contractId, amount: projects.amount }).from(projects).where(inScope(projects.companyId, scope));
    return rows.map(({ c, clientName }) => {
      const allocated = sum(ps.filter((p) => p.contractId === c.id), (p) => p.amount);
      return { ...c, clientName, allocated: allocated.toFixed(2), available: new Decimal(c.amount).minus(allocated).toFixed(2) };
    });
  }

  private async contractInScope(scope: CompanyScope, id: string) {
    const [c] = await this.db.select().from(contracts).where(eq(contracts.id, id));
    if (!c || !inCompany(scope, c.companyId)) throw notFound();
    return c;
  }

  @Get(':id')
  async get(@InScope() scope: CompanyScope, @Param('id') id: string) {
    const c = await this.contractInScope(scope, id);
    const [cl] = await this.db.select({ name: clients.name }).from(clients).where(eq(clients.id, c.clientId));
    const ps = await this.db.select().from(projects).where(eq(projects.contractId, id));
    const allocated = sum(ps, (p) => p.amount);
    return { ...c, clientName: cl?.name ?? '', projects: ps, allocated: allocated.toFixed(2), available: new Decimal(c.amount).minus(allocated).toFixed(2) };
  }

  /** A contract belongs to its client's company. */
  @Post()
  async create(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Body({ schema: ContractIn }) b: z.infer<typeof ContractIn>) {
    fail(checkContract(b));
    const client = await clientInScope(this.db, scope, b.clientId);
    await activeCompany(this.db, client.companyId);
    try {
      const [c] = await this.db.insert(contracts).values({ ...b, companyId: client.companyId }).returning();
      await this.audit.log(u, 'create', 'contract', c.id, `${c.code} · ${c.name}`, undefined, { companyId: c.companyId });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Param('id') id: string, @Body({ schema: ContractIn.partial() }) b: Partial<z.infer<typeof ContractIn>>) {
    const cur = await this.contractInScope(scope, id);
    const next = { ...cur, ...b };
    fail(checkContract(next));
    if (b.clientId && b.clientId !== cur.clientId) {
      const client = await clientInScope(this.db, scope, b.clientId);
      if (client.companyId !== cur.companyId) fail('companyLocked');
    }
    const ps = await this.db.select().from(projects).where(eq(projects.contractId, id));
    if (b.amount && sum(ps, (p) => p.amount).gt(new Decimal(b.amount))) fail('contractExceeded');
    if ((b.currency && b.currency !== cur.currency) || (b.clientId && b.clientId !== cur.clientId)) {
      if (ps.length) fail('contractMismatch');
    }
    try {
      const [c] = await this.db.update(contracts).set(b).where(eq(contracts.id, id)).returning();
      await this.audit.log(u, 'update', 'contract', id, `${c.code} · ${c.name}`, b, { companyId: c.companyId });
      return c;
    } catch (e) {
      if (uniqueViolation(e)) throw new RuleException('duplicateCode');
      throw e;
    }
  }
}

@Module({ controllers: [ClientsController, ContractsController] })
export class ClientsModule {}
