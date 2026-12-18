'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { AlertTriangle, ArrowUpRight, Banknote, CalendarClock, CheckCircle2, FileSignature, FileWarning, ReceiptText, Wallet } from 'lucide-react';
import { seesMoney, type Currency } from '@lupa/core';
import { qs } from '@/lib/api';
import { useFmt, usePrefs } from '@/lib/providers';
import type { Alert, ClientRow, DashboardData } from '@/lib/types';
import { useMe } from '@/components/shell';
import { FlowChart, SplitBar } from '@/components/charts';
import { Counter, Dot, Empty, ErrorState, Item, LoadingCards, Progress, RiskBadge, Stagger, StateBadge } from '@/components/ui';
import { Select } from '@/components/select';

export default function Dashboard() {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const p = usePrefs();
  const fmt = useFmt();
  const me = useMe();
  const money = me ? seesMoney(me.user.role) : false;
  const { data, error, mutate } = useSWR<DashboardData>(`/dashboard${qs({ currency: p.currency, cutoff: p.cutoff, clientId: p.clientId })}`);
  const { data: clients } = useSWR<ClientRow[]>(money ? '/clients' : null);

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
          <Select style={{ width: 250 }} aria-label={tc('client')} value={p.clientId} onChange={(e) => p.setClientId(e.target.value)}>
            <option value="">{tc('allClients')}</option>
            {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}
      </header>

      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : money && data.metrics ? (
        <MoneyDashboard data={data} />
      ) : (
        <CollaboratorDashboard data={data} />
      )}
    </>
  );
}

/** Balance split: overdue in red, current in green, still to bill in blue (design system V5). */
const HERO = { overdue: 'var(--hero-over)', current: 'var(--hero-current)', toBill: 'var(--hero-bill)' };

