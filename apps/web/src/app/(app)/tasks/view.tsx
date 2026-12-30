'use client';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { AlertTriangle, CheckCircle2, Circle, Loader, Plus } from 'lucide-react';
import { canWrite } from '@lupa/core';
import { todayBogota } from '@/lib/providers';
import type { TaskRow } from '@/lib/types';
import { useMe } from '@/components/shell';
import { ErrorState, Item, KpiCard, LoadingCards, PageHeader, Segmented, Stagger } from '@/components/ui';
import { Select } from '@/components/select';
import { TaskForm, TaskViews, ViewSwitch, taskKpis, type TaskView } from '@/components/tasks';

/** Activities across every project the user can reach (requirements §4.8). */
export default function Tasks() {
  const t = useTranslations('tasks');
  const me = useMe();
  const can = !!me && canWrite(me.user, 'tasks');
  const { data, error, mutate } = useSWR<TaskRow[]>('/tasks');
  // Pages under (app) render only in the browser, after the session check, so localStorage is available.
  const [view, setView] = useState<TaskView>(() => (localStorage.getItem('lupa-tasks-view') as TaskView | null) ?? 'list');
  const [project, setProject] = useState('');
  const [mine, setMine] = useState<'all' | 'mine'>('all');
  const [form, setForm] = useState<TaskRow | 'new' | null>(null);
  const today = todayBogota();
  const projects = useMemo(() => [...new Map((data ?? []).map((x) => [x.projectId, `${x.projectCode} · ${x.projectName}`])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data]);
  const rows = useMemo(() => (data ?? []).filter((x) => (!project || x.projectId === project) && (mine === 'all' || x.ownerId === me?.user.id)), [data, project, mine, me]);
  const k = taskKpis(rows, today);
  return (
    <>
      <PageHeader title={t('title')} sub={t('subtitle')} actions={can && <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} />{t('new')}</button>} />
      {error ? <ErrorState onRetry={() => mutate()} /> : !data ? <LoadingCards n={4} /> : (
        <Stagger style={{ display: 'grid', gap: 18 }}>
          <div className="grid-kpi">
            <Item><KpiCard main label={t('kpiPending')} icon={Circle} value={<span className="num">{k.pending}</span>} /></Item>
            <Item><KpiCard label={t('kpiInProgress')} icon={Loader} value={<span className="num">{k.progress}</span>} /></Item>
            <Item><KpiCard label={t('kpiOverdue')} icon={AlertTriangle} value={<span className="num" style={{ color: k.overdue ? 'var(--berry)' : undefined }}>{k.overdue}</span>} /></Item>
            <Item><KpiCard label={t('kpiDone')} icon={CheckCircle2} value={<span className="num">{k.done}</span>} /></Item>
          </div>
          <Item>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <ViewSwitch value={view} onChange={(v) => { setView(v); localStorage.setItem('lupa-tasks-view', v); }} />
              <div style={{ width: 'min(100%, 280px)', minWidth: 0 }}>
                <Select value={project} onChange={(e) => setProject(e.target.value)} aria-label={t('allProjects')}>
                  <option value="">{t('allProjects')}</option>{projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </Select>
              </div>
              <Segmented<'all' | 'mine'> size="sm" value={mine} onChange={setMine} options={[{ value: 'all', label: t('allProjects') }, { value: 'mine', label: t('mine') }]} />
            </div>
            <TaskViews view={view} rows={rows} showProject canEdit={can} onOpen={(x) => setForm(x)} onChanged={() => mutate()} />
          </Item>
        </Stagger>
      )}
      <TaskForm value={form} canEdit={can} onClose={() => setForm(null)} onDone={() => mutate()} />
    </>
  );
}
