'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { canWrite } from '@lupa/core';
import type { ClientRow } from '@/lib/types';
import { useMe } from '@/components/shell';
import { ClientDrawer } from '@/components/client-form';
import { DataTable, ErrorState, LoadingCards, PageHeader } from '@/components/ui';
import { CompanyTag } from '@/components/company';

export default function Clients() {
  const t = useTranslations('clients');
  const tc = useTranslations('common');
  const router = useRouter();
  const me = useMe();
  const { data, error, mutate } = useSWR<ClientRow[]>('/clients');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')}
        actions={me && canWrite(me.user.role, 'clients') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <DataTable rows={data} onRow={(c) => router.push(`/clients/${c.id}`)} search={(c) => `${c.name} ${c.taxId ?? ''} ${c.city ?? ''} ${c.sector ?? ''}`} initialSort={{ key: 'name', dir: 1 }}
          cols={[
            { key: 'name', label: tc('name'), sort: (c) => c.name, render: (c) => <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><span className="avatar">{c.name.replace(/[^A-Za-zÁÉÍÓÚÑ ]/g, '').split(' ').filter(Boolean).map((s) => s[0]).slice(0, 2).join('')}</span><div><b>{c.name}</b>{c.companyId && <div style={{ marginTop: 3 }}><CompanyTag id={c.companyId} /></div>}</div></div> },
            { key: 'tax', label: t('taxId'), render: (c) => <span className="num">{c.taxId ?? '—'}</span> },
            { key: 'sector', label: t('sector'), sort: (c) => c.sector ?? '', render: (c) => c.sector ?? '—' },
            { key: 'city', label: t('city'), sort: (c) => c.city ?? '', render: (c) => c.city ?? '—' },
            { key: 'k', label: t('contractsCount'), align: 'r', sort: (c) => c.contracts, render: (c) => <span className="num">{c.contracts}</span> },
            { key: 'p', label: t('projectsCount'), align: 'r', sort: (c) => c.projects, render: (c) => <span className="num">{c.projects}</span> },
          ]} />
      )}
      <ClientDrawer open={creating} onClose={() => setCreating(false)} onDone={(id) => { mutate(); router.push(`/clients/${id}`); }} />
    </>
  );
}
