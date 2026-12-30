'use client';

import { useDeferredValue, useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { useTranslations } from 'next-intl';
import { Download, Search } from 'lucide-react';
import { qs, withCompany } from '@/lib/api';
import { useFmt, usePrefs } from '@/lib/providers';
import { useCompanies, useMixed } from '@/components/company';
import { Empty, ErrorState, LoadingCards, PageHeader, Tabs } from '@/components/ui';

interface Entry { id: number; at: string; companyId: string | null; action: string; entity: string; entityId: string | null; summary: string | null; userName: string | null }

/** Module tabs → audit entities they cover. */
const MODULES = {
  all: '',
  clients: 'client,contact',
  contracts: 'contract',
  projects: 'project,document,documentFolder',
  billing: 'instalment,bill',
  payments: 'payment',
  costs: 'expense,teamMember',
  settings: 'user,role,company,settings',
} as const;
type Module = keyof typeof MODULES;

const TONE: Record<string, string> = { create: 'var(--green)', update: 'var(--blue)', delete: 'var(--berry)', invite: 'var(--teal)', upload: 'var(--teal)' };
const tone = (a: string) => TONE[a] ?? (a.startsWith('status:REVERSED') || a.includes('CANCELLED') ? 'var(--berry)' : a.startsWith('status') ? 'var(--gold)' : 'var(--muted)');

export default function Audit() {
  const t = useTranslations('audit');
  const tc = useTranslations('common');
  const tn = useTranslations('nav');
  const fmt = useFmt();
  const p = usePrefs();
  const mixed = useMixed();
  const { data: companies = [] } = useCompanies();
  const [mod, setMod] = useState<Module>('all');
  const [q, setQ] = useState('');
  const term = useDeferredValue(q.trim());
  const filter = { entity: MODULES[mod] || undefined, q: term.length >= 2 ? term : undefined };
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<Entry[]>((i, prev: Entry[] | null) => {
    if (prev && prev.length < 50) return null;
    return `/audit${qs({ ...filter, before: i === 0 ? undefined : prev![prev!.length - 1].id })}`;
  });
  const rows = data?.flat() ?? [];
  const done = data && data[data.length - 1]?.length < 50;
  const company = (id: string | null) => (id ? companies.find((c) => c.id === id)?.shortName ?? '—' : t('group'));
  const action = (a: string) => {
    const [k, v] = a.split(':');
    const label = t.has(`actions.${k}` as never) ? t(`actions.${k}` as never) : k;
    return v ? `${label} ${v}` : label;
  };
  const entity = (e: string) => (t.has(`entities.${e}` as never) ? t(`entities.${e}` as never) : e);
  const exportHref = withCompany(`/api/export/audit${qs({ lang: p.locale, ...filter })}`);
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={<a className="btn btn-ghost" href={exportHref}><Download size={16} />{tc('export')}</a>} />
      <div className="card" style={{ padding: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
          <Tabs<Module> value={mod} onChange={setMod} tabs={(Object.keys(MODULES) as Module[]).map((m) => ({ value: m, label: m === 'all' ? t('all') : tn(m) }))} />
          <label className="tb-search" style={{ cursor: 'text', minWidth: 240 }}>
            <Search size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchHint')} aria-label={t('searchHint')}
              style={{ border: 0, outline: 0, background: 'transparent', color: 'var(--ink)', font: 'inherit', width: '100%' }} />
          </label>
        </div>
        {error ? <div style={{ padding: 16 }}><ErrorState onRetry={() => mutate()} /></div> : !data ? <div style={{ padding: 16 }}><LoadingCards n={3} h={52} /></div> : rows.length === 0 ? <Empty text={tc('empty')} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl stack">
              <thead>
                <tr>
                  <th>{t('when')}</th>
                  {mixed && <th>{t('company')}</th>}
                  <th>{t('who')}</th>
                  <th>{t('module')}</th>
                  <th>{t('what')}</th>
                  <th>{t('detail')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td data-l={t('when')} className="num" style={{ whiteSpace: 'nowrap', color: 'var(--muted)', fontSize: 12.5 }}>{fmt.dateTime(r.at)}</td>
                    {mixed && <td data-l={t('company')}><span className={r.companyId ? 'co-tag' : 'perm'} style={{ margin: 0 }}>{company(r.companyId)}</span></td>}
                    <td data-l={t('who')} style={{ fontWeight: 550, whiteSpace: 'nowrap' }}>{r.userName ?? '—'}</td>
                    <td data-l={t('module')} style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{entity(r.entity)}</td>
                    <td data-l={t('what')} style={{ whiteSpace: 'nowrap' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><i style={{ width: 7, height: 7, borderRadius: 9, background: tone(r.action) }} />{action(r.action)}</span></td>
                    <td data-l={t('detail')} className="audit-summary" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.summary ?? ''}>{r.summary ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && !done && rows.length > 0 && <div style={{ display: 'grid', placeItems: 'center', padding: 14 }}><button className="btn btn-ghost btn-sm" disabled={isValidating} onClick={() => setSize(size + 1)}>{isValidating ? tc('loading') : t('loadMore')}</button></div>}
      </div>
    </>
  );
}
