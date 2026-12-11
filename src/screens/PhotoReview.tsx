import React, { useEffect, useRef, useState } from 'react';
import { AppState, Image, Pressable, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { runAction } from '../actions';
import { connectionRevision, reviewPhotos } from '../ai';
import { isolated } from '../contextScopeCore';
import { contextRevision, getSettings, onSettings } from '../settings';
import { maxReviewPhotoBytes, maxReviewPhotos, parsePhotoReview, photoReviewPrompt, type PhotoProposal } from '../photoReviewCore';
import { Btn, C, F, Glass, Ionicons, S } from '../ui';

type Photo = { uri: string; base64: string };
type Result = ReturnType<typeof parsePhotoReview>;
type PendingProposal = { action: PhotoProposal; expires: number };
type Phase = 'pick' | 'analyze' | 'approve';

function allowed() {
  const settings = getSettings();
  return !settings.privacyMode && !isolated(settings);
}

export function PhotoReview({ close }: { close: () => void }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [proposal, setProposal] = useState<PendingProposal | null>(null);
  const [outcome, setOutcome] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const work = useRef({ generation: 0, pending: null as Phase | null, mounted: true });

  useEffect(() => {
    const operation = work.current;
    operation.mounted = true;
    let scope = contextRevision();
    let connection = connectionRevision();
    const off = onSettings(() => {
      if (scope === contextRevision() && connection === connectionRevision() && allowed()) return;
      scope = contextRevision();
      connection = connectionRevision();
      operation.generation++;
      setPhotos([]);
      setQuestion('');
      setResult(null);
      setProposal(null);
      setOutcome('');
    });
    const app = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      if (operation.pending !== 'pick') operation.generation++;
      setProposal(null);
    });
    return () => { operation.mounted = false; operation.generation++; off(); app.remove(); };
  }, []);

  const perform = async (phase: Phase, task: (current: () => boolean) => Promise<void>) => {
    const operation = work.current;
    if (operation.pending || !allowed()) return;
    const id = ++operation.generation;
    const scope = contextRevision();
    const connection = connectionRevision();
    const current = () => operation.generation === id && scope === contextRevision() && connection === connectionRevision() && allowed();
    operation.pending = phase;
    setBusy(true);
    setError('');
    try {
      await task(current);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'Photo review could not finish.');
    } finally {
      operation.pending = null;
      if (operation.mounted) setBusy(false);
    }
  };

  const resetReply = () => { setResult(null); setProposal(null); setOutcome(''); };
  const pick = () => void perform('pick', async current => {
    const response = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: maxReviewPhotos - photos.length,
      base64: true,
      quality: 0.65,
    });
    if (response.canceled || !current()) return;
    const additions: Photo[] = [];
    for (const asset of response.assets) {
      if (photos.some(photo => photo.uri === asset.uri) || additions.some(photo => photo.uri === asset.uri)) continue;
      if (!asset.base64?.startsWith('/9j/')) throw new Error('One of those photos could not be prepared. Try choosing it again.');
      additions.push({ uri: asset.uri, base64: asset.base64 });
    }
    const next = [...photos, ...additions];
    if (next.length > maxReviewPhotos || next.reduce((size, photo) => size + photo.base64.length, 0) > maxReviewPhotoBytes) {
      throw new Error('These photos are too large together. Try selecting fewer photos.');
    }
    setPhotos(next);
    resetReply();
  });

  const analyze = () => void perform('analyze', async current => {
    if (!photos.length || AppState.currentState !== 'active') return;
    resetReply();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const prompt = `${photoReviewPrompt}\nUser's local timezone: ${tz}.`;
    const reply = await reviewPhotos(prompt, question.trim() || 'Look at the attached photos and help me decide what to do.', photos.map(photo => photo.base64));
    if (!current()) return;
    const reviewed = parsePhotoReview(reply);
    setResult(reviewed);
    if (reviewed.proposal) setProposal({ action: reviewed.proposal, expires: Date.now() + 120_000 });
  });

  const approve = () => void perform('approve', async current => {
    if (!proposal) return;
    setProposal(null);
    const valid = () => current() && Date.now() < proposal.expires;
    if (!valid()) { setOutcome('This suggestion expired. Analyze the photos again to review a new one.'); return; }
    const answer = await runAction(proposal.action, { isCurrent: valid });
    if (current()) setOutcome(answer);
  });

  return (
    <Glass radius={22} style={{ padding: 16, gap: 12 }}>
      <View style={S.row}>
        <Text accessibilityRole="header" style={[S.h2, { flex: 1 }]}>Photo review</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close photo review" onPress={close}
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close-outline" size={24} color={C.ink} />
        </Pressable>
      </View>
      <Text style={S.dim}>Choose up to {maxReviewPhotos} photos. Alice sends them for online analysis when you tap Analyze.</Text>
      {photos.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {photos.map((photo, i) => (
          <View key={photo.uri} style={{ width: 62, gap: 4, alignItems: 'center' }}>
            <Image source={{ uri: photo.uri }} style={{ width: 62, height: 62, borderRadius: 12 }} accessibilityLabel={`Photo ${i + 1}`} />
            <Pressable disabled={busy} onPress={() => { setPhotos(previous => previous.filter(item => item !== photo)); resetReply(); }}
              accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} accessibilityState={{ disabled: busy }}
              style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="close-circle-outline" color={C.sub} size={20} />
            </Pressable>
          </View>
        ))}
      </View> : null}
      {photos.length ? <TextInput value={question} editable={!busy} maxLength={2000} multiline
        onChangeText={text => { setQuestion(text); setProposal(null); }}
        accessibilityLabel="Question about the photos" placeholder="Add a question (optional)" placeholderTextColor={C.sub}
        keyboardAppearance="dark" style={[S.input, { minHeight: 64 }]} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Btn kind="ghost" icon="images-outline" title={photos.length ? 'Add photos' : 'Choose photos'} onPress={pick} disabled={busy || photos.length >= maxReviewPhotos} />
        {photos.length ? <Btn title={busy ? 'Working…' : 'Analyze photos'} onPress={analyze} disabled={busy} /> : null}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={[S.dim, { color: C.red }]}>{error}</Text> : null}
      {result ? <View style={{ gap: 8, paddingTop: 12, borderTopColor: C.line, borderTopWidth: 1 }}>
        <Text style={{ fontFamily: F.semibold, color: C.sub }}>Alice</Text>
        <Text selectable style={S.body}>{result.reply}</Text>
        {proposal ? <Btn kind="ghost" title={proposal.action.type === 'event' ? 'Review calendar event' : proposal.action.type === 'reminder' ? 'Review reminder' : 'Review note'} onPress={approve} disabled={busy} /> : null}
        {outcome ? <Text accessibilityLiveRegion="polite" style={S.dim}>{outcome}</Text> : null}
      </View> : null}
    </Glass>
  );
}
