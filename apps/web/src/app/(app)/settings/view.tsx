'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, BellRing, Building2, FileSignature, FolderKanban, Mail, Pencil, Plus, Send, Trash2, Users } from 'lucide-react';
import { ALERT_EVENTS, canWrite, checkAlertRule, checkTaxId, type AlertEvent, type Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useErrorText, usePrefs, useToast } from '@/lib/providers';
import type { AlertRuleRow, ClientRow, Company, GroupSettings } from '@/lib/types';
import { useModuleVisibility } from '@/lib/modules';
import { useAlertsRefresh } from '@/components/alerts';
import { useMe } from '@/components/shell';
import { CompanyTag, useCompanies } from '@/components/company';
import { ClientDrawer } from '@/components/client-form';
import { Badge, DataTable, Dialog, Drawer, ErrorState, Field, FormError, Grid, KpiCard, LoadingCards, PageHeader, Tabs } from '@/components/ui';
import { Select } from '@/components/select';

type Tab = 'companies' | 'group' | 'alerts';

export default function SettingsPage() {
  const t = useTranslations('settings');
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get('tab');
  const tab: Tab = q === 'group' || q === 'alerts' ? q : 'companies';
  const setTab = (v: Tab) => router.replace(v === 'companies' ? '/settings' : `/settings?tab=${v}`, { scroll: false });
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} />
      <div style={{ marginBottom: 18 }}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'companies', label: t('companies') }, { value: 'group', label: t('group') }, { value: 'alerts', label: t('alerts') }]} />
      </div>
      {tab === 'companies' ? <CompaniesTab /> : tab === 'group' ? <GroupTab /> : <AlertRulesTab />}
    </>
  );
}

/* ───────── Empresas ───────── */

function DirectorySection({ title, sub, action, children }: {
  title: string; sub: string; action: ReactNode; children: ReactNode;
}) {
  return (
    <section aria-label={title} style={{ minWidth: 0, marginTop: 24 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <div><h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{title}</h2><p className="sub" style={{ margin: '3px 0 0' }}>{sub}</p></div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ClientDirectory({ issuer, onCreated }: { issuer?: Company; onCreated(): void }) {
  const t = useTranslations('companies');
  const clients = useTranslations('clients');
  const type = useTranslations('enums.clientType');
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const { data, error, mutate } = useSWR<ClientRow[]>('/clients');
  const canCreate = me && canWrite(me.user, 'clients');
  return (
    <DirectorySection title={t('directory')} sub={issuer ? t('directoryFor', { name: issuer.shortName }) : t('directorySub')}
      action={canCreate && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} />{clients('new')}</button>}>
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={1} /> :
        <DataTable rows={data} csv="clientes" initialSort={{ key: 'name', dir: 1 }}
          search={(c) => [c.name, c.taxId, c.taxId?.replace(/\D/g, ''), c.city, c.country, type(c.type)].join(' ')}
          cols={[
            { key: 'name', label: t('name'), sort: (c) => c.name, render: (c) => (
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Link href={`/clients/${c.id}`} prefetch={false} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, maxWidth: '100%', fontWeight: 600, color: 'var(--teal)' }}>
                  <span>{c.name}</span><ArrowUpRight size={13} style={{ flexShrink: 0 }} aria-hidden />
                </Link>
                <CompanyTag id={c.companyId} />
              </div>) },
            { key: 'taxId', label: t('taxId'), sort: (c) => c.taxId ?? '', render: (c) => <span className="num">{c.taxId || '—'}</span> },
            { key: 'type', label: clients('type'), sort: (c) => type(c.type), render: (c) => <span className="badge plain">{type(c.type)}</span> },
            { key: 'loc', label: t('location'), sort: (c) => c.city ?? '', render: (c) => [c.city, c.country].filter(Boolean).join(', ') || '—' },
          ]} />}
      {canCreate && <ClientDrawer open={adding} onClose={() => setAdding(false)} onDone={() => { void mutate(); onCreated(); }} />}
    </DirectorySection>
  );
}

