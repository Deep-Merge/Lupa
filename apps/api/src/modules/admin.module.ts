import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Module, Param, Patch, Post, Put } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser, PasswordResetService, SessionService } from '@nestjs/authentication';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { patchOf } from '../common/ledger.js';
import {
  ACCESS_LEVELS, AREAS, ROLES, allowedAccess, checkTaxId, effectiveAccess, sharedEditable, sharedVisible,
  type CompanyScope, type Role, type RoleAccess, type RoleOverrides,
} from '@lupa/core';
import { clients, companies, contracts, projects, settings, teamMembers, users } from '../db/schema.js';
import {
  Area, AuditService, InScope, type AuthUser, type Db, fail, notFound, RuleException, uniqueViolation,
} from '../common/common.js';

/* ---------- Companies ("Mis empresas") ---------- */

const CompanyIn = z.object({
  name: z.string().trim().min(3).max(160),
  shortName: z.string().trim().min(2).max(40),
  taxId: z.string().trim().min(3).max(40),
  city: z.string().trim().max(80).nullish(),
  country: z.string().trim().min(2).max(60).default('Colombia'),
  address: z.string().trim().max(200).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  baseCurrency: z.enum(['COP', 'USD']).default('COP'),
  timezone: z.string().max(60).default('America/Bogota'),
  billPrefix: z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, 'prefix'),
  paymentTermDays: z.number().int().min(0).max(365).default(30),
  taxInfo: z.string().max(1000).nullish(),
  bankInfo: z.string().max(1000).nullish(),
  active: z.boolean().optional(),
});
type CompanyBody = z.infer<typeof CompanyIn>;

const companyError = (e: unknown) => {
  const u = uniqueViolation(e);
  if (u === 'companies_tax_id_uq') return new RuleException('duplicateTaxId');
  if (u === 'companies_prefix_uq') return new RuleException('duplicatePrefix');
  return e;
};

@Controller('companies')
export class CompaniesController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  /** Every signed-in user reads the companies they can reach (for the switcher and the letterheads). */
  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.db
      .select({
        c: companies,
        // Qualified by hand: in a one-table query drizzle prints bare column names, which the subquery would misread.
        clients: sql<number>`(select count(*)::int from clients k where k.company_id = companies.id)`,
        contracts: sql<number>`(select count(*)::int from contracts k where k.company_id = companies.id)`,
        projects: sql<number>`(select count(*)::int from projects k where k.company_id = companies.id)`,
      })
      .from(companies)
      .where(u.companyId ? eq(companies.id, u.companyId) : undefined)
      .orderBy(asc(companies.name));
    return rows.map(({ c, ...n }) => ({ ...c, ...n }));
  }

  /** Only group-wide directors open or remove companies; a company-bound director edits their own. */
  private groupOnly(u: AuthUser) {
    if (u.companyId) throw new ForbiddenException({ code: 'companyOutOfScope' });
  }

  private clean(b: Partial<CompanyBody>) {
    return {
      ...b,
      ...(b.email !== undefined ? { email: b.email || null } : {}),
      ...(b.billPrefix ? { billPrefix: b.billPrefix.toUpperCase() } : {}),
    };
  }

  @Area('settings')
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body({ schema: CompanyIn }) b: CompanyBody) {
    this.groupOnly(u);
    fail(checkTaxId(b.taxId, b.country));
    try {
      const [c] = await this.db.insert(companies).values(this.clean(b) as CompanyBody).returning();
      await this.audit.log(u, 'create', 'company', c.id, c.name, undefined, { companyId: c.id });
      return c;
    } catch (e) {
      throw companyError(e);
    }
  }

  @Area('settings')
  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: patchOf(CompanyIn) }) b: Partial<CompanyBody>) {
    if (u.companyId && u.companyId !== id) throw notFound();
    const [cur] = await this.db.select().from(companies).where(eq(companies.id, id));
    if (!cur) throw notFound();
    if (b.taxId !== undefined || b.country !== undefined) fail(checkTaxId(b.taxId ?? cur.taxId, b.country ?? cur.country));
    if (b.active === false && u.companyId) fail('companyOutOfScope');
    try {
      const [c] = await this.db.update(companies).set(this.clean(b)).where(eq(companies.id, id)).returning();
      await this.audit.log(u, 'update', 'company', id, c.name, b, { companyId: id });
      return c;
    } catch (e) {
      throw companyError(e);
    }
  }

  /** A company with records or people is kept: deactivate it instead. */
  @Area('settings')
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    this.groupOnly(u);
    const [cur] = await this.db.select().from(companies).where(eq(companies.id, id));
    if (!cur) throw notFound();
    const [{ n }] = await this.db.select({
      n: sql<number>`(select count(*)::int from ${clients} where ${clients.companyId} = ${id})
        + (select count(*)::int from ${users} where ${users.companyId} = ${id})
        + (select count(*)::int from ${teamMembers} where ${teamMembers.companyId} = ${id})`,
    }).from(sql`(select 1) as one`);
    if (n > 0) fail('companyInUse');
    await this.db.delete(companies).where(eq(companies.id, id));
    await this.audit.log(u, 'delete', 'company', id, cur.name, undefined, { companyId: null });
  }
}

