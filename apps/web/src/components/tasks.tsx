'use client';

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { CalendarRange, GitBranch, LayoutGrid, List, Trash2 } from 'lucide-react';
import { TASK_PRIORITIES, TASK_STATUSES, type TaskPriority, type TaskStatus } from '@lupa/core';
import { api } from '@/lib/api';
import { useForm } from '@/lib/form';
import { useModuleVisibility } from '@/lib/modules';
import { todayBogota, useErrorText, useFmt, useToast } from '@/lib/providers';
import type { MemberRow, ProjectDetail, ProjectRow, TaskRow } from '@/lib/types';
import { Badge, DataTable, Dialog, Drawer, Field, FormError, Grid, Progress, Segmented } from './ui';
import { Select } from './select';
import { DateInput } from './date-input';
import styles from './operations.module.css';

export type TaskView = 'list' | 'board' | 'gantt';
const BOARD: TaskStatus[] = ['PENDING', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE'];
export const STATUS_TONE: Record<TaskStatus, string> = { PENDING: 'plain', IN_PROGRESS: 'blue', BLOCKED: 'berry', REVIEW: 'amber', DONE: 'teal', CANCELLED: 'plain' };
const PRIO_TONE: Record<TaskPriority, string> = { LOW: 'plain', MEDIUM: 'blue', HIGH: 'amber', CRITICAL: 'berry' };
const open = (t: TaskRow) => t.status !== 'DONE' && t.status !== 'CANCELLED';
export const isOverdue = (t: TaskRow, today: string) => open(t) && !!t.dueDate && t.dueDate < today;

/** Pending / in progress / overdue / done counts for the KPI row. */
export function taskKpis(rows: TaskRow[], today: string) {
  return {
    pending: rows.filter((t) => t.status === 'PENDING').length,
    progress: rows.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'REVIEW' || t.status === 'BLOCKED').length,
    overdue: rows.filter((t) => isOverdue(t, today)).length,
    done: rows.filter((t) => t.status === 'DONE').length,
  };
}

export function ViewSwitch({ value, onChange }: { value: TaskView; onChange(v: TaskView): void }) {
  const t = useTranslations('tasks');
  const o = (v: TaskView, I: typeof List, l: string) => ({ value: v, label: <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><I size={13} />{l}</span> });
  return <Segmented<TaskView> size="sm" value={value} onChange={onChange} options={[o('list', List, t('list')), o('board', LayoutGrid, t('board')), o('gantt', CalendarRange, t('gantt'))]} />;
}

/** One set of tasks in the chosen view. */
export function TaskViews({ view, rows, showProject, canEdit, onOpen, onChanged }: { view: TaskView; rows: TaskRow[]; showProject?: boolean; canEdit: boolean; onOpen(t: TaskRow): void; onChanged(): void }) {
  const t = useTranslations('tasks');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.taskStatus');
  const tp = useTranslations('enums.priority');
  const fmt = useFmt();
  const today = todayBogota();
  if (view === 'board') return <Board rows={rows} canEdit={canEdit} onOpen={onOpen} onChanged={onChanged} showProject={showProject} />;
  if (view === 'gantt') return <Gantt rows={rows} onOpen={onOpen} showProject={showProject} />;
  return (
    <DataTable rows={rows} onRow={onOpen} search={(x) => `${x.title} ${x.ownerName ?? ''} ${x.projectName ?? ''} ${x.projectCode ?? ''}`} initialSort={{ key: 'due', dir: 1 }} empty={t('empty')} pageSize={15}
      cols={[
        { key: 'title', label: t('taskTitle'), sort: (x) => x.title, render: (x) => (
          <div><div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>{x.title}{x.dependsOnId && <GitBranch size={12} style={{ color: 'var(--muted)' }} aria-label={t('dependsOn')} />}</div>
            {showProject && <div className="num" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{x.projectCode} · {x.projectName}</div>}</div>
        ) },
        { key: 'owner', label: t('owner'), hideSm: true, sort: (x) => x.ownerName ?? '', render: (x) => x.ownerName ?? '—' },
        { key: 'prio', label: t('priority'), sort: (x) => TASK_PRIORITIES.indexOf(x.priority), render: (x) => <Badge value={PRIO_TONE[x.priority]} label={tp(x.priority)} /> },
        { key: 'due', label: t('due'), sort: (x) => x.dueDate ?? '9999', render: (x) => <span className="num" style={{ color: isOverdue(x, today) ? 'var(--berry)' : undefined }}>{fmt.date(x.dueDate)}</span> },
        { key: 'prog', label: t('progress'), width: 130, sort: (x) => x.progress, render: (x) => <div style={{ display: 'grid', gap: 4 }}><Progress value={x.progress} /><span className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>{x.progress}% · {tc('of')} {Number(x.weight)}</span></div> },
        { key: 'status', label: tc('status'), sort: (x) => TASK_STATUSES.indexOf(x.status), render: (x) => <Badge value={isOverdue(x, today) ? 'berry' : STATUS_TONE[x.status]} label={isOverdue(x, today) ? `${ts(x.status)} · ${t('overdue')}` : ts(x.status)} /> },
      ]} />
  );
}

