import {
  Body, Controller, Get, HttpCode, Injectable, Logger, Module, Patch, Post, UnauthorizedException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  AuthenticationRegistry, CurrentUser, MfaService, PasswordHasher, PasswordResetHandler, PasswordResetService, Public,
  SessionCookieProvider, SignInService, type PasswordResetLink, type SessionRecord,
} from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthStore } from './auth.store.js';
import { effectiveAccess, type RoleOverrides } from '@lupa/core';
import { settings, users } from '../db/schema.js';
import { AuditService, type AuthUser, type Db, RuleException } from '../common/common.js';

const withAccess = (db: Db) => db.select({ u: users, roles: settings.roleAccess }).from(users).leftJoin(settings, eq(settings.id, 1));
const publicUser = (u: typeof users.$inferSelect, roles: RoleOverrides | null): AuthUser => ({
  id: u.id, email: u.email, name: u.name, role: u.role, locale: u.locale, companyId: u.companyId,
  access: effectiveAccess(u.role, roles?.[u.role]),
});

/** Reads the session cookie and loads an active user. */
@Injectable()
export class SessionAuth extends SessionCookieProvider<AuthUser> {
  constructor(@InjectDrizzle() private readonly db: Db, registry: AuthenticationRegistry) {
    super();
    registry.registerProvider(this);
  }
  async validate(session: SessionRecord) {
    const [row] = await withAccess(this.db).where(eq(users.id, session.userId));
    return row?.u.status === 'ACTIVE' ? publicUser(row.u, row.roles) : null;
  }
}

/** Password reset. Without an SMTP server configured, the link is written to the server log. */
@Injectable()
export class ResetHandler extends PasswordResetHandler {
  private readonly log = new Logger('PasswordReset');
  constructor(@InjectDrizzle() private readonly db: Db, registry: AuthenticationRegistry) {
    super();
    registry.registerHandler('passwordReset', this);
  }
  async findUser(email: string) {
    const [u] = await this.db.select().from(users).where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`);
    return u && u.status !== 'SUSPENDED' ? { id: u.id, email: u.email, passwordHash: u.passwordHash } : null;
  }
  send(link: PasswordResetLink) {
    this.log.log(`Reset link for ${link.email}: ${link.url}`);
  }
  async updatePassword(userId: string, passwordHash: string) {
    await this.db.update(users).set({ passwordHash, status: 'ACTIVE' }).where(eq(users.id, userId));
  }
}

const SignIn = z.object({ email: z.email(), password: z.string().min(1) });
const Code = z.object({ code: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().min(6).optional() });
const Forgot = z.object({ email: z.email() });
const Reset = z.object({ token: z.string().min(10), password: z.string().min(10) });
const Prefs = z.object({ locale: z.enum(['es', 'en']).optional(), name: z.string().min(2).max(80).optional() });
const ChangePassword = z.object({ current: z.string().min(1), next: z.string().min(10) });

@Controller('auth')
export class AuthController {
  constructor(
    @InjectDrizzle() private readonly db: Db,
    private readonly hasher: PasswordHasher,
    private readonly signInService: SignInService,
    private readonly mfa: MfaService,
    private readonly reset: PasswordResetService,
    private readonly audit: AuditService,
  ) {}

  /** Security events go to the audit log under the person's own company. */
  private log(u: { id: string; companyId: string | null }, action: string, summary: string) {
    return this.audit.log({ id: u.id, companyId: u.companyId } as AuthUser, action, 'user', u.id, summary, undefined, { companyId: u.companyId });
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('sign-in')
  @HttpCode(200)
  async signIn(@Body({ schema: SignIn }) b: z.infer<typeof SignIn>) {
    const [row] = await withAccess(this.db).where(sql`lower(${users.email}) = ${b.email.trim().toLowerCase()}`);
    const u = row?.u;
    const ok = await this.hasher.verify(b.password, u?.passwordHash);
    if (!ok || !u) throw new RuleException('badCredentials', 401);
    if (u.status === 'SUSPENDED') throw new RuleException('suspended', 403);
    const { session } = await this.signInService.signIn(u.id, { method: 'password' });
    await this.log(u, 'signIn', u.email);
    return { mfa: session.mfa ?? null, user: session.mfa === 'pending' ? null : publicUser(u, row.roles) };
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('mfa/verify')
  @HttpCode(200)
  async verify(@Body({ schema: Code }) b: z.infer<typeof Code>) {
    const issued = await this.signInService.completeMfa({ code: b.code, recoveryCode: b.recoveryCode });
    if (!issued) throw new RuleException('badCode', 401);
    const [row] = await withAccess(this.db).where(eq(users.id, issued.session.userId));
    return { mfa: issued.session.mfa, user: publicUser(row.u, row.roles) };
  }

  @Public()
  @Post('sign-out')
  @HttpCode(204)
  async signOut() {
    await this.signInService.signOut();
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    return { user, mfaEnabled: await this.mfa.isEnrolled(user.id) };
  }

  @Patch('me')
  async prefs(@CurrentUser() user: AuthUser, @Body({ schema: Prefs }) b: z.infer<typeof Prefs>) {
    await this.db.update(users).set(b).where(eq(users.id, user.id));
    return { user: { ...user, ...b } };
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(@CurrentUser() user: AuthUser, @Body({ schema: ChangePassword }) b: z.infer<typeof ChangePassword>) {
    const [u] = await this.db.select().from(users).where(eq(users.id, user.id));
    if (!(await this.hasher.verify(b.current, u?.passwordHash))) throw new RuleException('badCredentials', 422);
    await this.db.update(users).set({ passwordHash: await this.hasher.hash(b.next) }).where(eq(users.id, user.id));
    await this.log(user, 'passwordChange', user.email);
  }

  /* Two-step verification set-up from the profile. */
  @Post('mfa/enroll')
  enroll(@CurrentUser() user: AuthUser) {
    return this.mfa.enroll(user.id, user.email, { replace: true });
  }

  @Post('mfa/confirm')
  @HttpCode(200)
  async confirm(@CurrentUser() user: AuthUser, @Body({ schema: Code }) b: z.infer<typeof Code>) {
    if (!b.code || !(await this.signInService.confirmMfa(user.id, b.code))) throw new RuleException('badCode', 422);
    await this.log(user, 'mfaOn', user.email);
    return { recoveryCodes: await this.mfa.generateRecoveryCodes(user.id) };
  }

  @Post('mfa/disable')
  @HttpCode(204)
  async disable(@CurrentUser() user: AuthUser, @Body({ schema: Code }) b: z.infer<typeof Code>) {
    if (!b.code || !(await this.mfa.verifyTotp(user.id, b.code))) throw new RuleException('badCode', 422);
    await this.mfa.disable(user.id);
    await this.log(user, 'mfaOff', user.email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password/forgot')
  @HttpCode(202)
  forgot(@Body({ schema: Forgot }) b: z.infer<typeof Forgot>) {
    this.reset.request(b.email);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(200)
  async resetPassword(@Body({ schema: Reset }) b: z.infer<typeof Reset>) {
    const r = await this.reset.reset(b.token, b.password, { signIn: false });
    if (!r) throw new UnauthorizedException({ code: 'badToken' });
    const [u] = await this.db.select({ id: users.id, companyId: users.companyId, email: users.email }).from(users).where(eq(users.id, r.userId));
    if (u) await this.log(u, 'passwordReset', u.email);
    return { ok: true };
  }
}

@Module({
  providers: [AuthStore, SessionAuth, ResetHandler],
  controllers: [AuthController],
})
export class AuthModule {}
