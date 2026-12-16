'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError } from './api';
import { useErrorText, useToast } from './providers';

/**
 * Small form state: values, per-field errors (translated) and a submit that
 * shows the server's business-rule refusals in the user's language.
 */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const tErr = useTranslations('errors');
  const errText = useErrorText();
  const toast = useToast();

  const set = useCallback(<K extends keyof T>(k: K, v: T[K]) => {
    setValues((x) => ({ ...x, [k]: v }));
    setErrors((e) => {
      if (!e[k as string]) return e;
      const n = { ...e };
      delete n[k as string];
      return n;
    });
  }, []);

  const submit = useCallback(async (fn: (v: T) => Promise<unknown>, okText?: string) => {
    setBusy(true);
    setFormError(null);
    setErrors({});
    try {
      const r = await fn(values);
      if (okText) toast(okText);
      return r ?? true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'validation') {
        const fe: Record<string, string> = {};
        for (const f of e.fields) {
          const key = f.path.split('.')[0];
          fe[key] = tErr.has(f.message as never) ? tErr(f.message as never) : tErr('validation');
        }
        setErrors(fe);
        setFormError(tErr('validation'));
      } else {
        setFormError(errText(e));
      }
      return null;
    } finally {
      setBusy(false);
    }
  }, [values, toast, tErr, errText]);

  return { values, set, setValues, errors, busy, formError, submit, setFormError };
}

/** Accepts "14.000.000", "14000000" or "14,000,000.50" and returns a plain decimal string. */
export function cleanMoney(raw: string, currency: 'COP' | 'USD'): string {
  const s = raw.replace(/[^\d.,]/g, '');
  if (currency === 'COP') return s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
  return s.replace(/,/g, '');
}
