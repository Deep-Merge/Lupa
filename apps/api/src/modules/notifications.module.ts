import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Logger, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { CurrentUser } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Mailer, html } from '@nestjs/mail';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ALERT_EVENTS, checkAlertRule, effectiveAccess, formatMoney, type CompanyScope, type Locale } from '@lupa/core';
import { alertRules, notificationReads, settings, users } from '../db/schema.js';
import { AlertsService, type Alert } from '../common/alerts.js';
import { Area, AuditService, InScope, type AuthUser, type Db, fail, notFound, todayBogota } from '../common/common.js';

/* ───────── Wording of alerts outside the web app (email digest) ───────── */

const KIND: Record<Alert['kind'], [string, string]> = {
  overdue: ['Cuenta de cobro vencida', 'Overdue collection invoice'],
  dueSoon: ['Cuenta de cobro por vencer', 'Collection invoice due soon'],
  toBill: ['Cuota por facturar', 'Instalment to bill'],
  billObserved: ['Cuenta de cobro observada', 'Collection invoice observed'],
  missingDoc: ['Documento requerido pendiente', 'Required document missing'],
  taskOverdue: ['Tarea vencida', 'Overdue task'],
  taskDueSoon: ['Tarea por vencer', 'Task due soon'],
  ticketOverdue: ['Caso de soporte fuera de SLA', 'Support case past its target'],
  licenceExpired: ['Licencia vencida', 'Licence expired'],
  licenceExpiring: ['Licencia por renovar', 'Licence to renew'],
  orderPending: ['Orden por aprobar', 'Order waiting for approval'],
  commitmentBroken: ['Promesa de pago incumplida', 'Broken payment promise'],
};
export const alertTitle = (a: Pick<Alert, 'kind'>, locale: Locale) => KIND[a.kind][locale === 'en' ? 1 : 0];

/* ───────── Daily email digest ───────── */

@Injectable()
export class DigestService {
  private readonly log = new Logger('Digest');
  constructor(@InjectDrizzle() private readonly db: Db, private readonly alerts: AlertsService, private readonly mailer: Mailer, private readonly config: ConfigService) {}

  /** Active only when an SMTP server is configured. */
  get enabled() {
    return !!this.config.get<string>('SMTP_URL');
  }

  /** The unread alerts of one user at a date, as an email. */
  async compose(u: AuthUser, cutoff: string) {
    const scope: CompanyScope = u.companyId ? [u.companyId] : null;
    const unread = (await this.alerts.forUser(u, scope, cutoff)).filter((a) => !a.read);
    const en = u.locale === 'en';
    const web = this.config.get<string>('WEB_URL') ?? 'http://localhost:3000';
    const subject = en ? `Lupa · ${unread.length} pending alert${unread.length === 1 ? '' : 's'}` : `Lupa · ${unread.length} alerta${unread.length === 1 ? '' : 's'} pendiente${unread.length === 1 ? '' : 's'}`;
    const line = (a: (typeof unread)[number]) =>
      `${alertTitle(a, u.locale)} · ${a.projectName} · ${a.label}${a.amount && a.currency ? ` · ${formatMoney(a.amount, a.currency, u.locale)}` : ''}${a.date ? ` · ${a.date}` : ''}`;
    const items = unread.slice(0, 40);
    const body = html`<div style="font-family:Arial,sans-serif;color:#0f1b2d">
      <p>${en ? `Hello ${u.name.split(' ')[0]},` : `Hola ${u.name.split(' ')[0]},`}</p>
      <p>${en ? `These alerts are pending at ${cutoff}:` : `Estas alertas están pendientes al ${cutoff}:`}</p>
      <ul>${items.map((a) => html`<li style="margin:4px 0">${line(a)}</li>`)}</ul>
      ${unread.length > items.length ? html`<p>${en ? `And ${unread.length - items.length} more.` : `Y ${unread.length - items.length} más.`}</p>` : null}
      <p><a href="${`${web}/notifications`}">${en ? 'Open notifications in Lupa' : 'Abrir notificaciones en Lupa'}</a></p>
      <p style="color:#6b7a90;font-size:12px">${en ? 'Daily summary from Lupa. Rules are set in Settings → Alert rules.' : 'Resumen diario de Lupa. Las reglas se ajustan en Configuración, Reglas globales de alertas.'}</p>
    </div>`;
    return { to: u.email, subject, count: unread.length, items: items.map(line), body };
  }

