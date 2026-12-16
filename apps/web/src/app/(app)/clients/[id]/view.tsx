'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Mail, Pencil, Phone, Plus, Star, Trash2 } from 'lucide-react';
import { canWrite, type Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useErrorText, useFmt, useToast } from '@/lib/providers';
import type { ProjectStatus } from '@/lib/types';
import { useMe } from '@/components/shell';
import { ClientDrawer, type ClientFull } from '@/components/client-form';
import { Badge, Dialog, Empty, ErrorState, Field, FormError, Grid, Item, Kv, LoadingCards, Stagger } from '@/components/ui';

interface Contact { id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }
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
  const can = !!me && canWrite(me.user.role, 'clients');
  const { data: c, error, mutate } = useSWR<Detail>(`/clients/${id}`);
  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState<Contact | 'new' | null>(null);

  const back = <Link href="/clients" className="link-quiet" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13.5, marginBottom: 10 }}><ArrowLeft size={14} />{t('title')}</Link>;
  if (error) return <>{back}<ErrorState onRetry={() => mutate()} /></>;
  if (!c) return <>{back}<LoadingCards n={3} /></>;

  return (
    <>
      <header style={{ marginBottom: 26 }}>
        {back}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <div>
            <h1 className="page">{c.name}</h1>
            <p className="sub">{[c.sector, c.city, c.taxId && `NIT ${c.taxId}`].filter(Boolean).join(' · ')}</p>
          </div>
          {can && <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={15} />{tc('edit')}</button>}
        </div>
      </header>

      <Stagger style={{ display: 'grid', gap: 18 }}>
        <div className="grid-2e">
          <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{tc('details')}</div>
              <Kv k={t('taxId')} v={<span className="num">{c.taxId ?? '—'}</span>} />
              <Kv k={t('sector')} v={c.sector ?? '—'} />
              <Kv k={t('city')} v={c.city ?? '—'} />
              <Kv k={t('address')} v={c.address ?? '—'} />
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
                    <motion.div key={x.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                      <span className="avatar">{x.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>{x.name}{x.isPrimary && <Star size={13} fill="var(--amber)" color="var(--amber)" aria-label={t('primary')} />}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--muted)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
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

        <div className="grid-2e">
          <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{tn('contracts')}</div>
              {c.contracts.length === 0 ? <Empty text={tc('empty')} /> : c.contracts.map((k) => (
                <Link key={k.id} href={`/contracts?open=${k.id}`} className="plain ver-row" style={{ margin: 0, padding: '12px 0', borderBottom: '1px solid var(--line)', borderRadius: 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{k.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{k.code} · {fmt.date(k.startDate)}</div></div>
                  <span className="num" style={{ fontWeight: 600 }}>{fmt.compact(k.amount, k.currency)}</span>
                  <Badge value={k.status === 'ACTIVE' ? 'teal' : 'plain'} label={tks(k.status as 'ACTIVE')} />
                </Link>
              ))}
            </div>
          </Item>
          <Item>
            <div className="card card-pad" style={{ height: '100%' }}>
              <div className="card-t" style={{ marginBottom: 8 }}>{tn('projects')}</div>
              {c.projects.length === 0 ? <Empty text={tc('empty')} /> : c.projects.map((p) => (
                <Link key={p.id} href={`/projects/${p.id}`} className="plain ver-row" style={{ margin: 0, padding: '12px 0', borderBottom: '1px solid var(--line)', borderRadius: 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{p.name}</div><div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p.code}</div></div>
                  <span className="num" style={{ fontWeight: 600 }}>{fmt.compact(p.amount, p.currency)}</span>
                  <Badge value={p.status === 'ACTIVE' ? 'teal' : p.status === 'PAUSED' ? 'amber' : 'plain'} label={tps(p.status)} />
                </Link>
              ))}
            </div>
          </Item>
        </div>
      </Stagger>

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
