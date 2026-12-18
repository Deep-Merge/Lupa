'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Lock, MailPlus, ShieldCheck, UserPlus } from 'lucide-react';
import { ROLES, ROLE_PROFILES, type Role } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useErrorText, useToast } from '@/lib/providers';
import type { Locale, User } from '@/lib/types';
import { useMe } from '@/components/shell';
import { useCompanies } from '@/components/company';
import { Badge, DataTable, Drawer, ErrorState, Field, FormError, LoadingCards, PageHeader } from '@/components/ui';
import { Select } from '@/components/select';

type Row = User & { status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' };

export default function Users() {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const ts = useTranslations('enums.userStatus');
  const toast = useToast();
  const errText = useErrorText();
  const me = useMe();
  const { data: companies = [] } = useCompanies();
  const { data, error, mutate } = useSWR<Row[]>('/users');
  const [inviting, setInviting] = useState(false);
  const bound = me?.user.companyId ?? null;
  const patch = async (u: Row, body: Record<string, unknown>) => {
    try { await api(`/users/${u.id}`, { method: 'PATCH', body }); toast(tc('saved')); mutate(); } catch (e) { toast(errText(e), 'error'); mutate(); }
  };
  const directors = (data ?? []).filter((u) => u.role === 'DIRECTOR' && u.status === 'ACTIVE' && !u.companyId);
  // The group director account is protected: the last active, group-wide director cannot be demoted, scoped or suspended.
  const isProtected = (u: Row) => u.id === me?.user.id || (directors.length === 1 && directors[0].id === u.id);
  // A company-bound director cannot change group-wide accounts.
  const locked = (u: Row) => !!bound && u.companyId !== bound;
  const companyName = (id: string | null) => (id ? companies.find((c) => c.id === id)?.shortName ?? '—' : t('group'));
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={<button className="btn btn-primary" onClick={() => setInviting(true)}><UserPlus size={16} />{t('invite')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <DataTable rows={data} search={(u) => `${u.name} ${u.email} ${tr(u.role)}`} initialSort={{ key: 'name', dir: 1 }} cols={[
          { key: 'name', label: tc('name'), sort: (u) => u.name, render: (u) => (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="avatar">{u.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                  {u.name}
                  {u.id === me?.user.id && <span className="badge plain">{t('you')}</span>}
                  {isProtected(u) && u.id !== me?.user.id && <span title={t('protected')} style={{ color: 'var(--teal)', display: 'inline-flex' }}><ShieldCheck size={14} /></span>}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{u.email}</div>
              </div>
            </div>) },
          { key: 'role', label: t('role'), sort: (u) => u.role, render: (u) => isProtected(u) || locked(u) ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13 }}><Lock size={12} color="var(--faint)" />{tr(u.role)}</span>
          ) : (
            <Select style={{ height: 36, width: 178 }} value={u.role} onClick={(e) => e.stopPropagation()} onChange={(e) => patch(u, { role: e.target.value })} aria-label={t('role')}>
              {ROLES.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
            </Select>) },
          { key: 'scope', label: t('scope'), hideSm: true, sort: (u) => companyName(u.companyId), render: (u) => isProtected(u) || locked(u) || bound || companies.length < 2 ? (
            <span style={{ fontSize: 13, color: u.companyId ? 'var(--ink)' : 'var(--muted)' }}>{companyName(u.companyId)}</span>
          ) : (
            <Select style={{ height: 36, width: 180 }} value={u.companyId ?? ''} onClick={(e) => e.stopPropagation()} onChange={(e) => patch(u, { companyId: e.target.value || null })} aria-label={t('scope')}>
              <option value="">{t('group')}</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.shortName}</option>)}
            </Select>) },
          { key: 'status', label: tc('status'), sort: (u) => u.status, render: (u) => <Badge value={u.status === 'ACTIVE' ? 'teal' : u.status === 'INVITED' ? 'amber' : 'berry'} label={ts(u.status)} /> },
          { key: 'act', label: '', align: 'r', render: (u) => isProtected(u) || locked(u) ? null : (
            <span style={{ display: 'inline-flex', gap: 6 }}>
              {u.status === 'INVITED' && <button className="btn btn-ghost btn-sm" onClick={async () => { try { await api(`/users/${u.id}/resend`, { method: 'POST' }); toast(tc('saved')); } catch (e) { toast(errText(e), 'error'); } }}><MailPlus size={14} />{t('resend')}</button>}
              {u.status === 'ACTIVE' && <button className="btn btn-quiet btn-sm" onClick={() => patch(u, { status: 'SUSPENDED' })}>{t('suspend')}</button>}
              {u.status === 'SUSPENDED' && <button className="btn btn-ghost btn-sm" onClick={() => patch(u, { status: 'ACTIVE' })}>{t('activate')}</button>}
            </span>) },
        ]} />
      )}
      <RoleProfiles />
      <InviteDrawer open={inviting} onClose={() => setInviting(false)} onDone={() => mutate()} />
    </>
  );
}