/* ───────── Kanban ───────── */

function Board({ rows, canEdit, onOpen, onChanged, showProject }: { rows: TaskRow[]; canEdit: boolean; onOpen(t: TaskRow): void; onChanged(): void; showProject?: boolean }) {
  const t = useTranslations('tasks');
  const ts = useTranslations('enums.taskStatus');
  const tp = useTranslations('enums.priority');
  const fmt = useFmt();
  const toast = useToast();
  const errText = useErrorText();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [local, setLocal] = useState(rows);
  const [seen, setSeen] = useState(rows);
  if (seen !== rows) { setSeen(rows); setLocal(rows); } // new server rows replace the optimistic copy
  const today = todayBogota();
  const move = async (x: TaskRow, s: TaskStatus) => {
    if (x.status === s) return;
    setLocal((ls) => ls.map((r) => (r.id === x.id ? { ...r, status: s, progress: s === 'DONE' ? 100 : s === 'PENDING' ? 0 : r.progress } : r)));
    try { await api(`/tasks/${x.id}`, { method: 'PATCH', body: { status: s } }); toast(t('moved', { status: ts(s) })); } catch (e) { toast(errText(e), 'error'); } finally { onChanged(); }
  };
  return (
    <div className="kb thin" role="list">
      {BOARD.map((s) => {
        const mine = local.filter((x) => x.status === s);
        return (
          <section key={s} role="listitem" aria-label={ts(s)} className={`kb-col${over === s ? ' over' : ''}${s === 'DONE' ? ' won' : s === 'BLOCKED' ? ' lost' : ''}`}
            onDragOver={(e) => { if (!canEdit || !drag) return; e.preventDefault(); setOver(s); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); const x = local.find((r) => r.id === e.dataTransfer.getData('text/plain')); setDrag(null); if (x) move(x, s); }}>
            <div className="kb-head"><span className="kb-dot" /><span className="kb-name">{ts(s)}</span><span className="kb-count">{mine.length}</span></div>
            <AnimatePresence initial={false}>
              {mine.map((x) => (
                <motion.button key={x.id} layout type="button" draggable={canEdit} className={`kb-card${drag === x.id ? ' dragging' : ''}`} onClick={() => onOpen(x)}
                  initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: 'spring', stiffness: 480, damping: 38 }}
                  {...({ onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', x.id); e.dataTransfer.effectAllowed = 'move'; setDrag(x.id); }, onDragEnd: () => { setDrag(null); setOver(null); } } as object)}>
                  <span className="kb-card-t">{x.title}</span>
                  {showProject && <span className="kb-card-s num">{x.projectCode} · {x.projectName}</span>}
                  <span className="kb-card-f"><Badge value={PRIO_TONE[x.priority]} label={tp(x.priority)} /><span className="num" style={{ color: isOverdue(x, today) ? 'var(--berry)' : undefined }}>{fmt.date(x.dueDate)}</span></span>
                  <span className="kb-prob" aria-hidden><i style={{ transform: `scaleX(${x.progress / 100})` }} /></span>
                  <span className="kb-card-f"><span>{x.ownerName ?? '—'}</span><span className="num">{x.progress}%</span></span>
                </motion.button>
              ))}
            </AnimatePresence>
            {mine.length === 0 && <div className="kb-empty">—</div>}
          </section>
        );
      })}
    </div>
  );
}

