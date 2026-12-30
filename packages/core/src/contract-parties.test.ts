import { describe, expect, it } from 'vitest';
import { partyTaxId, resolveParty, sameParty } from './contract-parties.js';
import { formatNit } from './rules.js';

const customer = { id: '1', name: 'Servicios del Río S.A.S.', taxId: formatNit('912123111') };
const other = { id: '2', name: 'Entidad del Norte', taxId: formatNit('911112222') };

describe('client resolution for imported contracts', () => {
  it('normalizes accents, spacing, case and punctuation without inventing a NIT', () => {
    expect(resolveParty({ name: 'SERVICIOS DEL RIO SAS' }, [customer])).toEqual({ kind: 'existing', id: '1' });
    expect(resolveParty({ name: 'Cliente nuevo' }, [customer])).toEqual({ kind: 'new' });
    expect(partyTaxId({ name: 'Cliente nuevo' })).toBeNull();
  });
  it('validates the DV when given digits, a NIT label or a dash', () => {
    for (const taxId of [customer.taxId, 'NIT. ' + customer.taxId, customer.taxId.replace(/\D/g, '')]) {
      expect(resolveParty({ ...customer, taxId }, [customer])).toEqual({ kind: 'existing', id: '1' });
    }
    for (const taxId of ['800.197.268-5', '800197268', '0.000.000-0','NIT 9984', 'null']) {
      expect(resolveParty({ ...customer, taxId }, [])).toMatchObject({ error: 'invalidTaxId' });
    }
    expect(resolveParty({ name: 'Other Inc', country: 'Estados Unidos', taxId: 'EIN-1234' }, [])).toEqual({ kind: 'new' });
  });
  it('does not create a second record when a name or an identifier disagrees', () => {
    const mixed = { ...customer, taxId: other.taxId };
    expect(resolveParty(mixed, [customer])).toMatchObject({ error: 'partyConflict' });
    expect(resolveParty(mixed, [other])).toMatchObject({ error: 'partyConflict' });
    expect(resolveParty(mixed, [customer, other])).toMatchObject({ error: 'partyAmbiguous' });
    expect(resolveParty({ name: 'Servicios del Río' }, [customer])).toMatchObject({ error: 'partyAmbiguous' });
    expect(resolveParty(customer, [{ ...customer, taxId: '912123111' }])).toMatchObject({ id: '1' });
    expect(resolveParty(customer, [customer, { ...customer, id: '3' }])).toMatchObject({ error: 'partyAmbiguous' });
  });
  it('flags abbreviations for manual review instead of linking or creating on initials alone', () => {
    const existing = { id: 'p', name: 'Procuraduría General de la Nación', taxId: null };
    for (const name of ['PGN', 'P.G.N.', existing.name + ' (PGN)']) {
      expect(resolveParty({ name }, [existing])).toMatchObject({ error: 'partyAmbiguous' });
    }
  });
  it('prevents self-contracts and placeholder names', () => {
    expect(sameParty(customer, { ...other, taxId: customer.taxId })).toBe(true);
    expect(resolveParty(customer, [], customer)).toMatchObject({ error: 'partyIsCompany' });
    expect(resolveParty({ name: 'SRIO' }, [], { ...customer, shortName: 'SRIO' })).toMatchObject({ error: 'partyIsCompany' });
    for (const name of ['—', '   ', 'N/A', 'POR VERIFICAR', '1234567']) {
      expect(resolveParty({ name }, [])).toMatchObject({ error: 'partyNameInvalid' });
    }
  });
});
