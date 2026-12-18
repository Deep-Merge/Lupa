/**
 * Demo spend (M5): vendors, and payment orders in every state for the active projects already loaded.
 * Expense orders stay well inside each project's available budget; income orders reserve part of an issued
 * invoice's open balance. Fictional data. Skips if any order exists.
 * Run: npx tsx --env-file=.env src/db/seed-spend.ts
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { D } from '@lupa/core';
import * as s from './schema.js';

const db = drizzle(process.env.DATABASE_URL!);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const round = (v: number, to: number) => (Math.round(v / to) * to).toFixed(2);

const VENDORS = [
  { name: 'Nube Andina S.A.S.', taxId: '901.234.567-1', category: 'Infraestructura en la nube', contact: 'Paula Rincón', email: 'facturacion@nubeandina.example', paymentTerms: '30 días' },
  { name: 'Licencias Pacífico Ltda.', taxId: '900.876.543-2', category: 'Licencias de software', contact: 'Andrés Mejía', email: 'ventas@licpacifico.example', paymentTerms: 'Contado' },
  { name: 'Estudio Cóndor Diseño', taxId: '901.555.210-8', category: 'Diseño y contenidos', contact: 'Sara Quintero', email: 'hola@estudiocondor.example', paymentTerms: '15 días' },
];

/** [concept, vendor index or null (team), category, share of budget, status, settled share, request offset, schedule offset] */
type Plan = [string, number | null, (typeof s.expenseCategory.enumValues)[number], number, (typeof s.orderStatus.enumValues)[number], number, number, number | null];
const EXPENSE: Plan[] = [
  ['Servidores y almacenamiento del trimestre', 0, 'INFRASTRUCTURE', 0.06, 'SCHEDULED', 1, -40, -20],
  ['Licencias de analítica (anual)', 1, 'TOOLS', 0.04, 'APPROVED', 0.5, -25, -10],
  ['Honorarios de especialista en datos', null, 'STAFF', 0.05, 'SCHEDULED', 0, -8, 12],
  ['Piezas gráficas para la capacitación', 2, 'THIRD_PARTY', 0.02, 'REQUESTED', 0, -3, 15],
  ['Ampliación de ambiente de pruebas', 0, 'INFRASTRUCTURE', 0.03, 'REJECTED', 0, -15, null],
];

async function main() {
  const [any] = await db.select({ id: s.orders.id }).from(s.orders).limit(1);
  if (any) { console.log('Orders already exist; skipping.'); return; }
  const ps = await db.select().from(s.projects).where(eq(s.projects.status, 'ACTIVE'));
  if (!ps.length) { console.log('No active projects; run the demo seed first.'); return; }
  const users = await db.select().from(s.users).where(eq(s.users.status, 'ACTIVE'));
  const director = users.find((u) => u.role === 'DIRECTOR');
  const finance = users.find((u) => u.role === 'FINANCE') ?? director;
  if (!director) { console.log('No active director; skipping.'); return; }

  // Vendors are shared across the group.
  const vs = await db.insert(s.vendors).values(VENDORS.map((v) => ({ ...v, companyId: null }))).returning();
  const team = await db.select().from(s.teamMembers).where(eq(s.teamMembers.active, true));
  const counters = new Map<string, { OE: number; OI: number }>();
  const next = (companyId: string, k: 'OE' | 'OI') => {
    const c = counters.get(companyId) ?? { OE: 0, OI: 0 };
    c[k]++; counters.set(companyId, c);
    return `${k}-${String(c[k]).padStart(3, '0')}`;
  };
  let nO = 0, nE = 0, ref = 0;

  for (const [pi, p] of ps.entries()) {
    const budget = Number(p.costBudget);
    if (budget <= 0) continue;
    const requester = users.find((u) => u.id === p.leadId) ?? finance!;
    const approver = requester.id === director.id ? finance! : director;
    const step = p.currency === 'USD' ? 10 : 10000;
    // Fewer orders on later projects, so the lists differ.
    const plans = EXPENSE.slice(0, 5 - (pi % 3));
    for (const [concept, vi, category, share, status, settledShare, reqOff, schedOff] of plans) {
      const member = vi === null ? team[pi % Math.max(1, team.length)] : null;
      if (vi === null && !member) continue;
      const amount = round(budget * share, step);
      const decided = status !== 'REQUESTED' && status !== 'DRAFT';
      const [o] = await db.insert(s.orders).values({
        projectId: p.id, type: 'EXPENSE', number: next(p.companyId, 'OE'), concept, vendorId: vi === null ? null : vs[vi].id, teamMemberId: member?.id ?? null,
        category, amount, requestDate: addDays(TODAY, reqOff), scheduledDate: schedOff === null ? null : addDays(TODAY, schedOff), status,
        requestedBy: requester.id, decidedBy: decided ? approver.id : null, decidedAt: decided ? new Date(`${addDays(TODAY, reqOff + 2)}T15:00:00Z`) : null,
        reason: status === 'REJECTED' ? 'El ambiente actual cubre la carga prevista hasta el cierre.' : null,
      }).returning();
      nO++;
      if (settledShare > 0) {
        const paid = round(Number(amount) * settledShare, step);
        const date = addDays(TODAY, Math.min(-1, (schedOff ?? reqOff) + 1));
        const reference = `EGR-${String(++ref).padStart(4, '0')}`;
        const [e] = await db.insert(s.expenses).values({
          projectId: p.id, category, description: concept, payee: vi === null ? member!.name : vs[vi].name, vendorId: o.vendorId, teamMemberId: o.teamMemberId, orderId: o.id,
          amount: paid, date, reference, status: 'PAID',
        }).returning();
        await db.insert(s.payments).values({
          projectId: p.id, direction: 'OUT', expenseId: e.id, orderId: o.id, teamMemberId: o.teamMemberId, amount: paid, withholding: '0', date, reference,
          method: 'Transferencia', status: 'CONFIRMED', createdBy: approver.id,
        });
        nE++;
      }
    }

    // One income order on the first issued invoice that still owes: half of its open balance, approved and scheduled.
    const bills = await db.select().from(s.bills).where(and(eq(s.bills.projectId, p.id), inArray(s.bills.status, ['ISSUED', 'FILED', 'ACCEPTED']), ne(s.bills.status, 'CANCELLED')));
    for (const b of bills) {
      const [i] = await db.select().from(s.instalments).where(eq(s.instalments.id, b.instalmentId));
      const pays = await db.select().from(s.payments).where(and(eq(s.payments.instalmentId, b.instalmentId), ne(s.payments.status, 'REVERSED')));
      const open = D(i.amount).minus(pays.reduce((a, x) => a.plus(D(x.amount)).plus(D(x.withholding)), D(0))).toNumber();
      if (open <= step * 10) continue;
      await db.insert(s.orders).values({
        projectId: p.id, type: 'INCOME', number: next(p.companyId, 'OI'), concept: `Recaudo ${b.number}`, counterparty: 'Tesorería del cliente', billId: b.id,
        amount: round(open / 2, step), requestDate: addDays(TODAY, -5), scheduledDate: addDays(!b.dueDate || b.dueDate < TODAY ? TODAY : b.dueDate, 3), status: 'SCHEDULED',
        requestedBy: finance!.id, decidedBy: director.id === finance!.id ? null : director.id, decidedAt: new Date(),
      });
      nO++;
      break;
    }
  }
  console.log(`Loaded ${vs.length} vendors, ${nO} orders and ${nE} order payments.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
