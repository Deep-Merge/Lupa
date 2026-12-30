'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { effectiveProgress, type Currency, type Indicator } from '@lupa/core';
import { useModuleVisibility } from '@/lib/modules';
import { useFmt } from '@/lib/providers';
import styles from './operations.module.css';
import type { DeliverableRow, IndicatorKey, Indicators, ProjectDetail, TaskRow } from '@/lib/types';
import { Badge, Drawer, IndicatorButton, IndicatorTrack, Kv } from './ui';

export const IND_KEYS: IndicatorKey[] = ['operational', 'contractual', 'financial', 'budget'];
/** Where each indicator's rows live in the project page. */
const TAB: Record<IndicatorKey, string> = { operational: 'activities', contractual: 'deliverables', financial: 'finance', budget: 'finance' };

/** Indicator figure + bar; clicking opens the calculation. */
export function IndicatorCell({ k, ind, onOpen, size = 'sm', bar = true }: { k: IndicatorKey; ind: Indicator | null | undefined; onOpen(): void; size?: 'sm' | 'lg'; bar?: boolean }) {
  const t = useTranslations('projects');
  if (!ind) return <span style={{ color: 'var(--faint)' }}>—</span>;
  return (
    // Inside a card link or a clickable row, the indicator opens its calculation instead of navigating.
    <div style={{ display: 'grid', gap: 6, minWidth: 0 }} onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <IndicatorButton size={size} value={ind.value} over={ind.over} empty={t(`indEmpty.${k}`)} onOpen={onOpen} label={t(`ind.${k}`)} />
      {bar && <IndicatorTrack value={ind.value} over={ind.over} />}
    </div>
  );
}

/** The four indicators as cards (project summary). */
export function IndicatorCards({ ind, onOpen }: { ind: Indicators | undefined; onOpen(k: IndicatorKey): void }) {
  const t = useTranslations('projects');
  if (!ind) return null;
  return (
    <div className="grid-kpi">
      {IND_KEYS.filter((k) => ind[k]).map((k) => (
        <button key={k} type="button" className="card card-pad ind-card" onClick={() => onOpen(k)}>
          <span className="kpi-k" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>{t(`ind.${k}`)}<ArrowUpRight size={14} /></span>
          <span className="kpi-val" style={{ color: ind[k]!.over ? 'var(--berry)' : undefined }}>{ind[k]!.value === null ? <span style={{ fontSize: 15, color: 'var(--muted)' }}>{t(`indEmpty.${k}`)}</span> : `${ind[k]!.value}%`}</span>
          <IndicatorTrack value={ind[k]!.value} over={ind[k]!.over} />
          {ind[k]!.over && <span className="kpi-note" style={{ color: 'var(--berry)' }}>{t('over')}</span>}
        </button>
      ))}
    </div>
  );
}

/** The calculation: formula, the two numbers and the rows behind them. */
export function IndicatorDialog({ open, onClose, k, ind, projectId, projectName, currency, cutoff }: {
  open: boolean; onClose(): void; k: IndicatorKey | null; ind: Indicator | null | undefined; projectId: string; projectName?: string; currency: Currency; cutoff?: string;
}) {
  const t = useTranslations('projects');
  const tts = useTranslations('enums.taskStatus');
  const tds = useTranslations('enums.deliverableStatus');
  const { isVisible } = useModuleVisibility();
  const fmt = useFmt();
  const { data: tasks } = useSWR<TaskRow[]>(open && k === 'operational' ? `/tasks?projectId=${projectId}` : null);
  const { data: dels } = useSWR<DeliverableRow[]>(open && k === 'contractual' ? `/projects/${projectId}/deliverables` : null);
  const { data: p } = useSWR<ProjectDetail>(open && (k === 'financial' || k === 'budget') ? `/projects/${projectId}` : null);
  const money = k === 'financial' || k === 'budget';
  const val = (v: string) => (money ? fmt.money(v, currency) : k === 'operational' ? Number(v).toLocaleString() : v);
  const rows: { key: string; a: React.ReactNode; b?: React.ReactNode; c: React.ReactNode; dim?: boolean }[] =
    k === 'operational' ? (tasks ?? []).map((x) => ({
      key: x.id, a: x.title, b: <Badge value={x.status === 'DONE' ? 'teal' : x.status === 'BLOCKED' ? 'berry' : 'plain'} label={tts(x.status)} />, dim: x.status === 'CANCELLED',
      c: x.status === 'CANCELLED' ? '—' : <span className="num">{Number(x.weight)} × {effectiveProgress(x)}%</span>,
    }))
    : k === 'contractual' ? (dels ?? []).map((d) => ({ key: d.id, a: d.name, b: <Badge value={d.counts ? 'teal' : d.status === 'REJECTED' || d.status === 'OBSERVED' ? 'berry' : 'plain'} label={tds(d.status)} />, c: d.counts ? '✓' : '—', dim: !d.counts }))
    : (p?.payments ?? []).filter((x) => x.direction === (k === 'financial' ? 'IN' : 'OUT') && (x.status === 'CONFIRMED' || x.status === 'RECONCILED') && (!cutoff || x.date <= cutoff))
      .map((x) => ({ key: x.id, a: <span className="num">{x.reference}</span>, b: <span className="num" style={{ color: 'var(--muted)' }}>{fmt.date(x.date)}</span>, c: <span className="num">{fmt.money(x.amount, currency)}</span> }));
  return (
    <Drawer open={open && !!k} onClose={onClose} width={640} title={k ? t(`ind.${k}`) : ''} sub={projectName}
      footer={k && isVisible('projects') ? <Link className="btn btn-ghost" href={`/projects/${projectId}?tab=${TAB[k]}`} onClick={onClose}><ArrowUpRight size={15} />{t('indGo')}</Link> : undefined}>
      {k && ind && (
        <div style={{ display: 'grid', gap: 20 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
            <span className="serif num" style={{ fontSize: 40, lineHeight: 1.15, color: ind.over ? 'var(--berry)' : undefined }}>{ind.value === null ? '—' : `${ind.value}%`}</span>
            {ind.value === null && <span className="sub">{t(`indEmpty.${k}`)}</span>}
            {ind.over && <Badge value="berry" label={t('over')} />}
          </div>
          <IndicatorTrack value={ind.value} over={ind.over} />
          <p className="hint" style={{ margin: 0 }}>{t(`indFormula.${k}`)}</p>
          <div>
            <Kv k={t(`indNum.${k}`)} v={<b className="num">{val(ind.num)}</b>} />
            <Kv k={t(`indDen.${k}`)} v={<b className="num">{val(ind.den)}</b>} />
          </div>
          <div>
            <div className="card-t" style={{ marginBottom: 6 }}>{t('indRows')}</div>
            {rows.length === 0 ? <p className="sub">—</p> : rows.map((r) => (
              <div key={r.key} className={styles.indicatorRow} style={{ opacity: r.dim ? 0.55 : 1 }}>
                <span className={styles.indicatorTitle}>{r.a}</span>
                {r.b}
                <span style={{ minWidth: 90, textAlign: 'right' }}>{r.c}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Drawer>
  );
}
