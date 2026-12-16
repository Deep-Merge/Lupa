'use client';

import { useEffect } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import type { Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { ErrorState, Field, FormError, Grid, LoadingCards, PageHeader } from '@/components/ui';
import { Select } from '@/components/select';

interface Settings { orgName: string; taxId: string | null; address: string | null; city: string | null; email: string | null; phone: string | null; baseCurrency: Currency; timezone: string; billPrefix: string }

export default function SettingsPage() {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const tcur = useTranslations('enums.currency');
  const { data, error, mutate } = useSWR<Settings>('/settings');
  const f = useForm({ orgName: '', taxId: '', address: '', city: '', email: '', phone: '', baseCurrency: 'COP' as Currency, timezone: 'America/Bogota', billPrefix: 'CC' });
  useEffect(() => {
    if (data) f.setValues({ orgName: data.orgName ?? '', taxId: data.taxId ?? '', address: data.address ?? '', city: data.city ?? '', email: data.email ?? '', phone: data.phone ?? '', baseCurrency: data.baseCurrency, timezone: data.timezone, billPrefix: data.billPrefix });
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={2} /> : (
        <form className="card card-pad" style={{ display: 'grid', gap: 20, maxWidth: 820 }} onSubmit={async (e) => {
          e.preventDefault();
          const ok = await f.submit(() => api('/settings', { method: 'PUT', body: { ...v, taxId: v.taxId || null, address: v.address || null, city: v.city || null, email: v.email || null, phone: v.phone || null } }), tc('saved'));
          if (ok) mutate();
        }}>
          <Field label={t('orgName')} error={f.errors.orgName}><input className="input" required value={v.orgName} onChange={(e) => f.set('orgName', e.target.value)} /></Field>
          <Grid>
            <Field label={t('taxId')}><input className="input num" value={v.taxId} onChange={(e) => f.set('taxId', e.target.value)} /></Field>
            <Field label={t('city')}><input className="input" value={v.city} onChange={(e) => f.set('city', e.target.value)} /></Field>
          </Grid>
          <Field label={t('address')}><input className="input" value={v.address} onChange={(e) => f.set('address', e.target.value)} /></Field>
          <Grid>
            <Field label={t('email')} error={f.errors.email}><input className="input" type="email" value={v.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
            <Field label={t('phone')}><input className="input" type="tel" value={v.phone} onChange={(e) => f.set('phone', e.target.value)} /></Field>
          </Grid>
          <Grid cols={3}>
            <Field label={t('baseCurrency')}><Select value={v.baseCurrency} onChange={(e) => f.set('baseCurrency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((c) => <option key={c} value={c}>{tcur(c)}</option>)}</Select></Field>
            <Field label={t('timezone')}><Select value={v.timezone} onChange={(e) => f.set('timezone', e.target.value)}>{['America/Bogota', 'America/Mexico_City', 'America/New_York'].map((z) => <option key={z}>{z}</option>)}</Select></Field>
            <Field label={t('billPrefix')} error={f.errors.billPrefix}><input className="input num" required maxLength={8} value={v.billPrefix} onChange={(e) => f.set('billPrefix', e.target.value.toUpperCase())} /></Field>
          </Grid>
          <FormError text={f.formError} />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></div>
        </form>
      )}
    </>
  );
}
