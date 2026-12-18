'use client';

import { useEffect } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import { usePrefs } from '@/lib/providers';
import type { Company, Me } from '@/lib/types';
import { Select } from './select';
import { Field } from './ui';

export const useCompanies = () => useSWR<Company[]>('/companies', { revalidateOnFocus: false });
const useMeData = () => useSWR<Me>('/auth/me').data;

/** True when lists mix several companies, so each record shows which one it belongs to. */
export function useMixed() {
  const p = usePrefs();
  const me = useMeData();
  const { data } = useCompanies();
  return !p.companyId && !me?.user.companyId && (data?.length ?? 0) > 1;
}

/** Top bar: "All companies" or one company. A company-bound user sees their company, fixed. */
export function CompanySwitcher() {
  const t = useTranslations('companies');
  const p = usePrefs();
  const me = useMeData();
  const { data } = useCompanies();

  // A saved choice that no longer exists (or a bound user) falls back to the user's own scope.
  useEffect(() => {
    if (!data || !me) return;
    if (p.companyId && (me.user.companyId || !data.some((c) => c.id === p.companyId))) p.setCompanyId('');
  }, [data, me, p]);

  if (!data || !me) return null;
  if (me.user.companyId || data.length < 2) {
    const own = data.find((c) => c.id === (me.user.companyId ?? data[0]?.id));
    return own ? <span className="co-fixed" title={own.name}><Building2 size={14} />{own.shortName}</span> : null;
  }
  return (
    <Select className="co-switch" value={p.companyId} onChange={(e) => p.setCompanyId(e.target.value)} aria-label={t('company')} style={{ height: 34, width: 196, fontSize: 12.5 }}>
      <option value="">{t('all')}</option>
      {data.filter((c) => c.active || c.id === p.companyId).map((c) => <option key={c.id} value={c.id}>{c.shortName}</option>)}
    </Select>
  );
}

/** Small company label on a record, shown only in the "all companies" view. */
export function CompanyTag({ id }: { id: string | null | undefined }) {
  const mixed = useMixed();
  const { data } = useCompanies();
  if (!mixed || !id) return null;
  const c = data?.find((x) => x.id === id);
  return c ? <span className="co-tag" title={c.name}>{c.shortName}</span> : null;
}

/**
 * Company picker for new records: only shown when "all companies" is selected and the user is group-wide.
 * Otherwise the record goes to the selected (or the user's) company, and the API checks it.
 */
export function CompanyField({ value, onChange, error }: { value: string; onChange(id: string): void; error?: string | null }) {
  const t = useTranslations('companies');
  const p = usePrefs();
  const me = useMeData();
  const { data } = useCompanies();
  const needed = !p.companyId && !me?.user.companyId && (data?.length ?? 0) > 1;
  useEffect(() => {
    if (!needed && value) onChange('');
  }, [needed, value, onChange]);
  if (!needed) return null;
  return (
    <Field label={t('company')} error={error}>
      <Select required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>{t('choose')}</option>
        {data!.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
    </Field>
  );
}