function CompaniesTab() {
  const t = useTranslations('companies');
  const tc = useTranslations('common');
  const me = useMe();
  const toast = useToast();
  const errText = useErrorText();
  const { data, error, mutate } = useCompanies();
  const [editing, setEditing] = useState<Company | 'new' | null>(null);
  const { isVisible } = useModuleVisibility();
  const groupWide = !!me && !me.user.companyId;
  const prefs = usePrefs();
  const router = useRouter();
  if (error) return <ErrorState onRetry={() => mutate()} />;
  if (!data) return <LoadingCards n={4} />;
  const issuer = data.length === 1 ? data[0] : data.find((c) => c.id === (me?.user.companyId || prefs.companyId));
  const total = (k: 'projects' | 'contracts' | 'clients') => data.reduce((n, c) => n + c[k], 0);
  const toggle = async (c: Company) => {
    try { await api(`/companies/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); toast(tc('saved')); mutate(); } catch (e) { toast(errText(e), 'error'); }
  };
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard main label={t('kpiCompanies')} value={data.length} icon={Building2} note={t('activeCount', { n: data.filter((c) => c.active).length })} />
        <KpiCard label={t('kpiClients')} value={total('clients')} icon={Users} />
        <KpiCard label={t('kpiContracts')} value={total('contracts')} icon={FileSignature} />
        <KpiCard label={t('kpiProjects')} value={total('projects')} icon={FolderKanban} />
      </div>
      <DirectorySection title={t('title')} sub={t('sub')}
        action={groupWide && <button className="btn btn-ghost" onClick={() => setEditing('new')}><Plus size={16} />{t('new')}</button>}>
          <DataTable rows={data} csv="emisoras" search={(c) => [c.name, c.shortName, c.taxId, c.taxId.replace(/\D/g, ''), c.city].join(' ')} initialSort={{ key: 'name', dir: 1 }} onRow={(c) => setEditing(c)} cols={[
            { key: 'name', label: t('name'), sort: (c) => c.name, render: (c) => (
              <div className="co-row">
                <span className="co-mark">{c.billPrefix}</span>
                <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}><div style={{ fontWeight: 600 }}>{c.name}</div><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{c.shortName}</div></div>
              </div>) },
            { key: 'taxId', label: t('taxId'), sort: (c) => c.taxId, render: (c) => <span className="num" style={{ whiteSpace: 'nowrap' }}>{c.taxId}</span> },
            { key: 'loc', label: t('location'), hideSm: true, sort: (c) => c.city ?? '', render: (c) => <span>{[c.city, c.country].filter(Boolean).join(', ')}</span> },
            { key: 'records', label: t('records'), hideSm: true, align: 'r', sort: (c) => c.projects, render: (c) => (
              <span className="num" style={{ color: 'var(--muted)' }} title={`${t('kpiClients')} · ${t('kpiContracts')} · ${t('kpiProjects')}`}>{c.clients} · {c.contracts} · <b style={{ color: 'var(--ink)' }}>{c.projects}</b></span>) },
            { key: 'cur', label: t('baseCurrency'), hideSm: true, render: (c) => <span className="badge plain">{c.baseCurrency}</span> },
            { key: 'status', label: tc('status'), sort: (c) => (c.active ? 0 : 1), render: (c) => <Badge value={c.active ? 'teal' : 'berry'} label={c.active ? t('active') : t('inactive')} /> },
            { key: 'act', label: '', align: 'r', render: (c) => (
              <span style={{ display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                <button className="btn btn-ghost btn-sm" onClick={() => setEditing(c)}><Pencil size={14} />{tc('edit')}</button>
                {groupWide && c.active && isVisible('dashboard') && <button className="btn btn-ghost btn-sm" onClick={() => { prefs.setCompanyId(c.id); router.push('/'); }}><ArrowUpRight size={14} />{t('openCompany')}</button>}
                {groupWide && <button className="btn btn-quiet btn-sm" onClick={() => toggle(c)}>{c.active ? t('deactivate') : t('activate')}</button>}
              </span>) },
          ]} />
      </DirectorySection>
      {isVisible('clients') && <ClientDirectory issuer={issuer} onCreated={() => void mutate()} />}
      <CompanyForm company={editing} onClose={() => setEditing(null)} onDone={() => mutate()} />
    </>
  );
}

const blankCompany = (c?: Company | null) => ({
  name: c?.name ?? '', shortName: c?.shortName ?? '', taxId: c?.taxId ?? '', city: c?.city ?? '', country: c?.country ?? 'Colombia', address: c?.address ?? '',
  email: c?.email ?? '', phone: c?.phone ?? '', baseCurrency: (c?.baseCurrency ?? 'COP') as Currency, timezone: c?.timezone ?? 'America/Bogota',
  billPrefix: c?.billPrefix ?? '', paymentTermDays: String(c?.paymentTermDays ?? 30), taxInfo: c?.taxInfo ?? '', bankInfo: c?.bankInfo ?? '',
});

function CompanyForm({ company, onClose, onDone }: { company: Company | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('companies');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const tcur = useTranslations('enums.currency');
  const existing = company && company !== 'new' ? company : null;
  const f = useForm(blankCompany(existing));
  useEffect(() => { if (company) f.setValues(blankCompany(existing)); }, [company]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  // Instant feedback on the NIT check digit; the server checks it again.
  const nitError = v.taxId.trim().length > 5 && checkTaxId(v.taxId, v.country) ? te('invalidTaxId') : null;
  return (
    <Drawer open={!!company} onClose={onClose} width={680} title={existing ? t('edit') : t('new')} sub={existing?.name}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="company" className="btn btn-primary" disabled={f.busy || !!nitError}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="company" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          ...v, paymentTermDays: Number(v.paymentTermDays) || 0, billPrefix: v.billPrefix.toUpperCase(),
          city: v.city || null, address: v.address || null, email: v.email || null, phone: v.phone || null, taxInfo: v.taxInfo || null, bankInfo: v.bankInfo || null,
        };
        const ok = await f.submit(() => api(existing ? `/companies/${existing.id}` : '/companies', { method: existing ? 'PATCH' : 'POST', body }), existing ? tc('saved') : tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        <div className="label" style={{ color: 'var(--teal)' }}>{t('identity')}</div>
        <Field label={t('name')} error={f.errors.name}><input className="input" required autoFocus minLength={3} value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('shortName')} error={f.errors.shortName}><input className="input" required minLength={2} maxLength={40} value={v.shortName} onChange={(e) => f.set('shortName', e.target.value)} /></Field>
          <Field label={t('taxId')} hint={nitError ? undefined : t('taxIdHint')} error={nitError ?? f.errors.taxId}><input className="input num" required value={v.taxId} onChange={(e) => f.set('taxId', e.target.value)} placeholder="900.123.456-7" /></Field>
        </Grid>
        <Grid cols={3}>
          <Field label={t('city')} optional><input className="input" value={v.city} onChange={(e) => f.set('city', e.target.value)} /></Field>
          <Field label={t('country')}><input className="input" required value={v.country} onChange={(e) => f.set('country', e.target.value)} /></Field>
          <Field label={t('address')} optional><input className="input" value={v.address} onChange={(e) => f.set('address', e.target.value)} /></Field>
        </Grid>
        <div className="label" style={{ color: 'var(--teal)', marginTop: 4 }}>{t('contact')}</div>
        <Grid>
          <Field label={t('email')} optional error={f.errors.email}><input className="input" type="email" value={v.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
          <Field label={t('phone')} optional><input className="input" type="tel" value={v.phone} onChange={(e) => f.set('phone', e.target.value)} /></Field>
        </Grid>
        <div className="label" style={{ color: 'var(--teal)', marginTop: 4 }}>{t('billing')}</div>
        <Grid cols={4}>
          <Field label={t('billPrefix')} error={f.errors.billPrefix}><input className="input num" required maxLength={6} pattern="[A-Za-z0-9]{1,6}" value={v.billPrefix} onChange={(e) => f.set('billPrefix', e.target.value.toUpperCase())} placeholder="CC" /></Field>
          <Field label={t('paymentTerm')}><input className="input num" type="number" min={0} max={365} value={v.paymentTermDays} onChange={(e) => f.set('paymentTermDays', e.target.value)} /></Field>
          <Field label={t('baseCurrency')}><Select value={v.baseCurrency} onChange={(e) => f.set('baseCurrency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((c) => <option key={c} value={c}>{tcur(c)}</option>)}</Select></Field>
          <Field label={t('timezone')}><Select value={v.timezone} onChange={(e) => f.set('timezone', e.target.value)}>{['America/Bogota', 'America/Mexico_City', 'America/New_York'].map((z) => <option key={z}>{z}</option>)}</Select></Field>
        </Grid>
        <p className="sub" style={{ margin: '-8px 0 0' }}>{t('billPrefixHint')}</p>
        <Field label={t('taxInfo')} optional><input className="input" value={v.taxInfo} onChange={(e) => f.set('taxInfo', e.target.value)} placeholder="Responsable de IVA · Régimen ordinario" /></Field>
        <Field label={t('bankInfo')} optional hint={t('bankHint')}><textarea className="textarea" rows={2} value={v.bankInfo} onChange={(e) => f.set('bankInfo', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}

/* ───────── Group preferences ───────── */

function GroupTab() {
  const t = useTranslations('companies');
  const tc = useTranslations('common');
  const tcur = useTranslations('enums.currency');
  const me = useMe();
  const { data, error, mutate } = useSWR<GroupSettings>('/settings');
  const f = useForm({ orgName: '', baseCurrency: 'COP' as Currency, timezone: 'America/Bogota' });
  const { orgName, baseCurrency, timezone } = data ?? {};
  useEffect(() => {
    if (orgName && baseCurrency && timezone !== undefined) f.setValues({ orgName, baseCurrency, timezone });
  }, [orgName, baseCurrency, timezone]); // eslint-disable-line react-hooks/exhaustive-deps
  const locked = !!me?.user.companyId;
  if (error) return <ErrorState onRetry={() => mutate()} />;
  if (!data) return <LoadingCards n={1} />;
  return (
    <form className="card card-pad" style={{ display: 'grid', gap: 20, maxWidth: 760 }} onSubmit={async (e) => {
      e.preventDefault();
      if (await f.submit(() => api('/settings', { method: 'PUT', body: f.values }), tc('saved'))) mutate();
    }}>
      <div><h2 style={{ margin: 0, fontSize: 15 }}>{t('groupTitle')}</h2><p className="sub" style={{ margin: '3px 0 0' }}>{t('groupSub')}</p></div>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 18 }}>
        <Field label={t('groupName')} error={f.errors.orgName}><input className="input" required value={f.values.orgName} onChange={(e) => f.set('orgName', e.target.value)} /></Field>
        <Grid>
          <Field label={t('reportCurrency')}><Select disabled={locked} value={f.values.baseCurrency} onChange={(e) => f.set('baseCurrency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((c) => <option key={c} value={c}>{tcur(c)}</option>)}</Select></Field>
          <Field label={t('timezone')}><Select disabled={locked} value={f.values.timezone} onChange={(e) => f.set('timezone', e.target.value)}>{['America/Bogota', 'America/Mexico_City', 'America/New_York'].map((z) => <option key={z}>{z}</option>)}</Select></Field>
        </Grid>
      </fieldset>
      <FormError text={f.formError} />
      {!locked && <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></div>}
    </form>
  );
}

/* ───────── Reglas globales de alertas ───────── */

type RulesData = { rules: AlertRuleRow[]; digest: { enabled: boolean; hour: number } };

function AlertRulesTab() {
  const t = useTranslations('rules');
  const tev = useTranslations('enums.alertEvent');
  const tc = useTranslations('common');
  const toast = useToast();
  const errText = useErrorText();
  const refresh = useAlertsRefresh();
  const { data, error, mutate } = useSWR<RulesData>('/alert-rules');
  const [editing, setEditing] = useState<AlertRuleRow | 'new' | null>(null);
  const [sending, setSending] = useState(false);
  const [del, setDel] = useState<AlertRuleRow | null>(null);
  if (error) return <ErrorState onRetry={() => mutate()} />;
  if (!data) return <LoadingCards n={3} />;
  const done = () => { mutate(); refresh(); };
  const toggle = async (r: AlertRuleRow) => {
    try { await api(`/alert-rules/${r.id}`, { method: 'PATCH', body: { active: !r.active } }); toast(tc('saved')); done(); } catch (e) { toast(errText(e), 'error'); }
  };
  const remove = async (r: AlertRuleRow) => {
    try { await api(`/alert-rules/${r.id}`, { method: 'DELETE' }); toast(t('deleted')); setDel(null); done(); } catch (e) { toast(errText(e), 'error'); }
  };
  const send = async () => {
    setSending(true);
    try { const r = await api<{ sent: number }>('/alert-rules/digest/send', { body: {} }); toast(t('sentN', { n: r.sent })); } catch (e) { toast(errText(e), 'error'); } finally { setSending(false); }
  };
  const active = data.rules.filter((r) => r.active).length;
  return (
    <>
      <div className="grid-kpi" style={{ marginBottom: 18 }}>
        <KpiCard main label={t('kpiRules')} value={data.rules.length} icon={BellRing} note={t('kpiActive', { n: active })} />
        <KpiCard label={t('kpiDigest')} icon={Mail} value={<span style={{ fontSize: 17 }}>{data.digest.enabled ? t('digestOn') : t('digestOff')}</span>}
          note={data.digest.enabled ? t('digestAt', { hour: `${String(data.digest.hour).padStart(2, '0')}:00` }) : t('digestHint')}>
          {data.digest.enabled && <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} disabled={sending} onClick={send}><Send size={14} />{t('sendNow')}</button>}
        </KpiCard>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <p className="sub" style={{ margin: 0 }}>{t('lead')}</p>
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={16} />{t('new')}</button>
      </div>
      <DataTable<AlertRuleRow> rows={data.rules} onRow={setEditing} empty={t('empty')} pageSize={20}
        cols={[
          { key: 'name', label: t('name'), sort: (r) => r.name, render: (r) => <span style={{ fontWeight: 550, opacity: r.active ? 1 : 0.55 }}>{r.name}</span> },
          { key: 'event', label: t('event'), sort: (r) => r.event, render: (r) => tev(r.event) },
          { key: 'days', label: t('days'), align: 'r', sort: (r) => r.days, render: (r) => <span className="num">{r.days === 0 ? t('onDue') : t('daysBefore', { n: r.days })}</span> },
          { key: 'active', label: tc('status'), render: (r) => <Badge value={r.active ? 'teal' : 'plain'} label={r.active ? t('on') : t('off')} /> },
          { key: 'act', label: '', align: 'r', width: 190, render: (r) => (
            <span style={{ display: 'inline-flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
              <button className="btn btn-ghost btn-sm" onClick={() => toggle(r)}>{r.active ? t('turnOff') : t('turnOn')}</button>
              <button className="btn btn-ghost btn-sm" aria-label={tc('edit')} onClick={() => setEditing(r)}><Pencil size={14} /></button>
              <button className="btn btn-ghost btn-sm" aria-label={tc('delete')} onClick={() => setDel(r)}><Trash2 size={14} /></button>
            </span>
          ) },
        ]} />
      <p className="hint" style={{ marginTop: 12 }}>{t('note')}</p>
      <RuleForm value={editing} onClose={() => setEditing(null)} onDone={done} />
      <Dialog open={!!del} onClose={() => setDel(null)} title={t('deleteT')}
        footer={<><button className="btn btn-ghost" onClick={() => setDel(null)}>{tc('cancel')}</button><button className="btn btn-danger" onClick={() => del && remove(del)}><Trash2 size={15} />{tc('delete')}</button></>}>
        <p style={{ margin: 0 }}>{t('deleteAsk', { name: del?.name ?? '' })}</p>
      </Dialog>
    </>
  );
}

function RuleForm({ value, onClose, onDone }: { value: AlertRuleRow | 'new' | null; onClose(): void; onDone(): void }) {
  const t = useTranslations('rules');
  const tev = useTranslations('enums.alertEvent');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const edit = value && value !== 'new' ? value : null;
  const blank = () => ({ name: edit?.name ?? '', event: (edit?.event ?? 'RECEIVABLES') as AlertEvent, days: String(edit?.days ?? 0), active: edit?.active ?? true });
  const f = useForm(blank());
  const [key, setKey] = useState<string | null>(null);
  const k = value === 'new' ? 'new' : edit?.id ?? null;
  if (k !== key) { setKey(k); f.setValues(blank()); f.setFormError(null); }
  const v = f.values;
  return (
    <Drawer open={!!value} onClose={onClose} title={edit ? edit.name : t('new')} sub={t('formSub')}
      footer={<><button type="button" className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button className="btn btn-primary" form="rule" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="rule" style={{ display: 'grid', gap: 16 }} onSubmit={async (e) => {
        e.preventDefault();
        const days = Number(v.days);
        const rule = checkAlertRule({ name: v.name, days });
        if (rule) { f.setFormError(te(rule)); return; }
        const body = { name: v.name, event: v.event, days, active: v.active };
        const ok = await f.submit(() => api(edit ? `/alert-rules/${edit.id}` : '/alert-rules', { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
        if (ok) { onDone(); onClose(); }
      }}>
        <Field label={t('name')} error={f.errors.name}><input className="input" required minLength={3} value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('event')}><Select value={v.event} onChange={(e) => f.set('event', e.target.value as AlertEvent)}>{ALERT_EVENTS.map((x) => <option key={x} value={x}>{tev(x)}</option>)}</Select></Field>
          <Field label={t('days')} hint={t('daysHint')} error={f.errors.days}><input className="input num" inputMode="numeric" value={v.days} onChange={(e) => f.set('days', e.target.value.replace(/\D/g, ''))} /></Field>
        </Grid>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
          <input type="checkbox" checked={v.active} onChange={(e) => f.set('active', e.target.checked)} />{t('activeLabel')}
        </label>
        <p className="hint" style={{ margin: 0 }}>{t(`eventHint.${v.event}`)}</p>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
