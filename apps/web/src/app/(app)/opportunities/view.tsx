'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import mobile from '../commercial.module.css';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { CalendarClock, FileText, Handshake, LayoutGrid, List, Pencil, Plus, Target, TrendingUp, Trophy } from 'lucide-react';
import { canWrite, funnel, OPP_STAGES, weighted, type Currency, type OppStage } from '@lupa/core';
import { api } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { useModuleVisibility } from '@/lib/modules';
import { todayBogota, useErrorText, useFmt, useToast } from '@/lib/providers';
import type { QuoteStatus } from '@lupa/core';
import type { ClientRow, OpportunityRow } from '@/lib/types';
import { useMe } from '@/components/shell';
import { MoneyInput } from '@/components/forms';
import { Badge, DataTable, Dialog, Drawer, ErrorState, Field, FormError, Grid, Item, KpiCard, Kv, LoadingCards, PageHeader, Segmented, Stagger } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';
import { CompanyTag } from '@/components/company';

type View = 'board' | 'list';
const STAGE_TONE: Record<OppStage, string> = { NEW: 'plain', QUALIFYING: 'blue', DIAGNOSIS: 'blue', PROPOSAL: 'amber', NEGOTIATION: 'amber', WON: 'teal', LOST: 'berry' };
/** Suggested probability when an opportunity is created in a stage. The user may change it. */
const STAGE_PROB: Record<OppStage, number> = { NEW: 10, QUALIFYING: 20, DIAGNOSIS: 35, PROPOSAL: 50, NEGOTIATION: 70, WON: 100, LOST: 0 };

export default function Opportunities() {
  const t = useTranslations('opportunities');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.oppStage');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const sp = useSearchParams();
  const router = useRouter();
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const can = !!me && canWrite(me.user, 'opportunities');
  const { data, error, mutate } = useSWR<OpportunityRow[]>('/opportunities');
  const [view, setView] = useState<View>('board');
  const [currency, setCurrency] = useState<Currency>('COP');
  const [form, setForm] = useState<OpportunityRow | { clientId: string } | 'new' | null>(null);
  const [losing, setLosing] = useState<OpportunityRow | null>(null);
  const openId = sp.get('open');
  const open = data?.find((o) => o.id === openId) ?? null;
  const setOpen = (id: string | null) => history.replaceState(null, '', id ? `/opportunities?open=${id}` : '/opportunities');

  // "Nueva oportunidad" from a client page arrives as ?new=<clientId>.
  const preset = sp.get('new');
  const [presetSeen, setPresetSeen] = useState<string | null>(null);
  if (preset && can && preset !== presetSeen) { setPresetSeen(preset); setForm({ clientId: preset }); }
  useEffect(() => { if (preset && can) history.replaceState(null, '', '/opportunities'); }, [preset, can]);

  const f = useMemo(() => funnel(data ?? [], currency), [data, currency]);
  const hasUsd = !!data?.some((o) => o.currency === 'USD');

  const move = async (o: OpportunityRow, stage: OppStage, lossReason?: string) => {
    if (o.stage === stage) return;
    if (stage === 'LOST' && !lossReason) { setLosing(o); return; }
    // Optimistic: the card moves at once; the server's answer then replaces the list.
    mutate((data ?? []).map((x) => (x.id === o.id ? { ...x, stage, probability: stage === 'WON' ? 100 : stage === 'LOST' ? 0 : x.probability } : x)), { revalidate: false });
    try {
      await api(`/opportunities/${o.id}`, { method: 'PATCH', body: { stage, ...(lossReason ? { lossReason } : {}) } });
      toast(t('moved', { stage: ts(stage) }));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      mutate();
    }
  };

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiOpen')} icon={Target} value={<span className="num">{fmt.compact(f.open, currency)}</span>} note={`${f.openCount} · ${t('title').toLowerCase()}`} /></Item>
            <Item><KpiCard label={t('kpiWeighted')} icon={TrendingUp} value={<span className="num">{fmt.compact(f.weighted, currency)}</span>} note={t('kpiWeightedNote')} /></Item>
            <Item><KpiCard label={t('kpiNegotiation')} icon={Handshake} value={<span className="num">{f.negotiation}</span>} /></Item>
            <Item><KpiCard label={t('kpiWon')} icon={Trophy} value={<span className="num">{f.won}</span>} note={<span className="num">{fmt.compact(f.wonValue, currency)}</span>} /></Item>
          </div>
          <Item>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <Segmented<View> size="sm" value={view} onChange={setView} options={[
                { value: 'board', label: <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><LayoutGrid size={13} />{t('board')}</span> },
                { value: 'list', label: <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><List size={13} />{t('list')}</span> },
              ]} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {view === 'board' && can && <span className="hint" style={{ margin: 0 }}>{t('moveHint')}</span>}
                {hasUsd && <Segmented<Currency> size="sm" label={tc('currency')} value={currency} onChange={setCurrency} options={[{ value: 'COP', label: 'COP' }, { value: 'USD', label: 'USD' }]} />}
              </div>
            </div>
            {data.length === 0 ? <div className="card card-pad"><p className="sub" style={{ margin: 0 }}>{t('none')}</p></div>
              : view === 'board' ? <Board rows={data} can={can} onOpen={(o) => setOpen(o.id)} onMove={move} />
              : (
                <DataTable rows={data} onRow={(o) => setOpen(o.id)} search={(o) => `${o.name} ${o.clientName} ${o.ownerName ?? ''}`} initialSort={{ key: 'close', dir: 1 }}
                  cols={[
                    { key: 'name', label: tc('name'), sort: (o) => o.name, render: (o) => <div><div style={{ fontWeight: 600 }}>{o.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={o.companyId} />{o.clientName}</div></div> },
                    { key: 'stage', label: t('stage'), sort: (o) => OPP_STAGES.indexOf(o.stage), render: (o) => <Badge value={STAGE_TONE[o.stage]} label={ts(o.stage)} /> },
                    { key: 'value', label: t('value'), align: 'r', sort: (o) => Number(o.value), render: (o) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(o.value, o.currency)}</span> },
                    { key: 'prob', label: t('probability'), align: 'r', sort: (o) => o.probability, render: (o) => <span className="num">{o.probability}%</span> },
                    { key: 'w', label: t('weighted'), align: 'r', hideSm: true, sort: (o) => Number(weighted(o)), render: (o) => <span className="num" style={{ color: 'var(--muted)' }}>{fmt.compact(weighted(o).toFixed(2), o.currency)}</span> },
                    { key: 'close', label: t('expectedClose'), sort: (o) => o.expectedClose ?? '9999', render: (o) => <span className="num">{fmt.date(o.expectedClose)}</span> },
                    { key: 'owner', label: t('owner'), hideSm: true, render: (o) => o.ownerName ?? '—' },
                  ]} />
              )}
          </Item>
        </Stagger>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} sub={open?.clientName}
        footer={open && can ? <>
          <button className="btn btn-ghost" onClick={() => setForm(open)}><Pencil size={15} />{tc('edit')}</button>
          {open.stage !== 'WON' && open.stage !== 'LOST' && me && isVisible('quotes') && canWrite(me.user, 'quotes') &&
            <button className="btn btn-primary" onClick={() => router.push(`/quotes?new=1&opportunity=${open.id}`)}><FileText size={15} />{t('prepareQuote')}</button>}
        </> : undefined}>
        {open && <OppDetail o={open} can={can} onMove={(s) => move(open, s)} />}
      </Drawer>
      <OppForm value={form} onClose={() => setForm(null)} onDone={(id) => { mutate(); setOpen(id); }} />
      <LossDialog o={losing} onClose={() => setLosing(null)} onDone={async (reason) => { const o = losing!; setLosing(null); await move(o, 'LOST', reason); }} />
    </>
  );
}

