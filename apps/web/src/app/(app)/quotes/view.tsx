'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import mobile from '../commercial.module.css';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Ban, Check, CopyPlus, FileSignature, FileText, Hourglass, Pencil, Percent, Plus, Send, Trash2, X } from 'lucide-react';
import { canWrite, checkQuoteAction, lineTotals, OPEN_STAGES, QUOTE_STATUSES, quoteTotals, type Currency, type QuoteAction, type QuoteStatus } from '@lupa/core';
import { api, withCompany } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { useModuleVisibility } from '@/lib/modules';
import { todayBogota, useErrorText, useFmt, useToast } from '@/lib/providers';
import type { ClientRow, OpportunityRow, QuoteDetail, QuoteLineRow, QuoteRow } from '@/lib/types';
import { useMe } from '@/components/shell';
import { Badge, DataTable, Dialog, Drawer, ErrorState, Field, FormError, Grid, Item, KpiCard, Kv, LoadingCards, PageHeader, Segmented, Stagger } from '@/components/ui';
import { Select } from '@/components/select';
import { DateInput } from '@/components/date-input';
import { CompanyTag } from '@/components/company';

const TONE: Record<QuoteStatus, string> = { DRAFT: 'plain', SENT: 'blue', ACCEPTED: 'teal', REJECTED: 'berry', EXPIRED: 'amber', CANCELLED: 'plain', REPLACED: 'plain' };
const addDays = (d: string, n: number) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const plain = (v: string) => v.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');

export default function Quotes() {
  const t = useTranslations('quotes');
  const tc = useTranslations('common');
  const tq = useTranslations('enums.quoteStatus');
  const fmt = useFmt();
  const sp = useSearchParams();
  const me = useMe();
  const can = !!me && canWrite(me.user, 'quotes');
  const { data, error, mutate } = useSWR<QuoteRow[]>('/quotes');
  const [form, setForm] = useState<QuoteDetail | { opportunityId?: string } | null>(null);
  const [status, setStatus] = useState<'ALL' | QuoteStatus>('ALL');
  const openId = sp.get('open');
  const setOpen = (id: string | null) => history.replaceState(null, '', id ? `/quotes?open=${id}` : '/quotes');

  // "Preparar cotización" from an opportunity arrives as ?new=1&opportunity=<id>.
  const preset = sp.get('new');
  const presetOpp = sp.get('opportunity');
  const [presetSeen, setPresetSeen] = useState<string | null>(null);
  if (preset && can && preset + (presetOpp ?? '') !== presetSeen) { setPresetSeen(preset + (presetOpp ?? '')); setForm({ opportunityId: presetOpp ?? undefined }); }
  useEffect(() => { if (preset && can) history.replaceState(null, '', '/quotes'); }, [preset, can]);

  const today = todayBogota();
  const rows = useMemo(() => (data ?? []).filter((q) => status === 'ALL' || q.state === status), [data, status]);
  const k = useMemo(() => {
    const d = data ?? [];
    const open = d.filter((q) => q.state === 'SENT');
    const acc = d.filter((q) => q.state === 'ACCEPTED');
    const rej = d.filter((q) => q.state === 'REJECTED');
    const decided = acc.length + rej.length;
    return {
      open: open.length, openValue: open.filter((q) => q.currency === 'COP').reduce((a, q) => a + Number(q.total), 0),
      accepted: acc.length, acceptedValue: acc.filter((q) => q.currency === 'COP').reduce((a, q) => a + Number(q.total), 0),
      rate: decided ? Math.round((acc.length / decided) * 100) : null,
      expiring: open.filter((q) => q.validUntil <= addDays(today, 7)).length,
    };
  }, [data, today]);

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm({})}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiOpen')} icon={Send} value={<span className="num">{k.open}</span>} note={<span className="num">{fmt.compact(k.openValue, 'COP')}</span>} /></Item>
            <Item><KpiCard label={t('kpiAccepted')} icon={Check} value={<span className="num">{k.accepted}</span>} note={<span className="num">{fmt.compact(k.acceptedValue, 'COP')}</span>} /></Item>
            <Item><KpiCard label={t('kpiRate')} icon={Percent} value={<span className="num">{k.rate === null ? '—' : `${k.rate}%`}</span>} /></Item>
            <Item><KpiCard label={t('kpiExpiring')} icon={Hourglass} value={<span className="num" style={{ color: k.expiring ? 'var(--amber)' : undefined }}>{k.expiring}</span>} /></Item>
          </div>
          <Item>
            <DataTable rows={rows} onRow={(q) => setOpen(q.id)} search={(q) => `${q.number} ${q.concept} ${q.clientName} ${q.opportunityName ?? ''}`} initialSort={{ key: 'date', dir: -1 }}
              toolbar={<Segmented<'ALL' | QuoteStatus> size="sm" label={tc('status')} value={status} onChange={setStatus}
                options={[{ value: 'ALL', label: tc('all'), count: data.length }, ...QUOTE_STATUSES.filter((s) => data.some((q) => q.state === s)).map((s) => ({ value: s, label: tq(s), count: data.filter((q) => q.state === s).length }))]} />}
              cols={[
                { key: 'num', label: t('number'), sort: (q) => `${q.number}-${String(q.version).padStart(3, '0')}`, render: (q) => <span className="num" style={{ fontWeight: 600 }}>{q.number}<span style={{ color: 'var(--muted)', fontWeight: 400 }}> v{q.version}</span></span> },
                { key: 'concept', label: t('concept'), sort: (q) => q.concept, render: (q) => <div><div style={{ fontWeight: 600 }}>{q.concept}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}><CompanyTag id={q.companyId} />{q.clientName}</div></div> },
                { key: 'date', label: t('issueDate'), hideSm: true, sort: (q) => q.issueDate, render: (q) => <span className="num">{fmt.date(q.issueDate)}</span> },
                { key: 'valid', label: t('validUntil'), sort: (q) => q.validUntil, render: (q) => <span className="num" style={{ color: q.state === 'SENT' && q.validUntil <= addDays(today, 7) ? 'var(--amber)' : undefined }}>{fmt.date(q.validUntil)}</span> },
                { key: 'total', label: t('total'), align: 'r', sort: (q) => Number(q.total), render: (q) => <span className="num" style={{ fontWeight: 600 }}>{fmt.money(q.total, q.currency)}</span> },
                { key: 'status', label: tc('status'), sort: (q) => q.state, render: (q) => <Badge value={TONE[q.state]} label={tq(q.state)} /> },
              ]} />
          </Item>
        </Stagger>
      )}
      <QuoteView id={openId} can={can} onClose={() => setOpen(null)} onSwitch={setOpen} onEdit={(q) => setForm(q)} onChanged={() => mutate()} />
      <QuoteForm value={form} onClose={() => setForm(null)} onDone={(id) => { mutate(); setOpen(id); }} />
    </>
  );
}

