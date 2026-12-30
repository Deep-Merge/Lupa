'use client';

import { useEffect } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import type { Currency } from '@lupa/core';
import { api } from '@/lib/api';
import { cleanMoney, useForm } from '@/lib/form';
import { groupedAmount } from '@/lib/contract-money';
import { useFmt } from '@/lib/providers';
import type { ClientRow, ContractRow, ProjectRow, ProjectStatus, Risk } from '@/lib/types';
import { MoneyInput } from './forms';
import { Drawer, Field, FormError, Grid } from './ui';
import { Select } from './select';
import { DateInput } from './date-input';

const STATUS: ProjectStatus[] = ['ACTIVE', 'PLANNING', 'PAUSED', 'CLOSED'];

/** Create or edit a project. Used here and on the project page. */
/** `preset` opens a new project already linked to a contract ("Crear proyecto vinculado"). */
export function ProjectDrawer({ open, onClose, onDone, project, preset }: { open: boolean; onClose(): void; onDone(id: string): void; project?: ProjectRow; preset?: ContractRow }) {
  const t = useTranslations('projects');
  const tc = useTranslations('common');
  const tcur = useTranslations('enums.currency');
  const tr = useTranslations('enums.risk');
  const ts = useTranslations('enums.projectStatus');
  const tk = useTranslations('contracts');
  const fmt = useFmt();
  const blank = () => ({
    clientId: project?.clientId ?? preset?.clientId ?? '', contractId: project?.contractId ?? preset?.id ?? '', code: project?.code ?? '', name: project?.name ?? preset?.name ?? '', description: project?.description ?? '',
    currency: (project?.currency ?? preset?.currency ?? 'COP') as Currency, amount: project?.amount ? project.amount.replace(/\.00$/, '') : '',
    costBudget: project?.costBudget && Number(project.costBudget) > 0 ? project.costBudget.replace(/\.00$/, '') : '',
    startDate: project?.startDate ?? preset?.startDate ?? '', endDate: project?.endDate ?? preset?.endDate ?? '',
    ownStart: !!project?.startDate, ownEnd: !!project?.endDate, ownName: !!project?.name,
    progress: project?.progress ?? 0, risk: (project?.risk ?? 'LOW') as Risk,
    status: (project?.status ?? (preset && preset.status !== 'ACTIVE' ? 'PLANNING' : 'ACTIVE')) as ProjectStatus,
  });
  const f = useForm(blank());
  useEffect(() => { if (open) f.setValues(blank()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: clients } = useSWR<ClientRow[]>(open ? '/clients' : null);
  const { data: contracts } = useSWR<ContractRow[]>(open ? '/contracts' : null);
  const v = f.values;
  const myContracts = contracts?.filter((c) => c.clientId === v.clientId) ?? [];
  const contract = myContracts.find((c) => c.id === v.contractId);
  // Only update suggestions. A manually entered or deliberately cleared field belongs to the user.
  const chooseContract = (id: string) => {
    const next = myContracts.find((c) => c.id === id);
    f.set('contractId', id);
    if (next) f.set('currency', next.currency);
    if (!v.ownStart) f.set('startDate', next?.startDate ?? '');
    if (!v.ownEnd) f.set('endDate', next?.endDate ?? '');
    if (!v.ownName) f.set('name', next?.name ?? '');
    if (!project && next && next.status !== 'ACTIVE' && v.status === 'ACTIVE') f.set('status', 'PLANNING');
  };
  const invalidDates = Boolean(v.startDate && v.endDate && v.endDate < v.startDate);
  const errors = useTranslations('errors');
  const available = contract ? Number(contract.available) + (project?.contractId === contract.id ? Number(project.amount ?? 0) : 0) : null;

  return (
    <Drawer open={open} onClose={onClose} title={project ? t('edit') : t('new')} width={560}
      footer={<><button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="proj" className="btn btn-primary" disabled={f.busy || invalidDates}>{f.busy ? tc('saving') : tc('save')}</button></>}>
      <form id="proj" style={{ display: 'grid', gap: 18 }} onSubmit={async (e) => {
        e.preventDefault();
        if (f.busy || invalidDates) return;
        const body = {
          clientId: v.clientId, contractId: v.contractId || null, code: v.code, name: v.name, description: v.description || null, currency: v.currency,
          amount: cleanMoney(v.amount, v.currency), costBudget: v.costBudget ? cleanMoney(v.costBudget, v.currency) : '0',
          startDate: v.startDate || null, endDate: v.endDate || null, progress: Number(v.progress), risk: v.risk, status: v.status,
        };
        const r = await f.submit(() => api<{ id: string }>(project ? `/projects/${project.id}` : '/projects', { method: project ? 'PATCH' : 'POST', body }), project ? tc('saved') : tc('created'));
        if (r) { onDone(project?.id ?? (r as { id: string }).id); onClose(); }
      }}>
        <Grid>
          <Field label={tc('client')} error={f.errors.clientId}>
            <Select required value={v.clientId} onChange={(e) => { if (e.target.value !== v.clientId) { f.set('clientId', e.target.value); chooseContract(''); } }}>
              <option value="" disabled>—</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label={tc('contract')} optional error={f.errors.contractId}>
            <Select value={v.contractId} onChange={(e) => chooseContract(e.target.value)}>
              <option value="">{t('noContract')}</option>{myContracts.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
            </Select>
          </Field>
        </Grid>
        <Grid>
          <Field label={tc('code')} error={f.errors.code}><input className="input" required value={v.code} onChange={(e) => f.set('code', e.target.value.toUpperCase())} placeholder="PGN-01" /></Field>
          <Field label={tc('currency')} error={f.errors.currency}>
            <Select value={v.currency} disabled={!!contract} onChange={(e) => f.set('currency', e.target.value as Currency)}>{(['COP', 'USD'] as const).map((c) => <option key={c} value={c}>{tcur(c)}</option>)}</Select>
          </Field>
        </Grid>
        <Field label={tc('name')} error={f.errors.name}><input className="input" required value={v.name} onChange={(e) => { f.set('ownName', true); f.set('name', e.target.value); }} /></Field>
        <Grid>
          <Field label={t('value')} error={f.errors.amount} hint={available !== null ? `${tk('available')}: ${fmt.money(available, v.currency)}` : undefined}><MoneyInput currency={v.currency} value={v.amount} displayValue={groupedAmount(v.amount, v.currency)} onChange={(x) => f.set('amount', x)} /></Field>
          <Field label={t('costBudget')} optional error={f.errors.costBudget}><MoneyInput currency={v.currency} value={v.costBudget} displayValue={groupedAmount(v.costBudget, v.currency)} onChange={(x) => f.set('costBudget', x)} /></Field>
        </Grid>
        <Grid>
          <Field label={t('start')} optional hint={contract && !v.ownStart && v.startDate ? t('dateFromContract') : undefined}>
            <DateInput value={v.startDate} onChange={(e) => { f.set('ownStart', true); f.set('startDate', e.target.value); }} />
          </Field>
          <Field label={t('end')} optional error={invalidDates ? errors('endBeforeStart') : f.errors.endDate} hint={contract && !v.ownEnd && v.endDate ? t('dateFromContract') : undefined}>
            <DateInput value={v.endDate} onChange={(e) => { f.set('ownEnd', true); f.set('endDate', e.target.value); }} />
          </Field>
        </Grid>
        <Grid>
          <Field label={tc('status')}><Select value={v.status} onChange={(e) => f.set('status', e.target.value as ProjectStatus)}>{STATUS.map((s) => <option key={s} value={s}>{ts(s)}</option>)}</Select></Field>
          <Field label={t('risk')}><Select value={v.risk} onChange={(e) => f.set('risk', e.target.value as Risk)}>{(['LOW', 'MEDIUM', 'HIGH'] as const).map((s) => <option key={s} value={s}>{tr(s)}</option>)}</Select></Field>
        </Grid>
        <Field label={<span style={{ display: 'flex', justifyContent: 'space-between' }}>{t('progress')}<b className="num">{v.progress}%</b></span>}>
          <input type="range" min={0} max={100} step={5} value={v.progress} onChange={(e) => f.set('progress', Number(e.target.value))} className="range" />
        </Field>
        <Field label={t('description')} optional><textarea className="textarea" rows={3} value={v.description} onChange={(e) => f.set('description', e.target.value)} /></Field>
        <FormError text={f.formError} />
      </form>
    </Drawer>
  );
}
