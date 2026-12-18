/** Thin client for the NestJS API, reached through the same-origin /api proxy. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public fields: { path: string; message: string }[] = [],
  ) {
    super(code);
  }
}

type Body = Record<string, unknown> | FormData | undefined;

/** The company selected in the top bar ('' = all companies). Sent on every request; the API checks it. */
let company = '';
export const setApiCompany = (id: string) => { company = id; };
export const apiCompany = () => company;

/** Links the browser opens itself (PDFs, CSV exports, files) carry the company as ?company=. */
export function withCompany(url: string) {
  if (!company) return url;
  return url + (url.includes('?') ? '&' : '?') + 'company=' + encodeURIComponent(company);
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: Body; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  try {
    res = await fetch('/api' + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      credentials: 'same-origin',
      headers: { ...(opts.body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...(company ? { 'X-Company': company } : {}) },
      body: opts.body ? (isForm ? (opts.body as FormData) : JSON.stringify(opts.body)) : undefined,
      signal: opts.signal,
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (res.status === 204 || res.status === 202) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = (data ?? {}) as { code?: string; errorCode?: string; fields?: { path: string; message: string }[] };
    const code = d.code ?? d.errorCode ?? (res.status === 401 ? 'unauthorized' : res.status === 403 ? 'forbidden' : res.status === 404 ? 'notFound' : 'generic');
    throw new ApiError(res.status, code, d.fields ?? []);
  }
  return data as T;
}

export const fetcher = <T,>(path: string) => api<T>(path);

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | number | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? '?' + s : '';
}