/* ---------- Users ---------- */

const RoleIn = z.enum(ROLES);
const RolePatch = z.strictObject({ access: z.record(z.enum(AREAS), z.enum(ACCESS_LEVELS)) });
const profiles = (saved?: RoleOverrides) => Object.fromEntries(
  ROLES.map((role) => [role, effectiveAccess(role, saved?.[role])]),
) as Record<Role, RoleAccess>;
const Invite = z.object({
  email: z.email(),
  name: z.string().trim().min(2).max(80),
  role: RoleIn,
  companyId: z.uuid().nullish(),
  locale: z.enum(['es', 'en']).default('es'),
});
const UserPatch = z.object({
  role: RoleIn.optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  name: z.string().trim().min(2).max(80).optional(),
  companyId: z.uuid().nullable().optional(),
});

const userOut = (u: typeof users.$inferSelect) => ({
  id: u.id, email: u.email, name: u.name, role: u.role, companyId: u.companyId, status: u.status, locale: u.locale, createdAt: u.createdAt,
});

@Area('users')
@Controller('users')
export class UsersController {
  constructor(
    @InjectDrizzle() private readonly db: Db,
    private readonly audit: AuditService,
    private readonly reset: PasswordResetService,
    private readonly sessions: SessionService,
  ) {}

  /** Users of the companies in scope, plus the group-wide ones. */
  @Get()
  async list(@InScope() scope: CompanyScope) {
    const rows = await this.db.select().from(users).orderBy(asc(users.name));
    return rows.filter((u) => sharedVisible(scope, u.companyId)).map(userOut);
  }

  @Get('roles')
  async roles() {
    const [group] = await this.db.select({ roles: settings.roleAccess }).from(settings).where(eq(settings.id, 1));
    return profiles(group?.roles);
  }

  @Patch('roles/:role')
  async changeRole(
    @CurrentUser() u: AuthUser,
    @Param('role', { schema: RoleIn }) role: Role,
    @Body({ schema: RolePatch }) { access }: z.infer<typeof RolePatch>,
  ) {
    if (u.role !== 'DIRECTOR' || u.companyId !== null) fail('forbidden');
    if (AREAS.some((area) => !allowedAccess(role, area).includes(access[area]))) throw new RuleException('validation', 400);
    return this.db.transaction(async (tx) => {
      await tx.insert(settings).values(groupDefaults).onConflictDoNothing();
      // The lock keeps edits to different role profiles and the audit trail consistent.
      const [group] = await tx.select({ roles: settings.roleAccess }).from(settings).where(eq(settings.id, 1)).for('update');
      const previous = effectiveAccess(role, group.roles[role]);
      const roleAccess = { ...group.roles, [role]: access };
      await tx.update(settings).set({ roleAccess }).where(eq(settings.id, 1));
      await this.audit.log(u, 'update', 'role', role, role, { previous, access }, { companyId: null, tx });
      return profiles(roleAccess);
    });
  }