/* ───────── Board ───────── */

function Board({ rows, can, onOpen, onMove }: { rows: OpportunityRow[]; can: boolean; onOpen(o: OpportunityRow): void; onMove(o: OpportunityRow, s: OppStage): void }) {
  const t = useTranslations('opportunities');
  const ts = useTranslations('enums.oppStage');
  const fmt = useFmt();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<OppStage | null>(null);
  const today = todayBogota();
  return (
    <div className="kb thin" role="list">
      {OPP_STAGES.map((s) => {
        const mine = rows.filter((o) => o.stage === s);
        const cur = mine[0]?.currency ?? 'COP';
        const total = mine.filter((o) => o.currency === cur).reduce((a, o) => a + Number(o.value), 0);
        return (
          <section key={s} role="listitem" aria-label={ts(s)} className={`kb-col${over === s ? ' over' : ''}${s === 'WON' ? ' won' : s === 'LOST' ? ' lost' : ''}`}
            onDragOver={(e) => { if (!can || !drag) return; e.preventDefault(); setOver(s); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => {
              e.preventDefault(); setOver(null);
              const o = rows.find((x) => x.id === e.dataTransfer.getData('text/plain'));
              setDrag(null);
              if (o) onMove(o, s);
            }}>
            <div className="kb-head"><span className="kb-dot" /><span className="kb-name">{ts(s)}</span><span className="kb-count">{mine.length}</span></div>
            {mine.length > 0 && <div className="kb-sum">{fmt.compact(total, cur)}</div>}
            <AnimatePresence initial={false}>
              {mine.map((o) => (
                <motion.button key={o.id} layout layoutId={`opp-${o.id}`} type="button" draggable={can}
                  initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: 'spring', stiffness: 480, damping: 38 }}
                  className={`kb-card${drag === o.id ? ' dragging' : ''}`} onClick={() => onOpen(o)}
                  // motion's drag props shadow the native ones; native DnD is used for the columns.
                  {...({ onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', o.id); e.dataTransfer.effectAllowed = 'move'; setDrag(o.id); }, onDragEnd: () => { setDrag(null); setOver(null); } } as object)}>
                  <span className="kb-card-t">{o.name}</span>
                  <span className="kb-card-s"><CompanyTag id={o.companyId} />{o.clientName}</span>
                  <span className="kb-card-f"><b className="num" style={{ color: 'var(--ink)' }}>{fmt.compact(o.value, o.currency)}</b><span className="num">{o.probability}%</span></span>
                  <span className="kb-prob" aria-hidden><i style={{ transform: `scaleX(${o.probability / 100})` }} /></span>
                  {(o.expectedClose || o.nextContact) && (
                    <span className="kb-card-f">
                      <span className="num">{o.expectedClose ? fmt.date(o.expectedClose) : ''}</span>
                      {o.nextContact && o.stage !== 'WON' && o.stage !== 'LOST' && (
                        <span className="num" style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: o.nextContact < today ? 'var(--berry)' : undefined }} title={o.nextContact < today ? t('overdueContact') : t('nextContact')}>
                          <CalendarClock size={12} />{fmt.date(o.nextContact)}
                        </span>
                      )}
                    </span>
                  )}
                </motion.button>
              ))}
            </AnimatePresence>
            {mine.length === 0 && <div className="kb-empty">{t('empty')}</div>}
          </section>
        );
      })}
    </div>
  );
}