/* ───────── Detail and actions ───────── */

type Ask = 'accept' | 'reject' | 'cancel' | 'newVersion' | 'toContract' | 'amend' | null;

function QuoteView({ id, can, onClose, onSwitch, onEdit, onChanged }: { id: string | null; can: boolean; onClose(): void; onSwitch(id: string): void; onEdit(q: QuoteDetail): void; onChanged(): void }) {
  const router = useRouter();
  const t = useTranslations('quotes');
  const tc = useTranslations('common');
  const tq = useTranslations('enums.quoteStatus');
  const tos = useTranslations('enums.oppStage');
  const tch = useTranslations('changes');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const me = useMe();
  const { data: q, mutate } = useSWR<QuoteDetail>(id ? `/quotes/${id}` : null);
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const today = todayBogota();
  const allowed = (a: QuoteAction) => !!q && can && checkQuoteAction({ ...q, lineCount: q.lines.length }, a, today, { evidence: 'ok-ok', reason: 'ok-ok' }) === null;
  const { isVisible, canNavigate } = useModuleVisibility();
  const canContract = !!me && isVisible('contracts') && canWrite(me.user, 'contracts');
  const related = (href: string, label: string) => canNavigate(href) ? <Link className="link-quiet" href={href}>{label}</Link> : label;

  const run = async (path: string, body?: Record<string, unknown>, done?: (r: { id: string }) => void) => {
    setBusy(true);
    try {
      const r = await api<{ id: string }>(`/quotes/${q!.id}/${path}`, { method: 'POST', body: body ?? {} });
      toast(tc('saved'));
      setAsk(null);
      onChanged();
      await mutate();
      done?.(r);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Drawer open={!!id} onClose={onClose} width={820}
        title={q ? <span className="num">{q.number} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>v{q.version}</span></span> : ''}
        sub={q ? `${q.concept} · ${q.client.name}` : undefined}
        footer={q ? <>
          <a className="btn btn-ghost btn-sm" href={withCompany(`/api/quotes/${q.id}/pdf?lang=es`)} target="_blank" rel="noreferrer" style={{ marginRight: 'auto' }}><FileText size={14} />{t('pdfEs')}</a>
          <a className="btn btn-ghost btn-sm" href={withCompany(`/api/quotes/${q.id}/pdf?lang=en`)} target="_blank" rel="noreferrer"><FileText size={14} />{t('pdfEn')}</a>
          {allowed('cancel') && <button className="btn btn-quiet" disabled={busy} onClick={() => setAsk('cancel')}><Ban size={15} />{t('cancel')}</button>}
          {can && q.status === 'DRAFT' && <button className="btn btn-ghost" onClick={() => onEdit(q)}><Pencil size={15} />{tc('edit')}</button>}
          {allowed('send') && <button className="btn btn-primary" disabled={busy} onClick={() => run('send')}><Send size={15} />{t('send')}</button>}
          {allowed('newVersion') && <button className="btn btn-ghost" disabled={busy} onClick={() => setAsk('newVersion')}><CopyPlus size={15} />{t('newVersion')}</button>}
          {allowed('reject') && <button className="btn btn-danger" disabled={busy} onClick={() => setAsk('reject')}><X size={15} />{t('reject')}</button>}
          {allowed('accept') && <button className="btn btn-primary" disabled={busy} onClick={() => setAsk('accept')}><Check size={15} />{t('accept')}</button>}
          {allowed('toContract') && canContract && !q.changeId && <button className="btn btn-primary" disabled={busy} onClick={() => setAsk('toContract')}><FileSignature size={15} />{t('toContract')}</button>}
          {can && canContract && me && canWrite(me.user, 'projects') && q.changeId && q.status === 'ACCEPTED' && !q.amendmentId && <button className="btn btn-primary" disabled={busy} onClick={() => setAsk('amend')}><FileSignature size={15} />{tch('toAmendment')}</button>}
        </> : undefined}>
        {!q ? <LoadingCards n={2} h={90} /> : (
          <div className={mobile.detail} style={{ display: 'grid', gap: 22 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <div className={`serif num ${mobile.amount}`}>{fmt.money(q.total, q.currency)}</div>
                <p className="sub" style={{ marginTop: 6 }}>{t('validUntil')} <b className="num" style={{ color: q.state === 'EXPIRED' ? 'var(--amber)' : 'var(--ink)' }}>{fmt.date(q.validUntil, 'long')}</b></p>
              </div>
              <Badge value={TONE[q.state]} label={tq(q.state)} />
            </div>

            {q.versions.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="sub" style={{ marginRight: 4 }}>{t('versions')}</span>
                {q.versions.map((v) => (
                  <button key={v.id} type="button" className={`ver-chip${v.id === q.id ? ' on' : ''}`} onClick={() => onSwitch(v.id)}>
                    <span className="num">v{v.version}</span><span style={{ opacity: 0.75 }}>{tq(v.state)}</span>
                  </button>
                ))}
              </div>
            )}

            <div style={{ overflowX: 'auto' }}>
              <table className={`ql ${mobile.lineList}`}>
                <thead><tr><th>{t('description')}</th><th className="r">{t('quantity')}</th><th className="r">{t('unitPrice')}</th><th className="r">{t('discount')}</th><th className="r">{t('tax')}</th><th className="r">{t('lineTotal')}</th></tr></thead>
                <tbody>
                  {q.lines.map((l, i) => (
                    <tr key={l.id ?? i} style={{ borderTop: '1px solid var(--line)' }}>
                      <td data-l={t('description')} style={{ padding: '10px 6px', whiteSpace: 'pre-wrap' }}>{l.description}</td>
                      <td data-l={t('quantity')} className="r num" style={{ padding: '10px 6px' }}>{plain(l.quantity)}</td>
                      <td data-l={t('unitPrice')} className="r num" style={{ padding: '10px 6px' }}>{fmt.money(l.unitPrice, q.currency)}</td>
                      <td data-l={t('discount')} className="r num" style={{ padding: '10px 6px' }}>{plain(l.discountPct)}%</td>
                      <td data-l={t('tax')} className="r num" style={{ padding: '10px 6px' }}>{plain(l.taxPct)}%</td>
                      <td data-l={t('lineTotal')} className="r num" style={{ padding: '10px 6px', fontWeight: 600 }}>{fmt.money(lineTotals(l).total.toFixed(2), q.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Totals currency={q.currency} t={{ subtotal: q.subtotal, discount: q.discount, tax: q.tax, total: q.total }} />

            <div className="grid-2e">
              <div>
                <Kv k={tc('client')} v={related(`/clients/${q.client.id}`, q.client.name)} />
                <Kv k={t('opportunity')} v={q.opportunity ? related(`/opportunities?open=${q.opportunity.id}`, `${q.opportunity.name} · ${tos(q.opportunity.stage)}`) : '—'} />
                <Kv k={t('issueDate')} v={fmt.date(q.issueDate, 'long')} />
                {q.sentAt && <Kv k={tq('SENT')} v={fmt.date(q.sentAt, 'long')} />}
              </div>
              <div>
                {q.decidedAt && <Kv k={t('decided')} v={fmt.date(q.decidedAt, 'long')} />}
                {q.evidence && <Kv k={t('evidence')} v={q.evidence} />}
                {q.reason && <Kv k={t('reason')} v={q.reason} />}
                {q.contract && <Kv k={tc('contract')} v={related(`/contracts?open=${q.contract.id}`, t('linkedContract', { code: q.contract.code }))} />}
              </div>
            </div>
            {q.paymentTerms && <div><div className="card-t" style={{ marginBottom: 4 }}>{t('paymentTerms')}</div><p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{q.paymentTerms}</p></div>}
            {q.notes && <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{q.notes}</p>}
            {q.status === 'DRAFT' && <p className="hint" style={{ margin: 0 }}>{t('editLocked')}</p>}
          </div>
        )}
      </Drawer>

      <TextAsk open={ask === 'accept'} title={t('acceptTitle')} text={t('acceptText')} label={t('evidence')} cta={t('accept')} busy={busy} onClose={() => setAsk(null)} onOk={(v) => run('accept', { evidence: v })} />
      <TextAsk open={ask === 'reject'} title={t('rejectTitle')} text={t('rejectText')} label={t('reason')} cta={t('reject')} danger busy={busy} onClose={() => setAsk(null)} onOk={(v) => run('reject', { reason: v })} />
      <Dialog open={ask === 'cancel'} onClose={() => setAsk(null)} title={t('cancel')}
        footer={<><button className="btn btn-ghost" onClick={() => setAsk(null)}>{tc('back')}</button><button className="btn btn-danger" disabled={busy} onClick={() => run('cancel')}>{t('cancel')}</button></>}>
        <p style={{ color: 'var(--muted)', margin: 0 }}>{q && t('cancelText', { n: `${q.number} v${q.version}` })}</p>
      </Dialog>
      <Dialog open={ask === 'newVersion'} onClose={() => setAsk(null)} title={t('newVersion')}
        footer={<><button className="btn btn-ghost" onClick={() => setAsk(null)}>{tc('cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={() => run('version', {}, (r) => onSwitch(r.id))}>{t('newVersion')}</button></>}>
        <p style={{ color: 'var(--muted)', margin: 0 }}>{t('versionText')}</p>
      </Dialog>
      {q && <TextAsk open={ask === 'amend'} title={tch('toAmendment')} text={tch('amendText', { total: fmt.money(q.total, q.currency) })} label={tch('amendRef')} cta={tch('toAmendment')} busy={busy} onClose={() => setAsk(null)} onOk={(v) => run('amendment', { reference: v.toUpperCase() })} />}
      {q && canContract && <ContractAsk open={ask === 'toContract'} q={q} busy={busy} onClose={() => setAsk(null)} onOk={(body) => run('contract', body, (r) => { router.push(`/contracts?open=${r.id}`); })} />}
    </>
  );
}

function Totals({ currency, t: v }: { currency: Currency; t: { subtotal: string; discount: string; tax: string; total: string } }) {
  const t = useTranslations('quotes');
  const fmt = useFmt();
  return (
    <div className={`ql-total ${mobile.totals}`} aria-live="polite">
      <div><span>{t('subtotal')}</span><b>{fmt.money(v.subtotal, currency)}</b></div>
      <div><span>{t('discounts')}</span><b>− {fmt.money(v.discount, currency)}</b></div>
      <div><span>{t('taxes')}</span><b>{fmt.money(v.tax, currency)}</b></div>
      <div className="grand"><span>{t('total')}</span><b>{fmt.money(v.total, currency)}</b></div>
    </div>
  );
}

function TextAsk({ open, title, text, label, cta, danger, busy, onClose, onOk }: { open: boolean; title: string; text: string; label: string; cta: string; danger?: boolean; busy: boolean; onClose(): void; onOk(v: string): void }) {
  const tc = useTranslations('common');
  const [v, setV] = useState('');
  const [was, setWas] = useState(open);
  if (open !== was) { setWas(open); if (open) setV(''); }
  return (
    <Dialog open={open} onClose={onClose} title={title}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy || v.trim().length < 3} onClick={() => onOk(v.trim())}>{cta}</button></>}>
      <p style={{ color: 'var(--muted)', fontSize: 14, marginTop: 0 }}>{text}</p>
      <Field label={label}><textarea className="textarea" rows={3} autoFocus value={v} onChange={(e) => setV(e.target.value)} /></Field>
    </Dialog>
  );
}

const CTYPES = ['SERVICES', 'CONSULTING', 'LICENSE', 'SUPPLY', 'SUPPORT', 'OTHER'] as const;

function ContractAsk({ open, q, busy, onClose, onOk }: { open: boolean; q: QuoteDetail; busy: boolean; onClose(): void; onOk(b: Record<string, unknown>): void }) {
  const t = useTranslations('quotes');
  const tk = useTranslations('contracts');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.contractType');
  const fmt = useFmt();
  const [v, setV] = useState({ code: '', type: 'SERVICES' as (typeof CTYPES)[number], startDate: todayBogota(), endDate: '', supervisor: '' });
  const [was, setWas] = useState(open);
  if (open !== was) { setWas(open); if (open) setV({ code: '', type: 'SERVICES', startDate: todayBogota(), endDate: '', supervisor: '' }); }
  return (
    <Dialog open={open} onClose={onClose} title={t('contractTitle')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button className="btn btn-primary" disabled={busy || v.code.trim().length < 2} onClick={() => onOk({ ...v, endDate: v.endDate || null, supervisor: v.supervisor || null })}><FileSignature size={15} />{t('toContract')}</button></>}>
      <p style={{ color: 'var(--muted)', fontSize: 14, marginTop: 0 }}>{t('contractText', { total: fmt.money(q.total, q.currency) })}</p>
      <div style={{ display: 'grid', gap: 14 }}>
        <Grid>
          <Field label={tc('code')}><input className="input" autoFocus value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} placeholder="CT-2027-01" /></Field>
          <Field label={tk('type')}><Select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as (typeof CTYPES)[number] })}>{CTYPES.map((x) => <option key={x} value={x}>{tt(x)}</option>)}</Select></Field>
        </Grid>
        <Grid>
          <Field label={tk('start')}><DateInput required value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} /></Field>
          <Field label={tk('end')} optional><DateInput value={v.endDate} onChange={(e) => setV({ ...v, endDate: e.target.value })} /></Field>
        </Grid>
        <Field label={tk('supervisor')} optional><input className="input" value={v.supervisor} onChange={(e) => setV({ ...v, supervisor: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

/* ───────── Editor (drafts only) ───────── */

const blankLine = (): QuoteLineRow => ({ description: '', quantity: '1', unitPrice: '', discountPct: '0', taxPct: '0' });

function QuoteForm({ value, onClose, onDone }: { value: QuoteDetail | { opportunityId?: string } | null; onClose(): void; onDone(id: string): void }) {
  const t = useTranslations('quotes');
  const tc = useTranslations('common');
  const tcur = useTranslations('enums.currency');
  const fm = useFmt();
  const edit = value && 'id' in value ? value : null;
  const presetOpp = value && !('id' in value) ? value.opportunityId : undefined;
  const { data: clients } = useSWR<ClientRow[]>(value ? '/clients' : null);
  const { data: opps } = useSWR<OpportunityRow[]>(value ? '/opportunities' : null);
  const today = todayBogota();
  const blank = () => ({
    clientId: edit?.clientId ?? '', opportunityId: edit?.opportunityId ?? '', concept: edit?.concept ?? '', currency: (edit?.currency ?? 'COP') as Currency,
    issueDate: edit?.issueDate ?? today, validUntil: edit?.validUntil ?? addDays(today, 30), paymentTerms: edit?.paymentTerms ?? '', notes: edit?.notes ?? '',
  });
  const f = useForm(blank());
  const [lines, setLines] = useState<(QuoteLineRow & { key: string })[]>([]);
  // Reset when another quote (or a new one) opens: done while rendering, keyed on the value.
  const [seen, setSeen] = useState<typeof value>(null);
  if (value !== seen) {
    setSeen(value);
    if (value) {
      f.setValues(blank());
      setLines((edit?.lines.length ? edit.lines.map((l) => ({ ...l, quantity: plain(l.quantity), unitPrice: plain(l.unitPrice), discountPct: plain(l.discountPct), taxPct: plain(l.taxPct) })) : [blankLine()]).map((l) => ({ ...l, key: crypto.randomUUID() })));
    }
  }
  // A preset opportunity fills client, currency, concept and value once the list arrives.
  const [presetDone, setPresetDone] = useState<typeof value>(null);
  if (value && !edit && presetOpp && opps && presetDone !== value) {
    setPresetDone(value);
    const o = opps.find((x) => x.id === presetOpp);
    if (o) {
      f.setValues((v) => ({ ...v, clientId: o.clientId, opportunityId: o.id, currency: o.currency, concept: v.concept || o.name }));
      if (Number(o.value) > 0) setLines([{ ...blankLine(), description: o.name, unitPrice: plain(o.value), key: crypto.randomUUID() }]);
    }
  }
  const v = f.values;
  const clean = lines.map((l) => ({
    description: l.description, quantity: l.quantity.trim() || '0', unitPrice: l.unitPrice ? cleanMoney(l.unitPrice, v.currency) : '0',
    discountPct: l.discountPct.trim() || '0', taxPct: l.taxPct.trim() || '0',
  }));
  const safe = (x: string) => (/^\d+(\.\d+)?$/.test(x) ? x : '0');
  const totals = quoteTotals(clean.map((l) => ({ ...l, quantity: safe(l.quantity), unitPrice: safe(l.unitPrice), discountPct: safe(l.discountPct), taxPct: safe(l.taxPct) })));
  const oppChoices = (opps ?? []).filter((o) => o.clientId === v.clientId && o.currency === v.currency && (OPEN_STAGES.includes(o.stage) || o.id === v.opportunityId));
  const setLine = (key: string, k: keyof QuoteLineRow, x: string) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [k]: x } : l)));

  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? `${t('edit')} · ${edit.number} v${edit.version}` : t('new')} width={920}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="quo" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="quo" className={mobile.detail} style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        if (!clean.some((l) => l.description.trim())) { f.setFormError(t('noLines')); return; }
        const body = { ...v, opportunityId: v.opportunityId || null, paymentTerms: v.paymentTerms || null, notes: v.notes || null, lines: clean.filter((l) => l.description.trim()) };
        const r = await f.submit(() => api<{ id: string }>(edit ? `/quotes/${edit.id}` : '/quotes', { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (r) { onClose(); onDone(edit?.id ?? (r as { id: string }).id); }
      }}>
        <Grid cols={3}>
          <Field label={tc('client')} error={f.errors.clientId}>
            <Select required disabled={!!edit} value={v.clientId} onChange={(e) => { f.set('clientId', e.target.value); f.set('opportunityId', ''); }}>
              <option value="" disabled>—</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label={t('opportunity')} optional>
            <Select value={v.opportunityId} onChange={(e) => f.set('opportunityId', e.target.value)} disabled={!v.clientId}>
              <option value="">—</option>{oppChoices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          </Field>
          <Field label={tc('currency')}><Select value={v.currency} onChange={(e) => { f.set('currency', e.target.value as Currency); f.set('opportunityId', ''); }}>{(['COP', 'USD'] as const).map((x) => <option key={x} value={x}>{tcur(x)}</option>)}</Select></Field>
        </Grid>
        <Field label={t('concept')} error={f.errors.concept}><input className="input" required minLength={3} value={v.concept} onChange={(e) => f.set('concept', e.target.value)} /></Field>
        <Grid cols={3}>
          <Field label={t('issueDate')} error={f.errors.issueDate}><DateInput required value={v.issueDate} onChange={(e) => f.set('issueDate', e.target.value)} /></Field>
          <Field label={t('validUntil')} error={f.errors.validUntil}><DateInput required value={v.validUntil} onChange={(e) => f.set('validUntil', e.target.value)} /></Field>
          <Field label={t('validDays')}><Segmented<string> size="sm" slide={false} value={String(Math.round((Date.parse(v.validUntil) - Date.parse(v.issueDate)) / 86_400_000))} onChange={(d) => f.set('validUntil', addDays(v.issueDate, Number(d)))}
            options={['15', '30', '60'].map((d) => ({ value: d, label: `${d}d` }))} /></Field>
        </Grid>

        <div>
          <div className="card-t" style={{ marginBottom: 8 }}>{t('lines')}</div>
          <div style={{ overflowX: 'auto' }}>
            <table className={`ql ${mobile.lineEditor}`}>
              <thead><tr><th>{t('description')}</th><th className="r" style={{ width: 80 }}>{t('quantity')}</th><th className="r" style={{ width: 150 }}>{t('unitPrice')}</th><th className="r" style={{ width: 78 }}>{t('discount')}</th><th className="r" style={{ width: 70 }}>{t('tax')}</th><th className="r" style={{ width: 140 }}>{t('lineTotal')}</th><th style={{ width: 36 }} /></tr></thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {lines.map((l, i) => {
                    const c = clean[i];
                    const lt = lineTotals({ ...c, quantity: safe(c.quantity), unitPrice: safe(c.unitPrice), discountPct: safe(c.discountPct), taxPct: safe(c.taxPct) });
                    return (
                      <motion.tr key={l.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <td data-l={t('description')}><input className="input" aria-label={t('description')} value={l.description} onChange={(e) => setLine(l.key, 'description', e.target.value)} /></td>
                        <td data-l={t('quantity')}><input className="input num" style={{ textAlign: 'right' }} inputMode="decimal" aria-label={t('quantity')} value={l.quantity} onChange={(e) => setLine(l.key, 'quantity', e.target.value)} /></td>
                        <td data-l={t('unitPrice')}><input className="input num" style={{ textAlign: 'right' }} inputMode="decimal" aria-label={t('unitPrice')} value={l.unitPrice} onChange={(e) => setLine(l.key, 'unitPrice', e.target.value)} placeholder="0" /></td>
                        <td data-l={t('discount')}><input className="input num" style={{ textAlign: 'right' }} inputMode="decimal" aria-label={t('discount')} value={l.discountPct} onChange={(e) => setLine(l.key, 'discountPct', e.target.value)} /></td>
                        <td data-l={t('tax')}><input className="input num" style={{ textAlign: 'right' }} inputMode="decimal" aria-label={t('tax')} value={l.taxPct} onChange={(e) => setLine(l.key, 'taxPct', e.target.value)} /></td>
                        <td data-l={t('lineTotal')} className="r num" style={{ paddingTop: 13, fontWeight: 600 }}>{fm.money(lt.total.toFixed(2), v.currency)}</td>
                        <td><button type="button" className="btn btn-quiet btn-icon btn-sm" style={{ marginTop: 3 }} aria-label={tc('delete')} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 size={14} /></button></td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-quiet btn-sm" style={{ marginTop: 6 }} onClick={() => setLines((ls) => [...ls, { ...blankLine(), taxPct: ls[ls.length - 1]?.taxPct ?? '0', key: crypto.randomUUID() }])}><Plus size={14} />{t('addLine')}</button>
        </div>
        <Totals currency={v.currency} t={totals} />

        <Grid>
          <Field label={t('paymentTerms')} optional><textarea className="textarea" rows={2} value={v.paymentTerms} onChange={(e) => f.set('paymentTerms', e.target.value)} placeholder="30 % anticipo, 70 % contra entrega" /></Field>
          <Field label={tc('notes')} optional><textarea className="textarea" rows={2} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        </Grid>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
