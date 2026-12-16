import {
  CanActivate, ExecutionContext, ForbiddenException, Global, HttpException, HttpStatus, Injectable, Module, SetMetadata,
  StandardSchemaValidationPipe, UseGuards, applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { canView, canWrite, type Area as AreaName, type Role, type RuleError } from '@lupa/core';
import { auditLog } from '../db/schema.js';

export type Db = NodePgDatabase;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  locale: 'es' | 'en';
}

/**
 * Business-rule refusal. The web app shows errors.<code> in the user's language.
 */
export class RuleException extends HttpException {
  constructor(code: RuleError | string, status = HttpStatus.UNPROCESSABLE_ENTITY) {
    super({ code }, status);
  }
}
export const fail = (code: RuleError | string | null) => {
  if (code) throw new RuleException(code);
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
    const ok = READS.has(req.method) ? canView(u.role, area) : canWrite(u.role, area);
    if (!ok) throw new ForbiddenException({ code: 'forbidden' });
    return true;
  }
}

/** Controller-level, so it always runs after the global sign-in guard. */
export const Area = (a: AreaName) => applyDecorators(SetMetadata(AREA, a), UseGuards(AreaGuard));

/* ---------- Audit log: who did what, when ---------- */

@Injectable()
export class AuditService {
  constructor(@InjectDrizzle() private readonly db: Db) {}
  async log(user: AuthUser | null, action: string, entity: string, entityId: string | null, summary?: string, changes?: unknown) {
    await this.db.insert(auditLog).values({ userId: user?.id ?? null, action, entity, entityId, summary: summary ?? null, changes: (changes ?? null) as never });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class CommonModule {}

/** Today in Bogotá as YYYY-MM-DD (never toISOString, which is UTC). */
export function todayBogota(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
