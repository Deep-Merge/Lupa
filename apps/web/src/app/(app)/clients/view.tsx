'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Building2, FolderKanban, Globe2, Landmark, Plus } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { useModuleVisibility } from '@/lib/modules';
import type { ClientRow, ClientType } from '@/lib/types';
import { useMe } from '@/components/shell';
import { CLIENT_TYPES, ClientDrawer } from '@/components/client-form';
import { Badge, DataTable, ErrorState, Item, KpiCard, LoadingCards, PageHeader, Segmented, Stagger } from '@/components/ui';
import { CompanyTag } from '@/components/company';

const TONE: Record<ClientType, string> = { PUBLIC: 'blue', PRIVATE: 'plain', INTERNATIONAL: 'amber' };

export default function Clients() {
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const tt = useTranslations('enums.clientType');
  const router = useRouter();
  const me = useMe();
  const { isVisible } = useModuleVisibility();
  const showClients = isVisible('clients');
  const { data, error, mutate } = useSWR<ClientRow[]>('/clients');
  const [creating, setCreating] = useState(false);
  const [type, setType] = useState<'ALL' | ClientType>('ALL');
  const rows = useMemo(() => (data ?? []).filter((c) => type === 'ALL' || c.type === type), [data, type]);
  const n = (x: ClientType) => data?.filter((c) => c.type === x).length ?? 0;
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')}
        actions={me && canWrite(me.user, 'clients') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiTotal')} value={<span className="num">{data.length}</span>} icon={Building2} note={`${t('kpiActive')}: ${data.filter((c) => c.projects > 0).length}`} /></Item>
            <Item><KpiCard label={t('kpiPublic')} value={<span className="num">{n('PUBLIC')}</span>} icon={Landmark} /></Item>
            <Item><KpiCard label={t('kpiPrivate')} value={<span className="num">{n('PRIVATE')}</span>} icon={FolderKanban} /></Item>
            <Item><KpiCard label={t('kpiIntl')} value={<span className="num">{n('INTERNATIONAL')}</span>} icon={Globe2} /></Item>
          </div>
          <Item>
            <DataTable rows={rows} onRow={showClients ? (c) => router.push(`/clients/${c.id}`) : undefined} search={(c) => `${c.name} ${c.taxId ?? ''} ${c.city ?? ''} ${c.sector ?? ''} ${c.country ?? ''}`} initialSort={{ key: 'name', dir: 1 }}
              toolbar={<Segmented<'ALL' | ClientType> size="sm" label={t('type')} value={type} onChange={setType}
                options={[{ value: 'ALL', label: tc('all'), count: data.length }, ...CLIENT_TYPES.map((x) => ({ value: x, label: tt(x), count: n(x) }))]} />}
              cols={[
                { key: 'name', label: tc('name'), sort: (c) => c.name, render: (c) => <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><span className="avatar">{c.name.replace(/[^A-Za-zÁÉÍÓÚÑ ]/g, '').split(' ').filter(Boolean).map((s) => s[0]).slice(0, 2).join('')}</span><div><b>{c.name}</b>{c.companyId && <div style={{ marginTop: 3 }}><CompanyTag id={c.companyId} /></div>}</div></div> },
                { key: 'type', label: t('type'), sort: (c) => c.type, render: (c) => <Badge value={TONE[c.type]} label={tt(c.type)} /> },
                { key: 'tax', label: t('taxId'), hideSm: true, render: (c) => <span className="num">{c.taxId ?? '—'}</span> },
                { key: 'city', label: t('city'), sort: (c) => `${c.country ?? ''} ${c.city ?? ''}`, render: (c) => [c.city, c.country !== 'Colombia' ? c.country : null].filter(Boolean).join(', ') || '—' },
                { key: 'k', label: t('contractsCount'), align: 'r', sort: (c) => c.contracts, render: (c) => <span className="num">{c.contracts}</span> },
                { key: 'p', label: t('projectsCount'), align: 'r', sort: (c) => c.projects, render: (c) => <span className="num">{c.projects}</span> },
              ]} />
          </Item>
        </Stagger>
      )}
      <ClientDrawer open={creating} onClose={() => setCreating(false)} onDone={(id) => { mutate(); if (showClients) router.push(`/clients/${id}`); }} />
    </>
  );
}
