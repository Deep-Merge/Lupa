'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { ChevronDown, ChevronUp, Download, FileText, Minus, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import s from './pdf-viewer.module.css';

type Props = { url: string; fileName: string; version: number; onClose(): void };
type Loaded = { pdf: PDFDocumentProxy; ratio: number };

export function PdfViewer({ url, fileName, version, onClose }: Props) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(new Set<number>());
  const [current, setCurrent] = useState(1);
  const [zoom, setZoom] = useState(100);
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const fail = useCallback(() => setFailed(true), []);

  useLayoutEffect(() => {
    const el = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    el.showModal();
    scroll.current?.focus();
    return () => {
      el.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      const [reader, response] = await Promise.all([
        import('pdfjs-dist'),
        fetch(url, { signal, credentials: 'same-origin', cache: 'no-store', mode: 'same-origin' }),
      ]);
      if (!response.ok) throw new Error('PDF unavailable');
      const data = await response.arrayBuffer();
      if (signal.aborted) return;
      reader.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      task = reader.getDocument({ data, useWasm: false, disableWorkerRendering: true });
      const pdf = await task.promise;
      const first = await pdf.getPage(1);
      const { width, height } = first.getViewport({ scale: 1 });
      if (!signal.aborted) setLoaded({ pdf, ratio: width / height });
    }
    load().catch(() => { if (!signal.aborted) fail(); });
    return () => { controller.abort(); void task?.destroy(); };
  }, [url, attempt, fail]);

  // Reserve the page positions, but keep canvases only near the viewport.
  useEffect(() => {
    const root = scroll.current;
    if (!root || !loaded || failed) return;
    const observer = new IntersectionObserver((entries) => {
      setVisible((previous) => {
        const next = new Set(previous);
        for (const entry of entries) {
          const n = Number((entry.target as HTMLElement).dataset.page);
          if (entry.isIntersecting) next.add(n);
          else next.delete(n);
        }
        return next;
      });
    }, { root, rootMargin: '480px 0px' });
    for (const child of root.children) observer.observe(child);
    return () => observer.disconnect();
  }, [loaded, failed]);

  const resize = (value: number) => {
    const root = scroll.current;
    if (!root || value === zoom) return;
    anchor.current = {
      x: (root.scrollLeft + root.clientWidth / 2) / root.scrollWidth,
      y: root.scrollTop / root.scrollHeight,
    };
    setZoom(value);
  };
  useLayoutEffect(() => {
    const root = scroll.current;
    if (anchor.current && root) {
      root.scrollTo(root.scrollWidth * anchor.current.x - root.clientWidth / 2, root.scrollHeight * anchor.current.y);
      anchor.current = null;
    }
  }, [zoom]);

  const go = (number: number) => scroll.current?.children[number - 1]?.scrollIntoView({ block: 'start' });
  const count = loaded?.pdf.numPages ?? 0;
  const icon = 'btn btn-quiet btn-icon';
  return createPortal(
    <dialog ref={dialog} className={s.dialog} aria-label={fileName} aria-modal="true"
      onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className={s.header}>
        <div className={s.title}>
          <FileText size={19} /><strong title={fileName}>{fileName}</strong><span className="badge plain">v{version}</span>
        </div>
        {loaded && !failed && <div className={s.controls}>
          <button type="button" className={icon} title={t('pdfPrevious')} aria-label={t('pdfPrevious')} disabled={current <= 1} onClick={() => go(current - 1)}><ChevronUp /></button>
          <span className="num" role="status" aria-label={t('pdfPage', { number: current, total: count })}>{current} / {count}</span>
          <button type="button" className={icon} title={t('pdfNext')} aria-label={t('pdfNext')} disabled={current >= count} onClick={() => go(current + 1)}><ChevronDown /></button>
          <i />
          <button type="button" className={icon} title={t('zoomOut')} aria-label={t('zoomOut')} disabled={zoom <= 50} onClick={() => resize(zoom - 25)}><Minus /></button>
          <button type="button" className={`btn btn-quiet num ${s.reset}`} title={t('resetZoom')} aria-label={t('resetZoom')} onClick={() => resize(100)}>{zoom}%</button>
          <button type="button" className={icon} title={t('zoomIn')} aria-label={t('zoomIn')} disabled={zoom >= 300} onClick={() => resize(zoom + 25)}><Plus /></button>
        </div>}
        <div className={s.actions}>
          <a className={`btn btn-ghost ${s.download}`} href={url} download={fileName} aria-label={tc('download')} title={tc('download')}><Download /><span>{tc('download')}</span></a>
          <button type="button" className={icon} title={t('closeViewer')} aria-label={t('closeViewer')} onClick={onClose}><X /></button>
        </div>
      </header>
      <div ref={scroll} className={s.scroll} tabIndex={0} onScroll={(e) => {
        if (!loaded || failed) return;
        const root = e.currentTarget;
        const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1;
        const line = atEnd ? root.scrollHeight : root.scrollTop + root.clientHeight * .4;
        let page = current;
        while (page < count && (root.children[page] as HTMLElement).offsetTop <= line) page++;
        while (page > 1 && (root.children[page - 1] as HTMLElement).offsetTop > line) page--;
        if (page !== current) setCurrent(page);
      }}>
        {failed ? <div className={s.message} role="alert">
          {t('pdfError')}
          <button type="button" className="btn btn-ghost" onClick={() => {
            setCurrent(1); setLoaded(null); setFailed(false); setAttempt(attempt + 1);
          }}>{tc('retry')}</button>
        </div> : !loaded ? <div className={s.message} role="status">{tc('loading')}</div> :
          Array.from({ length: count }, (_, i) => <Page key={i} number={i + 1} loaded={loaded} active={visible.has(i + 1)}
            zoom={zoom} onError={fail} label={t('pdfPage', { number: i + 1, total: count })} />)}
      </div>
    </dialog>, document.body,
  );
}

