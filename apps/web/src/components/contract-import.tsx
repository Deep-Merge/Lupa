'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FileText, FileUp, LoaderCircle, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { useErrorText, useFmt, usePrefs } from '@/lib/providers';
import { formatContractWarning } from '@/lib/contract-money';
import { useModuleVisibility } from '@/lib/modules';
import type { ContractReading, Perspective } from '@/lib/contract-import';
import { Segmented } from './ui';
import s from './contract-import.module.css';

type Props = {
  dirty: boolean;
  disabled: boolean;
  reading: ContractReading | null;
  startDate: string;
  suggestedStart: boolean;
  onPickStart(): void;
  onPending(value: boolean): void;
  onResult(data: ContractReading, perspective: Perspective): void;
};

export function ContractImport({ dirty, disabled, reading, startDate, suggestedStart, onPickStart, onPending, onResult }: Props) {
  const t = useTranslations('contractImport');
  const tc = useTranslations('common');
  const tk = useTranslations('contracts');
  const te = useTranslations('errors');
  const errorText = useErrorText();
  const fmt = useFmt();
  const { locale } = usePrefs();
  const { isVisible } = useModuleVisibility();
  const plan = reading?.workPlan ?? [];
  const showTasks = isVisible('tasks');
  const componentCount = plan.reduce((sum, p) => sum + (p.components?.length ?? 0), 0);
  const activityCount = showTasks ? plan.reduce((sum, p) => sum + p.activities.length, 0) : 0;
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [view, setView] = useState<Perspective>('OWN');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => request.current?.abort(), []);

  const reset = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setError('');
    setFile(null);
    onPending(false);
  };
  const choose = (next?: File) => {
    if (!next || request.current) return;
    reset();
    if (!/\.pdf$/i.test(next.name) || !next.size || next.size > 10 * 1024 * 1024) {
      setError(te('contractPdfInvalid'));
      return;
    }
    setView('OWN');
    setFile(next);
    onPending(true);
  };
  const analyse = async () => {
    if (!file || request.current || disabled) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('perspective', view);
      const result = await api<ContractReading>('/contracts/import-pdf', { body, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!result || !Array.isArray(result.warnings)) {
        setError(te('contractPdfUnreadable'));
        return;
      }
      onResult(result, view);
      setFile(null);
      onPending(false);
    } catch (err) {
      if (!controller.signal.aborted) setError(errorText(err));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <div className={s.container}>
      <div className={s.row}>
        <h3 className="card-t">{tk('engagement')}</h3>
        <input hidden type="file" accept=".pdf,application/pdf" ref={input} onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = '';
        }} />
        <button type="button" className="btn btn-sm btn-accent" disabled={busy || disabled} onClick={() => input.current?.click()}>
          <FileUp size={15} />{t('import')}
        </button>
      </div>
      {file && <div className={s.panel} aria-busy={busy}>
        <div className={s.file}><FileText size={16} /><strong>{file.name}</strong></div>
        <div inert={busy}>
          <Segmented<Perspective> size="sm" slide={false} label={t('perspective')} value={view} onChange={setView}
            options={[{ value: 'OWN', label: t('own') }, { value: 'MAIN', label: tk('parent') }]} />
        </div>
        <p>{view === 'OWN' ? t('ownHint') : t('mainHint')}</p>
        {dirty && <p className={s.warn}>{view === 'OWN' ? t('replace') : t('replaceMain')}</p>}
        <div className={s.actions}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={reset}>{busy ? t('cancel') : tc('cancel')}</button>
          <button type="button" className="btn btn-sm btn-primary" aria-live="polite" disabled={busy || disabled} onClick={analyse}>
            {busy ? <LoaderCircle size={15} className={s.spin} /> : <Sparkles size={15} />}
            {busy ? t('reading') : t('analyse')}
          </button>
        </div>
      </div>}
      {error && <p role="alert" className="err">{error}</p>}
      {reading && !file && <div className={s.panel} role="status">
        <div className={s.file}><Sparkles size={15} /><strong>{t('review')}</strong></div>
        <dl className={s.parties}>
          <dt>{t('contractor')}</dt><dd>{reading.contractorName || t('unknown')}</dd>
          <dt>{t('payer')}</dt><dd>{reading.payerName || t('unknown')}{reading.payerTaxId && ' · ' + reading.payerTaxId}</dd>
          {(reading.engagement === 'SUBCONTRACT' || reading.beneficiaryName || reading.beneficiaryTaxId) && <>
            <dt>{t('beneficiary')}</dt><dd>{reading.beneficiaryName || t('unknown')}{reading.beneficiaryTaxId && ' · ' + reading.beneficiaryTaxId}</dd>
          </>}
          {reading.signatureDate && <><dt>{t('signature')}</dt><dd>{fmt.date(reading.signatureDate, 'long')}</dd></>}
          <dt>{t('executionStart')}</dt>
          <dd>
            <button type="button" className={s.dateLink} onClick={onPickStart}>
              {startDate ? fmt.date(startDate, 'long') : t(reading.startBasis === 'ACT' ? 'pickAct' : 'pickStart')}
            </button>
            {suggestedStart && <span className={s.suggestion}>{t('suggested')}</span>}
          </dd>
        </dl>
        {!reading.engagement && <p className={s.warn}>{t('checkMode')}</p>}
        {reading.warnings.map((w, i) => <p className={s.warn} key={i}>
          {formatContractWarning(w, reading.currency ?? reading.parentCurrency, locale)}
        </p>)}
        {isVisible('projects') && plan.length > 0 && <details className={s.plan}>
          <summary>
            {t('foundProjects', { n: plan.length })}
            {componentCount > 0 && <> · {t('componentCount', { n: componentCount })}</>}
            {activityCount > 0 && <> · {t('activityCount', { n: activityCount })}</>}
          </summary>
          {plan.map((p, i) => <div key={i}>
            <strong>{p.name}</strong>
            <p className="hint">{p.source}</p>
            {!!p.components?.length && <>
              <p className={s.section}>{t('components')}</p>
              <ul>{p.components.map((component) => <li key={component}>{component}</li>)}</ul>
            </>}
            {showTasks && p.activities.length > 0 && <>
              <p className={s.section}>{t('activities')}</p>
              <ul>{p.activities.map((a) => <li key={a}>{a}</li>)}</ul>
            </>}
          </div>)}
          <p className="hint">{t('planHint')}</p>
        </details>}
      </div>}
    </div>
  );
}
