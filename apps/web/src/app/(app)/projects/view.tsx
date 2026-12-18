'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Activity, Coins, FileSignature, FolderKanban, LayoutGrid, List, Plus, Scale, Search, X } from 'lucide-react';
import { canWrite, seesMoney } from '@lupa/core';
import { useFmt } from '@/lib/providers';
import type { ContractRow, IndicatorKey, ProjectRow, ProjectStatus, Risk } from '@/lib/types';
import { IND_KEYS, IndicatorCell, IndicatorDialog } from '@/components/indicators';
import { useMe } from '@/components/shell';
import { ProjectDrawer } from '@/components/project-form';
import { Badge, DataTable, Empty, ErrorState, IndicatorTrack, Item, KpiCard, LoadingCards, PageHeader, RiskBadge, Segmented, Stagger } from '@/components/ui';
import { CompanyTag } from '@/components/company';

const STATUS: ProjectStatus[] = ['ACTIVE', 'PLANNING', 'PAUSED', 'CLOSED'];

export default function Projects() {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.projectStatus');
  const fmt = useFmt();
  const router = useRouter();
  const me = useMe();
  const money = me ? seesMoney(me.user.role) : false;
  const { data, error, mutate } = useSWR<ProjectRow[]>('/projects');
  // Pages under (app) render only in the browser, after the session check, so localStorage is available.
  const [view, setView] = useState<'cards' | 'list'>(() => (localStorage.getItem('lupa-projects-view') === 'list' ? 'list' : 'cards'));
  const [status, setStatus] = useState<'ALL' | ProjectStatus>('ALL');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  // "Ver proyectos" from a contract filters by ?contract=; "Crear proyecto vinculado" arrives as ?newFor=.
  const sp = useSearchParams();
  const [contractId, setContractId] = useState<string | null>(sp.get('contract'));
  const newFor = sp.get('newFor');
  const { data: contracts } = useSWR<ContractRow[]>(contractId || newFor ? '/contracts' : null);
  const contract = contracts?.find((c) => c.id === contractId) ?? null;
  const presetK = contracts?.find((c) => c.id === newFor) ?? null;
  const [presetSeen, setPresetSeen] = useState<string | null>(null);
  if (presetK && presetSeen !== presetK.id) { setPresetSeen(presetK.id); setCreating(true); }
  const clearContract = () => { setContractId(null); history.replaceState(null, '', '/projects'); };

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter((p) => (!contractId || p.contractId === contractId) && (status === 'ALL' || p.status === status) && (!term || `${p.code} ${p.name} ${p.clientName}`.toLowerCase().includes(term)));
  }, [data, status, q, contractId]);

  const statusTone: Record<ProjectStatus, string> = { ACTIVE: 'teal', PLANNING: 'plain', PAUSED: 'amber', CLOSED: 'plain' };
  const [ind, setInd] = useState<{ p: ProjectRow; k: IndicatorKey } | null>(null);
  const keys = IND_KEYS.filter((k) => money || k === 'operational' || k === 'contractual');
  const cop = (data ?? []).filter((p) => p.currency === 'COP');
  const sumOf = (f: (p: ProjectRow) => string | undefined) => cop.reduce((a, p) => a + Number(f(p) ?? 0), 0);

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')}
        actions={me && canWrite(me.user.role, 'projects') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} />{t('new')}</button>} />

      {data && (
        <Stagger className="grid-kpi" style={{ marginBottom: 20 }}>
          <Item><KpiCard main label={t('kpiProjects')} icon={FolderKanban} value={<span className="num">{data.length}</span>} /></Item>
          <Item><KpiCard label={t('kpiInProgress')} icon={Activity} value={<span className="num">{data.filter((p) => p.status === 'ACTIVE').length}</span>} /></Item>
          {money && <Item><KpiCard label={t('kpiContracted')} icon={Scale} value={<span className="num">{fmt.compact(sumOf((p) => p.amount), 'COP')}</span>} /></Item>}
          {money && <Item><KpiCard label={t('kpiReceivable')} icon={Coins} value={<span className="num">{fmt.compact(sumOf((p) => p.receivable), 'COP')}</span>} /></Item>}
        </Stagger>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 20 }}>
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <Search size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--faint)' }} />
          <input className="input" style={{ paddingLeft: 38, height: 44 }} placeholder={tc('search')} aria-label={tc('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {contractId && (
          <button type="button" className="ver-chip on" onClick={clearContract} aria-label={tc('clear')}>
            <FileSignature size={13} /><span className="num">{contract ? `${contract.code} · ${contract.name}` : '…'}</span><X size={13} />
          </button>
        )}
        <Segmented<'ALL' | ProjectStatus> size="sm" label={t('filterStatus')} value={status} onChange={setStatus}
          options={[{ value: 'ALL', label: tc('all'), count: data?.length ?? 0 }, ...STATUS.map((s) => ({ value: s, label: ts(s), count: data?.filter((p) => p.status === s).length ?? 0 }))]} />
        <div style={{ marginLeft: 'auto' }}>
          <Segmented size="sm" value={view} onChange={(v) => { setView(v); localStorage.setItem('lupa-projects-view', v); }}
            options={[{ value: 'cards', label: <span title={t('cards')} style={{ display: 'flex' }}><LayoutGrid size={15} /></span> }, { value: 'list', label: <span title={t('list')} style={{ display: 'flex' }}><List size={15} /></span> }]} />
        </div>
      </div>

      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={6} h={150} /> : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22 }}>
            {view === 'cards' ? (
              rows.length === 0 ? <div className="card"><Empty text={q ? tc('noResults') : tc('empty')} /></div> : (
                <Stagger key={status + q} style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' }}>
                  {rows.map((p) => {
                    return (
                      <Item key={p.id}>
                        <Link href={`/projects/${p.id}`} className="card card-pad lift plain" style={{ display: 'grid', gap: 16, height: '100%' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                            <span className="badge plain num">{p.code}</span>
                            <span style={{ display: 'flex', gap: 6 }}><Badge value={statusTone[p.status]} label={ts(p.status)} /><RiskBadge risk={p.risk as Risk} /></span>
                          </div>
                          <div>
                            <div className="serif" style={{ fontSize: 19, lineHeight: 1.25 }}>{p.name}</div>
                            <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 4 }}>{p.clientName}{p.leadName ? ` · ${p.leadName}` : ''}</div>
                          </div>
                          {money && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                              <div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('value')}</div><div className="num" style={{ fontWeight: 650, fontSize: 17 }}>{fmt.compact(p.amount, p.currency)}</div></div>
                              <div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{t('pending')}</div><div className="num" style={{ fontWeight: 650, fontSize: 17, color: Number(p.overdue) > 0 ? 'var(--berry)' : undefined }}>{fmt.compact(p.receivable, p.currency)}</div></div>
                            </div>
                          )}
                          <div style={{ display: 'grid', gap: 9, marginTop: 'auto' }}>
                            {keys.map((k) => (
                              <div key={k} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 10px', alignItems: 'center', fontSize: 12.5 }}>
                                <span style={{ color: 'var(--muted)' }}>{t(`ind.${k}`)}</span>
                                <IndicatorCell k={k} ind={p.indicators?.[k]} bar={false} onOpen={() => setInd({ p, k })} />
                                <div style={{ gridColumn: '1 / -1' }}><IndicatorTrack value={p.indicators?.[k]?.value ?? null} over={p.indicators?.[k]?.over} /></div>
                              </div>
                            ))}
                          </div>
                        </Link>
                      </Item>
                    );
                  })}
                </Stagger>
              )
            ) : (
              <DataTable rows={rows} onRow={(p) => router.push(`/projects/${p.id}`)} initialSort={{ key: 'name', dir: 1 }}
                cols={[
                  { key: 'name', label: tc('project'), sort: (p) => p.name, render: (p) => <div><div style={{ fontWeight: 600 }}>{p.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={p.companyId} />{p.code} · {p.clientName}</div></div> },
                  { key: 'status', label: tc('status'), sort: (p) => p.status, render: (p) => <Badge value={statusTone[p.status]} label={ts(p.status)} /> },
                  ...keys.map((k) => ({
                    key: k, label: t(`ind.${k}`), width: 118, sort: (p: ProjectRow) => p.indicators?.[k]?.value ?? -1,
                    render: (p: ProjectRow) => <IndicatorCell k={k} ind={p.indicators?.[k]} onOpen={() => setInd({ p, k })} />,
                  })),
                  ...(money ? [
                    { key: 'amount', label: t('value'), align: 'r' as const, hideSm: true, sort: (p: ProjectRow) => Number(p.amount), render: (p: ProjectRow) => <span className="num">{fmt.compact(p.amount, p.currency)}</span> },
                    { key: 'rec', label: t('pending'), align: 'r' as const, hideSm: true, sort: (p: ProjectRow) => Number(p.receivable), render: (p: ProjectRow) => <span className="num" style={{ fontWeight: 600, color: Number(p.overdue) > 0 ? 'var(--berry)' : undefined }}>{fmt.compact(p.receivable, p.currency)}</span> },
                  ] : []),
                  { key: 'risk', label: t('risk'), sort: (p) => ['LOW', 'MEDIUM', 'HIGH'].indexOf(p.risk), render: (p) => <RiskBadge risk={p.risk} /> },
                ]} />
            )}
          </motion.div>
        </AnimatePresence>
      )}
      <IndicatorDialog open={!!ind} onClose={() => setInd(null)} k={ind?.k ?? null} ind={ind ? ind.p.indicators?.[ind.k] : null} projectId={ind?.p.id ?? ''} projectName={ind?.p.name} currency={ind?.p.currency ?? 'COP'} />
      <ProjectDrawer open={creating} onClose={() => { setCreating(false); if (newFor) history.replaceState(null, '', '/projects'); }}
        preset={presetK ? { clientId: presetK.clientId, contractId: presetK.id, currency: presetK.currency, name: presetK.name } : undefined}
        onDone={(id) => { mutate(); router.push(`/projects/${id}`); }} />
    </>
  );
}
