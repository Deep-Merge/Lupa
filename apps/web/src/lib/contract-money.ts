import type { Currency, Locale } from '@lupa/core';

/** Display a decimal string without rounding it or changing the value sent to the API. */
export function groupedAmount(value: string, currency: Currency, locale: Locale = currency === 'USD' ? 'en' : 'es') {
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(value)) return value;
  const [integer, fraction = ''] = value.split('.');
  const groups = integer.replace(/\B(?=(\d{3})+(?!\d))/g, locale === 'es' ? '.' : ',');
  const cents = currency === 'USD' || /[1-9]/.test(fraction) ? fraction.padEnd(2, '0') : '';
  return cents ? groups + (locale === 'es' ? ',' : '.') + cents : groups;
}

// Only format explicit money or figures with an amount cue. Keep identifiers and dates intact.
const figure = /(?<![\p{L}\p{N}_./-])(?:(US\$|COP|USD|\$)\s*)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d{1,16}(?:[.,]\d{1,2})?)(?:\s*(COP|USD)\b)?(?![\p{L}\p{N}_/-]|[.,]\d)/giu;
const cue = /(?:suman?|ascienden?|total(?:izan)?|valor(?: total)?(?: pactado)?|monto|importe|diferencia|desembolsos?|cuotas?|saldo|pagos?|amount|total value|sum|instalments?|payments?|difference)(?:\s+(?:de|a|es|por|of|is|to))?\s*[:=]?\s*$/iu;

export function formatContractWarning(text: string, currency: Currency | null, locale: Locale) {
  return text.replace(figure, (original, prefix: string | undefined, number: string, suffix: string | undefined, index: number) => {
    const before = text.slice(0, index);
    const after = text.slice(index + original.length);
    const words = /^\s*(pesos?|d[oó]lares?|dollars?)\b/i.exec(after)?.[1];
    if (!prefix && !suffix && !words && (!cue.test(before) || number.length < 4 || /^\s*%/.test(after))) return original;
    const unit = (suffix || prefix || words || '').toUpperCase();
    const code = /^(USD|US\$|D[OÓ])/.test(unit) ? 'USD' : /^(COP|PESO)/.test(unit) ? 'COP' : currency;
    if (!code) return original;
    const decimal = number.replace(/[.,](?=\d{3}(?:[.,]|$))/g, '').replace(',', '.');
    if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(decimal)) return original;
    const symbol = locale === 'es' ? (code === 'COP' ? '$' : 'US$') : code;
    return symbol + '\u00a0' + groupedAmount(decimal, code, locale);
  });
}
