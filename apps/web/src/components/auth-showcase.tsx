'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { BellRing, CheckCircle2, FolderKanban, Wallet } from 'lucide-react';
import { BrandMark } from './brand';
import { ease } from './ui';

/**
 * Sign-in showcase: a framed preview of Lupa that cycles through three scenes (finance, projects, alerts),
 * tied to a small carousel of what each one does. Figures are illustrative, a picture of the product, not data.
 * Motion is transform and opacity only; with reduced motion it neither rotates nor tilts.
 */
const SCENES = ['finance', 'projects', 'alerts'] as const;
type Scene = (typeof SCENES)[number];
const ICON = { finance: Wallet, projects: FolderKanban, alerts: BellRing } as const;
const EVERY = 6500;

export function AuthShowcase() {
  const t = useTranslations('auth');
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const scene: Scene = SCENES[i];

  useEffect(() => {
    if (reduce || paused) return;
    const id = setTimeout(() => setI((x) => (x + 1) % SCENES.length), EVERY);
    return () => clearTimeout(id);
  }, [i, paused, reduce]);

  // A soft tilt that follows the pointer: written straight to the style, no re-render.
  const tilt = (e: React.PointerEvent) => {
    if (reduce || !frame.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    frame.current.style.transform = `perspective(1800px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg)`;
  };
  const untilt = () => { if (frame.current) frame.current.style.transform = ''; };

  return (
    <section className="auth-art" onPointerMove={tilt} onPointerLeave={untilt}>
      <span className="auth-grid" aria-hidden />
      <span className="auth-orb" aria-hidden />

      <motion.div className="auth-copy" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.1, ease }}>
        <p className="auth-kicker">{t('heroKicker')}</p>
        <h2 className="auth-title">{t('heroA')} <em>{t('heroB')}</em></h2>
        <p className="auth-sub">{t('heroSub')}</p>
      </motion.div>

      <motion.div className="sc-stage" aria-hidden initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.25, ease }}>
        <div ref={frame} className="sc-window">
          <div className="sc-chrome">
            <span className="sc-dots"><i /><i /><i /></span>
            <span className="sc-url">lupa · {t(`scene.${scene}.tab`)}</span>
          </div>
          <div className="sc-body">
            <div className="sc-rail">
              <span className="sc-logo"><BrandMark size={16} /></span>
              {SCENES.map((s, k) => { const Icon = ICON[s]; return <span key={s} className={`sc-rail-i${k === i ? ' on' : ''}`}><Icon size={13} /></span>; })}
            </div>
            <div className="sc-screen">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={scene} className="sc-scene" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease }}>
                  {scene === 'finance' ? <Finance /> : scene === 'projects' ? <Projects /> : <Alerts />}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        <div className="sc-toast">
          <span className="sc-toast-ico"><CheckCircle2 size={15} /></span>
          <span><b>{t('toastTitle')}</b><small>CC-PGN-004 · $ 19,2 M</small></span>
        </div>
        <div className="sc-chip">
          <small>{t('chipLabel')}</small>
          <b className="num">67%</b>
          <span className="sc-bar"><i style={{ transform: 'scaleX(.67)' }} /></span>
        </div>
      </motion.div>

      <div className="sc-feature" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={scene} className="sc-feature-t" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3, ease }} aria-live="polite">
            <b>{t(`scene.${scene}.title`)}</b>
            <span>{t(`scene.${scene}.text`)}</span>
          </motion.div>
        </AnimatePresence>
        <div className="sc-dots-nav" role="tablist" aria-label={t('tour')}>
          {SCENES.map((s, k) => (
            <button key={s} type="button" role="tab" aria-selected={k === i} aria-label={t(`scene.${s}.title`)} className={k === i ? 'on' : ''} onClick={() => setI(k)}>
              {k === i && !reduce && !paused && <motion.i key={`${s}-${i}`} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: EVERY / 1000, ease: 'linear' }} />}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────── Scenes ───────── */

const FLOW = [[62, 38], [48, 30], [74, 44], [56, 52], [86, 40], [70, 34]];

function Finance() {
  const t = useTranslations('auth');
  return (
    <>
      <div className="sc-kpis">
        <div><small>{t('k.receivable')}</small><b>$ 51,7 M</b><em className="bad">$ 19,5 M {t('k.overdue')}</em></div>
        <div><small>{t('k.received')}</small><b>$ 227,8 M</b><em className="good">+12%</em></div>
        <div><small>{t('k.cash')}</small><b>$ 116,5 M</b><em>51,2% {t('k.margin')}</em></div>
      </div>
      <div className="sc-split">
        <div className="sc-card">
          <small>{t('k.flow')}</small>
          <div className="sc-chart">
            {FLOW.map(([a, b], k) => (
              <span key={k}><i className="in" style={{ transform: `scaleY(${a / 100})` }} /><i className="out" style={{ transform: `scaleY(${b / 100})` }} /></span>
            ))}
          </div>
        </div>
        <div className="sc-card sc-donut-card">
          <svg viewBox="0 0 42 42" className="sc-donut">
            <circle cx="21" cy="21" r="15.9" className="trk" />
            <circle cx="21" cy="21" r="15.9" className="d1" strokeDasharray="38 62" strokeDashoffset="25" />
            <circle cx="21" cy="21" r="15.9" className="d2" strokeDasharray="25 75" strokeDashoffset="-13" />
            <circle cx="21" cy="21" r="15.9" className="d3" strokeDasharray="37 63" strokeDashoffset="-38" />
          </svg>
          <span className="sc-donut-c"><b>38%</b><small>{t('k.overdue')}</small></span>
        </div>
      </div>
    </>
  );
}

const PROJECTS = [
  { name: 'PGN · Analítica', bars: [66, 67, 64, 48], risk: 'mid' },
  { name: 'Radar Político', bars: [50, 50, 48, 62], risk: 'high' },
  { name: 'Live Insight', bars: [70, 67, 32, 45], risk: 'mid' },
  { name: 'México', bars: [55, 50, 50, 47], risk: 'low' },
];

function Projects() {
  const t = useTranslations('auth');
  return (
    <div className="sc-card sc-list">
      <div className="sc-list-h"><small>{t('p.project')}</small><small>{t('p.ops')}</small><small>{t('p.contract')}</small><small>{t('p.finance')}</small><small>{t('p.budget')}</small></div>
      {PROJECTS.map((p) => (
        <div key={p.name} className="sc-list-r">
          <span className="sc-name"><i className={`sc-risk ${p.risk}`} />{p.name}</span>
          {p.bars.map((v, k) => <span key={k} className="sc-bar"><i style={{ transform: `scaleX(${v / 100})` }} /></span>)}
        </div>
      ))}
    </div>
  );
}

function Alerts() {
  const t = useTranslations('auth');
  const rows = [
    { tone: 'bad', title: t('a.overdue'), sub: 'CC-RAD-002 · $ 3,0 M' },
    { tone: 'warn', title: t('a.licence'), sub: 'PGN · Licencia de uso' },
    { tone: 'info', title: t('a.order'), sub: 'OE-004 · $ 1,2 M' },
    { tone: 'warn', title: t('a.ticket'), sub: 'SOP-003 · 4 h / 24 h' },
  ];
  return (
    <div className="sc-card sc-alerts">
      {rows.map((r) => (
        <div key={r.title} className="sc-alert">
          <i className={`sc-dot ${r.tone}`} />
          <span><b>{r.title}</b><small>{r.sub}</small></span>
        </div>
      ))}
    </div>
  );
}
