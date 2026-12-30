'use client';

import { useMemo, useState } from 'react';
import { ModuleLink } from '@/components/module-link';
import { useModuleVisibility } from '@/lib/modules';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Activity, Coins, FileSignature, FolderKanban, LayoutGrid, List, Plus, Scale, Search, X } from 'lucide-react';
import { canCreateProjects, seesMoney } from '@lupa/core';
import { useFmt } from '@/lib/providers';
import type { ContractRow, IndicatorKey, ProjectRow, ProjectStatus, Risk } from '@/lib/types';
import { IND_KEYS, IndicatorCell, IndicatorDialog } from '@/components/indicators';
import { useMe } from '@/components/shell';
import { ProjectDrawer } from '@/components/project-form';
import { Badge, DataTable, Empty, ErrorState, IndicatorTrack, Item, KpiCard, LoadingCards, PageHeader, RiskBadge, Segmented, Stagger } from '@/components/ui';
import { CompanyTag } from '@/components/company';
import { Select } from '@/components/select';
import styles from '@/components/operations.module.css';

const STATUS: ProjectStatus[] = ['ACTIVE', 'PLANNING', 'PAUSED', 'CLOSED'];
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const initials = (name: string) => fold(name).split(/[^a-z0-9]+/)
  .filter((word) => word && !['de', 'la', 'las', 'del', 'el', 'los', 'y', 'the', 'of'].includes(word))
  .map((word) => word[0]).join('');

