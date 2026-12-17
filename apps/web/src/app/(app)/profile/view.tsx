'use client';

import { useEffect, useState } from 'react';
import { useSWRConfig } from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { Copy, Monitor, Moon, ShieldCheck, ShieldOff, Sun } from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { usePrefs, useToast } from '@/lib/providers';
import { useMe } from '@/components/shell';
import { Badge, Field, FormError, Grid, Item, PageHeader, Segmented, Stagger, ease } from '@/components/ui';

export default function Profile() {
  const t = useTranslations('profile');
  const tc = useTranslations('common');
  const tr = useTranslations('roles');
  const p = usePrefs();
  const me = useMe();
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const name = useForm({ name: '' });
  useEffect(() => { if (me) name.setValues({ name: me.user.name }); }, [me?.user.name]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!me) return null;
  return (
    <>
      <PageHeader title={t('title')} sub={`${me.user.email} · ${tr(me.user.role)}`} />
      <Stagger style={{ display: 'grid', gap: 18, maxWidth: 860 }}>
        <Item>
          <section className="card card-pad" style={{ display: 'grid', gap: 20 }}>
            <div className="card-t">{t('preferences')}</div>
            <form style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={async (e) => {
              e.preventDefault();
              const ok = await name.submit((v) => api('/auth/me', { method: 'PATCH', body: { name: v.name } }), tc('saved'));
              if (ok) mutate('/auth/me');
            }}>
              <div style={{ flex: '1 1 260px' }}><Field label={tc('name')} error={name.errors.name}><input className="input" minLength={2} value={name.values.name} onChange={(e) => name.set('name', e.target.value)} /></Field></div>
              <button className="btn btn-ghost" disabled={name.busy || name.values.name === me.user.name}>{tc('save')}</button>
            </form>
            <Grid>
              <div style={{ display: 'grid', gap: 8, justifyItems: 'start' }}><span className="label">{tc('language')}</span>
                <Segmented value={p.locale} onChange={(l) => { p.setLocale(l); mutate('/auth/me'); toast(l === 'es' ? 'Idioma: español' : 'Language: English'); }} options={[{ value: 'es', label: 'Español' }, { value: 'en', label: 'English' }]} />
              </div>
              <div style={{ display: 'grid', gap: 8, justifyItems: 'start' }}><span className="label">{t('theme')}</span>
                <Segmented value={p.theme} onChange={p.setTheme} options={[
                  { value: 'light', label: <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Sun size={14} />{tc('lightMode').split(' ')[0]}</span> },
                  { value: 'dark', label: <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Moon size={14} />{tc('darkMode').split(' ')[0]}</span> },
                  { value: 'system', label: <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Monitor size={14} />{t('system')}</span> },
                ]} />
              </div>
            </Grid>
          </section>
        </Item>
        <Item><Password /></Item>
        <Item><Mfa enabled={me.mfaEnabled} onChange={() => mutate('/auth/me')} /></Item>
      </Stagger>
    </>
  );
}

function Password() {
  const t = useTranslations('profile');
  const ta = useTranslations('auth');
  const tc = useTranslations('common');
  const f = useForm({ current: '', next: '', confirm: '' });
  return (
    <form className="card card-pad" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
      e.preventDefault();
      if (f.values.next !== f.values.confirm) { f.setFormError(ta('mismatch')); return; }
      const ok = await f.submit((v) => api('/auth/password', { body: { current: v.current, next: v.next } }), tc('saved'));
      if (ok) f.setValues({ current: '', next: '', confirm: '' });
    }}>
      <div className="card-t">{t('changePassword')}</div>
      <Grid cols={3}>
        <Field label={t('current')} error={f.errors.current}><input className="input" type="password" autoComplete="current-password" required value={f.values.current} onChange={(e) => f.set('current', e.target.value)} /></Field>
        <Field label={ta('newPassword')} hint={ta('resetText')} error={f.errors.next}><input className="input" type="password" autoComplete="new-password" minLength={10} required value={f.values.next} onChange={(e) => f.set('next', e.target.value)} /></Field>
        <Field label={ta('confirmPassword')}><input className="input" type="password" autoComplete="new-password" minLength={10} required value={f.values.confirm} onChange={(e) => f.set('confirm', e.target.value)} /></Field>
      </Grid>
      <FormError text={f.formError} />
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn btn-primary" disabled={f.busy}>{t('changePassword')}</button></div>
    </form>
  );
}

