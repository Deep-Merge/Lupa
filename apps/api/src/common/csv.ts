import { StreamableFile } from '@nestjs/common';
import type { Locale } from '@lupa/core';

export type CsvRes = { setHeader(k: string, v: string): void };
export type Cell = string | number | null | undefined;

/**
 * A CSV download: UTF-8 with BOM, ';' for Spanish Excel and ',' for English.
 * Formula injection guard: text cells starting with = + - @ tab or CR get a leading '.
 */
export function csvFile(res: CsvRes, name: string, lang: Locale, head: string[], rows: Cell[][], day: string) {
  const cell = (v: Cell) => {
    let s = v == null ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[";\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const sep = lang !== 'en' ? ';' : ',';
  const body = '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(sep)).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="lupa-${name}-${day}.csv"`);
  return new StreamableFile(Buffer.from(body, 'utf8'));
}
