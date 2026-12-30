import { checkTaxId } from './rules.js';

type Party = { name: string; taxId?: string | null; country?: string | null };
type Existing = Party & { id: string };
type Own = Party & { shortName?: string | null };
type Resolution = { kind: 'new' } | { kind: 'existing'; id: string } |
  { kind: 'error'; error: 'invalidTaxId' | 'partyNameInvalid' | 'partyConflict' | 'partyAmbiguous' | 'partyIsCompany' };

const key = (s?: string | null) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
const taxKey = (s?: string | null) => key(s).replace(/^NIT(?=\d)/, '');
const domestic = (p: Party) => !p.country || ['CO', 'COL', 'COLOMBIA'].includes(key(p.country));
const placeholder = new Set(['NA', 'ND', 'NOAPLICA', 'PORVERIFICAR', 'SINNOMBRE', 'NOIDENTIFICADO', 'NOIDENTIFICADA', 'DESCONOCIDO', 'DESCONOCIDA', 'NOTAVAILABLE', 'UNKNOWN']);

/** Only normalize supplied digits. Never generate a verification digit for a PDF suggestion. */
export function partyTaxId(party: Party): string | null {
  const raw = party.taxId?.trim();
  if (!raw) return null;
  if (!domestic(party)) return raw;
  const id = raw.replace(/^N\.?\s*I\.?\s*T\.?\s*:?\s*/i, '').replace(/\s/g, '').replace(/[–—]/g, '-');
  const digits = id.replace(/\./g, '');
  if (/^\d{10}$/.test(digits)) return digits.slice(0, -1) + '-' + digits.at(-1);
  return id;
}

function equalTaxId(a: Party, b: Party) {
  const x = taxKey(a.taxId), y = taxKey(b.taxId);
  if (!x || !y) return false;
  if (x === y) return true;
  // Some legacy Colombian records have the nine-digit base only.
  if (!domestic(a) || !domestic(b)) return false;
  return (x.length === 9 && y.length === 10 && y.startsWith(x)) ||
    (y.length === 9 && x.length === 10 && x.startsWith(y));
}

export function sameParty(a: Party, b: Party): boolean {
  const name = key(a.name);
  return (!!name && name === key(b.name)) || equalTaxId(a, b);
}

export function isOwnParty(party: Party, own: Own): boolean {
  return sameParty(party, own) || (!!own.shortName && key(party.name) === key(own.shortName));
}

// "PGN" can refer to a longer registered name. Suggest checking it, never link on initials alone.
function similarName(a: string, b: string) {
  const stem = (s: string) => key(s.replace(/\s+(?:S\.?\s*A\.?\s*S?\.?|LTDA\.?|SRL|LIMITADA)$/i, ''));
  const acronym = (s: string) => s.split(/[^\p{L}\p{N}]+/u).map(key)
    .filter((w) => w && !['DE', 'LA', 'DEL', 'LAS', 'LOS', 'Y'].includes(w)).map((w) => w[0]).join('');
  const x = stem(a), y = stem(b);
  if (x === y && x.length >= 4) return true;
  const [short, full, text] = x.length < y.length ? [x, y, a] : [y, x, b];
  const initials = acronym(text);
  if (initials.length >= 3 && (full === short + initials || full === initials + short)) return true;
  return short.length >= 3 && short.length <= 8 && short === acronym(x.length < y.length ? b : a);
}

/** Resolve only against the chosen company's clients. Fuzzy similarities require a human decision. */
export function resolveParty(party: Party, clients: readonly Existing[], own?: Own | null): Resolution {
  const name = key(party.name);
  const taxId = partyTaxId(party);
  if (name.length < 2 || !/\p{L}/u.test(name) || party.name.trim().length > 160 || placeholder.has(name)) {
    return { kind: 'error', error: 'partyNameInvalid' };
  }
  if (taxId && (taxId.length > 40 || !taxKey(taxId) || placeholder.has(taxKey(taxId)) ||
    (domestic(party) && (!!checkTaxId(taxId, 'Colombia') || /^0+$/.test(taxKey(taxId)))))) {
    return { kind: 'error', error: 'invalidTaxId' };
  }
  if (own && isOwnParty(party, own)) return { kind: 'error', error: 'partyIsCompany' };
  const matches = clients.filter((client) => sameParty(client, party));
  if (matches.length > 1) return { kind: 'error', error: 'partyAmbiguous' };
  if (matches.length === 1) {
    const client = matches[0];
    if (key(client.name) !== name || (taxId && client.taxId && !equalTaxId(client, party)) ||
      (party.country && client.country && key(party.country) !== key(client.country) && !(domestic(party) && domestic(client)))) {
      return { kind: 'error', error: 'partyConflict' };
    }
    if (own && isOwnParty(client, own)) return { kind: 'error', error: 'partyIsCompany' };
    return { kind: 'existing', id: client.id };
  }
  if (clients.some((client) => (!client.taxId || !taxId) && similarName(party.name, client.name))) {
    return { kind: 'error', error: 'partyAmbiguous' };
  }
  return { kind: 'new' };
}
