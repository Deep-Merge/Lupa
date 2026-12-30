'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import {
  ArrowUpRight, Banknote, BarChart3, Bell, CalendarClock, CheckCircle2, Coins, Download, FolderKanban, ListChecks, Percent, ReceiptText, Scale, Target, Wallet,
} from 'lucide-react';
import { seesMoney, type Currency } from '@lupa/core';
import { qs, withCompany } from '@/lib/api';
import { ModuleLink } from '@/components/module-link';
import { useModuleVisibility } from '@/lib/modules';
import { useFmt, usePrefs } from '@/lib/providers';
import type { ClientRow, DashKpi, DashboardData, IndicatorKey, KpiDetail } from '@/lib/types';
import { useMe } from '@/components/shell';
import { Donut, FlowChart } from '@/components/charts';
import { AlertRow } from '@/components/alerts';
import { IND_KEYS, IndicatorCell, IndicatorDialog } from '@/components/indicators';
import { CompanyTag } from '@/components/company';
import { Badge, Counter, Dialog, Dot, Empty, ErrorState, Item, LoadingCards, Progress, RiskBadge, Segmented, Skeleton, Stagger, StateBadge } from '@/components/ui';
import { Select } from '@/components/select';

export default function Dashboard() {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const p = usePrefs();
  const fmt = useFmt();
  const me = useMe();
  const money = me ? seesMoney(me.user.role) : false;
  const [months, setMonths] = useState<'6' | '3'>('6');
  const { data, error, mutate } = useSWR<DashboardData>(`/dashboard${qs({ currency: p.currency, cutoff: p.cutoff, clientId: p.clientId, months })}`, { keepPreviousData: true });
  const { isVisible } = useModuleVisibility();
  const { data: clients } = useSWR<ClientRow[]>(money && isVisible('clients') ? '/clients' : null);

  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Bogota' }).format(new Date()));
  const greet = hour < 12 ? 'greeting' : hour < 19 ? 'greetingAfternoon' : 'greetingEvening';
  const first = me?.user.name.split(' ')[0] ?? '';

  return (
    <>
      <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', marginBottom: 28 }}>
        <div>
          <h1 className="page">{t(greet, { name: first })}</h1>
          <p className="sub">{money ? t('summary', { date: fmt.date(p.cutoff, 'long') }) : t('collaboratorNote')}</p>
        </div>
        {money && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {isVisible('clients') && <Select style={{ width: 240 }} aria-label={tc('client')} value={p.clientId} onChange={(e) => p.setClientId(e.target.value)}>
              <option value="">{tc('allClients')}</option>
              {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>}
            <a className="btn btn-ghost" href={withCompany(`/api/export/dashboard${qs({ lang: p.locale, currency: p.currency, cutoff: p.cutoff })}`)}><Download size={16} />{tc('export')}</a>
          </div>
        )}
      </header>

      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={6} /> : money && data.kpis ? (
        <MoneyDashboard data={data} months={months} setMonths={setMonths} />
      ) : (
        <CollaboratorDashboard data={data} />
      )}
    </>
  );
}

const PSTATUS_TONE: Record<DashboardData['projects'][number]['status'], string> = { ACTIVE: 'teal', PLANNING: 'blue', PAUSED: 'amber', CLOSED: 'plain' };

/** Balance split: overdue in red, current in green, still to bill in blue (design system V5). */
const HERO = { overdue: 'var(--hero-over)', current: 'var(--hero-current)', toBill: 'var(--hero-bill)' };
const KPIS: { k: DashKpi; icon: typeof Wallet }[] = [
  { k: 'receivable', icon: Coins }, { k: 'toBill', icon: ReceiptText }, { k: 'received', icon: Banknote },
  { k: 'paid', icon: Wallet }, { k: 'cash', icon: Scale }, { k: 'cashMargin', icon: Percent },
];