/* ───────── Gantt ("Cronograma"): plain positioned bars, cheap enough for hundreds of rows ───────── */

const DAY = 86_400_000;
const toN = (d: string) => Date.parse(d + 'T12:00:00Z') / DAY;

function Gantt({ rows, onOpen, showProject }: { rows: TaskRow[]; onOpen(t: TaskRow): void; showProject?: boolean }) {
  const t = useTranslations('tasks');
  const fmt = useFmt();
  const today = todayBogota();
  const dated = useMemo(() => rows.filter((x) => x.startDate || x.dueDate).sort((a, b) => (a.startDate ?? a.dueDate!).localeCompare(b.startDate ?? b.dueDate!)), [rows]);
  const undated = rows.length - dated.length;
  const range = useMemo(() => {
    if (!dated.length) return null;
    const starts = dated.map((x) => toN(x.startDate ?? x.dueDate!));
    const ends = dated.map((x) => toN(x.dueDate ?? x.startDate!));
    const from = Math.min(...starts, toN(today)) - 3;
    const to = Math.max(...ends, toN(today)) + 4;
    return { from, days: to - from };
  }, [dated, today]);
  const scroller = useRef<HTMLDivElement>(null);
  const pxDay = range ? Math.max(6, Math.min(28, 1100 / range.days)) : 10;
  // Start scrolled to just before today.
  useEffect(() => {
    if (range && scroller.current) scroller.current.scrollLeft = Math.max(0, (toN(today) - range.from - 7) * pxDay);
  }, [range, pxDay, today]);
  if (!range) return <div className="card card-pad"><p className="sub" style={{ margin: 0 }}>{t('noDates')}</p></div>;
  const width = range.days * pxDay;
  const months: { left: number; label: string }[] = [];
  for (let d = Math.ceil(range.from); d < range.from + range.days; d++) {
    const iso = new Date(d * DAY).toISOString().slice(0, 10);
    if (iso.endsWith('-01') || months.length === 0) months.push({ left: (d - range.from) * pxDay, label: fmt.month(iso) + ' ' + iso.slice(2, 4) });
  }
  return (
    <div className={`card gantt ${styles.schedule}`} style={{ '--activities': dated.length } as CSSProperties}>
      <div className="gantt-names">
        <div className="gantt-head" />
        {dated.map((x) => (
          <button key={x.id} type="button" className="gantt-name" onClick={() => onOpen(x)} title={x.title}>
            <span>{x.title}</span>
            {showProject
              ? <small className="num">{x.projectCode}<span className={styles.mobileProgress}> · {x.progress}%</span></small>
              : <small className={`num ${styles.mobileProgress}`}>{x.progress}%</small>}
          </button>
        ))}
      </div>
      <div className="gantt-scroll thin" ref={scroller}>
        <div style={{ width, position: 'relative' }}>
          <div className="gantt-head" style={{ width }}>
            {months.map((m) => <span key={m.left} className="gantt-month" style={{ left: m.left }}>{m.label}</span>)}
          </div>
          <div className={styles.timeline} style={{ position: 'relative' }}>
            {months.map((m) => <i key={m.left} className="gantt-grid" style={{ left: m.left }} />)}
            <i className="gantt-today" style={{ left: (toN(today) - range.from) * pxDay }} title={t('todayLine')} />
            {dated.map((x) => <GanttRow key={x.id} x={x} from={range.from} pxDay={pxDay} today={today} onOpen={onOpen} />)}
          </div>
        </div>
      </div>
      {undated > 0 && <p className="sub" style={{ gridColumn: '1 / -1', margin: 0, padding: '10px 14px', borderTop: '1px solid var(--line)' }}>{t('noDates')}: {undated}</p>}
    </div>
  );
}