/* ───────── Detail ───────── */

function OppDetail({ o, can, onMove }: { o: OpportunityRow; can: boolean; onMove(s: OppStage): void }) {
  const t = useTranslations('opportunities');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.oppStage');
  const tq = useTranslations('enums.quoteStatus');
  const fmt = useFmt();
  const { isVisible } = useModuleVisibility();
  const showQuotes = isVisible('quotes');
  const { data } = useSWR<OpportunityRow & { quotes: { id: string; number: string; version: number; state: QuoteStatus; total: string; currency: Currency; validUntil: string }[] }>(showQuotes ? `/opportunities/${o.id}` : null);
  return (
    <div className={mobile.detail} style={{ display: 'grid', gap: 22 }}>
      <div>
        <div className={`serif num ${mobile.amount}`}>{fmt.money(o.value, o.currency)}</div>
        <p className="sub" style={{ marginTop: 6 }}>{t('weighted')}: <b className="num" style={{ color: 'var(--ink)' }}>{fmt.money(weighted(o).toFixed(2), o.currency)}</b> · {o.probability}%</p>
      </div>
      {can && (
        <Field label={t('stage')}>
          <Segmented<OppStage> size="sm" slide={false} value={o.stage} onChange={onMove} options={OPP_STAGES.map((s) => ({ value: s, label: ts(s) }))} />
        </Field>
      )}
      <div>
        {!can && <Kv k={t('stage')} v={<Badge value={STAGE_TONE[o.stage]} label={ts(o.stage)} />} />}
        <Kv k={tc('client')} v={isVisible('clients') ? <Link className="link-quiet" href={`/clients/${o.clientId}`}>{o.clientName}</Link> : o.clientName} />
        <Kv k={t('owner')} v={o.ownerName ?? '—'} />
        <Kv k={t('expectedClose')} v={fmt.date(o.expectedClose, 'long')} />
        <Kv k={t('nextContact')} v={fmt.date(o.nextContact, 'long')} />
        {o.lossReason && <Kv k={t('lossReason')} v={o.lossReason} />}
      </div>
      {o.notes && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{o.notes}</p>}
      {showQuotes && <div>
        <div className="card-t" style={{ marginBottom: 6 }}>{t('quotes')}</div>
        {data?.quotes.map((q) => (
          <Link key={q.id} href={`/quotes?open=${q.id}`} className={`plain ver-row ${mobile.linked}`}>
            <span className="num" style={{ flex: 1, fontWeight: 600 }}>{q.number} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>v{q.version}</span></span>
            <span className="num">{fmt.money(q.total, q.currency)}</span>
            <QuoteBadge s={q.state} label={tq(q.state)} />
          </Link>
        ))}
        {data && data.quotes.length === 0 && <p className="sub">{tc('empty')}</p>}
      </div>}
    </div>
  );
}

export const QUOTE_TONE: Record<QuoteStatus, string> = { DRAFT: 'plain', SENT: 'blue', ACCEPTED: 'teal', REJECTED: 'berry', EXPIRED: 'amber', CANCELLED: 'plain', REPLACED: 'plain' };
function QuoteBadge({ s, label }: { s: QuoteStatus; label: string }) { return <Badge value={QUOTE_TONE[s]} label={label} />; }

