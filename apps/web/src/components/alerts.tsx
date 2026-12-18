'use client';

import Link from 'next/link';
import { useSWRConfig } from 'swr';
import { useTranslations } from 'next-intl';
import {
  AlertTriangle, CalendarClock, CheckCheck, ClipboardCheck, Circle, FileWarning, HandCoins, KeyRound, LifeBuoy, ListChecks, ReceiptText, type LucideIcon,
} from 'lucide-react';
import type { Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { useErrorText, useFmt, useToast } from '@/lib/providers';
import type { Alert, AlertKind } from '@/lib/types';
import { CompanyTag } from './company';

export const ALERT_ICON: Record<AlertKind, LucideIcon> = {
  overdue: AlertTriangle, dueSoon: CalendarClock, toBill: ReceiptText, billObserved: AlertTriangle, missingDoc: FileWarning,
  taskOverdue: ListChecks, taskDueSoon: ListChecks, ticketOverdue: LifeBuoy,
  licenceExpired: KeyRound, licenceExpiring: KeyRound, orderPending: ClipboardCheck, commitmentBroken: HandCoins,
};

/** The headline of an alert, with its days where they matter. */
export function useAlertTitle() {
  const t = useTranslations('alerts');
  const tc = useTranslations('common');
  return (a: Pick<Alert, 'kind' | 'days'>) => t(a.kind, { days: tc('days', { n: a.days ?? 0 }) });
}

/** Refreshes every alert count and list after a read-state change. */
export function useAlertsRefresh() {
  const { mutate } = useSWRConfig();
  return () => mutate((k) => typeof k === 'string' && (k.startsWith('/notifications') || k.startsWith('/dashboard')));
}

export function AlertRow({ a, currency, toggle }: { a: Alert; currency: Currency; toggle?: boolean }) {
  const t = useTranslations('notifications');
  const title = useAlertTitle();
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const refresh = useAlertsRefresh();
  const Icon = ALERT_ICON[a.kind];
  const hot = a.severity === 'high';
  const flip = async () => {
    try { await api('/notifications/read', { body: { keys: [a.key], read: !a.read } }); refresh(); } catch (e) { toast(errText(e), 'error'); }
  };
  return (
    <div className={`alert-row${a.read ? ' read' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <Link href={a.href} className="plain" style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}
        onClick={() => { if (!a.read) api('/notifications/read', { body: { keys: [a.key] } }).then(refresh).catch(() => undefined); }}>
        <span className={`alert-ico ${a.severity}`}><Icon size={16} strokeWidth={1.8} /></span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: a.read ? 500 : 650 }}>
            {!a.read && <i className="unread-dot" aria-label={t('unread')} />}{title(a)}
          </span>
          <span style={{ display: 'block', fontSize: 13, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <CompanyTag id={a.companyId} />{a.projectName} · {a.label}{a.date ? ` · ${fmt.date(a.date)}` : ''}
          </span>
        </span>
        {a.amount && <span className="num" style={{ fontSize: 13.5, fontWeight: 600, color: hot ? 'var(--berry)' : 'var(--ink)', whiteSpace: 'nowrap' }}>{fmt.compact(a.amount, a.currency ?? currency)}</span>}
      </Link>
      {toggle && (
        <button className="btn btn-quiet btn-icon btn-sm" onClick={flip} title={a.read ? t('markUnread') : t('markRead')} aria-label={a.read ? t('markUnread') : t('markRead')}>
          {a.read ? <Circle size={14} /> : <CheckCheck size={15} />}
        </button>
      )}
    </div>
  );
}
