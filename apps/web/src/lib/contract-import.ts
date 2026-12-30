import { isOwnParty, resolveParty, sameParty, type Currency } from '@lupa/core';
import type { ClientRow, ClientType, Company, ContractRow } from './types';

export type Perspective = 'OWN' | 'MAIN';
export type ContractReading = {
  engagement: ContractRow['engagement'] | null;
  type: 'SERVICES' | 'CONSULTING' | 'LICENSE' | 'SUPPLY' | 'SUPPORT' | 'OTHER' | null;
  currency: Currency | null; parentCurrency: Currency | null;
  signatureDate: string | null;
  startBasis: 'ACT' | 'SIGNATURE' | 'DATE' | null;
  warnings: string[];
  workPlan?: { name: string; components?: string[]; activities: string[]; source: string }[];
} & Record<
  'code' | 'name' | 'amount' | 'startDate' | 'endDate' | 'supervisor' | 'secopRef' | 'cdp' | 'rp' | 'notes' |
  'parentCode' | 'parentAmount' | 'payerName' | 'payerTaxId' | 'beneficiaryName' | 'beneficiaryTaxId' | 'contractorName',
  string | null
>;

export type PartyDraft = {
  // Empty means automatic resolution. Preserve the user's selection while editing.
  choice: string;
  name: string;
  taxId: string;
  type: ClientType;
  country: string;
};
export type PartyForm = { pdf: ContractReading; companyId: string; payer: PartyDraft; beneficiary: PartyDraft };

function suggested(name: string | null, taxId: string | null): PartyDraft {
  const publicEntity = /^(?:alcald[ií]a|municipio|gobernaci[oó]n|ministerio|procuradur[ií]a|contralor[ií]a|superintendencia|fiscal[ií]a|defensor[ií]a)\b/i.test(name?.trim() ?? '');
  return { choice: '', name: name ?? '', taxId: taxId ?? '', type: publicEntity ? 'PUBLIC' : 'PRIVATE', country: '' };
}

export function partyForm(pdf: ContractReading, companyId = ''): PartyForm {
  return {
    pdf, companyId,
    payer: suggested(pdf.payerName, pdf.payerTaxId),
    beneficiary: suggested(pdf.beneficiaryName, pdf.beneficiaryTaxId),
  };
}

type PartyError = Extract<ReturnType<typeof resolveParty>, { kind: 'error' }>['error'] | 'partySelectionRequired' | 'partyCountryRequired';

// Resolve locally against the selected company only. Never send the client directory to the model.
function review(draft: PartyDraft, clients: ClientRow[], company: Company, canCreate: boolean) {
  const candidate = {
    name: draft.name.trim(), taxId: draft.taxId.trim() || null, type: draft.type,
    country: draft.type === 'INTERNATIONAL' ? draft.country.trim() : 'Colombia',
  };
  const explicit = draft.choice !== '' && draft.choice !== 'new';
  const match = explicit ? { kind: 'existing' as const, id: draft.choice } : resolveParty(candidate, clients, company);
  const client = match.kind === 'existing' ? clients.find((c) => c.id === match.id) : undefined;
  // Keep the editor open if a correction matches an existing client halfway through typing.
  const editing = canCreate && !explicit && (!client || draft.choice === 'new');
  let error: PartyError | null = null;
  if (client) {
    if (isOwnParty(client, company)) error = 'partyIsCompany';
  } else if (!editing) error = 'partySelectionRequired';
  else if (candidate.country.length < 2 || (candidate.type === 'INTERNATIONAL' && /^(?:co|col|colombia)$/i.test(candidate.country))) error = 'partyCountryRequired';
  else if (match.kind === 'error') error = match.error;
  const payload = client ? { id: client.id, expected: { name: client.name, taxId: client.taxId ?? null } } : candidate;
  return { editing, client, error, payload, party: client ?? candidate };
}
export type ReviewedParty = ReturnType<typeof review>;

export function reviewParties(form: PartyForm, company: Company | undefined, clients: ClientRow[], subcontract: boolean, canCreate: boolean) {
  if (!company || !company.active) return null;
  const options = clients.filter((c) => c.companyId === company.id);
  const payer = review(form.payer, options, company, canCreate);
  const beneficiary = subcontract ? review(form.beneficiary, options, company, canCreate) : null;
  const duplicate = !!beneficiary && !payer.error && !beneficiary.error && sameParty(payer.party, beneficiary.party);
  return {
    options, payer, beneficiary, duplicate,
    payload: payer.error || beneficiary?.error || duplicate ? null
      : { companyId: company.id, payer: payer.payload, beneficiary: beneficiary?.payload ?? null },
  };
}
export type PartyReview = ReturnType<typeof reviewParties>;
