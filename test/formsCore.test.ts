import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFormDraft,
  setFieldAnswer,
  skipFormField,
  nextUnansweredField,
  formReadiness,
  finalizeFormDraft,
  type FormTemplate,
} from '../src/formsCore';

const DETAINED_TEMPLATE: FormTemplate = {
  id: 'tpl-detained',
  title: 'Detained Subject Form',
  category: 'official',
  sourceFormat: 'pdf_fillable',
  originalFileName: 'Detained_Subject_Form.pdf',
  version: 1,
  createdAt: 1000,
  updatedAt: 1000,
  fields: [
    { id: 'officer', label: 'Reporting Officer', type: 'text', required: true, prefillKey: 'ownerName' },
    { id: 'subject_name', label: 'Detained Subject Full Name', type: 'text', required: true, officialRestricted: true },
    { id: 'reason', label: 'Reason for Detention', type: 'narrative', required: true, officialRestricted: true },
    { id: 'notes', label: 'Optional Remarks', type: 'text', required: false },
    { id: 'sig', label: 'Officer Signature', type: 'signature', required: true, officialRestricted: true },
  ],
};

test('formsCore pre-fills safe owner fields, blocks subject/signature auto-fill, supports skip and human review', () => {
  let draft = createFormDraft(DETAINED_TEMPLATE, { ownerName: 'Lt. Richards' }, 2000);
  assert.equal(draft.values.officer.value, 'Lt. Richards');
  assert.equal(draft.values.subject_name.state, 'empty');
  assert.equal(draft.values.sig.state, 'empty');

  // Next question skips already prefilled officer and asks subject_name
  assert.equal(nextUnansweredField(DETAINED_TEMPLATE, draft)?.id, 'subject_name');

  // Skip subject_name and answer reason
  draft = skipFormField(draft, 'subject_name', 'skipped', 2100);
  draft = setFieldAnswer(draft, DETAINED_TEMPLATE, 'reason', 'Unauthorized perimeter entry', 'voice', 2200);

  // Voice cannot sign an official signature field
  assert.throws(() => setFieldAnswer(draft, DETAINED_TEMPLATE, 'sig', 'Lt. Richards', 'voice', 2300));

  // Manual signature allowed, but still blocks finalization while required subject_name is skipped or humanReviewed=false
  draft = setFieldAnswer(draft, DETAINED_TEMPLATE, 'sig', 'Lt. Richards', 'manual', 2300);
  const r1 = formReadiness(DETAINED_TEMPLATE, draft);
  assert.equal(r1.ready, false);
  assert.ok(r1.missingRequired.includes('Detained Subject Full Name'));

  // Fill subject_name, still needs humanReviewed=true
  draft = setFieldAnswer(draft, DETAINED_TEMPLATE, 'subject_name', 'John Doe', 'manual', 2400);
  assert.throws(() => finalizeFormDraft(DETAINED_TEMPLATE, draft, 2500));

  draft = { ...draft, humanReviewed: true };
  const finalized = finalizeFormDraft(DETAINED_TEMPLATE, draft, 2600);
  assert.equal(finalized.status, 'finalized');
});
