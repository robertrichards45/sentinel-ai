import React, { useState } from 'react';
import { Modal, ScrollView, Text, TextInput, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { readJsonStrict, writeJson } from '../storage';
import {
  createFormDraft,
  clearFormField,
  finalizeFormDraft,
  formReadiness,
  setFieldAnswer,
  skipFormField,
  type FormDraft,
  type FormTemplate,
} from '../formsCore';
import { Btn, C, Card, F, Glass, Pill, S, Title } from '../ui';

const DEFAULT_TEMPLATES: FormTemplate[] = [
  {
    id: 'tpl-detained',
    title: 'Detained Subject Form',
    category: 'official',
    sourceFormat: 'pdf_fillable',
    originalFileName: 'Detained_Subject_Form.pdf',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    fields: [
      { id: 'officer', label: 'Reporting Officer', type: 'text', required: true, prefillKey: 'ownerName' },
      { id: 'date', label: 'Date', type: 'date', required: true, prefillKey: 'currentDate' },
      { id: 'subject_name', label: 'Detained Subject Full Name', type: 'text', required: true, officialRestricted: true },
      { id: 'reason', label: 'Reason for Detention', type: 'narrative', required: true, officialRestricted: true },
      { id: 'remarks', label: 'Optional Remarks', type: 'text', required: false },
      { id: 'sig', label: 'Officer Signature', type: 'signature', required: true, officialRestricted: true },
    ],
  },
];

export function FormsModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [templates] = useState<FormTemplate[]>(DEFAULT_TEMPLATES);
  const [drafts, setDrafts] = useState<FormDraft[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (!visible) return;
    void readJsonStrict<FormDraft[]>('forms-drafts-v1.json', []).then((list) => {
      if (Array.isArray(list)) setDrafts(list);
    }).catch(() => {});
  }, [visible]);

  const persistDrafts = (next: FormDraft[]) => {
    setDrafts(next);
    void writeJson('forms-drafts-v1.json', next).catch(() => {});
  };

  const activeDraft = drafts.find((d) => d.id === activeId) ?? null;
  const activeTpl = activeDraft ? templates.find((t) => t.id === activeDraft.templateId) ?? null : null;

  const startFromTemplate = (tpl: FormTemplate) => {
    const d = createFormDraft(tpl, { ownerName: '', ownerRank: '', ownerOrg: '' });
    persistDrafts([d, ...drafts]);
    setActiveId(d.id);
    setMsg('Started new draft from preserved blank template.');
  };

  const updateDraft = (next: FormDraft) => {
    persistDrafts(drafts.map((d) => (d.id === next.id ? next : d)));
  };

  const exportDraft = async () => {
    if (!activeDraft || !activeTpl) return;
    try {
      const readiness = formReadiness(activeTpl, activeDraft);
      if (!readiness.ready) {
        setMsg(`Cannot finalize: ${readiness.missingRequired.length ? 'missing ' + readiness.missingRequired.join(', ') : 'human review required'}.`);
        return;
      }
      const fin = finalizeFormDraft(activeTpl, activeDraft);
      updateDraft(fin);
      const lines = [
        fin.title,
        `Status: ${fin.status} | Finalized: ${new Date(fin.finalizedAt ?? Date.now()).toLocaleString()}`,
        '---',
        ...activeTpl.fields.map((f) => `${f.label}: ${fin.values[f.id]?.value ?? `[${fin.values[f.id]?.state ?? 'empty'}]`}`),
      ];
      const out = new File(Paths.cache, `${fin.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.txt`);
      out.create({ overwrite: true });
      out.write(lines.join('\n'));
      await Sharing.shareAsync(out.uri, { dialogTitle: fin.title });
      setMsg('Form finalized and prepared for sharing.');
    } catch (e) {
      setMsg(String((e as Error)?.message ?? e));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[S.screen, { paddingTop: 52, paddingHorizontal: 16, gap: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Title sub="Reusable Templates & Drafts">Forms Center</Title>
          <Btn kind="ghost" icon="close" title="Close" onPress={onClose} />
        </View>
        {msg ? <Text style={[S.dim, { color: C.amber }]}>{msg}</Text> : null}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 32 }}>
          {!activeDraft ? (
            <>
              <Text style={S.h2}>Blank Templates</Text>
              {templates.map((t) => (
                <Glass key={t.id} radius={16} style={{ padding: 14, gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: C.ink, fontFamily: F.semibold }}>{t.title}</Text>
                    <Pill dot text={t.category} color={C.violet} />
                  </View>
                  <Btn title="Start New Copy" icon="document-text-outline" onPress={() => startFromTemplate(t)} />
                </Glass>
              ))}
              {drafts.length ? <Text style={S.h2}>Saved Drafts & Completed</Text> : null}
              {drafts.map((d) => (
                <Glass key={d.id} radius={16} style={{ padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.ink, fontFamily: F.semibold }}>{d.title}</Text>
                    <Text style={S.dim}>{d.status} · {new Date(d.updatedAt).toLocaleTimeString()}</Text>
                  </View>
                  <Btn kind="ghost" title="Open" onPress={() => setActiveId(d.id)} />
                </Glass>
              ))}
            </>
          ) : activeTpl ? (
            <>
              <Btn kind="ghost" icon="arrow-back" title="All Forms" onPress={() => setActiveId(null)} />
              <Card title={activeDraft.title} right={<Pill dot text={activeDraft.status} color={activeDraft.status === 'finalized' ? C.mint : C.amber} />}>
                {activeTpl.fields.map((f) => {
                  const v = activeDraft.values[f.id];
                  return (
                    <View key={f.id} style={{ gap: 4, marginBottom: 10 }}>
                      <Text style={{ color: C.ink, fontFamily: F.semibold }}>{f.label}{f.required ? ' *' : ''} ({v?.state})</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TextInput
                          value={typeof v?.value === 'string' ? v.value : ''}
                          onChangeText={(txt) => {
                            try {
                              if (txt.trim()) updateDraft(setFieldAnswer(activeDraft, activeTpl, f.id, txt, 'manual'));
                              else updateDraft(clearFormField(activeDraft, f.id));
                            } catch (e) { setMsg(String((e as Error)?.message ?? e)); }
                          }}
                          placeholder={v?.state === 'skipped' ? 'Skipped — enter later' : 'Enter value…'}
                          placeholderTextColor={C.sub}
                          style={{ flex: 1, color: C.ink, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }}
                        />
                        <Btn kind="ghost" title="Skip" onPress={() => updateDraft(skipFormField(activeDraft, f.id, 'skipped'))} />
                      </View>
                    </View>
                  );
                })}
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Btn kind={activeDraft.humanReviewed ? 'accent' : 'ghost'} title={activeDraft.humanReviewed ? 'Reviewed ✓' : 'Mark Reviewed'} onPress={() => updateDraft({ ...activeDraft, humanReviewed: !activeDraft.humanReviewed })} />
                  <Btn title="Finalize & Export" icon="share-outline" onPress={() => { void exportDraft(); }} />
                </View>
              </Card>
            </>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}
