'use client';

import { useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useTranslations } from 'next-intl';
import { Bell, EyeOff, Lock, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { AREAS, ROLE_PROFILES, allowedAccess, defaultAccess, type AccessLevel, type Role, type RoleAccess } from '@lupa/core';
import { NAV } from '@/components/shell';
import { Drawer, ErrorState, FormError, LoadingCards } from '@/components/ui';
import { api } from '@/lib/api';
import { useErrorText, useToast } from '@/lib/providers';
import type { GroupSettings } from '@/lib/types';
import s from './role-profiles.module.css';

type Profiles = Record<Role, RoleAccess>;
const endpoint = '/users/roles';
const levels: AccessLevel[] = ['none', 'view', 'write'];
const notifications: AccessLevel[] = ['none', 'write'];

// Modules is the group settings shortcut. Documents lives inside projects and contracts.
const groups = NAV.map(({ group, items }) => {
  const areas = items.filter((item) => item.key !== 'modules').map((item) => item.area);
  if (group === 'operations') areas.push('documents');
  return { group, areas };
});

export function RoleProfiles({ editable }: { editable: boolean }) {
  const t = useTranslations('users');
  const tr = useTranslations('roles');
  const tn = useTranslations('nav');
  const { data, error, mutate } = useSWR<Profiles>(endpoint);
  const { data: settings } = useSWR<GroupSettings>('/settings');
  const [editing, setEditing] = useState<Role | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const hidden = settings?.hiddenModules ?? [];
  if (error && !data) return <ErrorState onRetry={() => mutate()} />;
  if (!data) return <LoadingCards n={1} />;
  const close = () => {
    setEditing(null);
    opener.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <section className={`card ${s.profiles}`}>
        <header>
          <h2>{t('profiles')}</h2>
          <p className="sub">{t(editable ? 'profilesEdit' : 'profilesSub')}</p>
        </header>
        {ROLE_PROFILES.map(({ role, reach }) => {
          const access = data[role];
          return (
            <article key={role} className={s.profile}>
              <div className={s.details}>
                <h3>{tr(role)}</h3>
                <span className="badge plain">{t(`reach.${reach}`)}</span>
                {access.notifications === 'write' && <span className={s.alerts}><Bell size={12} />{t('ownAlerts')}</span>}
              </div>
              <div className={s.summary}>
                {(['write', 'view'] as const).map((level) => {
                  const areas = AREAS.filter((area) => area !== 'notifications' && access[area] === level);
                  return (
                    <div key={level}>
                      <span className="label">{t(level === 'write' ? 'edits' : 'sees')}</span>
                      <span className="perm-list">
                        {!areas.length && <span className={s.empty}>—</span>}
                        {areas.map((area) => (
                          <span key={area} className={level === 'write' ? 'perm w' : 'perm'} title={hidden.includes(area) ? t('hidden') : undefined}>
                            {tn(area)}{hidden.includes(area) && <EyeOff size={12} aria-label={t('hidden')} />}
                          </span>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
              {editable && <button type="button" className={`btn btn-ghost btn-sm ${s.edit}`} aria-label={`${t('editModules')} · ${tr(role)}`}
                aria-haspopup="dialog" onClick={(event) => { opener.current = event.currentTarget; setEditing(role); }}>
                <SlidersHorizontal />{t('editModules')}
              </button>}
            </article>
          );
        })}
      </section>
      {editable && editing && <RoleEditor key={editing} role={editing} access={data[editing]} hidden={hidden} close={close} />}
    </>
  );
}

function RoleEditor({ role, access, hidden, close }: { role: Role; access: RoleAccess; hidden: string[]; close(): void }) {
  const t = useTranslations('users');
  const tr = useTranslations('roles');
  const tn = useTranslations('nav');
  const tc = useTranslations('common');
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const errorText = useErrorText();
  const [draft, setDraft] = useState(access);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const defaults = defaultAccess(role);
  const changed = AREAS.some((area) => draft[area] !== access[area]);
  const isDefault = AREAS.every((area) => draft[area] === defaults[area]);

  const save = async () => {
    if (busy || !changed) return;
    setBusy(true);
    setError('');
    try {
      const profiles = await api<Profiles>(`${endpoint}/${role}`, { method: 'PATCH', body: { access: draft } });
      await mutate(endpoint, profiles, { revalidate: false });
      await mutate('/auth/me');
      toast(tc('saved'));
      close();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Drawer open width={740} onClose={() => { if (!busy) close(); }} title={`${t('editModules')} · ${tr(role)}`} sub={t('appliesToRole')}
      footer={<div className={s.footer}>
        <FormError text={error} />
        <div className={s.actions}>
          <button type="button" className={`btn btn-quiet ${s.reset}`} aria-label={t('restore')} title={t('restore')} disabled={busy || isDefault}
            onClick={() => { setDraft(defaults); setError(''); }}><RotateCcw /><span>{t('restore')}</span></button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>{tc('cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={busy || !changed} onClick={save}>{tc(busy ? 'saving' : 'save')}</button>
        </div>
      </div>}>
      <div className={s.note}><Lock size={14} /><span>{t('protectedLevels')}</span></div>
      {groups.map(({ group, areas }) => (
        <section className={s.group} key={group}>
          <h3>{tn(group)}</h3>
          {areas.map((area) => {
            const allowed = allowedAccess(role, area);
            const alerts = area === 'notifications';
            return (
              <div className={s.module} key={area}>
                <div className={s.name}>
                  <span>{tn(area)}{allowed.length === 1 && <Lock size={12} aria-label={t('fixed')} />}</span>
                  {hidden.includes(area) && <small><EyeOff size={12} />{t('hidden')}</small>}
                </div>
                <div className={s.options} role="radiogroup" aria-label={tn(area)}>
                  {(alerts ? notifications : levels).map((level) => (
                    <label key={level} title={!allowed.includes(level) ? t('protectedLevels') : undefined}>
                      <input type="radio" name={area} value={level} checked={draft[area] === level}
                        disabled={busy || !allowed.includes(level)}
                        onChange={() => { setDraft({ ...draft, [area]: level }); setError(''); }} />
                      <span>{alerts && level === 'write' ? t('enabled') : t(`access.${level}`)}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </Drawer>
  );
}