/* ───────── Form and loss dialog ───────── */

function OppForm({ value, onClose, onDone }: { value: OpportunityRow | { clientId: string } | 'new' | null; onClose(): void; onDone(id: string): void }) {
  const t = useTranslations('opportunities');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.oppStage');
  const tcur = useTranslations('enums.currency');
  const edit = value && value !== 'new' && 'id' in value ? value : null;
  const presetClient = value && value !== 'new' && !('id' in value) ? value.clientId : '';
  const { data: clients } = useSWR<ClientRow[]>(value ? '/clients' : null);
  const blank = () => ({
    clientId: edit?.clientId ?? presetClient, name: edit?.name ?? '', stage: (edit?.stage ?? 'NEW') as OppStage, currency: (edit?.currency ?? 'COP') as Currency,
    value: edit ? edit.value.replace(/\.00$/, '') : '', probability: String(edit?.probability ?? STAGE_PROB.NEW), expectedClose: edit?.expectedClose ?? '',
    nextContact: edit?.nextContact ?? '', notes: edit?.notes ?? '', lossReason: edit?.lossReason ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? t('edit') : t('new')} width={580}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="opp" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="opp" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          ...(edit ? {} : { clientId: v.clientId }), name: v.name, stage: v.stage, currency: v.currency, value: cleanMoney(v.value || '0', v.currency),
          probability: Number(v.probability), expectedClose: v.expectedClose || null, nextContact: v.nextContact || null, notes: v.notes || null,
          lossReason: v.stage === 'LOST' ? v.lossReason : null,
        };
        const r = await f.submit(() => api<{ id: string }>(edit ? `/opportunities/${edit.id}` : '/opportunities', { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (r) { onClose(); onDone(edit?.id ?? (r as { id: string }).id); }
      }}>
        <Field label={tc('client')} error={f.errors.clientId}>
          <Select required disabled={!!edit} value={v.clientId} onChange={(e) => f.set('clientId', e.target.value)}>
            <option value="" disabled>—</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={t('name')} error={f.errors.name}><input className="input" required autoFocus value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('stage')}>
            <Select value={v.stage} onChange={(e) => { const s = e.target.value as OppStage; f.set('stage', s); if (!edit) f.set('probability', String(STAGE_PROB[s])); }}>
              {OPP_STAGES.map((s) => <option key={s} value={s}>{ts(s)}</option>)}
            </Select>
          </Field>
          <Field label={`${t('probability')} (%)`} error={f.errors.probability}>
            <input className="input num" type="number" min={0} max={100} step={5} required disabled={v.stage === 'WON' || v.stage === 'LOST'}
              value={v.stage === 'WON' ? '100' : v.stage === 'LOST' ? '0' : v.probability} onChange={(e) => f.set('probability', e.target.value)} />
          </Field>
        </Grid>
        {v.stage === 'LOST' && <Field label={t('lossReason')} error={f.errors.lossReason}><textarea className="textarea" rows={2} required minLength={3} value={v.lossReason} onChange={(e) => f.set('lossReason', e.target.value)} /></Field>}
        <Grid>
          <Field label={tc('currency')}><Select value={v.currency} onChange={(e) => f.set('currency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((x) => <option key={x} value={x}>{tcur(x)}</option>)}</Select></Field>
          <Field label={t('value')} error={f.errors.value}><MoneyInput currency={v.currency} value={v.value} onChange={(x) => f.set('value', x)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('expectedClose')} optional><DateInput value={v.expectedClose} onChange={(e) => f.set('expectedClose', e.target.value)} /></Field>
          <Field label={t('nextContact')} optional><DateInput value={v.nextContact} onChange={(e) => f.set('nextContact', e.target.value)} /></Field>
        </Grid>
        <Field label={tc('notes')} optional><textarea className="textarea" rows={3} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

function LossDialog({ o, onClose, onDone }: { o: OpportunityRow | null; onClose(): void; onDone(reason: string): void }) {
  const t = useTranslations('opportunities');
  const tc = useTranslations('common');
  const [reason, setReason] = useState('');
  const [seen, setSeen] = useState(o);
  if (o !== seen) { setSeen(o); if (o) setReason(''); }
  return (
    <Dialog open={!!o} onClose={onClose} title={t('lossTitle')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button className="btn btn-danger" disabled={reason.trim().length < 3} onClick={() => onDone(reason.trim())}>{t('markLost')}</button></>}>
      <p className="sub" style={{ marginTop: 0 }}>{o?.name} · {o?.clientName}</p>
      <p style={{ color: 'var(--muted)', fontSize: 14 }}>{t('lossText')}</p>
      <Field label={t('lossReason')}><textarea className="textarea" rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Dialog>
  );
}