function MoneyDashboard({ data, months, setMonths }: { data: DashboardData; months: '6' | '3'; setMonths(m: '6' | '3'): void }) {
  const t = useTranslations('dashboard');
  const tpr = useTranslations('projects');
  const tps = useTranslations('enums.projectStatus');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const router = useRouter();
  const { isVisible } = useModuleVisibility();
  const showProjects = isVisible('projects');
  const p = usePrefs();
  const m = data.metrics!;
  const k = data.kpis!;
  const c: Currency = data.currency;
  const n = Number;
  const compact = (v: number) => fmt.compact(v, c);
  const [open, setOpen] = useState<DashKpi | null>(null);
  const [ind, setInd] = useState<{ p: DashboardData['projects'][number]; k: IndicatorKey } | null>(null);
  const pending = n(m.overdue) + n(m.current) + n(m.toBill);
  const overduePct = pending > 0 ? Math.round((n(m.overdue) / pending) * 100) : 0;
  const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString(p.locale === 'en' ? 'en-US' : 'es-CO', { maximumFractionDigits: 1 })}%`);

  return (
    <Stagger style={{ display: 'grid', gap: 20 }}>
      {/* Six financial KPIs, each opening its "Detalle financiero" */}
      <div className="kpi6">
        {KPIS.map(({ k: key, icon: Icon }) => {
          const v = key === 'cashMargin' ? k.cashMargin : n(k[key]);
          const bad = (key === 'cash' || key === 'cashMargin') && v !== null && v < 0;
          return (
            <Item key={key}>
              <button type="button" className="card card-pad lift kpi kpi-btn" style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 10 }} onClick={() => setOpen(key)}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}><span className="kpi-k">{t(`kpi.${key}`)}</span><span className="kpi-ico"><Icon size={15} /></span></span>
                <span className="kpi-val" style={{ color: bad ? 'var(--berry)' : undefined }}>
                  {key === 'cashMargin' ? <span className="num">{pct(k.cashMargin)}</span> : <Counter value={v as number} format={compact} />}
                </span>
                <span style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>{t(`kpiNote.${key}`)}<ArrowUpRight size={12} style={{ marginLeft: 'auto' }} /></span>
              </button>
            </Item>
          );
        })}
      </div>

      {data.byCompany?.length > 1 && <Item><ByCompany data={data} /></Item>}

      {/* Flow chart and balance donut */}
      <div className="grid-2">
        <Item>
          <div className="card" style={{ height: '100%' }}>
            <div className="card-h">
              <div><div className="card-t">{t('flow')}</div><div className="card-s">{t('flowHintN', { n: months })}</div></div>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, color: 'var(--muted)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Dot c="var(--green)" />{t('in')}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Dot c="var(--berry)" />{t('out')}</span>
                <Segmented<'6' | '3'> size="sm" value={months} onChange={setMonths} options={[{ value: '6', label: t('months', { n: 6 }) }, { value: '3', label: t('months', { n: 3 }) }]} />
              </div>
            </div>
            <div style={{ padding: '18px 22px 16px' }}>
              <FlowChart data={data.flow} labelIn={t('in')} labelOut={t('out')} fmt={(v) => fmt.money(v, c)} month={fmt.month} />
            </div>
          </div>
        </Item>
        <Item>
          <div className="card" style={{ height: '100%' }}>
            <div className="card-h"><div><div className="card-t">{t('composition')}</div><div className="card-s">{t('compositionHint')}</div></div></div>
            <div className="balance-chart" style={{ padding: '16px 22px 22px', display: 'flex', gap: 22, alignItems: 'center', flexWrap: 'wrap' }}>
              <Donut parts={[
                { value: n(m.overdue), color: HERO.overdue, label: t('overdue') },
                { value: n(m.current), color: HERO.current, label: t('current') },
                { value: n(m.toBill), color: HERO.toBill, label: t('toBill') },
              ]} center={<div><div className="num" style={{ fontSize: 26, fontWeight: 700, color: overduePct > 0 ? 'var(--berry)' : undefined }}>{overduePct}%</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('overdue')}</div></div>} />
              <div className="donut-legend">
                {([['overdue', m.overdue], ['current', m.current], ['toBill', m.toBill]] as const).map(([key, v]) => (
                  <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: 'var(--muted)' }}><Dot c={HERO[key]} />{t(key)}</span>
                    <b className="num">{fmt.compact(v, c)}</b>
                  </div>
                ))}
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}>
                  <span style={{ color: 'var(--muted)' }}>{tc('total')}</span><b className="num">{fmt.compact(pending, c)}</b>
                </div>
              </div>
            </div>
          </div>
        </Item>
      </div>

      {/* Active projects with their four indicators */}
      <Item>
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="card-h" style={{ paddingBottom: 14 }}>
            <div className="card-t">{t('projects')}</div>
            {showProjects && <Link href="/projects" className="link-teal" style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 4 }}>{tc('viewAll')}<ArrowUpRight size={14} /></Link>}
          </div>
          <div className="tbl-wrap thin">
            <table className="tbl stack">
              <thead><tr>
                <th>{tc('project')}</th><th>{tc('status')}</th><th>{t('risk')}</th>
                {IND_KEYS.map((key) => <th key={key} style={{ width: 96 }}>{tpr(`ind.${key}`)}</th>)}
                <th className="r">{t('value')}</th><th className="r">{t('receivable')}</th><th className="r">{t('toBill')}</th>
              </tr></thead>
              <tbody>
                {data.projects.slice(0, 8).map((pr) => (
                  <tr key={pr.id} className={showProjects ? 'link' : undefined} onClick={showProjects ? () => router.push(`/projects/${pr.id}`) : undefined}>
                    <td data-l=""><div style={{ fontWeight: 600 }}><CompanyTag id={pr.companyId} />{pr.name}</div><div style={{ fontSize: 13, color: 'var(--muted)' }}>{pr.clientName}</div></td>
                    <td data-l={tc('status')}><Badge value={PSTATUS_TONE[pr.status]} label={tps(pr.status)} /></td>
                    <td data-l={t('risk')}><RiskBadge risk={pr.risk} /></td>
                    {IND_KEYS.map((key) => (
                      <td key={key} data-l={tpr(`ind.${key}`)}><IndicatorCell k={key} ind={pr.indicators?.[key]} onOpen={() => setInd({ p: pr, k: key })} /></td>
                    ))}
                    <td data-l={t('value')} className="r num">{fmt.compact(pr.amount ?? 0, c)}</td>
                    <td data-l={t('receivable')} className="r num" style={{ fontWeight: 600, color: n(pr.overdue ?? 0) > 0 ? 'var(--berry)' : undefined }}>{fmt.compact(pr.receivable ?? 0, c)}</td>
                    <td data-l={t('toBill')} className="r num" style={{ color: 'var(--muted)' }}>{fmt.compact(pr.toBill ?? 0, c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.projects.length === 0 && <Empty text={tc('empty')} />}
        </div>
      </Item>

      {/* Upcoming collections and alerts */}
      <div className="grid-2e">
        <Item>
          <div className="card" style={{ height: '100%' }}>
            <div className="card-h"><div className="card-t">{t('upcoming')}</div><CalendarClock size={18} color="var(--muted)" /></div>
            <div style={{ padding: '10px 22px 18px' }}>
              {data.upcoming.length === 0 ? <Empty text={t('noUpcoming')} /> : data.upcoming.map((u) => (
                <ModuleLink block className="plain upcoming-row" staticClassName="upcoming-row" key={u.id} href={u.billId ? `/billing?open=${u.billId}` : `/projects/${u.projectId}?tab=finance`} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                  <div style={{ width: 46, flex: 'none', textAlign: 'center', borderRadius: 12, padding: '6px 0', background: u.state === 'OVERDUE' ? 'var(--berry-soft)' : 'var(--bg-2)', color: u.state === 'OVERDUE' ? 'var(--berry)' : 'var(--ink)' }}>
                    <div className="num" style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.1 }}>{u.dueDate.slice(8, 10)}</div>
                    <div style={{ fontSize: 11, textTransform: 'uppercase', opacity: 0.75 }}>{fmt.month(u.dueDate.slice(0, 7))}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="upcoming-name">{u.projectName}</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}><span className="num">{u.billNumber ?? ''}</span>{u.billNumber ? ' · ' : ''}{u.name}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num" style={{ fontWeight: 600, fontSize: 14 }}>{fmt.compact(u.balance, c)}</div>
                    <StateBadge state={u.state} />
                  </div>
                </ModuleLink>
              ))}
            </div>
          </div>
        </Item>
        <Item><AlertsPanel data={data} /></Item>
      </div>

      {/* Second row: operations at a glance, with shortcuts */}
      <Item>
        <div className="kpi6">
          <MiniKpi icon={FolderKanban} label={t('second.activeProjects')} value={String(data.second.activeProjects)} href="/projects" />
          <MiniKpi icon={ListChecks} label={t('second.overdueTasks')} value={String(data.second.overdueTasks)} href="/tasks" hot={data.second.overdueTasks > 0} />
          <MiniKpi icon={Target} label={t('second.plannedMargin')} value={pct(data.second.plannedMargin)} href="/reports" />
          <MiniKpi icon={Bell} label={t('second.unread')} value={String(data.second.unread)} href="/notifications" hot={data.second.unread > 0} />
        </div>
        {(isVisible('notifications') || isVisible('tasks') || isVisible('reports')) && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {isVisible('notifications') && <Link className="shortcut" href="/notifications"><Bell size={14} />{t('go.notifications')}</Link>}
            {isVisible('tasks') && <Link className="shortcut" href="/tasks"><ListChecks size={14} />{t('go.tasks')}</Link>}
            {isVisible('reports') && <Link className="shortcut" href="/reports"><BarChart3 size={14} />{t('go.reports')}</Link>}
          </div>
        )}
      </Item>

      <KpiDialog kpi={open} onClose={() => setOpen(null)} />
      <IndicatorDialog open={!!ind} onClose={() => setInd(null)} k={ind?.k ?? null} ind={ind ? ind.p.indicators?.[ind.k] : null} projectId={ind?.p.id ?? ''} projectName={ind?.p.name} currency={c} cutoff={data.cutoff} />
    </Stagger>
  );
}

function MiniKpi({ icon: Icon, label, value, href, hot }: { icon: typeof Wallet; label: string; value: string; href: string; hot?: boolean }) {
  return (
    <ModuleLink block href={href} className="card card-pad lift plain mini-kpi" staticClassName="card card-pad mini-kpi">
      <span className="kpi-ico" style={{ width: 36, height: 36 }}><Icon size={16} /></span>
      <span style={{ minWidth: 0 }}>
        <span className="kpi-k" style={{ display: 'block' }}>{label}</span>
        <span className="num" style={{ fontSize: 20, fontWeight: 700, color: hot ? 'var(--berry)' : undefined }}>{value}</span>
      </span>
    </ModuleLink>
  );
}

/** "Detalle financiero": formula, description, the rows behind the figure and a link to the module. */
function KpiDialog({ kpi, onClose }: { kpi: DashKpi | null; onClose(): void }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const p = usePrefs();
  const router = useRouter();
  const { canNavigate } = useModuleVisibility();
  const { data } = useSWR<KpiDetail>(kpi ? `/dashboard/detail/${kpi}${qs({ currency: p.currency, cutoff: p.cutoff, clientId: p.clientId })}` : null);
  const c = p.currency;
  const href: Record<DashKpi, string> = { receivable: '/receivables', toBill: '/billing?tab=PLANNED', received: '/payments', paid: '/costs', cash: '/treasury', cashMargin: '/reports' };
  const ready = data && data.kpi === kpi;
  const total = !ready ? null : kpi === 'cashMargin' ? (data.total === null ? '—' : `${data.total}%`) : fmt.money(String(data.total), c);
  return (
    <Dialog open={!!kpi} onClose={onClose} title={kpi ? `${t('detailT')} · ${t(`kpi.${kpi}`)}` : ''}
      footer={kpi ? <>
        <button className="btn btn-ghost" onClick={onClose}>{tc('close')}</button>
        {canNavigate(href[kpi]) && <Link className="btn btn-primary" href={href[kpi]} onClick={onClose}>{t('goModule')}<ArrowUpRight size={15} /></Link>}
      </> : undefined}>
      {kpi && (
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--bg-2)', display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.04em' }}>{t('formula')}</span>
            <b style={{ fontSize: 14.5 }}>{t(`formulas.${kpi}`)}</b>
            <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{t(`descs.${kpi}`)}</span>
          </div>
          {!ready ? <div style={{ display: 'grid', gap: 8 }}><Skeleton h={22} /><Skeleton h={140} /></div> : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 12px' }}>
                <span style={{ color: 'var(--muted)', fontSize: 13.5 }}>{t('asOf', { date: fmt.date(data.cutoff) })} · {c}</span>
                <b className="num" style={{ fontSize: 22 }}>{total}</b>
              </div>
              {(kpi === 'cash' || kpi === 'cashMargin') && <p className="hint num" style={{ margin: 0 }}>{t('kpi.received')} {fmt.money(data.received, c)} − {t('kpi.paid')} {fmt.money(data.paid, c)}</p>}
              {data.rows.length === 0 ? <Empty text={tc('empty')} /> : (
                <div className="tbl-wrap thin" style={{ maxHeight: 340, overflowY: 'auto' }}>
                  <table className="tbl stack">
                    <thead><tr><th>{t('detailRow')}</th><th>{tc('date')}</th><th className="r">{kpi === 'cashMargin' ? t('kpi.cash') : tc('amount')}</th></tr></thead>
                    <tbody>
                      {data.rows.map((r) => (
                        <tr key={r.id} className={canNavigate(r.href) ? 'link' : undefined}
                          onClick={canNavigate(r.href) ? () => { onClose(); router.push(r.href); } : undefined}>
                          <td data-l=""><div style={{ fontWeight: 600 }}><CompanyTag id={r.companyId} />{r.label}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{r.sub}</div></td>
                          <td data-l={tc('date')} className="num">{r.date ? fmt.date(r.date) : '—'}</td>
                          <td data-l={kpi === 'cashMargin' ? t('kpi.cash') : tc('amount')} className="r num" style={{ fontWeight: 600, color: Number(r.amount) < 0 ? 'var(--berry)' : undefined }}>{fmt.money(r.amount, c)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** "All companies": one consolidated row per company. A row opens that company's view. */
function ByCompany({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  const tco = useTranslations('companies');
  const fmt = useFmt();
  const p = usePrefs();
  const c = data.currency;
  const pct = (v: number | null) => (v === null ? '—' : `${v}%`);
  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      <div className="card-h" style={{ paddingBottom: 14 }}>
        <div><div className="card-t">{tco('byCompany')}</div><div className="card-s">{tco('byCompanySub', { currency: c })}</div></div>
      </div>
      <div style={{ overflowX: 'auto' }} className="thin">
        <table className="tbl stack">
          <thead><tr>
            <th>{tco('company')}</th><th className="r">{t('kpi.receivable')}</th><th className="r">{t('kpi.toBill')}</th><th className="r">{t('kpi.received')}</th>
            <th className="r">{t('kpi.paid')}</th><th className="r">{t('kpi.cash')}</th><th className="r">{t('kpi.cashMargin')}</th><th className="r">{t('second.plannedMargin')}</th>
          </tr></thead>
          <tbody>
            {data.byCompany.map((r) => (
              <tr key={r.id} className="row-link" tabIndex={0} onClick={() => p.setCompanyId(r.id)} onKeyDown={(e) => e.key === 'Enter' && p.setCompanyId(r.id)}>
                <td data-l={tco('company')}><div className="co-row"><span className="co-mark" style={{ width: 30, height: 30, fontSize: 11 }}>{r.shortName.slice(0, 2).toUpperCase()}</span><div><div style={{ fontWeight: 600 }}>{r.shortName}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{tco('kpiProjects')}: {r.projects}</div></div></div></td>
                <td data-l={t('kpi.receivable')} className="r num" style={{ fontWeight: 600, color: Number(r.overdue) > 0 ? 'var(--berry)' : undefined }}>{fmt.compact(r.receivable, c)}</td>
                <td data-l={t('kpi.toBill')} className="r num">{fmt.compact(r.toBill, c)}</td>
                <td data-l={t('kpi.received')} className="r num" style={{ color: 'var(--green)' }}>{fmt.compact(r.received, c)}</td>
                <td data-l={t('kpi.paid')} className="r num">{fmt.compact(r.paid, c)}</td>
                <td data-l={t('kpi.cash')} className="r num" style={{ fontWeight: 600, color: Number(r.cash) < 0 ? 'var(--berry)' : undefined }}>{fmt.compact(r.cash, c)}</td>
                <td data-l={t('kpi.cashMargin')} className="r num">{pct(r.cashMargin)}</td>
                <td data-l={t('second.plannedMargin')} className="r num" style={{ color: 'var(--muted)' }}>{pct(r.plannedMargin)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AlertsPanel({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  const { isVisible } = useModuleVisibility();
  return (
    <div className="card" style={{ height: '100%' }}>
      <div className="card-h">
        <div className="card-t" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{t('alerts')}{data.alertCount > 0 && <span className="badge berry plain num">{data.alertCount}</span>}</div>
        {isVisible('notifications') && <Link href="/notifications" className="link-teal" style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 4 }}>{t('seeAlerts')}<ArrowUpRight size={14} /></Link>}
      </div>
      <div className="thin" style={{ padding: '10px 14px 14px', maxHeight: 360, overflowY: 'auto' }}>
        {data.alerts.length === 0 ? (
          <div style={{ display: 'grid', placeItems: 'center', gap: 10, padding: '36px 0', color: 'var(--muted)' }}><CheckCircle2 color="var(--teal)" />{t('noAlerts')}</div>
        ) : data.alerts.map((a) => <AlertRow key={a.key} a={a} currency={data.currency} />)}
      </div>
    </div>
  );
}

function CollaboratorDashboard({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  return (
    <Stagger style={{ display: 'grid', gap: 16 }}>
      <div className="kpi6">
        <MiniKpi icon={FolderKanban} label={t('second.activeProjects')} value={String(data.second.activeProjects)} href="/projects" />
        <MiniKpi icon={ListChecks} label={t('second.overdueTasks')} value={String(data.second.overdueTasks)} href="/tasks" hot={data.second.overdueTasks > 0} />
        <MiniKpi icon={Bell} label={t('second.unread')} value={String(data.second.unread)} href="/notifications" hot={data.second.unread > 0} />
      </div>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}>
        {data.projects.map((p) => (
          <Item key={p.id}>
            <ModuleLink block href={`/projects/${p.id}`} className="card card-pad lift plain" staticClassName="card card-pad" style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><span className="badge plain">{p.code}</span><RiskBadge risk={p.risk} /></div>
              <div><div className="serif" style={{ fontSize: 19, lineHeight: 1.25 }}>{p.name}</div><div className="sub" style={{ marginTop: 4 }}>{p.clientName}</div></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--muted)' }}><span>{t('progress')}</span><span className="num">{p.progress}%</span></div>
              <Progress value={p.progress} />
            </ModuleLink>
          </Item>
        ))}
      </div>
      {data.alerts.length > 0 && <Item><AlertsPanel data={data} /></Item>}
    </Stagger>
  );
}
