import { Body, Controller, Get, Module, Param, Patch, Post, Put } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser, PasswordResetService, SessionService } from '@nestjs/authentication';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { settings, users } from '../db/schema.js';
import { Area, AuditService, type AuthUser, type Db, fail, notFound, RuleException } from '../common/common.js';

const Invite = z.object({
  email: z.email(),
  name: z.string().trim().min(2).max(80),
  role: z.enum(['DIRECTOR', 'FINANCE', 'COLLABORATOR']),
  locale: z.enum(['es', 'en']).default('es'),
});
const UserPatch = z.object({
  role: z.enum(['DIRECTOR', 'FINANCE', 'COLLABORATOR']).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  name: z.string().trim().min(2).max(80).optional(),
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

  @Get()
  list() {
    return this.db
      .select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, locale: users.locale, createdAt: users.createdAt })
      .from(users).orderBy(asc(users.name));
  }

  /** Creates the account and sends a link to choose a password. */
  @Post()
  async invite(@CurrentUser() u: AuthUser, @Body({ schema: Invite }) b: z.infer<typeof Invite>) {
    const [exists] = await this.db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${b.email.toLowerCase()}`);
    if (exists) throw new RuleException('emailTaken');
    const [created] = await this.db.insert(users).values({ ...b, email: b.email.toLowerCase(), status: 'INVITED' }).returning();
    this.reset.request(created.email);
    await this.audit.log(u, 'invite', 'user', created.id, `${created.email} · ${created.role}`);
    return { id: created.id, email: created.email, name: created.name, role: created.role, status: created.status, locale: created.locale };
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: UserPatch }) b: z.infer<typeof UserPatch>) {
    const [cur] = await this.db.select().from(users).where(eq(users.id, id));
    if (!cur) throw notFound();
    if (id === u.id && (b.status === 'SUSPENDED' || (b.role && b.role !== 'DIRECTOR'))) fail('selfLockout');
    if (cur.role === 'DIRECTOR' && ((b.role && b.role !== 'DIRECTOR') || b.status === 'SUSPENDED')) {
      const [{ n }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.role, 'DIRECTOR'), eq(users.status, 'ACTIVE'), ne(users.id, id)));
      if (n === 0) fail('lastDirector');
    }
    const [out] = await this.db.update(users).set(b).where(eq(users.id, id)).returning();
    if (b.status === 'SUSPENDED') await this.sessions.revokeAll(id);
    await this.audit.log(u, 'update', 'user', id, out.email, b);
    return { id: out.id, email: out.email, name: out.name, role: out.role, status: out.status, locale: out.locale };
  }

  @Post(':id/resend')
  async resend(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [cur] = await this.db.select().from(users).where(eq(users.id, id));
    if (!cur) throw notFound();
    this.reset.request(cur.email);
    await this.audit.log(u, 'resendInvite', 'user', id, cur.email);
    return { ok: true };
  }
}

const SettingsIn = z.object({
  orgName: z.string().trim().min(2).max(120),
  taxId: z.string().trim().max(40).nullish(),
  address: z.string().trim().max(200).nullish(),
  city: z.string().trim().max(80).nullish(),
  email: z.email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  baseCurrency: z.enum(['COP', 'USD']),
  timezone: z.string().max(60),
  billPrefix: z.string().trim().min(1).max(8),
}).partial();

@Controller('settings')
export class SettingsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService) {}

  /** Everyone signed in reads the organisation name; only Dirección edits. */
  @Get()
  async get() {
    const [s] = await this.db.select().from(settings);
    if (s) return s;
    const [created] = await this.db.insert(settings).values({ id: 1 }).returning();
    return created;
  }

  @Area('settings')
  @Put()
  async put(@CurrentUser() u: AuthUser, @Body({ schema: SettingsIn }) b: z.infer<typeof SettingsIn>) {
    const v = { ...b, ...(b.email !== undefined ? { email: b.email || null } : {}) };
    const [s] = await this.db.insert(settings).values({ id: 1, ...v }).onConflictDoUpdate({ target: settings.id, set: v }).returning();
    await this.audit.log(u, 'update', 'settings', '1', s.orgName, b);
    return s;
  }
}

@Module({ controllers: [UsersController, SettingsController] })
export class AdminModule {}
