/** Alice's Library, full screen: folders across the top, search, clean file cards; tap to open full screen (Quick
 *  Look: read, print, share). Opened by voice ("show my work folder") or from Home. */
import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { File } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { libraryItems, libraryFolders, onLibrary, library } from '../library';
import { search, type LibItem } from '../libraryCore';
import { C, F, Ionicons, tick } from '../ui';

type Req = { folder?: string; query?: string };
let opener: ((r: Req) => void) | null = null;
let pending: Req | null = null;
export function openLibrary(r: Req = {}) { if (opener) opener(r); else pending = r; }

const ICON: [RegExp, keyof typeof Ionicons.glyphMap, string][] = [
  [/\.pdf$/i, 'document-text', C.red], [/\.(docx?|pages|txt|rtf|md)$/i, 'document', C.cyan], [/\.(xlsx?|csv|numbers)$/i, 'grid', C.mint],
  [/\.(pptx?|key)$/i, 'easel', C.amber], [/\.(jpe?g|png|heic|gif|webp)$/i, 'image', C.pink], [/\.(mov|mp4|m4v)$/i, 'videocam', C.violet],
];
const iconFor = (n: string) => ICON.find(([re]) => re.test(n)) ?? [/./, 'document-outline', C.sub] as const;
const FOLDER_ICON: Record<string, keyof typeof Ionicons.glyphMap> = { Forms: 'clipboard', Work: 'briefcase', Home: 'home', Personal: 'person', Inbox: 'file-tray' };
const size = (b: number) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const when = (t: number) => (t ? new Date(t * (t < 1e12 ? 1000 : 1)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export function LibraryModal() {
  const inset = useSafeAreaInsets();
  const [req, setReq] = useState<Req | null>(null);
  const [folder, setFolder] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<LibItem[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [fresh, setFresh] = useState(0);
  useEffect(() => { opener = (r) => { setReq(r); setFolder(r.folder); setQ(r.query ?? ''); }; if (pending) { opener(pending); pending = null; } return () => { opener = null; }; }, []);
  useEffect(() => onLibrary(() => setFresh((n) => n + 1)), []);
  useEffect(() => { if (!req) return; let live = true; void libraryItems().then((i) => { if (live) { setItems(i); setFolders(libraryFolders()); } }).catch(() => {}); return () => { live = false; }; }, [req, fresh]);

  const shown = search(items, q, folder);
  const top = folders.filter((f) => !f.includes('/'));
  const count = (f: string) => items.filter((i) => i.folder === f || i.folder.startsWith(f + '/')).length;
  const newFolder = () => Alert.prompt?.('New folder', 'Name (use / for a folder inside another, e.g. Work/Range)', (name) => { if (name?.trim()) void library({ action: 'create_folder', folder: name }).then(() => tick('success')); });

  return (
    <Modal visible={!!req} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setReq(null)}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Math.max(inset.top, 14) }}>
        <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, color: C.ink, fontFamily: F.display, fontSize: 26 }}>Library</Text>
            <Pressable accessibilityLabel="New folder" onPress={newFolder} hitSlop={10} style={{ marginRight: 16 }}><Ionicons name="folder-open-outline" size={24} color={C.lavender} /></Pressable>
            <Pressable accessibilityLabel="Close library" onPress={() => setReq(null)} hitSlop={10}><Ionicons name="close" size={26} color={C.sub} /></Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface, borderRadius: 14, paddingHorizontal: 12, borderWidth: 1, borderColor: C.glassBorder }}>
            <Ionicons name="search" size={18} color={C.faint} />
            <TextInput value={q} onChangeText={setQ} placeholder="Describe what you're looking for" placeholderTextColor={C.faint} style={{ flex: 1, color: C.ink, fontFamily: F.regular, fontSize: 16, paddingVertical: 11 }} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {[undefined, ...top].map((f) => {
              const on = folder === f;
              return (
                <Pressable key={f ?? 'all'} onPress={() => setFolder(f)} style={{ minWidth: 92, padding: 12, borderRadius: 16, backgroundColor: on ? C.violetSoft : C.surface, borderWidth: 1, borderColor: on ? C.violet : C.glassBorder, gap: 6 }}>
                  <Ionicons name={f ? FOLDER_ICON[f] ?? 'folder' : 'albums'} size={20} color={on ? C.lavender : C.sub} />
                  <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 14 }}>{f ?? 'All files'}</Text>
                  <Text style={{ color: C.faint, fontFamily: F.regular, fontSize: 12 }}>{f ? count(f) : items.length} files</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 40 + inset.bottom }}>
          {shown.length ? shown.map((i) => {
            const [, icon, col] = iconFor(i.name);
            return (
              <Pressable key={i.path} accessibilityRole="button" accessibilityLabel={`Open ${i.name}`} onPress={() => { void new File(i.path).preview().catch(() => {}); }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.glassBorder }}>
                <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: col + '22', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={22} color={col} /></View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 15 }} numberOfLines={1}>{i.name}</Text>
                  <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 12 }} numberOfLines={1}>{[i.folder, when(i.modified), size(i.size)].filter(Boolean).join(' · ')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.faint} />
              </Pressable>
            );
          }) : <Text style={{ color: C.sub, fontFamily: F.regular, textAlign: 'center', marginTop: 40 }}>{q ? 'Nothing matches. Try other words, or ask Alice to look on your PC.' : 'No files here yet. Ask Alice to save one, or say "import a folder from my phone".'}</Text>}
        </ScrollView>
      </View>
    </Modal>
  );
}