  /** A company-bound director can only give access to their own company. */
  private async companyFor(actor: AuthUser, requested: string | null | undefined) {
    const companyId = actor.companyId ?? requested ?? null;
    if (actor.companyId && requested !== undefined && requested !== actor.companyId) fail('companyOutOfScope');
    if (companyId) {
      const [c] = await this.db.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId));
      if (!c) throw notFound();
    }
    return companyId;
  }

  /** Creates the account and sends a link to choose a password. */
  @Post()
  async invite(@CurrentUser() u: AuthUser, @Body({ schema: Invite }) b: z.infer<typeof Invite>) {
    const companyId = await this.companyFor(u, b.companyId);
    const [exists] = await this.db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${b.email.toLowerCase()}`);
    if (exists) throw new RuleException('emailTaken');
    const [created] = await this.db.insert(users).values({ ...b, companyId, email: b.email.toLowerCase(), status: 'INVITED' }).returning();
    this.reset.request(created.email);
    await this.audit.log(u, 'invite', 'user', created.id, `${created.email} · ${created.role}`, undefined, { companyId });
    return userOut(created);
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: UserPatch }) b: z.infer<typeof UserPatch>) {
    const [cur] = await this.db.select().from(users).where(eq(users.id, id));
    if (!cur || !sharedVisible(u.companyId ? [u.companyId] : null, cur.companyId)) throw notFound();
    if (!sharedEditable(u.companyId, cur.companyId)) fail('companyOutOfScope');
    if (b.companyId !== undefined) b.companyId = await this.companyFor(u, b.companyId);
    if (id === u.id && (b.status === 'SUSPENDED' || (b.role && b.role !== 'DIRECTOR') || (b.companyId !== undefined && b.companyId !== cur.companyId))) fail('selfLockout');
    // The group director account is protected: there is always one active, group-wide director.
    const losesGroupDirector = cur.role === 'DIRECTOR' && cur.status === 'ACTIVE' && cur.companyId === null
      && ((b.role && b.role !== 'DIRECTOR') || b.status === 'SUSPENDED' || (b.companyId !== undefined && b.companyId !== null));
    if (losesGroupDirector) {
      const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(users)
        .where(and(eq(users.role, 'DIRECTOR'), eq(users.status, 'ACTIVE'), isNull(users.companyId), ne(users.id, id)));
      if (n === 0) fail('lastDirector');
    }
    const [out] = await this.db.update(users).set(b).where(eq(users.id, id)).returning();
    if (b.status === 'SUSPENDED' || (b.companyId !== undefined && b.companyId !== cur.companyId)) await this.sessions.revokeAll(id);
    await this.audit.log(u, 'update', 'user', id, out.email, b, { companyId: out.companyId });
    return userOut(out);
  }

  @Post(':id/resend')
  async resend(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [cur] = await this.db.select().from(users).where(eq(users.id, id));
    if (!cur || !sharedEditable(u.companyId, cur.companyId)) throw notFound();
    this.reset.request(cur.email);
    await this.audit.log(u, 'resendInvite', 'user', id, cur.email, undefined, { companyId: cur.companyId });
    return { ok: true };
  }
}

/* ---------- Group preferences ---------- */

const SettingsIn = z.object({
  orgName: z.string().trim().min(2).max(120),
  baseCurrency: z.enum(['COP', 'USD']),
  timezone: z.string().max(60),
}).partial().refine((b) => Object.keys(b).length > 0);

const ModuleIn = z.strictObject({
  key: z.enum(AREAS).exclude(['dashboard', 'documents']),
  visible: z.boolean(),
});
const groupDefaults = { id: 1, orgName: 'Grupo Lupa' };
const groupFields = {
  orgName: settings.orgName, baseCurrency: settings.baseCurrency, timezone: settings.timezone, hiddenModules: settings.hiddenModules,
};

@Controller('settings')
export class SettingsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  /** Everyone signed in reads the group preferences; only group-wide directors edit. */
  @Get()
  async get() {
    const read = () => this.db.select(groupFields).from(settings).where(eq(settings.id, 1));
    const [s] = await read();
    if (s) return s;
    await this.db.insert(settings).values(groupDefaults).onConflictDoNothing();
    return (await read())[0];
  }

  @Area('settings')
  @Put()
  async put(@CurrentUser() u: AuthUser, @Body({ schema: SettingsIn }) b: z.infer<typeof SettingsIn>) {
    if (u.companyId) throw new ForbiddenException({ code: 'companyOutOfScope' });
    const [s] = await this.db.insert(settings).values({ ...groupDefaults, ...b }).onConflictDoUpdate({ target: settings.id, set: b }).returning(groupFields);
    await this.audit.log(u, 'update', 'settings', '1', s.orgName, b, { companyId: null });
    return s;
  }

  @Area('settings')
  @Patch('modules')
  async setModule(@CurrentUser() u: AuthUser, @Body({ schema: ModuleIn }) b: z.infer<typeof ModuleIn>) {
    if (u.companyId) throw new ForbiddenException({ code: 'companyOutOfScope' });
    return this.db.transaction(async (tx) => {
      await tx.insert(settings).values(groupDefaults).onConflictDoNothing();
      // Change one key on the current row so concurrent changes to other modules survive.
      const hidden = settings.hiddenModules;
      const hiddenModules = b.visible
        ? sql`array_remove(${hidden}, ${b.key}::text)`
        : sql`case when ${b.key} = any(${hidden}) then ${hidden} else array_append(${hidden}, ${b.key}::text) end`;
      const [s] = await tx.update(settings).set({ hiddenModules }).where(eq(settings.id, 1)).returning(groupFields);
      await this.audit.log(u, 'update', 'settings', '1', s.orgName, { module: b.key, visible: b.visible }, { companyId: null, tx });
      return s;
    });
  }
}

@Module({ controllers: [CompaniesController, UsersController, SettingsController] })
export class AdminModule {}
