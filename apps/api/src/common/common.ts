import {
  CanActivate, ExecutionContext, ForbiddenException, Global, HttpException, HttpStatus, Injectable, Module, SetMetadata,
  StandardSchemaValidationPipe, UseGuards, applyDecorators, createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import {
  canView, canWrite, companyForCreate, resolveScope, type AccessUser, type Area as AreaName, type CompanyScope, type RuleError,
} from '@lupa/core';
import { auditLog } from '../db/schema.js';

export type Db = NodePgDatabase;
/** The database or an open transaction: both run the same queries. */
export type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

export interface AuthUser extends AccessUser {
  id: string;
  email: string;
  name: string;
  locale: 'es' | 'en';
  /** null = the whole group. */
  companyId: string | null;
}

/**
 * Business-rule refusal. The web app shows errors.<code> in the user's language.
 */
export class RuleException extends HttpException {
  constructor(code: RuleError | string, status = HttpStatus.UNPROCESSABLE_ENTITY) {
    super({ code }, status);
  }
}
/** Access refusals are 403; every other rule is 422. */
const ACCESS = new Set(['forbidden', 'companyOutOfScope']);
export const fail = (code: RuleError | string | null) => {
  if (code) throw new RuleException(code, ACCESS.has(code) ? HttpStatus.FORBIDDEN : HttpStatus.UNPROCESSABLE_ENTITY);
};
export const notFound = () => new RuleException('notFound', HttpStatus.NOT_FOUND);

/** Field errors as codes, so the form can translate them. */
export const validationPipe = new StandardSchemaValidationPipe({
  exceptionFactory: (issues) =>
    new HttpException(
      { code: 'validation', fields: issues.map((i) => ({ path: (i.path ?? []).map((p) => (typeof p === 'object' ? p.key : p)).join('.'), message: i.message })) },
      HttpStatus.BAD_REQUEST,
    ),
});

/* ---------- Permissions: @Area('billing') on a controller ---------- */

export const AREA = 'lupa:area';

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class AreaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    const area = this.reflector.getAllAndOverride<AreaName | undefined>(AREA, [ctx.getHandler(), ctx.getClass()]);
    if (!area) return true;
    const req = ctx.switchToHttp().getRequest<{ method: string; user?: AuthUser }>();
    const u = req.user;
    if (!u) throw new ForbiddenException({ code: 'forbidden' });
    const ok = READS.has(req.method) ? canView(u, area) : canWrite(u, area);
    if (!ok) throw new ForbiddenException({ code: 'forbidden' });
    return true;
  }
}

/** Controller-level, so it always runs after the global sign-in guard. */
export const Area = (a: AreaName) => applyDecorators(SetMetadata(AREA, a), UseGuards(AreaGuard));

/* ---------- Company scope: X-Company header (or ?company= on links) ---------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The companies this request may touch: null = all. A company-bound user can never widen it. */
export const InScope = createParamDecorator((_: unknown, ctx: ExecutionContext): CompanyScope => {
  const req = ctx.switchToHttp().getRequest<{ user?: AuthUser; headers: Record<string, string | string[] | undefined>; query?: Record<string, unknown> }>();
  const u = req.user;
  if (!u) throw new ForbiddenException({ code: 'forbidden' });
  const raw = req.headers['x-company'] ?? req.query?.company;
  const asked = typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : null;
  const scope = resolveScope(u.companyId, asked);
  if (scope === 'forbidden') throw new ForbiddenException({ code: 'companyOutOfScope' });
  return scope;
});

/** WHERE clause for a company column, or nothing when every company is in scope. */
export function inScope(col: AnyColumn, scope: CompanyScope): SQL | undefined {
  if (scope === null) return undefined;
  return scope.length ? inArray(col, [...scope]) : sql`false`;
}

/** Company id for a new record, or a rule error. */
export function targetCompany(scope: CompanyScope, requested?: string | null): string {
  const r = companyForCreate(scope, requested);
  if ('error' in r) throw new RuleException(r.error, r.error === 'companyOutOfScope' ? HttpStatus.FORBIDDEN : HttpStatus.UNPROCESSABLE_ENTITY);
  return r.companyId;
}

/* ---------- Audit log: who did what, when, in which company ---------- */

export interface AuditOpts {
  /** Company the record belongs to. Defaults to the user's own company (null for group-wide users). */
  companyId?: string | null;
  /** Write inside this transaction, so the entry commits with the change. */
  tx?: Tx;
}

@Injectable()
export class AuditService {
  constructor(@InjectDrizzle() private readonly db: Db) {}
  async log(user: AuthUser | null, action: string, entity: string, entityId: string | null, summary?: string, changes?: unknown, opts: AuditOpts = {}) {
    const companyId = opts.companyId !== undefined ? opts.companyId : user?.companyId ?? null;
    await (opts.tx ?? this.db).insert(auditLog).values({
      userId: user?.id ?? null, companyId, action, entity, entityId, summary: summary ?? null, changes: (changes ?? null) as never,
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class CommonModule {}

/** Today in Bogotá as YYYY-MM-DD (never toISOString, which is UTC). */
export function todayBogota(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Name of the unique index a write hit, or null. */
export function uniqueViolation(e: unknown): string | null {
  const x = e as { cause?: { code?: string; constraint?: string }; code?: string; constraint?: string };
  if (x?.cause?.code === '23505') return x.cause.constraint ?? 'unique';
  if (x?.code === '23505') return x.constraint ?? 'unique';
  return null;
}
