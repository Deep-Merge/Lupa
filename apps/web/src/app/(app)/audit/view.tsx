'use client';

import useSWRInfinite from 'swr/infinite';
import { useTranslations } from 'next-intl';
import { useFmt } from '@/lib/providers';
import { Empty, ErrorState, Item, LoadingCards, PageHeader, Stagger } from '@/components/ui';

interface Entry { id: number; at: string; action: string; entity: string; entityId: string | null; summary: string | null; userName: string | null }

const TONE: Record<string, string> = { create: 'var(--teal)', update: 'var(--amber)', delete: 'var(--berry)', status: 'var(--teal)', invite: 'var(--teal)' };

export default function Audit() {
  const t = useTranslations('audit');
  const tc = useTranslations('common');
  const fmt = useFmt();
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<Entry[]>((i, prev: Entry[] | null) => {
    if (prev && prev.length < 50) return null;
    return i === 0 ? '/audit' : `/audit?before=${prev![prev!.length - 1].id}`;
  });
  const rows = data?.flat() ?? [];
  const done = data && data[data.length - 1]?.length < 50;
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : rows.length === 0 ? <div className="card"><Empty text={tc('empty')} /></div> : (
        <div className="card" style={{ padding: '8px 22px' }}>
          <Stagger>
            {rows.map((r) => (
              <Item key={r.id}>
                <div className="audit-row">
                  <span className="audit-dot" style={{ background: TONE[r.action] ?? 'var(--muted)' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14 }}><b>{r.userName ?? '—'}</b> <span style={{ color: 'var(--muted)' }}>· {r.action} · {r.entity}</span></div>
                    {r.summary && <div style={{ fontSize: 13, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.summary}</div>}
                  </div>
                  <span className="num" style={{ fontSize: 12.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{fmt.dateTime(r.at)}</span>
                </div>
              </Item>
            ))}
          </Stagger>
          {!done && <div style={{ display: 'grid', placeItems: 'center', padding: 14 }}><button className="btn btn-ghost btn-sm" disabled={isValidating} onClick={() => setSize(size + 1)}>{isValidating ? tc('loading') : t('loadMore')}</button></div>}
        </div>
      )}
    </>
  );
}