export default function Projects() {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.projectStatus');
  const fmt = useFmt();
  const router = useRouter();
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const showProjects = isVisible('projects');
  const money = me ? seesMoney(me.user.role) : false;
  const { data, error, mutate } = useSWR<ProjectRow[]>('/projects');
  // Pages under (app) render only in the browser, after the session check, so localStorage is available.
  const [view, setView] = useState<'cards' | 'list'>(() => (localStorage.getItem('lupa-projects-view') === 'list' ? 'list' : 'cards'));
  const [status, setStatus] = useState<'ALL' | ProjectStatus>('ALL');
  const [q, setQ] = useState('');
  const [beneficiaryId, setBeneficiaryId] = useState('');
  const [creating, setCreating] = useState(false);
  // "Ver proyectos" from a contract filters by ?contract=; "Crear proyecto vinculado" arrives as ?newFor=.
  const sp = useSearchParams();
  const [contractId, setContractId] = useState<string | null>(sp.get('contract'));
  const canCreate = !!me && showProjects && canCreateProjects(me.user);
  const newFor = canCreate ? sp.get('newFor') : null;
  const { data: contracts } = useSWR<ContractRow[]>(contractId || newFor ? '/contracts' : null);
  const contract = contracts?.find((c) => c.id === contractId) ?? null;
  const presetK = contracts?.find((c) => c.id === newFor) ?? null;
  const [presetSeen, setPresetSeen] = useState<string | null>(null);
  if (presetK && presetSeen !== presetK.id) { setPresetSeen(presetK.id); setCreating(true); }
  const clearContract = () => { setContractId(null); history.replaceState(null, '', '/projects'); };

  const entities = useMemo(() => {
    const options = new Map<string, string>();
    if (data?.some((p) => p.beneficiaryId)) {
      for (const p of data) {
        const name = p.beneficiaryName ?? p.clientName;
        if (name) options.set(p.beneficiaryId ?? p.clientId, name);
      }
    }
    return [...options].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);
  const activeEntity = entities.some(([id]) => id === beneficiaryId) ? beneficiaryId : '';
  const matches = useMemo(() => {
    const term = fold(q.trim());
    return (data ?? []).filter((p) => {
      if (contractId && p.contractId !== contractId) return false;
      if (activeEntity && (p.beneficiaryId ?? p.clientId) !== activeEntity) return false;
      if (!term || fold(`${p.code} ${p.name} ${p.clientName ?? ''} ${p.beneficiaryName ?? ''}`).includes(term)) return true;
      return term.length > 1 && [p.clientName, p.beneficiaryName].some((name) => name && initials(name) === term);
    });
  }, [data, q, contractId, activeEntity]);
  const rows = status === 'ALL' ? matches : matches.filter((p) => p.status === status);
  const beneficiaryNote = (p: ProjectRow) => p.beneficiaryName && p.beneficiaryId !== p.clientId
    ? <div style={{ fontSize: 12.5, color: 'var(--teal)', marginTop: 3, overflowWrap: 'anywhere' }}>{t('beneficiaryNote', { name: p.beneficiaryName })}</div>
    : null;

  const statusTone: Record<ProjectStatus, string> = { ACTIVE: 'teal', PLANNING: 'plain', PAUSED: 'amber', CLOSED: 'plain' };
  const [ind, setInd] = useState<{ p: ProjectRow; k: IndicatorKey } | null>(null);
  const keys = IND_KEYS.filter((k) => money || k === 'operational' || k === 'contractual');
  const cop = matches.filter((p) => p.currency === 'COP');
  const sumOf = (f: (p: ProjectRow) => string | undefined) => cop.reduce((a, p) => a + Number(f(p) ?? 0), 0);

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')}
        actions={canCreate && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} />{t('new')}</button>} />

      {data && (
        <Stagger className="grid-kpi" style={{ marginBottom: 20 }}>
          <Item><KpiCard main label={t('kpiProjects')} icon={FolderKanban} value={<span className="num">{matches.length}</span>} /></Item>
          <Item><KpiCard label={t('kpiInProgress')} icon={Activity} value={<span className="num">{matches.filter((p) => p.status === 'ACTIVE').length}</span>} /></Item>
          {money && <Item><KpiCard label={t('kpiContracted')} icon={Scale} value={<span className="num">{fmt.compact(sumOf((p) => p.amount), 'COP')}</span>} /></Item>}
          {money && <Item><KpiCard label={t('kpiReceivable')} icon={Coins} value={<span className="num">{fmt.compact(sumOf((p) => p.receivable), 'COP')}</span>} /></Item>}
        </Stagger>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 20 }}>
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <Search size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--faint)' }} />
          <input className="input" style={{ paddingLeft: 38, height: 44 }} placeholder={tc('search')} aria-label={tc('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {entities.length > 0 && (
          <Select aria-label={t('filterBeneficiary')} value={activeEntity} onChange={(e) => setBeneficiaryId(e.target.value)} style={{ width: 'min(100%, 280px)', height: 44 }}>
            <option value="">{t('allBeneficiaries')}</option>
            {entities.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
        )}
        {contractId && (
          <button type="button" className={`ver-chip on ${styles.contractFilter}`} onClick={clearContract} aria-label={tc('clear')}>
            <FileSignature size={13} /><span className="num">{contract ? `${contract.code} · ${contract.name}` : '…'}</span><X size={13} />
          </button>
        )}
        <Segmented<'ALL' | ProjectStatus> size="sm" label={t('filterStatus')} value={status} onChange={setStatus}
          options={[{ value: 'ALL', label: tc('all'), count: matches.length }, ...STATUS.map((s) => ({ value: s, label: ts(s), count: matches.filter((p) => p.status === s).length }))]} />
        <div style={{ marginLeft: 'auto' }}>
          <Segmented size="sm" value={view} onChange={(v) => { setView(v); localStorage.setItem('lupa-projects-view', v); }}
            options={[{ value: 'cards', label: <span title={t('cards')} style={{ display: 'flex' }}><LayoutGrid size={15} /></span> }, { value: 'list', label: <span title={t('list')} style={{ display: 'flex' }}><List size={15} /></span> }]} />
        </div>
      </div>

      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={6} h={150} /> : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22 }}>
            {view === 'cards' ? (
              rows.length === 0 ? <div className="card"><Empty text={q || activeEntity || contractId ? tc('noResults') : tc('empty')} /></div> : (
                <Stagger key={status + q + activeEntity} style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' }}>
                  {rows.map((p) => {
                    return (
                      <Item key={p.id}>
                        <ModuleLink block staticClassName="card card-pad" href={`/projects/${p.id}`} className="card card-pad lift plain" style={{ display: 'grid', gap: 16, height: '100%' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className={`badge plain num ${styles.projectCode}`}>{p.code}</span>
                            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><Badge value={statusTone[p.status]} label={ts(p.status)} /><RiskBadge risk={p.risk as Risk} /></span>
                          </div>
                          <div>
                            <div className="serif" style={{ fontSize: 19, lineHeight: 1.25 }}>{p.name}</div>
                            <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 4 }}>{p.clientName}{p.leadName ? ` · ${p.leadName}` : ''}</div>
                            {beneficiaryNote(p)}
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
                        </ModuleLink>
                      </Item>
                    );
                  })}
                </Stagger>
              )
            ) : (
              <DataTable rows={rows} onRow={showProjects ? (p) => router.push(`/projects/${p.id}`) : undefined} initialSort={{ key: 'name', dir: 1 }}
                cols={[
                  { key: 'name', label: tc('project'), sort: (p) => p.name, render: (p) => <div><div style={{ fontWeight: 600 }}>{p.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={p.companyId} />{p.code} · {p.clientName}</div>{beneficiaryNote(p)}</div> },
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
        preset={presetK ?? undefined}
        onDone={(id) => { mutate(); if (showProjects) router.push(`/projects/${id}`); }} />
    </>
  );
}