function MoneyDashboard({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const router = useRouter();
  const m = data.metrics!;
  const c: Currency = data.currency;
  const n = (s: string) => Number(s);
  const pctReceived = n(m.contracted) > 0 ? Math.round((n(m.applied) / n(m.contracted)) * 100) : 0;
  const money = (v: number) => fmt.money(v, c);
  const compact = (v: number) => fmt.compact(v, c);

  return (
    <Stagger style={{ display: 'grid', gap: 20 }}>
      {/* Hero: balance to collect, then the four key figures */}
      <div className="grid-2">
        <Item>
          <div className="card hero-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span className="hero-k">{t('receivable')}</span>
              <span className="hero-badge">{c}</span>
            </div>
            <div className="hero-fig num">
              <Counter value={n(m.receivable) + n(m.toBill)} format={compact} />
            </div>
            <div style={{ flex: 1 }} />
            <SplitBar height={12} parts={[
              { value: n(m.overdue), color: HERO.overdue, label: t('overdue') },
              { value: n(m.current), color: HERO.current, label: t('current') },
              { value: n(m.toBill), color: HERO.toBill, label: t('toBill') },
            ]} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginTop: 18 }}>
              {[[t('overdue'), m.overdue, HERO.overdue], [t('current'), m.current, HERO.current], [t('toBill'), m.toBill, HERO.toBill]].map(([k, v, col]) => (
                <div key={k}>
                  <div className="hero-legend" style={{ display: 'flex', alignItems: 'center', gap: 7 }}><Dot c={col} />{k}</div>
                  <div className="num hero-val">{compact(n(v))}</div>
                </div>
              ))}
            </div>
          </div>
        </Item>
        <div className="kpi-grid">
          <Kpi icon={FileSignature} label={t('contracted')} value={n(m.contracted)} fmt={compact} foot={`${t('billed')}: ${compact(n(m.billed))}`} />
          <Kpi icon={Banknote} label={t('received')} value={n(m.received)} fmt={compact} foot={t('ofContracted', { pct: pctReceived })} progress={pctReceived} />
          <Kpi icon={Wallet} label={t('cash')} value={n(m.cash)} fmt={compact} foot={t('cashHint')} />
          <Kpi icon={ReceiptText} label={t('costs')} value={n(m.cost)} fmt={compact} foot={`${t('withholding')}: ${compact(n(m.withholding))}`} />
        </div>
      </div>

      {/* Flow chart and alerts */}
      <div className="grid-2">
        <Item>
          <div className="card" style={{ height: '100%' }}>
            <div className="card-h">
              <div><div className="card-t">{t('flow')}</div><div className="card-s">{t('flowHint')}</div></div>
              <div style={{ display: 'flex', gap: 14, fontSize: 13, color: 'var(--muted)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Dot c="var(--green)" />{t('in')}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Dot c="var(--berry)" />{t('out')}</span>
              </div>
            </div>
            <div style={{ padding: '18px 22px 16px' }}>
              <FlowChart data={data.flow} labelIn={t('in')} labelOut={t('out')} fmt={money} month={fmt.month} />
            </div>
          </div>
        </Item>
        <Item><Alerts alerts={data.alerts} currency={c} /></Item>
      </div>

      {data.byCompany?.length > 1 && <Item><ByCompany data={data} /></Item>}

      {/* Projects and upcoming collections */}
      <div className="grid-2">
        <Item>
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="card-h" style={{ paddingBottom: 14 }}>
              <div className="card-t">{t('projects')}</div>
              <Link href="/projects" className="link-teal" style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 4 }}>{tc('viewAll')}<ArrowUpRight size={14} /></Link>
            </div>
            <div className="tbl-wrap thin">
              <table className="tbl stack">
                <thead><tr><th>{tc('project')}</th><th style={{ width: 150 }}>{t('progress')}</th><th className="r">{t('collected')}</th><th className="r">{t('balance')}</th><th>{t('risk')}</th></tr></thead>
                <tbody>
                  {data.projects.slice(0, 6).map((pr) => (
                    <tr key={pr.id} className="link" onClick={() => router.push(`/projects/${pr.id}`)}>
                      <td data-l=""><div style={{ fontWeight: 600 }}>{pr.name}</div><div style={{ fontSize: 13, color: 'var(--muted)' }}>{pr.clientName}</div></td>
                      <td data-l={t('progress')}><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><div style={{ flex: 1, minWidth: 60 }}><Progress value={pr.progress} /></div><span className="num" style={{ fontSize: 13, color: 'var(--muted)', width: 34 }}>{pr.progress}%</span></div></td>
                      <td data-l={t('collected')} className="r num">{pr.collected}%</td>
                      <td data-l={t('balance')} className="r num" style={{ fontWeight: 600, color: Number(pr.overdue) > 0 ? 'var(--berry)' : undefined }}>{fmt.compact(pr.receivable, c)}</td>
                      <td data-l={t('risk')}><RiskBadge risk={pr.risk} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.projects.length === 0 && <Empty text={tc('empty')} />}
          </div>
        </Item>
        <Item>
          <div className="card" style={{ height: '100%' }}>
            <div className="card-h"><div className="card-t">{t('upcoming')}</div><CalendarClock size={18} color="var(--muted)" /></div>
            <div style={{ padding: '10px 22px 18px' }}>
              {data.upcoming.length === 0 ? <Empty text={t('noUpcoming')} /> : data.upcoming.slice(0, 6).map((u) => (
                <Link key={u.id} href={`/projects/${u.projectId}?tab=billing`} className="plain" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                  <div style={{ width: 46, flex: 'none', textAlign: 'center', borderRadius: 12, padding: '6px 0', background: u.state === 'OVERDUE' ? 'var(--berry-soft)' : 'var(--bg-2)', color: u.state === 'OVERDUE' ? 'var(--berry)' : 'var(--ink)' }}>
                    <div className="num" style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.1 }}>{u.dueDate.slice(8, 10)}</div>
                    <div style={{ fontSize: 11, textTransform: 'uppercase', opacity: 0.75 }}>{fmt.month(u.dueDate.slice(0, 7))}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.projectName}</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>{u.name}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num" style={{ fontWeight: 600, fontSize: 14 }}>{fmt.compact(u.balance, c)}</div>
                    <StateBadge state={u.state} />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </Item>
      </div>
    </Stagger>
  );
}

/** "All companies": one consolidated row per company. A row opens that company's view. */
function ByCompany({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  const tco = useTranslations('companies');
  const fmt = useFmt();
  const p = usePrefs();
  const c = data.currency;
  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      <div className="card-h" style={{ paddingBottom: 14 }}>
        <div><div className="card-t">{tco('byCompany')}</div><div className="card-s">{tco('byCompanySub', { currency: c })}</div></div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="tbl">
          <thead><tr><th>{tco('company')}</th><th className="r">{tco('kpiProjects')}</th><th className="r">{t('contracted')}</th><th className="r">{t('received')}</th><th className="r">{t('receivable')}</th><th className="r">{t('overdue')}</th></tr></thead>
          <tbody>
            {data.byCompany.map((r) => (
              <tr key={r.id} className="row-link" tabIndex={0} onClick={() => p.setCompanyId(r.id)} onKeyDown={(e) => e.key === 'Enter' && p.setCompanyId(r.id)}>
                <td data-l={tco('company')}><div className="co-row"><span className="co-mark" style={{ width: 30, height: 30, fontSize: 11 }}>{r.shortName.slice(0, 2).toUpperCase()}</span><div><div style={{ fontWeight: 600 }}>{r.shortName}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.name}</div></div></div></td>
                <td data-l={tco('kpiProjects')} className="r num">{r.projects}</td>
                <td data-l={t('contracted')} className="r num">{fmt.compact(r.contracted, c)}</td>
                <td data-l={t('received')} className="r num" style={{ color: 'var(--green)' }}>{fmt.compact(r.received, c)}</td>
                <td data-l={t('receivable')} className="r num" style={{ fontWeight: 600 }}>{fmt.compact(r.receivable, c)}</td>
                <td data-l={t('overdue')} className="r num" style={{ color: Number(r.overdue) > 0 ? 'var(--berry)' : 'var(--muted)' }}>{fmt.compact(r.overdue, c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, fmt, foot, progress }: { icon: typeof Wallet; label: string; value: number; fmt(n: number): string; foot?: string; progress?: number }) {
  return (
    <Item>
      <div className="card card-pad lift kpi" style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}><span className="kpi-k">{label}</span><span className="kpi-ico"><Icon size={15} /></span></span>
        <span className="kpi-val"><Counter value={value} format={fmt} /></span>
        {progress !== undefined && <Progress value={progress} />}
        {foot && <span style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 'auto' }}>{foot}</span>}
      </div>
    </Item>
  );
}

const ALERT_ICON = { overdue: AlertTriangle, dueSoon: CalendarClock, toBill: ReceiptText, missingDoc: FileWarning, billObserved: AlertTriangle };

function Alerts({ alerts, currency }: { alerts: Alert[]; currency: Currency }) {
  const t = useTranslations('dashboard');
  const ta = useTranslations('alerts');
  const tc = useTranslations('common');
  const fmt = useFmt();
  return (
    <div className="card" style={{ height: '100%' }}>
      <div className="card-h"><div className="card-t">{t('alerts')}</div>{alerts.length > 0 && <span className="badge berry plain">{alerts.length}</span>}</div>
      <div className="thin" style={{ padding: '10px 14px 14px', maxHeight: 318, overflowY: 'auto' }}>
        {alerts.length === 0 ? (
          <div style={{ display: 'grid', placeItems: 'center', gap: 10, padding: '36px 0', color: 'var(--muted)' }}><CheckCircle2 color="var(--teal)" />{t('noAlerts')}</div>
        ) : alerts.map((a) => {
          const Icon = ALERT_ICON[a.kind];
          const hot = a.severity === 'high';
          const tab = a.kind === 'missingDoc' ? 'documents' : 'billing';
          return (
            <Link key={a.kind + a.refId} href={`/projects/${a.projectId}?tab=${tab}`} className="plain alert-row">
              <span className={`alert-ico ${a.severity}`}><Icon size={16} strokeWidth={1.8} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600 }}>
                  {a.kind === 'overdue' ? ta('overdue', { days: tc('days', { n: a.days ?? 0 }) }) : a.kind === 'dueSoon' ? ta('dueSoon', { days: tc('days', { n: a.days ?? 0 }) }) : ta(a.kind)}
                </span>
                <span style={{ display: 'block', fontSize: 13, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.projectName} · {a.label}</span>
              </span>
              {a.amount && <span className="num" style={{ fontSize: 13.5, fontWeight: 600, color: hot ? 'var(--berry)' : 'var(--ink)' }}>{fmt.compact(a.amount, a.currency ?? currency)}</span>}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function CollaboratorDashboard({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  return (
    <Stagger style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))' }}>
      {data.projects.map((p) => (
        <Item key={p.id}>
          <Link href={`/projects/${p.id}`} className="card card-pad lift plain" style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><span className="badge plain">{p.code}</span><RiskBadge risk={p.risk} /></div>
            <div><div className="serif" style={{ fontSize: 19, lineHeight: 1.25 }}>{p.name}</div><div className="sub" style={{ marginTop: 4 }}>{p.clientName}</div></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--muted)' }}><span>{t('progress')}</span><span className="num">{p.progress}%</span></div>
            <Progress value={p.progress} />
          </Link>
        </Item>
      ))}
      {data.alerts.length > 0 && <Item><Alerts alerts={data.alerts} currency={data.currency} /></Item>}
    </Stagger>
  );
}
