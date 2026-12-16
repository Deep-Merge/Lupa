'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { MailPlus, UserPlus } from 'lucide-react';
import { ROLES, type Role } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useErrorText, useToast } from '@/lib/providers';
import type { Locale, User } from '@/lib/types';
import { useMe } from '@/components/shell';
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
  const { data, error, mutate } = useSWR<Row[]>('/users');
  const [inviting, setInviting] = useState(false);
  const patch = async (u: Row, body: Record<string, unknown>) => {
    try { await api(`/users/${u.id}`, { method: 'PATCH', body }); toast(tc('saved')); mutate(); } catch (e) { toast(errText(e), 'error'); mutate(); }
  };
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={<button className="btn btn-primary" onClick={() => setInviting(true)}><UserPlus size={16} />{t('invite')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <DataTable rows={data} search={(u) => `${u.name} ${u.email}`} initialSort={{ key: 'name', dir: 1 }} cols={[
          { key: 'name', label: tc('name'), sort: (u) => u.name, render: (u) => (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="avatar">{u.name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
              <div><div style={{ fontWeight: 600 }}>{u.name}{u.id === me?.user.id && <span className="badge plain" style={{ marginLeft: 8 }}>{t('you')}</span>}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{u.email}</div></div>
            </div>) },
          { key: 'role', label: t('role'), sort: (u) => u.role, render: (u) => (
            <Select style={{ height: 38, width: 170 }} value={u.role} onClick={(e) => e.stopPropagation()} onChange={(e) => patch(u, { role: e.target.value })} aria-label={t('role')}>
              {ROLES.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
            </Select>) },
          { key: 'status', label: tc('status'), sort: (u) => u.status, render: (u) => <Badge value={u.status === 'ACTIVE' ? 'teal' : u.status === 'INVITED' ? 'amber' : 'berry'} label={ts(u.status)} /> },
          { key: 'act', label: '', align: 'r', render: (u) => u.id === me?.user.id ? null : (
            <span style={{ display: 'inline-flex', gap: 6 }}>
              {u.status === 'INVITED' && <button className="btn btn-ghost btn-sm" onClick={async () => { try { await api(`/users/${u.id}/resend`, { method: 'POST' }); toast(tc('saved')); } catch (e) { toast(errText(e), 'error'); } }}><MailPlus size={14} />{t('resend')}</button>}
              {u.status === 'ACTIVE' && <button className="btn btn-quiet btn-sm" onClick={() => patch(u, { status: 'SUSPENDED' })}>{t('suspend')}</button>}
              {u.status === 'SUSPENDED' && <button className="btn btn-ghost btn-sm" onClick={() => patch(u, { status: 'ACTIVE' })}>{t('activate')}</button>}
            </span>) },
        ]} />
      )}
      <InviteDrawer open={inviting} onClose={() => setInviting(false)} onDone={() => mutate()} />
    </>
  );
}

function InviteDrawer({ open, onClose, onDone }: { open: boolean; onClose(): void; onDone(): void }) {
  const t = useTranslations('users');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const tu = useTranslations('users.roleHelp');
  const f = useForm({ name: '', email: '', role: 'COLLABORATOR' as Role, locale: 'es' as Locale });
  return (
    <Drawer open={open} onClose={onClose} title={t('invite')} sub={t('inviteHint')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="inv" className="btn btn-primary" disabled={f.busy}>{t('invite')}</button></>}>
      <form id="inv" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit((v) => api('/users', { body: v }), tc('created'));
        if (ok) { f.setValues({ name: '', email: '', role: 'COLLABORATOR', locale: 'es' }); onDone(); onClose(); }
      }}>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Field label="Email" error={f.errors.email}><input className="input" type="email" required value={f.values.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
        <div role="radiogroup" aria-label={t('role')} style={{ display: 'grid', gap: 8 }}>
          <span className="label">{t('role')}</span>
          {ROLES.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={f.values.role === r} className={`check ${f.values.role === r ? 'on' : ''}`} style={{ alignItems: 'flex-start', padding: '12px 14px' }} onClick={() => f.set('role', r)}>
              <span className="box" style={{ borderRadius: 99, marginTop: 1 }}>{f.values.role === r && <i style={{ width: 8, height: 8, borderRadius: 9, background: '#fff' }} />}</span>
              <span><b style={{ display: 'block' }}>{tr(r)}</b><span style={{ fontSize: 13, color: 'var(--muted)' }}>{tu(r)}</span></span>
            </button>
          ))}
        </div>
        <Field label={tc('language')}>
          <Select value={f.values.locale} onChange={(e) => f.set('locale', e.target.value as Locale)}><option value="es">Español</option><option value="en">English</option></Select>
        </Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