  /** Every day at 7:00 Bogotá: one email per active user with unread alerts. */
  @Cron('0 7 * * *', { name: 'daily-digest', timeZone: 'America/Bogota' })
  async run() {
    if (!this.enabled) return { enabled: false, sent: 0 };
    const cutoff = todayBogota();
    const people = await this.db.select().from(users).where(eq(users.status, 'ACTIVE'));
    const [group] = await this.db.select({ roles: settings.roleAccess }).from(settings).where(eq(settings.id, 1));
    let sent = 0;
    for (const p of people) {
      const u: AuthUser = { id: p.id, email: p.email, name: p.name, role: p.role, locale: p.locale, companyId: p.companyId,
        access: effectiveAccess(p.role, group?.roles[p.role]) };
      try {
        const m = await this.compose(u, cutoff);
        if (!m.count) continue;
        await this.mailer.send({ to: m.to, subject: m.subject, html: m.body, idempotencyKey: `digest:${p.id}:${cutoff}` });
        sent++;
      } catch (e) {
        this.log.warn(`Digest for user ${p.id} failed: ${(e as Error).message}`);
      }
    }
    this.log.log(`Daily digest: ${sent} emails`);
    return { enabled: true, sent };
  }
}

/* ───────── Inbox ───────── */

const ReadIn = z.object({ keys: z.array(z.string().min(3).max(200)).min(1).max(500), read: z.boolean().default(true) });

@Area('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly alerts: AlertsService, private readonly digest: DigestService) {}

  /** Every alert at the cut-off with this user's read state. */
  @Get()
  list(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoff?: string) {
    return this.alerts.forUser(u, scope, cutoff ?? todayBogota());
  }

  /** The sidebar badge. */
  @Get('count')
  async count(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoff?: string) {
    const all = await this.alerts.forUser(u, scope, cutoff ?? todayBogota());
    return { total: all.length, unread: all.filter((a) => !a.read).length };
  }

  @Post('read')
  @HttpCode(200)
  async read(@CurrentUser() u: AuthUser, @Body({ schema: ReadIn }) b: z.infer<typeof ReadIn>) {
    if (b.read) await this.db.insert(notificationReads).values(b.keys.map((key) => ({ userId: u.id, key }))).onConflictDoNothing();
    else await this.db.delete(notificationReads).where(and(eq(notificationReads.userId, u.id), inArray(notificationReads.key, b.keys)));
    return { ok: true };
  }

  /** "Marcar todas leídas": every alert showing now. */
  @Post('read-all')
  @HttpCode(200)
  async readAll(@CurrentUser() u: AuthUser, @InScope() scope: CompanyScope, @Query('cutoff') cutoff?: string) {
    const all = await this.alerts.build(u, scope, cutoff ?? todayBogota());
    if (all.length) await this.db.insert(notificationReads).values(all.map((a) => ({ userId: u.id, key: a.key }))).onConflictDoNothing();
    return { marked: all.length };
  }

  /** What this user's next daily email would say. */
  @Get('digest')
  async preview(@CurrentUser() u: AuthUser) {
    const { body, ...m } = await this.digest.compose(u, todayBogota());
    return { ...m, html: body.value, enabled: this.digest.enabled };
  }
}

/* ───────── Global alert rules (Settings) ───────── */

const RuleIn = z.object({
  name: z.string().trim().min(3).max(120),
  event: z.enum(ALERT_EVENTS),
  days: z.number().int().min(0).max(365).default(0),
  active: z.boolean().default(true),
});

@Area('settings')
@Controller('alert-rules')
export class AlertRulesController {
  constructor(@InjectDrizzle() private readonly db: Db, private readonly audit: AuditService, private readonly digest: DigestService) {}

  @Get()
  async list() {
    return { rules: await this.db.select().from(alertRules).orderBy(asc(alertRules.event), asc(alertRules.days)), digest: { enabled: this.digest.enabled, hour: 7 } };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body({ schema: RuleIn }) b: z.infer<typeof RuleIn>) {
    fail(checkAlertRule(b));
    const [r] = await this.db.insert(alertRules).values(b).returning();
    await this.audit.log(u, 'create', 'alertRule', r.id, `${r.name} · ${r.event} · ${r.days}`);
    return r;
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body({ schema: RuleIn.partial() }) b: Partial<z.infer<typeof RuleIn>>) {
    const [cur] = await this.db.select().from(alertRules).where(eq(alertRules.id, id));
    if (!cur) throw notFound();
    fail(checkAlertRule({ ...cur, ...b }));
    const [r] = await this.db.update(alertRules).set(b).where(eq(alertRules.id, id)).returning();
    await this.audit.log(u, 'update', 'alertRule', id, r.name, b);
    return r;
  }

  @Delete(':id')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const [r] = await this.db.delete(alertRules).where(eq(alertRules.id, id)).returning();
    if (!r) throw notFound();
    await this.audit.log(u, 'delete', 'alertRule', id, r.name);
    return { ok: true };
  }

  /** Sends today's digest now (Management only); without SMTP it reports that it is off. */
  @Post('digest/send')
  @HttpCode(200)
  async send(@CurrentUser() u: AuthUser) {
    if (u.role !== 'DIRECTOR') throw new ForbiddenException({ code: 'forbidden' });
    const out = await this.digest.run();
    await this.audit.log(u, 'digestSend', 'alertRule', null, `${out.sent}`, undefined, { companyId: null });
    return out;
  }
}

@Module({ controllers: [NotificationsController, AlertRulesController], providers: [DigestService], exports: [DigestService] })
export class NotificationsModule {}
