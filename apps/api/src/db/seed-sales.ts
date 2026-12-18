/**
 * Demo sales funnel (M2): opportunities in every stage and quotes in every status, with versions,
 * for the clients already loaded. Fictional figures. Skips if any opportunity exists.
 * Run: npx tsx --env-file=.env src/db/seed-sales.ts
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import { quoteNumber, quoteTotals, type QuoteLine } from '@lupa/core';
import * as s from './schema.js';

const db = drizzle(process.env.DATABASE_URL!);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

type Stage = (typeof s.oppStage.enumValues)[number];
type QStatus = (typeof s.quoteStatus.enumValues)[number];

/** [opportunity, stage, probability, value COP, quote plan] */
const PLAN: [string, Stage, number, number, (QStatus | 'EXPIRED_SENT' | 'V2')[]][] = [
  ['Tablero de indicadores misionales', 'NEW', 10, 85_000_000, []],
  ['Encuesta nacional de percepción', 'QUALIFYING', 20, 140_000_000, []],
  ['Analítica de datos abiertos', 'DIAGNOSIS', 35, 96_000_000, ['DRAFT']],
  ['Plataforma de seguimiento a PQRS', 'PROPOSAL', 50, 210_000_000, ['SENT']],
  ['Estudio de mercado regional', 'PROPOSAL', 45, 64_000_000, ['V2']],
  ['Renovación licencias analítica', 'NEGOTIATION', 75, 48_000_000, ['SENT']],
  ['Evaluación de impacto programa social', 'NEGOTIATION', 70, 320_000_000, ['EXPIRED_SENT']],
  ['Soporte y mantenimiento 2027', 'WON', 100, 120_000_000, ['ACCEPTED']],
  ['Monitoreo de medios digitales', 'LOST', 0, 72_000_000, ['REJECTED']],
];

const lines = (name: string, value: number): QuoteLine[] => {
  const a = Math.round((value * 0.6) / 100_000) * 100_000;
  const b = Math.round((value * 0.25) / 4 / 100_000) * 100_000;
  return [
    { description: `${name}: diseño y ejecución`, quantity: '1', unitPrice: String(a), discountPct: '0', taxPct: '19' },
    { description: 'Acompañamiento de especialista (mes)', quantity: '4', unitPrice: String(b), discountPct: '5', taxPct: '19' },
    { description: 'Informe final y transferencia de conocimiento', quantity: '1', unitPrice: String(Math.round(value * 0.1 / 100_000) * 100_000), discountPct: '0', taxPct: '0' },
  ];
};

async function main() {
  const existing = await db.select({ id: s.opportunities.id }).from(s.opportunities).limit(1);
  if (existing.length) { console.log('Opportunities already exist: nothing to do.'); return; }
  const users = await db.select().from(s.users);
  const owner = users.find((u) => u.role === 'SALES') ?? users.find((u) => u.role === 'DIRECTOR')!;
  const clients = (await db.select().from(s.clients)).filter((c) => c.type !== 'INTERNATIONAL');
  if (!clients.length) { console.log('No clients: run the seeds first.'); return; }
  const seq = new Map<string, number>();
  let quotesMade = 0;

  for (const [i, [name, stage, probability, value, plan]] of PLAN.entries()) {
    const client = clients[(i * 3) % clients.length];
    const [o] = await db.insert(s.opportunities).values({
      companyId: client.companyId, clientId: client.id, name, ownerId: owner.id, stage, currency: 'COP', value: String(value), probability,
      expectedClose: addDays(TODAY, 15 + i * 9), nextContact: stage === 'WON' || stage === 'LOST' ? null : addDays(TODAY, i % 3 === 0 ? -2 : 3 + i),
      lossReason: stage === 'LOST' ? 'El cliente priorizó un proveedor con menor precio.' : null, closedAt: stage === 'WON' || stage === 'LOST' ? addDays(TODAY, -6) : null,
    }).returning();

    for (const step of plan) {
      const key = `${client.companyId}-${TODAY.slice(0, 4)}`;
      seq.set(key, (seq.get(key) ?? 0) + 1);
      const number = quoteNumber(Number(TODAY.slice(0, 4)), seq.get(key)!);
      const ls = lines(name, value);
      const tt = quoteTotals(ls);
      const issue = step === 'EXPIRED_SENT' ? addDays(TODAY, -45) : addDays(TODAY, -10 - i);
      const valid = step === 'EXPIRED_SENT' ? addDays(TODAY, -15) : addDays(issue, 30);
      const head = {
        companyId: client.companyId, clientId: client.id, opportunityId: o.id, number, concept: name, currency: 'COP' as const, issueDate: issue, validUntil: valid,
        paymentTerms: '30 % anticipo; 70 % contra entrega del informe final.', subtotal: tt.subtotal, discount: tt.discount, tax: tt.tax, total: tt.total, createdBy: owner.id,
      };
      const add = async (version: number, status: QStatus, extra: Partial<typeof s.quotes.$inferInsert> = {}, rootId?: string, ql = ls) => {
        const [q] = await db.insert(s.quotes).values({ ...head, version, status, rootId, ...extra }).returning();
        if (!rootId) await db.update(s.quotes).set({ rootId: q.id }).where(eqId(q.id));
        await db.insert(s.quoteLines).values(ql.map((l, position) => ({ ...l, quoteId: q.id, position })));
        quotesMade++;
        return q;
      };
      if (step === 'V2') {
        const v1 = await add(1, 'REPLACED', { sentAt: addDays(issue, 1) });
        const ls2 = ls.map((l, x) => (x === 0 ? { ...l, discountPct: '8' } : l));
        const t2 = quoteTotals(ls2);
        await add(2, 'SENT', { issueDate: addDays(TODAY, -3), validUntil: addDays(TODAY, 27), sentAt: addDays(TODAY, -3), subtotal: t2.subtotal, discount: t2.discount, tax: t2.tax, total: t2.total }, v1.id, ls2);
      } else if (step === 'EXPIRED_SENT') {
        await add(1, 'SENT', { sentAt: addDays(issue, 1) });
      } else {
        await add(1, step, {
          sentAt: step === 'DRAFT' ? null : addDays(issue, 1),
          decidedAt: step === 'ACCEPTED' || step === 'REJECTED' ? addDays(TODAY, -6) : null,
          evidence: step === 'ACCEPTED' ? 'Orden de compra OC-2026-0418 firmada' : null,
          reason: step === 'REJECTED' ? 'El cliente priorizó un proveedor con menor precio.' : null,
        });
      }
    }
  }
  console.log(`Seeded ${PLAN.length} opportunities and ${quotesMade} quotes.`);
}

const eqId = (id: string) => eq(s.quotes.id, id);

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
