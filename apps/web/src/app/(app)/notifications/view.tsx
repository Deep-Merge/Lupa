'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { CheckCheck, CheckCircle2, Mail } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useErrorText, usePrefs, useToast } from '@/lib/providers';
import type { Alert, AlertEvent } from '@/lib/types';
import { AlertRow, useAlertsRefresh } from '@/components/alerts';
import { ErrorState, Fade, Item, KpiCard, LoadingCards, PageHeader, Segmented, Stagger, Tabs } from '@/components/ui';

type Tab = 'unread' | 'read' | 'all';
type Ev = AlertEvent | 'DOCUMENTS' | 'ALL';

export default function Notifications() {
  const t = useTranslations('notifications');
  const tev = useTranslations('enums.alertEvent');
  const p = usePrefs();
  const toast = useToast();
  const errText = useErrorText();
  const refresh = useAlertsRefresh();
  const [tab, setTab] = useState<Tab>('unread');
  const [ev, setEv] = useState<Ev>('ALL');
  const [busy, setBusy] = useState(false);
  const { data, error, mutate } = useSWR<Alert[]>(`/notifications${qs({ cutoff: p.cutoff })}`);
  const { data: digest } = useSWR<{ enabled: boolean; count: number }>('/notifications/digest');
  const all = useMemo(() => data ?? [], [data]);
  const unread = all.filter((a) => !a.read);
  const byTab = tab === 'unread' ? unread : tab === 'read' ? all.filter((a) => a.read) : all;
  const rows = ev === 'ALL' ? byTab : byTab.filter((a) => (a.event ?? 'DOCUMENTS') === ev);
  const events: Ev[] = ['ALL', 'RECEIVABLES', 'TASKS', 'LICENCES', 'ORDERS', 'COMMITMENTS', 'DOCUMENTS'];
  const high = unread.filter((a) => a.severity === 'high').length;

  const readAll = async () => {
    setBusy(true);
    try { await api(`/notifications/read-all${qs({ cutoff: p.cutoff })}`, { body: {} }); toast(t('allRead')); refresh(); mutate(); } catch (e) { toast(errText(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={unread.length > 0 && <button className="btn btn-primary" disabled={busy} onClick={readAll}><CheckCheck size={16} />{t('markAll')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={3} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiUnread')} value={<span className="num" style={{ color: unread.length ? 'var(--amber)' : undefined }}>{unread.length}</span>} note={t('kpiTotal', { n: all.length })} /></Item>
            <Item><KpiCard label={t('kpiHigh')} value={<span className="num" style={{ color: high ? 'var(--berry)' : undefined }}>{high}</span>} note={t('kpiHighNote')} /></Item>
            <Item><KpiCard label={t('kpiDigest')} icon={Mail} value={<span style={{ fontSize: 17 }}>{digest?.enabled ? t('digestOn') : t('digestOff')}</span>} note={digest?.enabled ? t('digestOnNote', { n: digest.count }) : t('digestOffNote')} /></Item>
          </div>
          <Item>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
              <Tabs<Tab> value={tab} onChange={setTab} tabs={[
                { value: 'unread', label: t('tabUnread'), count: unread.length || undefined },
                { value: 'read', label: t('tabRead'), count: all.length - unread.length || undefined },
                { value: 'all', label: t('tabAll'), count: all.length || undefined },
              ]} />
            </div>
            <div style={{ overflowX: 'auto', marginBottom: 12 }} className="thin">
              <Segmented<Ev> size="sm" value={ev} onChange={setEv} options={events.map((e) => ({ value: e, label: e === 'ALL' ? t('allEvents') : tev(e), count: byTab.filter((a) => e === 'ALL' || (a.event ?? 'DOCUMENTS') === e).length }))} />
            </div>
            <Fade k={tab + ev}>
              <div className="card" style={{ padding: 8 }}>
                {rows.length === 0 ? (
                  <div style={{ display: 'grid', placeItems: 'center', gap: 10, padding: '44px 0', color: 'var(--muted)' }}><CheckCircle2 color="var(--teal)" />{tab === 'unread' ? t('emptyUnread') : t('empty')}</div>
                ) : rows.map((a) => <AlertRow key={a.key} a={a} currency={p.currency} toggle />)}
              </div>
            </Fade>
            <p className="hint" style={{ marginTop: 12 }}>{t('rulesHint')}</p>
          </Item>
        </Stagger>
      )}
    </>
  );
}