const GanttRow = memo(function GanttRow({ x, from, pxDay, today, onOpen }: { x: TaskRow; from: number; pxDay: number; today: string; onOpen(t: TaskRow): void }) {
  const s = toN(x.startDate ?? x.dueDate!);
  const e = toN(x.dueDate ?? x.startDate!) + 1;
  const tone = x.status === 'DONE' ? 'done' : x.status === 'BLOCKED' ? 'blocked' : isOverdue(x, today) ? 'late' : x.status === 'CANCELLED' ? 'cancel' : '';
  return (
    <div className="gantt-row">
      <button type="button" className={`gantt-bar ${tone}`} style={{ left: (s - from) * pxDay, width: Math.max(pxDay, (e - s) * pxDay) }} onClick={() => onOpen(x)} title={`${x.title} · ${x.progress}%`}>
        <i style={{ transform: `scaleX(${x.progress / 100})` }} />
        <span>{x.progress}%</span>
      </button>
    </div>
  );
});

/* ───────── Form ───────── */

export function TaskForm({ value, projectId, onClose, onDone, canEdit }: { value: TaskRow | 'new' | null; projectId?: string; onClose(): void; onDone(): void; canEdit: boolean }) {
  const { isVisible } = useModuleVisibility();
  const t = useTranslations('tasks');
  const tc = useTranslations('common');
  const ts = useTranslations('enums.taskStatus');
  const tp = useTranslations('enums.priority');
  const toast = useToast();
  const errText = useErrorText();
  const edit = value && value !== 'new' ? value : null;
  const { data: projects } = useSWR<ProjectRow[]>(value && !projectId && !edit ? '/projects' : null);
  const blank = () => ({
    projectId: edit?.projectId ?? projectId ?? '', title: edit?.title ?? '', ownerId: edit?.ownerId ?? '', priority: (edit?.priority ?? 'MEDIUM') as TaskPriority,
    status: (edit?.status ?? 'PENDING') as TaskStatus, startDate: edit?.startDate ?? todayBogota(), dueDate: edit?.dueDate ?? '', progress: String(edit?.progress ?? 0),
    weight: edit ? String(Number(edit.weight)) : '1', estimatedHours: edit?.estimatedHours ? String(Number(edit.estimatedHours)) : '', dependsOnId: edit?.dependsOnId ?? '', notes: edit?.notes ?? '',
  });
  const f = useForm(blank());
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => { if (value) f.setValues(blank()); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = f.values;
  const { data: p } = useSWR<ProjectDetail>(value && v.projectId && isVisible('projects') ? `/projects/${v.projectId}` : null);
  const { data: siblings } = useSWR<TaskRow[]>(value && v.projectId ? `/tasks?projectId=${v.projectId}` : null);
  const team: MemberRow[] = p?.members.filter((m) => m.active) ?? [];
  const locked = v.status === 'DONE' || v.status === 'PENDING';
  return (
    <>
      <Drawer open={!!value} onClose={onClose} title={!canEdit ? tc('details') : edit ? t('edit') : t('new')} sub={edit ? `${edit.projectCode ?? p?.code ?? ''} · ${edit.projectName ?? p?.name ?? ''}` : undefined} width={620}
        footer={canEdit && <>
          {edit && <button className="btn btn-quiet" style={{ marginRight: 'auto', color: 'var(--berry)' }} onClick={() => setConfirmDel(true)}><Trash2 size={14} />{tc('delete')}</button>}
          <button className="btn btn-ghost" onClick={onClose}>{tc('cancel')}</button><button form="task" className="btn btn-primary" disabled={f.busy}>{f.busy ? tc('saving') : tc('save')}</button></>}>
        <form id="task" onSubmit={async (e) => {
          e.preventDefault();
          if (!canEdit) return;
          const body = {
            ...(edit ? {} : { projectId: v.projectId }), title: v.title, ownerId: v.ownerId || null, priority: v.priority, status: v.status, startDate: v.startDate || null, dueDate: v.dueDate || null,
            progress: Number(v.progress) || 0, weight: v.weight || '1', estimatedHours: v.estimatedHours || null, dependsOnId: v.dependsOnId || null, notes: v.notes || null,
          };
          const r = await f.submit(() => api(edit ? `/tasks/${edit.id}` : '/tasks', { method: edit ? 'PATCH' : 'POST', body }), edit ? tc('saved') : tc('created'));
          if (r) { onDone(); onClose(); }
        }}>
          <fieldset disabled={!canEdit} style={{ display: 'grid', gap: 18, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {!projectId && !edit && (
            <Field label={tc('project')} error={f.errors.projectId}>
              <Select required value={v.projectId} onChange={(e) => { f.set('projectId', e.target.value); f.set('ownerId', ''); f.set('dependsOnId', ''); }}>
                <option value="" disabled>—</option>{projects?.filter((x) => x.status !== 'CLOSED').map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label={t('taskTitle')} error={f.errors.title}><input className="input" required autoFocus value={v.title} onChange={(e) => f.set('title', e.target.value)} /></Field>
          <Grid>
            <Field label={t('owner')} optional error={f.errors.ownerId}>
              <Select value={v.ownerId} onChange={(e) => f.set('ownerId', e.target.value)} disabled={!v.projectId}>
                <option value="">—</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            </Field>
            <Field label={t('priority')}><Select value={v.priority} onChange={(e) => f.set('priority', e.target.value as TaskPriority)}>{TASK_PRIORITIES.map((x) => <option key={x} value={x}>{tp(x)}</option>)}</Select></Field>
          </Grid>
          <Grid>
            <Field label={tc('status')}><Select value={v.status} onChange={(e) => f.set('status', e.target.value as TaskStatus)}>{TASK_STATUSES.map((x) => <option key={x} value={x}>{ts(x)}</option>)}</Select></Field>
            <Field label={`${t('progress')} (%)`} error={f.errors.progress}>
              <input className="input num" type="number" min={0} max={100} step={5} disabled={locked} value={v.status === 'DONE' ? '100' : v.status === 'PENDING' ? '0' : v.progress} onChange={(e) => f.set('progress', e.target.value)} />
            </Field>
          </Grid>
          <Grid>
            <Field label={t('start')} optional><DateInput value={v.startDate} onChange={(e) => f.set('startDate', e.target.value)} /></Field>
            <Field label={t('due')} optional error={f.errors.dueDate}><DateInput min={v.startDate || undefined} value={v.dueDate} onChange={(e) => f.set('dueDate', e.target.value)} /></Field>
          </Grid>
          <Grid>
            <Field label={t('weight')} hint={t('weightHint')} error={f.errors.weight}><input className="input num" inputMode="decimal" required value={v.weight} onChange={(e) => f.set('weight', e.target.value)} /></Field>
            <Field label={t('estimate')} optional><input className="input num" inputMode="decimal" value={v.estimatedHours} onChange={(e) => f.set('estimatedHours', e.target.value)} /></Field>
          </Grid>
          <Field label={t('dependsOn')} optional hint={t('dependsHint')} error={f.errors.dependsOnId}>
            <Select value={v.dependsOnId} onChange={(e) => f.set('dependsOnId', e.target.value)} disabled={!v.projectId}>
              <option value="">—</option>{siblings?.filter((x) => x.id !== edit?.id).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </Select>
          </Field>
          <Field label={tc('notes')} optional><textarea className="textarea" rows={3} value={v.notes} onChange={(e) => f.set('notes', e.target.value)} /></Field>
          </fieldset>
          {edit?.projectId && isVisible('projects') && <p className="hint" style={{ marginTop: 18 }}><Link className="link-quiet" href={`/projects/${edit.projectId}?tab=activities`}>{tc('project')} →</Link></p>}
          <FormError text={f.formError} />
        </form>
      </Drawer>
      <Dialog open={confirmDel} onClose={() => setConfirmDel(false)} title={tc('delete')}
        footer={<><button className="btn btn-ghost" onClick={() => setConfirmDel(false)}>{tc('cancel')}</button><button className="btn btn-danger" onClick={async () => {
          try { await api(`/tasks/${edit!.id}`, { method: 'DELETE' }); toast(tc('saved')); setConfirmDel(false); onDone(); onClose(); } catch (e) { toast(errText(e), 'error'); }
        }}>{tc('delete')}</button></>}>
        <p style={{ margin: 0, color: 'var(--muted)' }}>{edit && t('deleteConfirm', { t: edit.title })}</p>
      </Dialog>
    </>
  );
}
