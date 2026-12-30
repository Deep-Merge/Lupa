'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import mobile from '../../commercial.module.css';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Coins, Eye, FileText, FileSignature, FolderKanban, Mail, Pencil, Phone, Plus, Star, Trash2, TrendingUp } from 'lucide-react';
import { canWrite, type Currency, type InstalmentState } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useModuleVisibility } from '@/lib/modules';
import { useErrorText, useFmt, useToast } from '@/lib/providers';
import type { ProjectStatus } from '@/lib/types';
import { useMe } from '@/components/shell';
import { ClientDrawer, type ClientFull } from '@/components/client-form';
import { Badge, Dialog, Drawer, Empty, ErrorState, Field, FormError, Grid, Item, KpiCard, Kv, LoadingCards, Progress, Stagger, StateBadge } from '@/components/ui';

interface Contact { id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }
interface Summary {
  counts: { contracts: number; projects: number; opportunities: number; quotes: number };
  receivable: Record<Currency, string> | null; overdue: Record<Currency, string> | null;
  contact: Contact | null; cutoff: string;
}
interface Portal {
  company: { name: string; shortName: string } | undefined; client: { id: string; name: string }; cutoff: string;
  projects: { id: string; code: string; name: string; status: ProjectStatus; progress: number; currency: Currency; startDate: string | null; endDate: string | null }[];
  bills: { id: string; number: string; amount: string; issueDate: string; dueDate: string | null; balance: string; state: InstalmentState | null; currency?: Currency; status: string }[];
  documents: { id: string; name: string; kind: string; currentVersion: number }[];
}
const TYPE_TONE = { PUBLIC: 'blue', PRIVATE: 'plain', INTERNATIONAL: 'amber' } as const;

interface Detail extends ClientFull {
  contacts: Contact[];
  contracts: { id: string; code: string; name: string; currency: Currency; amount: string; status: string; startDate: string; endDate: string | null }[];
  projects: { id: string; code: string; name: string; status: ProjectStatus; currency: Currency; amount: string }[];
}