/** What each role sees and edits, from the same tables the server enforces. */
function RoleProfiles() {
  const t = useTranslations('users');
  const tr = useTranslations('roles');
  const th = useTranslations('users.roleHelp');
  const tn = useTranslations('nav');
  return (
    <section className="card" style={{ marginTop: 22, padding: 0 }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>{t('profiles')}</h2>
        <p className="sub" style={{ margin: '3px 0 0' }}>{t('profilesSub')}</p>
      </div>
      <div style={{ display: 'grid' }}>
        {ROLE_PROFILES.map((p, i) => (
          <div key={p.role} style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 240px) minmax(0, 1fr)', gap: 18, padding: '14px 20px', borderTop: i ? '1px solid var(--line)' : undefined }}>
            <div>
              <div style={{ fontWeight: 600 }}>{tr(p.role)}</div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>{th(p.role)}</div>
              <span className="badge plain" style={{ marginTop: 8 }}>{t(`reach.${p.reach}`)}</span>
            </div>
            <div style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                <span className="label" style={{ minWidth: 64 }}>{t('edits')}</span>
                <span className="perm-list">{p.write.length ? p.write.map((a) => <span key={a} className="perm w">{tn(a)}</span>) : <span className="perm">{t('nothing')}</span>}</span>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                <span className="label" style={{ minWidth: 64 }}>{t('sees')}</span>
                <span className="perm-list">{p.view.filter((a) => !(p.write as readonly string[]).includes(a) && a !== 'notifications').map((a) => <span key={a} className="perm">{tn(a)}</span>)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function InviteDrawer({ open, onClose, onDone }: { open: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const tu = useTranslations('users.roleHelp');
  const me = useMe();
  const { data: companies = [] } = useCompanies();
  const bound = me?.user.companyId ?? null;
  const blank = { name: '', email: '', role: 'COLLABORATOR' as Role, locale: 'es' as Locale, companyId: '' };
  const f = useForm(blank);
  return (
    <Drawer open={open} onClose={onClose} title={t('invite')} sub={t('inviteHint')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="inv" className="btn btn-primary" disabled={f.busy}>{t('invite')}</button></>}>
      <form id="inv" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit((v) => api('/users', { body: { ...v, companyId: bound ?? (v.companyId || null) } }), tc('created'));
        if (ok) { f.setValues(blank); onDone(); onClose(); }
      }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Field label="Email" error={f.errors.email}><input className="input" type="email" required value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
        <div role="radiogroup" aria-label={t('role')} style={{ display: 'grid', gap: 8 }}>
          <span className="label">{t('role')}</span>
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
            {ROLES.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={f.values.role === r} className={`check ${f.values.role === r ? 'on' : ''}`} style={{ alignItems: 'flex-start', padding: '12px 14px' }} onClick={() => f.set('role', r)}>
                <span className="box" style={{ borderRadius: 99, marginTop: 1 }}>{f.values.role === r && <i style={{ width: 8, height: 8, borderRadius: 9, background: '#fff' }} />}</span>
                <span><b style={{ display: 'block' }}>{tr(r)}</b><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tu(r)}</span></span>
              </button>
            ))}
          </div>
        </div>
        {!bound && companies.length > 1 && (
          <Field label={t('scope')} hint={f.values.companyId ? undefined : t('groupHint')}>
            <Select value={f.values.companyId} onChange={(e) => f.set('companyId', e.target.value)}>
              <option value="">{t('group')}</option>
              {companies.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label={tc('language')}>
          <Select value={f.values.locale} onChange={(e) => f.set('locale', e.target.value as Locale)}><option value="es">Español</option><option value="en">English</option></Select>
        </Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
