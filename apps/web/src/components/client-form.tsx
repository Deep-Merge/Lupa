'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import type { ClientType } from '@/lib/types';
import { Drawer, Field, FormError, Grid, Segmented } from './ui';
import { CompanyField } from './company';

export interface ClientFull {
  id: string; name: string; taxId: string | null; type: ClientType; sector: string | null; city: string | null; country: string | null;
  address: string | null; email: string | null; phone: string | null; notes: string | null;
}
export const CLIENT_TYPES = ['PUBLIC', 'PRIVATE', 'INTERNATIONAL'] as const;

export function ClientDrawer({ open, onClose, client, onDone, suggested }: {
  open: boolean; onClose(): void; client?: ClientFull; onDone(id: string): void;
  suggested?: { name: string; taxId?: string | null };
}) {
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.clientType');
  const blank = () => ({
    companyId: '', name: client?.name ?? suggested?.name ?? '', taxId: client?.taxId ?? suggested?.taxId ?? '', type: (client?.type ?? 'PRIVATE') as ClientType, sector: client?.sector ?? '', city: client?.city ?? '',
    country: client?.country ?? 'Colombia', address: client?.address ?? '', email: client?.email ?? '', phone: client?.phone ?? '', notes: client?.notes ?? '',
  });
  const f = useForm(blank());
  useEffect(() => { if (open) f.setValues(blank()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const intl = v.type === 'INTERNATIONAL';
  return (
    <Drawer open={open} onClose={onClose} title={client ? t('edit') : t('new')} width={580}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="cli" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="cli" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          ...(client ? {} : { companyId: v.companyId || null }), name: v.name, type: v.type, taxId: v.taxId || null, sector: v.sector || null, city: v.city || null,
          country: v.country || undefined, address: v.address || null, email: v.email || null, phone: v.phone || null, notes: v.notes || null,
        };
        const r = await f.submit(() => api<{ id: string }>(client ? `/clients/${client.id}` : '/clients', { method: client ? 'PATCH' : 'POST', body }), client ? tc('saved') : tc('created'));
        if (r) { onDone(client?.id ?? (r as { id: string }).id); onClose(); }
      }}>
        {!client && <CompanyField value={v.companyId} onChange={(id) => f.set('companyId', id)} error={f.errors.companyId} />}
        <Field label={t('type')}>
          <Segmented<ClientType> slide={false} value={v.type} onChange={(x) => { f.set('type', x); if (x !== 'INTERNATIONAL' && !v.country) f.set('country', 'Colombia'); }}
            options={CLIENT_TYPES.map((x) => ({ value: x, label: tt(x) }))} />
        </Field>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={v.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('taxId')} optional error={f.errors.taxId}><input className="input num" value={v.taxId} onChange={(e) => f.set('taxId', e.target.value)} placeholder={intl ? 'RFC / EIN / VAT' : '900.123.456-7'} /></Field>
          <Field label={t('sector')} optional><input className="input" value={v.sector} onChange={(e) => f.set('sector', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('city')} optional><input className="input" value={v.city} onChange={(e) => f.set('city', e.target.value)} /></Field>
          <Field label={t('country')} optional><input className="input" value={v.country} onChange={(e) => f.set('country', e.target.value)} /></Field>
        </Grid>
        <Field label={t('address')} optional><input className="input" value={v.address} onChange={(e) => f.set('address', e.target.value)} /></Field>
        <Grid>
          <Field label={t('email')} optional error={f.errors.email}><input className="input" type="email" value={v.email} onChange={(e) => f.set('email', e.target.value)} /></Field>
          <Field label={t('phone')} optional><input className="input num" value={v.phone} onChange={(e) => f.set('phone', e.target.value)} /></Field>
        </Grid>
        <Field label={tc('notes')} optional><textarea className="textarea" rows={3} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