function Mfa({ enabled, onChange }: { enabled: boolean; onChange(): void }) {
  const t = useTranslations('profile');
  const ta = useTranslations('auth');
  const tc = useTranslations('common');
  const toast = useToast();
  const [step, setStep] = useState<'idle' | 'scan' | 'codes' | 'disable'>('idle');
  const [enroll, setEnroll] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const f = useForm({ code: '' });

  const start = () => f.submit(async () => {
    const r = await api<{ secret: string; uri: string }>('/auth/mfa/enroll', { method: 'POST' });
    const qr = await QRCode.toDataURL(r.uri, { margin: 1, width: 220, color: { dark: '#2b1c06', light: '#ffffff' } });
    setEnroll({ secret: r.secret, qr });
    f.set('code', '');
    setStep('scan');
  });

  return (
    <section className="card card-pad" style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <span style={{ width: 44, height: 44, borderRadius: 14, display: 'grid', placeItems: 'center', background: enabled ? 'var(--teal-soft)' : 'var(--bg-2)', color: enabled ? 'var(--teal)' : 'var(--muted)' }}>{enabled ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}</span>
        <div style={{ flex: 1 }}><div className="card-t">{t('mfa')}</div><div className="card-s">{ta('mfaText')}</div></div>
        <Badge value={enabled ? 'teal' : 'amber'} label={enabled ? t('mfaOn') : t('mfaOff')} />
        {step === 'idle' && (enabled
          ? <button className="btn btn-quiet" onClick={() => { f.set('code', ''); f.setFormError(null); setStep('disable'); }}>{t('mfaDisable')}</button>
          : <button className="btn btn-primary" disabled={f.busy} onClick={start}>{t('mfaEnable')}</button>)}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {step === 'scan' && enroll && (
          <motion.form key="scan" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.35, ease }} style={{ overflow: 'hidden' }}
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await f.submit((v) => api<{ recoveryCodes: string[] }>('/auth/mfa/confirm', { body: { code: v.code } }));
              if (r) { setCodes((r as { recoveryCodes: string[] }).recoveryCodes); setStep('codes'); onChange(); }
            }}>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center', paddingTop: 8 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={enroll.qr} alt="QR" width={180} height={180} style={{ borderRadius: 16, border: '1px solid var(--line)', background: '#fff', padding: 6 }} />
              <div style={{ flex: '1 1 260px', display: 'grid', gap: 14 }}>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--muted)' }}>{t('mfaScan')}</p>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{t('mfaSecret')}: <code className="num" style={{ color: 'var(--ink)', wordBreak: 'break-all' }}>{enroll.secret}</code></div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
                  <div style={{ width: 170 }}><Field label={ta('code')}><input className="input num otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={f.values.code} onChange={(e) => f.set('code', e.target.value.replace(/\D/g, ''))} /></Field></div>
                  <button className="btn btn-primary" disabled={f.busy || f.values.code.length !== 6}>{ta('verify')}</button>
                  <button type="button" className="btn btn-quiet" onClick={() => setStep('idle')}>{tc('cancel')}</button>
                </div>
                <FormError text={f.formError} />
              </div>
            </div>
          </motion.form>
        )}
        {step === 'codes' && (
          <motion.div key="codes" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} style={{ display: 'grid', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t('recovery')}</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
              {codes.map((c) => <code key={c} className="num" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--bg-2)', textAlign: 'center', letterSpacing: '.06em' }}>{c}</code>)}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-ghost" onClick={async () => { await navigator.clipboard.writeText(codes.join('\n')); toast(t('copied')); }}><Copy size={15} />{t('recoveryCopy')}</button>
              <button className="btn btn-primary" onClick={() => { setCodes([]); setStep('idle'); }}>{tc('close')}</button>
            </div>
          </motion.div>
        )}
        {step === 'disable' && (
          <motion.form key="dis" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden', display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await f.submit((v) => api('/auth/mfa/disable', { body: { code: v.code } }), tc('saved'));
              if (ok) { setStep('idle'); onChange(); }
            }}>
            <div style={{ width: 170 }}><Field label={ta('code')}><input className="input num otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={f.values.code} onChange={(e) => f.set('code', e.target.value.replace(/\D/g, ''))} /></Field></div>
            <button className="btn btn-danger" disabled={f.busy || f.values.code.length !== 6}>{t('mfaDisable')}</button>
            <button type="button" className="btn btn-quiet" onClick={() => setStep('idle')}>{tc('cancel')}</button>
            <div style={{ flexBasis: '100%' }}><FormError text={f.formError} /></div>
          </motion.form>
        )}
      </AnimatePresence>
    </section>
  );
}
