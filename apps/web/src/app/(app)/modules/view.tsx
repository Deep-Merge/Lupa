'use client';

import { useState } from 'react';
import { Info, LockKeyhole } from 'lucide-react';
import { useTranslations } from 'next-intl';
import useSWR from 'swr';
import { canManageModules, fixedModule, NAV, useMe } from '@/components/shell';
import { Empty, ErrorState, LoadingCards, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { useErrorText, useToast } from '@/lib/providers';
import type { GroupSettings } from '@/lib/types';
import styles from './modules.module.css';

type Key = (typeof NAV)[number]['items'][number]['key'];

export default function ModulesPage() {
  const nav = useTranslations('nav');
  const t = useTranslations('modules');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const me = useMe();
  const toast = useToast();
  const errorText = useErrorText();
  const { data, error, mutate } = useSWR<GroupSettings>('/settings');
  const [pending, setPending] = useState<Key | null>(null);

  if (me && !canManageModules(me)) return <Empty text={te('forbidden')} />;
  if (error && !data) return <ErrorState onRetry={() => mutate()} />;
  if (!me || !data) return <LoadingCards n={2} />;

  const visible = (key: Key) => fixedModule(key) || !data.hiddenModules.includes(key);
  const toggle = async (key: Key) => {
    if (pending || fixedModule(key)) return;
    const show = !visible(key);
    setPending(key);
    try {
      await mutate(api<GroupSettings>('/settings/modules', {
        method: 'PATCH', body: { key, visible: show },
      }), { revalidate: false });
      toast(t(show ? 'shown' : 'removed', { name: nav(key) }));
    } catch (err) {
      toast(errorText(err), 'error');
      void mutate();
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      <PageHeader title={nav('modules')} sub={t('subtitle')} />
      <p className={styles.note}><Info size={16} aria-hidden />{t('autoSave')}</p>
      <div className={styles.grid}>
        {[NAV.slice(0, 3), NAV.slice(3)].map((column) => (
          <div className={styles.column} key={column[0].group}>
            {column.map(({ group, items }) => (
              <section className="card" key={group} aria-labelledby={group}>
                <div className={styles.header}>
                  <h2 className="card-t" id={group}>{nav(group)}</h2>
                  <span className="card-s num">{t('count', { visible: items.filter((i) => visible(i.key)).length, total: items.length })}</span>
                </div>
                {items.map(({ key, icon: Icon }) => {
                  const on = visible(key);
                  const name = nav(key);
                  return (
                    <div className={styles.row} key={key}>
                      <Icon size={17} strokeWidth={1.8} aria-hidden />
                      <span className={styles.name}>{name}</span>
                      {fixedModule(key) ? (
                        <span className={styles.fixed}><LockKeyhole size={13} aria-hidden />{t('fixed')}</span>
                      ) : (
                        <button type="button" role="switch" aria-checked={on} aria-label={name}
                          aria-busy={pending === key} aria-disabled={!!pending}
                          className={styles.control} onClick={() => toggle(key)}>
                          <span aria-hidden>{pending === key ? tc('saving') : !on ? t('hidden') : ''}</span>
                          <span className={styles.track} aria-hidden />
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
