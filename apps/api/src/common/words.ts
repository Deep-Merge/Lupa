/** Amount in words for collection documents: "diez millones de pesos m/cte" / "ten million pesos". */

const U = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const T = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const H = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function es999(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cien';
  const h = Math.floor(n / 100), r = n % 100;
  let s = H[h];
  if (r) {
    const t = r < 30 ? U[r] : T[Math.floor(r / 10)] + (r % 10 ? ' y ' + U[r % 10] : '');
    s = (s ? s + ' ' : '') + t;
  }
  return s;
}

/** Spanish cardinal; "uno" shortens to "un" before nouns (un millón, veintiún mil). */
export function numberToWordsEs(n: number): string {
  if (n === 0) return 'cero';
  const apocope = (s: string) => s.replace(/uno$/, 'un').replace(/veintiuno$/, 'veintiún');
  const millions = Math.floor(n / 1_000_000), thousands = Math.floor((n % 1_000_000) / 1000), rest = n % 1000;
  const parts: string[] = [];
  if (millions) {
    if (millions === 1) parts.push('un millón');
    else parts.push(apocope(numberToWordsEs(millions)) + ' millones');
  }
  if (thousands) parts.push(thousands === 1 ? 'mil' : apocope(es999(thousands)) + ' mil');
  if (rest) parts.push(es999(rest));
  return parts.join(' ');
}

const EU = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const ET = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function en999(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(EU[h] + ' hundred');
  if (r) parts.push(r < 20 ? EU[r] : ET[Math.floor(r / 10)] + (r % 10 ? '-' + EU[r % 10] : ''));
  return parts.join(' ');
}
export function numberToWordsEn(n: number): string {
  if (n === 0) return 'zero';
  const scales: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [1, '']];
  const parts: string[] = [];
  let x = n;
  for (const [v, name] of scales) {
    const q = Math.floor(x / v);
    if (q) {
      parts.push(en999(q) + (name ? ' ' + name : ''));
      x -= q * v;
    }
  }
  return parts.join(' ');
}

export function amountInWords(amount: string, currency: 'COP' | 'USD', locale: 'es' | 'en'): string {
  const [int, dec = '00'] = Number(amount).toFixed(2).split('.');
  const n = Number(int);
  if (locale === 'es') {
    const w = numberToWordsEs(n);
    const de = /(millón|millones)$/.test(w) ? ' de' : '';
    if (currency === 'COP') return `${w}${de} pesos m/cte`;
    return `${w}${de} dólares${dec !== '00' ? ` con ${dec}/100` : ''}`;
  }
  const w = numberToWordsEn(n);
  return currency === 'COP' ? `${w} Colombian pesos` : `${w} US dollars${dec !== '00' ? ` and ${dec}/100` : ''}`;
}
