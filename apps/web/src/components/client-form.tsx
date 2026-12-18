'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { Drawer, Field, FormError, Grid } from './ui';
import { CompanyField } from './company';

export interface ClientFull { id: string; name: string; taxId: string | null; sector: string | null; city: string | null; address: string | null; notes: string | null }

export function ClientDrawer({ open, onClose, client, onDone }: { open: boolean; onClose(): void; client?: ClientFull; onDone(id: string): void }) {
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const blank = () => ({ companyId: '', name: client?.name ?? '', taxId: client?.taxId ?? '', sector: client?.sector ?? '', city: client?.city ?? '', address: client?.address ?? '', notes: client?.notes ?? '' });
  const f = useForm(blank());
  useEffect(() => { if (open) f.setValues(blank()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} title={client ? t('edit') : t('new')}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="cli" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="cli" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        const v = f.values;
        const body = { ...(client ? {} : { companyId: v.companyId || null }), name: v.name, taxId: v.taxId || null, sector: v.sector || null, city: v.city || null, address: v.address || null, notes: v.notes || null };
        const r = await f.submit(() => api<{ id: string }>(client ? `/clients/${client.id}` : '/clients', { method: client ? 'PATCH' : 'POST', body }), client ? tc('saved') : tc('created'));
        if (r) { onDone(client?.id ?? (r as { id: string }).id); onClose(); }
      }}>
        {!client && <CompanyField value={f.values.companyId} onChange={(id) => f.set('companyId', id)} error={f.errors.companyId} />}
        <Field label={tc('name')} error={f.errors.name}><input className="input" required autoFocus value={f.values.name} onChange={(e) => f.set('name', e.target.value)} /></Field>
        <Grid>
          <Field label={t('taxId')} optional><input className="input num" value={f.values.taxId} onChange={(e) => f.set('taxId', e.target.value)} placeholder="900.123.456-7" /></Field>
          <Field label={t('sector')} optional><input className="input" value={f.values.sector} onChange={(e) => f.set('sector', e.target.value)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('city')} optional><input className="input" value={f.values.city} onChange={(e) => f.set('city', e.target.value)} /></Field>
          <Field label={t('address')} optional><input className="input" value={f.values.address} onChange={(e) => f.set('address', e.target.value)} /></Field>
        </Grid>
        <Field label={tc('notes')} optional><textarea className="textarea" rows={3} value={f.values.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
