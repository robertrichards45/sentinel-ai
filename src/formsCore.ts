/** Pure Intelligent Forms Center core (AL-35 to AL-44): templates, drafts, pre-fill, skip/return, and official-form safeguards. */

export type FormFieldType = 'text' | 'date' | 'time' | 'checkbox' | 'select' | 'table' | 'narrative' | 'signature';
export type FieldSource = 'user' | 'voice' | 'prefill' | 'manual';
export type FieldState = 'empty' | 'answered' | 'skipped' | 'not_applicable' | 'unknown';

export type FormFieldDef = {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  section?: string;
  options?: string[];
  /** Owner-level defaults (e.g., officer name, rank, org) eligible for safe pre-fill; never case/subject/signature fields. */
  prefillKey?: 'ownerName' | 'ownerRank' | 'ownerOrg' | 'currentDate' | 'currentTime';
  officialRestricted?: boolean; // true for subject identity, detention reason, probable cause, evidence, signatures
};

export type FormTemplate = {
  id: string;
  title: string;
  category: 'official' | 'operational' | 'personal' | 'general';
  sourceFormat: 'pdf_fillable' | 'pdf_flat' | 'pdf_scanned' | 'docx' | 'custom';
  originalFileName: string;
  version: number;
  fields: FormFieldDef[];
  createdAt: number;
  updatedAt: number;
};

export type FormFieldValue = {
  fieldId: string;
  state: FieldState;
  value: string | boolean | null;
  source: FieldSource | null;
  verified: boolean;
  updatedAt: number;
};

export type FormDraft = {
  id: string;
  templateId: string;
  templateVersion: number;
  title: string;
  category: FormTemplate['category'];
  status: 'draft' | 'ready_for_review' | 'finalized';
  values: Record<string, FormFieldValue>;
  humanReviewed: boolean;
  createdAt: number;
  updatedAt: number;
  finalizedAt?: number;
};

export type OwnerPrefillProfile = {
  ownerName?: string;
  ownerRank?: string;
  ownerOrg?: string;
};

const SENSITIVE_FIELD_RE = /subject|detained|probable cause|witness|evidence|statement|signature|arrest|release/i;

export function createFormDraft(
  template: FormTemplate,
  profile: OwnerPrefillProfile = {},
  now = Date.now(),
): FormDraft {
  const values: Record<string, FormFieldValue> = {};
  const d = new Date(now);
  const dateStr = d.toISOString().slice(0, 10);
  const timeStr = d.toTimeString().slice(0, 5);

  for (const f of template.fields) {
    let val: string | null = null;
    const isRestricted = f.officialRestricted || f.type === 'signature' || SENSITIVE_FIELD_RE.test(f.label);
    if (!isRestricted && f.prefillKey) {
      if (f.prefillKey === 'ownerName' && profile.ownerName) val = profile.ownerName;
      else if (f.prefillKey === 'ownerRank' && profile.ownerRank) val = profile.ownerRank;
      else if (f.prefillKey === 'ownerOrg' && profile.ownerOrg) val = profile.ownerOrg;
      else if (f.prefillKey === 'currentDate') val = dateStr;
      else if (f.prefillKey === 'currentTime') val = timeStr;
    }
    values[f.id] = {
      fieldId: f.id,
      state: val ? 'answered' : 'empty',
      value: val,
      source: val ? 'prefill' : null,
      verified: false, // pre-filled defaults still await review
      updatedAt: now,
    };
  }

  return {
    id: `frm-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    templateId: template.id,
    templateVersion: template.version,
    title: template.title,
    category: template.category,
    status: 'draft',
    values,
    humanReviewed: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function setFieldAnswer(
  draft: FormDraft,
  template: FormTemplate,
  fieldId: string,
  value: string | boolean,
  source: FieldSource = 'voice',
  now = Date.now(),
): FormDraft {
  const def = template.fields.find((f) => f.id === fieldId);
  if (!def) throw Error(`Unknown form field "${fieldId}".`);
  // Official safeguard: Alice must never auto-sign a signature field on behalf of a person.
  if (def.type === 'signature' && source !== 'manual') {
    throw Error('Signature fields require direct manual review and signature by the owner.');
  }
  const str = typeof value === 'boolean' ? value : String(value).trim();
  if (typeof str === 'string' && !str) throw Error('Enter a value or explicitly skip this field.');
  return {
    ...draft,
    status: 'draft',
    humanReviewed: false,
    updatedAt: now,
    values: {
      ...draft.values,
      [fieldId]: {
        fieldId,
        state: 'answered',
        value: str,
        source,
        verified: source === 'manual' || source === 'user' || source === 'voice',
        updatedAt: now,
      },
    },
  };
}

export function clearFormField(
  draft: FormDraft,
  fieldId: string,
  now = Date.now(),
): FormDraft {
  if (!draft.values[fieldId]) throw Error(`Unknown form field "${fieldId}".`);
  return {
    ...draft,
    status: 'draft',
    humanReviewed: false,
    updatedAt: now,
    values: {
      ...draft.values,
      [fieldId]: {
        fieldId,
        state: 'empty',
        value: null,
        source: null,
        verified: false,
        updatedAt: now,
      },
    },
  };
}

export function skipFormField(
  draft: FormDraft,
  fieldId: string,
  mode: 'skipped' | 'not_applicable' | 'unknown' = 'skipped',
  now = Date.now(),
): FormDraft {
  if (!draft.values[fieldId]) throw Error(`Unknown form field "${fieldId}".`);
  return {
    ...draft,
    status: 'draft',
    humanReviewed: false,
    updatedAt: now,
    values: {
      ...draft.values,
      [fieldId]: {
        fieldId,
        state: mode,
        value: null,
        source: 'user',
        verified: true,
        updatedAt: now,
      },
    },
  };
}

export function nextUnansweredField(template: FormTemplate, draft: FormDraft, includeSkipped = false): FormFieldDef | null {
  for (const f of template.fields) {
    const v = draft.values[f.id];
    if (!v || v.state === 'empty' || (includeSkipped && v.state === 'skipped')) return f;
  }
  return null;
}

export function formReadiness(template: FormTemplate, draft: FormDraft) {
  const missingRequired: string[] = [];
  const skippedFields: string[] = [];
  const unverifiedPrefill: string[] = [];
  let answeredCount = 0;

  for (const f of template.fields) {
    const v = draft.values[f.id];
    if (!v || v.state === 'empty') {
      if (f.required) missingRequired.push(f.label);
    } else if (v.state === 'skipped') {
      skippedFields.push(f.label);
      if (f.required) missingRequired.push(f.label);
    } else {
      answeredCount++;
      if (!v.verified && v.source === 'prefill') unverifiedPrefill.push(f.label);
    }
  }

  const needsHumanReview = (draft.category === 'official' || draft.category === 'operational') && !draft.humanReviewed;
  const ready = missingRequired.length === 0 && !needsHumanReview;
  return {
    ready,
    answeredCount,
    totalCount: template.fields.length,
    missingRequired,
    skippedFields,
    unverifiedPrefill,
    needsHumanReview,
  };
}

export function finalizeFormDraft(template: FormTemplate, draft: FormDraft, now = Date.now()): FormDraft {
  const check = formReadiness(template, draft);
  if (check.missingRequired.length > 0) {
    throw Error(`Cannot finalize: missing required fields (${check.missingRequired.join(', ')}).`);
  }
  if (check.needsHumanReview) {
    throw Error('Official forms require explicit human review before finalization.');
  }
  return {
    ...draft,
    status: 'finalized',
    updatedAt: now,
    finalizedAt: now,
  };
}