function Page({ loaded, number, active, zoom, label, onError }: {
  loaded: Loaded; number: number; active: boolean; zoom: number; label: string; onError(): void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(loaded.ratio);
  useEffect(() => {
    if (!active) return;
    const el = host.current!;
    let rendering: RenderTask | undefined;
    let disposed = false;
    let lastWidth = 0;
    const page = loaded.pdf.getPage(number).catch(() => { if (!disposed) onError(); });
    async function render() {
      const pdfPage = await page;
      const width = el.clientWidth;
      if (disposed || !pdfPage || !width || width === lastWidth) return;
      lastWidth = width;
      rendering?.cancel();
      const original = pdfPage.getViewport({ scale: 1 });
      const aspect = original.width / original.height;
      setRatio(aspect);
      // Cap raster memory for large scans at high zoom on high-DPI devices.
      const pixels = Math.min(width * Math.max(1.5, devicePixelRatio), Math.sqrt(6_000_000 * aspect));
      const viewport = pdfPage.getViewport({ scale: pixels / original.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const task = rendering = pdfPage.render({ canvas, viewport });
      try {
        await task.promise;
        if (!disposed && rendering === task) el.replaceChildren(canvas);
      } catch (error) {
        if (rendering === task) throw error;
      }
    }
    const observer = new ResizeObserver(() => { render().catch(() => { if (!disposed) onError(); }); });
    observer.observe(el);
    return () => {
      disposed = true;
      observer.disconnect();
      rendering?.cancel();
      el.replaceChildren();
      void page.then((p) => p?.cleanup());
    };
  }, [active, loaded, number, onError]);
  return <div ref={host} className={s.page} role="img" aria-label={label} data-page={number}
    style={{ width: `min(${zoom}%, ${9.2 * zoom}px)`, aspectRatio: ratio }} />;
}
