import { Decimal } from 'decimal.js';

/** Currencies Lupa handles. They are never added together. */
export const CURRENCIES = ['COP', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Money travels as a decimal string ("14000000.00") so no value is ever a float. */
export type Amount = string;

export type Locale = 'es' | 'en';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const D = (v: Decimal.Value | null | undefined): Decimal => new Decimal(v ?? 0);

export const sum = <T>(items: readonly T[], pick: (x: T) => Decimal.Value | null | undefined): Decimal =>
  items.reduce((acc, x) => acc.plus(D(pick(x))), new Decimal(0));

/** Normalises any amount to a 2-decimal string for storage and transport. */
export const toAmount = (v: Decimal.Value): Amount => D(v).toFixed(2);

const intlLocale = (l: Locale) => (l === 'en' ? 'en-US' : 'es-CO');

/** Full amount: "$ 14.000.000" (es) or "COP 14,000,000" (en). USD always shows cents. */
export function formatMoney(v: Decimal.Value, currency: Currency, locale: Locale = 'es'): string {
  const n = D(v).toNumber();
  const digits = currency === 'USD' ? 2 : 0;
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency,
    currencyDisplay: locale === 'es' && currency === 'COP' ? 'narrowSymbol' : 'code',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
    .format(n)
    .replace(/ /g, ' ');
}

/** Compact amount for dashboards: "$ 70,0 M" / "COP 70.0M". */
export function formatCompact(v: Decimal.Value, currency: Currency, locale: Locale = 'es'): string {
  const n = D(v);
  const abs = n.abs();
  const nf = (x: Decimal, d: number) =>
    new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: d, maximumFractionDigits: d }).format(x.toNumber());
  let body: string;
  if (abs.gte(1_000_000)) body = nf(n.div(1_000_000), 1) + (locale === 'es' ? ' M' : 'M');
  else if (abs.gte(1_000) && currency === 'COP') body = nf(n.div(1_000), 0) + (locale === 'es' ? ' mil' : 'K');
  else body = nf(n, currency === 'USD' ? 0 : 0);
  const sym = currency === 'USD' ? (locale === 'es' ? 'US$ ' : 'US$') : locale === 'es' ? '$ ' : 'COP ';
  return sym + body;
}