export default function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const tn = useTranslations('nav');
  const tks = useTranslations('enums.contractStatus');
  const tps = useTranslations('enums.projectStatus');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const can = !!me && canWrite(me.user, 'clients');
  const tt = useTranslations('enums.clientType');
  const { data: c, error, mutate } = useSWR<Detail>(`/clients/${id}`);
  const { data: sum } = useSWR<Summary>(`/clients/${id}/summary`);
  const [editing, setEditing] = useState(false);
  const [portal, setPortal] = useState(false);
  const [contact, setContact] = useState<Contact | 'new' | null>(null);

  const back = isVisible('clients') && <Link href="/clients" className="link-quiet" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, marginBottom: 10 }}><ArrowLeft size={14} />{t('title')}</Link>;
  if (error) return <>{back}<ErrorState onRetry={() => mutate()} /></>;
  if (!c) return <>{back}<LoadingCards n={3} /></>;

  const portfolio = (['contracts', 'projects'] as const).filter((key) => isVisible(key));
  const sales = (['opportunities', 'quotes'] as const).filter((key) => isVisible(key));
  const counts = (keys: (keyof Summary['counts'])[]) => sum ? keys.map((key) => sum.counts[key]).join(' · ') : '…';

  return (
    <>
      <header style={{ marginBottom: 26 }}>
        {back}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <div>
            <h1 className="page">{c.name}</h1>
            <p className="sub" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Badge value={TYPE_TONE[c.type]} label={tt(c.type)} />
              <span>{[c.sector, c.city, c.country !== 'Colombia' ? c.country : null, c.taxId && `NIT ${c.taxId}`].filter(Boolean).join(' · ')}</span>
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => setPortal(true)}><Eye size={15} />{t('portal')}</button>
            {me && isVisible('opportunities') && canWrite(me.user, 'opportunities') && <Link className="btn btn-ghost" href={`/opportunities?new=${c.id}`}><TrendingUp size={15} />{t('newOpportunity')}</Link>}
            {can && <button className="btn btn-primary" onClick={() => setEditing(true)}><Pencil size={15} />{tc('edit')}</button>}
          </div>
        </div>
      </header>

      <Stagger className={mobile.detail} style={{ display: 'grid', gap: 18 }}>
        <div className="grid-kpi" aria-label={t('view360')}>
          <Item><KpiCard main label={t('receivable')} icon={Coins}
            value={!sum ? '…' : sum.receivable ? <span className="num">{fmt.compact(sum.receivable.COP, 'COP')}</span> : '—'}
            note={sum?.receivable && Number(sum.receivable.USD) > 0 ? <span className="num">+ {fmt.money(sum.receivable.USD, 'USD')}</span> : undefined} /></Item>
          <Item><KpiCard label={t('overdue')} icon={Coins}
            value={!sum ? '…' : sum.overdue ? <span className="num" style={{ color: Number(sum.overdue.COP) > 0 ? 'var(--berry)' : undefined }}>{fmt.compact(sum.overdue.COP, 'COP')}</span> : '—'}
            note={sum?.overdue && Number(sum.overdue.USD) > 0 ? <span className="num">+ {fmt.money(sum.overdue.USD, 'USD')}</span> : undefined} /></Item>
          {portfolio.length > 0 && <Item><KpiCard label={portfolio.map((key) => tn(key)).join(' · ')} icon={isVisible('contracts') ? FileSignature : FolderKanban}
            value={<span className="num">{counts(portfolio)}</span>} /></Item>}
          {sales.length > 0 && <Item><KpiCard label={sales.map((key) => tn(key)).join(' · ')} icon={isVisible('quotes') ? FileText : TrendingUp}
            value={<span className="num">{counts(sales)}</span>}
            note={isVisible('quotes') ? <Link className="link-quiet" href="/quotes">{tn('quotes')} →</Link> : undefined} /></Item>}
        </div>
        <div className="grid-2e">
          <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{tc('details')}</div>
              <Kv k={t('taxId')} v={<span className="num">{c.taxId ?? '—'}</span>} />
              <Kv k={t('sector')} v={c.sector ?? '—'} />
              <Kv k={t('city')} v={c.city ?? '—'} />
              <Kv k={t('address')} v={c.address ?? '—'} />
              <Kv k={t('email')} v={c.email ? <a className="link-quiet" href={`mailto:${c.email}`}>{c.email}</a> : '—'} />
              <Kv k={t('phone')} v={c.phone ? <span className="num">{c.phone}</span> : '—'} />
              {c.notes && <p style={{ margin: '14px 0 0', color: 'var(--muted)', fontSize: 14, whiteSpace: 'pre-wrap' }}>{c.notes}</p>}
            </div>
          </Item>
          <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div className="card-t">{t('contacts')}</div>
                {can && <button className="btn btn-quiet btn-sm" onClick={() => setContact('new')}><Plus size={14} />{t('addContact')}</button>}
              </div>
              {c.contacts.length === 0 ? <Empty text={tc('empty')} /> : (
                <AnimatePresence initial={false}>
                  {[...c.contacts].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((x) => (
                    <motion.div key={x.id} className={mobile.contact} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <span className="avatar">{x.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
                      <div className={mobile.contactBody}>
                        <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>{x.name}{x.isPrimary && <Star size={13} fill="var(--amber)" color="var(--amber)" aria-label={t('primary')} />}</div>
                        <div className={mobile.contactInfo}>
                          {x.position && <span>{x.position}</span>}
                          {x.email && <a className="link-quiet" href={`mailto:${x.email}`} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Mail size={12} />{x.email}</a>}
                          {x.phone && <a className="link-quiet" href={`tel:${x.phone}`} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><Phone size={12} />{x.phone}</a>}
                        </div>
                      </div>
                      {can && <button className="btn btn-quiet btn-icon btn-sm" aria-label={tc('edit')} onClick={() => setContact(x)}><Pencil size={14} /></button>}
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}
            </div>
          </Item>
        </div>

        {portfolio.length > 0 && <div className={portfolio.length === 2 ? 'grid-2e' : undefined}>
          {isVisible('contracts') && <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{tn('contracts')}</div>
              {c.contracts.length === 0 ? <Empty text={tc('empty')} /> : c.contracts.map((k) => (
                <Link key={k.id} href={`/contracts?open=${k.id}`} className={`plain ver-row ${mobile.linked}`} style={{ margin: 0, padding: '12px 0', borderBottom: '1px solid var(--line)', borderRadius: 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{k.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{k.code} · {fmt.date(k.startDate)}</div></div>
                  <span className="num" style={{ fontWeight: 600 }}>{fmt.compact(k.amount, k.currency)}</span>
                  <Badge value={k.status === 'ACTIVE' ? 'teal' : 'plain'} label={tks(k.status as 'ACTIVE')} />
                </Link>
              ))}
            </div>
          </Item>}
          {isVisible('projects') && <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{tn('projects')}</div>
              {c.projects.length === 0 ? <Empty text={tc('empty')} /> : c.projects.map((p) => (
                <Link key={p.id} href={`/projects/${p.id}`} className={`plain ver-row ${mobile.linked}`} style={{ margin: 0, padding: '12px 0', borderBottom: '1px solid var(--line)', borderRadius: 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{p.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p.code}</div></div>
                  <span className="num" style={{ fontWeight: 600 }}>{fmt.compact(p.amount, p.currency)}</span>
                  <Badge value={p.status === 'ACTIVE' ? 'teal' : p.status === 'PAUSED' ? 'amber' : 'plain'} label={tps(p.status)} />
                </Link>
              ))}
            </div>
          </Item>}
        </div>}
      </Stagger>

      <PortalPreview id={c.id} name={c.name} open={portal} onClose={() => setPortal(false)} />
      <ClientDrawer open={editing} onClose={() => setEditing(false)} client={c} onDone={() => mutate()} />
      <ContactDialog clientId={c.id} contact={contact} onClose={() => setContact(null)} onDone={() => mutate()}
        onDelete={async (x) => { try { await api(`/clients/${c.id}/contacts/${x.id}`, { method: 'DELETE' }); toast(tc('saved')); setContact(null); mutate(); } catch (e) { toast(errText(e), 'error'); } }} />
    </>
  );
}

function ContactDialog({ clientId, contact, onClose, onDone, onDelete }: { clientId: string; contact: Contact | 'new' | null; onClose(): void; onDone(): void; onDelete(c: Contact): void }) {
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const edit = contact && contact !== 'new' ? contact : null;
  const f = useForm({ name: '', position: '', email: '', phone: '', isPrimary: false });
  const [key, setKey] = useState<string | null>(null);
  const k = contact === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues({ name: edit?.name ?? '', position: edit?.position ?? '', email: edit?.email ?? '', phone: edit?.phone ?? '', isPrimary: edit?.isPrimary ?? false }); f.setFormError(null); }
  return (
    <Dialog open={!!contact} onClose={onClose} title={edit ? edit.name : t('addContact')}
      footer={<>
        {edit && <button className="btn btn-quiet" style={{ marginRight: 'auto', color: 'var(--berry)' }} onClick={() => onDelete(edit)}><Trash2 size={14} />{tc('delete')}</button>}
        <button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button>
        <button className="btn btn-primary" disabled={f.busy} onClick={async () => {
          const v = f.values;
          const body = { name: v.name, position: v.position || null, email: v.email || null, phone: v.phone || null, isPrimary: v.isPrimary };
          const ok = await f.submit(() => api(edit ? `/clients/${clientId}/contacts/${edit.id}` : `/clients/${clientId}/contacts`, { method: edit ? 'PATCH' : 'POST', body }), tc('saved'));
          if (ok) { onDone(); onClose(); }
        }}>{tc('save')}</button></>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Field label={t('position')} optional><input className="input" value={f.values.position} onChange={(e) => f.set('position', e.target.value)} /></Field>
        <Grid>
          <Field label={t('email')} optional error={f.errors.email}><input className="input" type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
          <Field label={t('phone')} optional><input className="input" type="tel" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} /></Field>
        </Grid>
        <label className="switch-row"><input type="checkbox" checked={f.values.isPrimary} onChange={(e) => f.set('isPrimary', e.target.checked)} /><span>{t('primary')}</span></label>
        <FormError text={f.formError} />
      </div>
    </Dialog>
  );
}

/** What the client would see in its portal. Read-only and never with costs. */
function PortalPreview({ id, name, open, onClose }: { id: string; name: string; open: boolean; onClose(): void }) {
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const tn = useTranslations('nav');
  const tps = useTranslations('enums.projectStatus');
  const tdk = useTranslations('enums.documentKind');
  const fmt = useFmt();
  const { data } = useSWR<Portal>(open ? `/clients/${id}/portal` : null, { revalidateOnFocus: false });
  return (
    <Drawer open={open} onClose={onClose} width={720} title={t('portalTitle')} sub={data?.company ? `${data.company.name} · ${name}` : name}>
      {!data ? <LoadingCards n={2} h={90} /> : (
        <div className={mobile.detail} style={{ display: 'grid', gap: 22 }}>
          <p className="hint" style={{ margin: 0 }}>{t('portalNote', { client: name })}</p>
          {data.projects.length === 0 && data.bills.length === 0 ? <Empty text={t('portalEmpty')} /> : null}
          {data.projects.length > 0 && (
            <div>
              <div className="card-t" style={{ marginBottom: 8 }}><FolderKanban size={14} style={{ display: 'inline-block', verticalAlign: -2, marginRight: 6 }} />{tn('projects')}</div>
              {data.projects.map((p) => (
                <div key={p.id} className={mobile.portalProject}>
                  <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{p.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p.code} · {fmt.date(p.startDate)} – {fmt.date(p.endDate)}</div></div>
                  <div style={{ display: 'grid', gap: 5 }}><Progress value={p.progress} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{p.progress}%</span></div>
                  <Badge value={p.status === 'ACTIVE' ? 'teal' : p.status === 'PAUSED' ? 'amber' : 'plain'} label={tps(p.status)} />
                </div>
              ))}
            </div>
          )}
          {data.bills.length > 0 && (
            <div>
              <div className="card-t" style={{ marginBottom: 8 }}>{t('portalBills')}</div>
              {data.bills.map((b) => (
                <div key={b.id} className={mobile.portalBill}>
                  <span className="num" style={{ fontWeight: 600, flex: 1 }}>{b.number}<span style={{ color: 'var(--muted)', fontWeight: 400 }}> · {fmt.date(b.dueDate ?? b.issueDate)}</span></span>
                  <span className="num">{fmt.money(b.amount, b.currency ?? 'COP')}</span>
                  <span className="num" style={{ color: 'var(--muted)', minWidth: 120, textAlign: 'right' }}>{t('balance')}: {fmt.compact(b.balance, b.currency ?? 'COP')}</span>
                  {b.state && <StateBadge state={b.state} />}
                </div>
              ))}
            </div>
          )}
          {data.documents.length > 0 && (
            <div>
              <div className="card-t" style={{ marginBottom: 8 }}>{t('portalDocs')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {data.documents.map((d) => <span key={d.id} className={`perm ${mobile.portalDoc}`}><FileText size={12} style={{ marginRight: 5 }} />{d.name} · {tdk(d.kind as 'OTHER')}</span>)}
              </div>
            </div>
          )}
          <p className="sub" style={{ margin: 0, fontSize: 12 }}>{tc('cutoff')}: {fmt.date(data.cutoff, 'long')}</p>
        </div>
      )}
    </Drawer>
  );
}
