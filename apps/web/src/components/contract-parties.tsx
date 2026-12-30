'use client';

import { useTranslations } from 'next-intl';
import { Building2, CheckCircle2 } from 'lucide-react';
import type { ClientRow, ClientType, Company } from '@/lib/types';
import type { PartyDraft, PartyForm, PartyReview, ReviewedParty } from '@/lib/contract-import';
import { CLIENT_TYPES } from './client-form';
import { CompanyField } from './company';
import { Select } from './select';
import { Field, Grid } from './ui';
import s from './contract-import.module.css';

export function ContractParties({ company, form, review, canCreate, onChange }: {
  company?: Company;
  form: PartyForm;
  review: PartyReview;
  canCreate: boolean;
  onChange(value: PartyForm): void;
}) {
  const t = useTranslations('contractImport');
  const err = useTranslations('errors');
  const changeCompany = (companyId: string) => onChange({
    ...form, companyId, payer: { ...form.payer, choice: '' }, beneficiary: { ...form.beneficiary, choice: '' },
  });

  return (
    <section className={s.group}>
      <CompanyField value={form.companyId} onChange={changeCompany} />
      {company && !form.companyId && <div className={s.owner}><Building2 size={15} />{t('ownCompany', { name: company.name })}</div>}
      {!review ? <p className="err" role="alert">{err(company ? 'companyInactive' : 'companyRequired')}</p> : <>
        <Grid>
          <PartyEditor role="payer" clients={review.options} draft={form.payer} checked={review.payer}
            canCreate={canCreate} onChange={(payer) => onChange({ ...form, payer })} />
          {review.beneficiary && <PartyEditor role="beneficiary" clients={review.options} draft={form.beneficiary} checked={review.beneficiary}
            canCreate={canCreate} onChange={(beneficiary) => onChange({ ...form, beneficiary })} />}
        </Grid>
        {review.duplicate && <p role="alert" className="err">{err('beneficiaryIsPayer')}</p>}
        {review.payload && (!review.payer.client || (review.beneficiary && !review.beneficiary.client)) &&
          <p className="hint">{t('saveParties')}</p>}
      </>}
    </section>
  );
}

function PartyEditor({ role, clients, draft, checked, canCreate, onChange }: {
  role: 'payer' | 'beneficiary';
  clients: ClientRow[];
  draft: PartyDraft;
  checked: ReviewedParty;
  canCreate: boolean;
  onChange(value: PartyDraft): void;
}) {
  const t = useTranslations('contractImport');
  const label = useTranslations('contracts')(role);
  const company = useTranslations('companies');
  const errors = useTranslations('errors');
  const types = useTranslations('enums.clientType');
  const edit = (values: Partial<PartyDraft>) => onChange({ ...draft, choice: 'new', ...values });
  const { editing, client, error } = checked;
  const international = draft.type === 'INTERNATIONAL';
  const taxLabel = international ? t('internationalId') : company('taxId');

  return (
    <div className={s.group} data-party={role}>
      <Field label={label}>
        <Select aria-label={label} required value={editing ? 'new' : client?.id ?? ''}
          onChange={(e) => onChange({ ...draft, choice: e.target.value })}>
          <option value="" disabled>—</option>
          {canCreate && <option value="new">{t('createOnSave')}</option>}
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      {editing && <div className={s.panel}>
        <Field label={company('name')}>
          <input className="input" aria-label={company('name')} required minLength={2} maxLength={160} value={draft.name}
            onChange={(e) => edit({ name: e.target.value })} />
        </Field>
        <Field label={t('clientType')}>
          <Select aria-label={t('clientType')} value={draft.type} onChange={(e) => edit({ type: e.target.value as ClientType })}>
            {CLIENT_TYPES.map((type) => <option key={type} value={type}>{types(type)}</option>)}
          </Select>
        </Field>
        {international && <Field label={company('country')}>
          <input className="input" aria-label={company('country')} required minLength={2} maxLength={60} value={draft.country}
            onChange={(e) => edit({ country: e.target.value })} />
        </Field>}
        <Field label={taxLabel} optional>
          <input className="input num" aria-label={taxLabel} maxLength={40} value={draft.taxId}
            onChange={(e) => edit({ taxId: e.target.value })} />
        </Field>
        {!draft.taxId.trim() && !client && <p className={s.warn}>{t(international ? 'withoutTaxId' : 'withoutNit')}</p>}
      </div>}
      {error ? <p role="alert" className="err">{errors(error)}</p> : client && <div className={s.match}>
        <CheckCircle2 size={14} /><span>{editing ? t('willReuse', { name: client.name }) : t('existing')}
          {client.taxId && ' · ' + client.taxId}</span>
      </div>}
    </div>
  );
}
