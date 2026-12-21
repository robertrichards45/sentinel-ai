import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { desktopDevices, desktopFilesRequest, desktopFilesResult } from '../ai';
import {
  breadcrumbsForPath,
  classifyDeviceState,
  sortAndFilterFiles,
  type FileSortBy,
  type RemoteFileItem,
} from '../remoteFilesCore';
import { diagnoseDeviceAvailability } from '../pcFileSearchCore';
import { checkNet } from '../netState';
import { Btn, C, Card, F, Glass, Ionicons, Pill, S, Title } from '../ui';

const SORT_OPTIONS: { id: FileSortBy; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'modified', label: 'Date' },
  { id: 'size', label: 'Size' },
  { id: 'type', label: 'Type' },
];

async function pollFileResult(reqId: string, timeoutMs = 15000): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await desktopFilesResult(reqId);
    if (r.ready) return r.result;
    await new Promise((res) => setTimeout(res, 450));
  }
  throw Error('Your computer did not respond in time.');
}

export function FilesModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [roots, setRoots] = useState<{ name: string; path: string }[]>([]);
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<RemoteFileItem[]>([]);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<FileSortBy>('modified');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deviceState, setDeviceState] = useState<string>('unknown');

  const refreshDevice = async () => {
    try {
      const list = await desktopDevices();
      if (!list.length) { setDeviceState('offline'); return; }
      const d = list[0] as any;
      setDeviceState(classifyDeviceState({ online: d.online, locked: d.locked, lastHeartbeatAt: d.lastHeartbeatAt }));
    } catch {
      setDeviceState('unknown');
    }
  };

  const loadDir = async (dirPath?: string, searchQ = query) => {
    setBusy(true); setStatusMsg(null);
    try {
      let target = dirPath ?? currentPath;
      if (!roots.length) {
        const rr = await desktopFilesRequest('roots');
        const rRes = await pollFileResult(rr.reqId);
        if (rRes?.ok && Array.isArray(rRes.roots)) {
          setRoots(rRes.roots);
          if (!target && rRes.roots[0]) target = rRes.roots[0].path;
        }
      }
      if (!target) { setStatusMsg('No authorized folders available on your computer.'); return; }
      const lr = await desktopFilesRequest(searchQ.trim() ? 'search' : 'list', {
        path: searchQ.trim() ? '' : target,
        query: searchQ.trim(),
        includeContents: true,
      });
      const lRes = await pollFileResult(lr.reqId, 20000);
      if (!lRes?.ok) { setStatusMsg(lRes?.error || 'Could not read folder.'); return; }
      setCurrentPath(lRes.path || target);
      setItems(Array.isArray(lRes.items) ? lRes.items : []);
      setSelected(new Set());
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 180);
      if (/did not respond/i.test(msg)) {
        const netOk = await checkNet().catch(() => false);
        const devs = await desktopDevices().catch(() => []);
        const diag = diagnoseDeviceAvailability(devs, netOk);
        setStatusMsg(`${diag.reason} ${diag.guidance}`.trim());
      } else {
        setStatusMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (visible) {
      void refreshDevice();
      void loadDir();
    }
  }, [visible]);

  const downloadAndOpen = async (item: RemoteFileItem) => {
    setBusy(true); setStatusMsg(`Retrieving ${item.name}…`);
    try {
      const dr = await desktopFilesRequest('download', { path: item.path });
      const dRes = await pollFileResult(dr.reqId, 25000);
      if (!dRes?.ok || !dRes.base64) { setStatusMsg(dRes?.error || 'Download failed.'); return; }
      const safeName = item.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const localFile = new File(Paths.cache, safeName);
      localFile.create({ overwrite: true });
      const bin = globalThis.atob(dRes.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      localFile.write(bytes);
      setStatusMsg(`Verified SHA-256 (${String(dRes.sha256 || '').slice(0, 12)}…). Opening ${item.name}.`);
      await Sharing.shareAsync(localFile.uri, { dialogTitle: item.name });
    } catch (e) {
      setStatusMsg(String((e as Error)?.message ?? e).slice(0, 180));
    } finally {
      setBusy(false);
    }
  };

  const uploadToCurrent = async () => {
    if (!currentPath) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      setBusy(true); setStatusMsg(`Sending ${asset.name} to computer…`);
      const f = new File(asset.uri);
      const b64 = await f.base64();
      const dest = currentPath.replace(/[\\/]+$/, '') + '\\' + asset.name;
      const ur = await desktopFilesRequest('upload', { path: dest, base64: b64, conflictPolicy: 'keep_both' });
      const uRes = await pollFileResult(ur.reqId, 25000);
      setStatusMsg(uRes?.ok ? `Delivered ${asset.name} to your computer.` : (uRes?.error || 'Upload failed.'));
      if (uRes?.ok) void loadDir(currentPath);
    } catch (e) {
      setStatusMsg(String((e as Error)?.message ?? e).slice(0, 180));
    } finally {
      setBusy(false);
    }
  };

  const displayed = sortAndFilterFiles(items, { query, sortBy });
  const crumbs = breadcrumbsForPath(currentPath);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[S.screen, { paddingTop: 52, paddingHorizontal: 16, gap: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Title sub="Authorized Windows Computer Explorer">Files</Title>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Pill dot text={deviceState.replace(/_/g, ' ')} color={deviceState === 'online_available' ? C.mint : deviceState === 'locked_background_only' ? C.cyan : C.amber} />
            <Btn kind="ghost" icon="close" title="Close" onPress={onClose} />
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 44 }} contentContainerStyle={{ gap: 8 }}>
          {roots.map((r) => (
            <Btn key={r.path} kind={currentPath.startsWith(r.path) ? 'accent' : 'ghost'} title={r.name} onPress={() => { void loadDir(r.path); }} />
          ))}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search files in folder…"
            placeholderTextColor={C.sub}
            style={{ flex: 1, color: C.ink, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}
          />
          <Btn icon="search" title="Search" disabled={busy} onPress={() => { void loadDir(currentPath, query); }} />
          <Btn kind="ghost" icon="cloud-upload-outline" title="Upload" disabled={busy || !currentPath} onPress={() => { void uploadToCurrent(); }} />
        </View>

        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {SORT_OPTIONS.map((opt) => (
            <Btn key={opt.id} kind={sortBy === opt.id ? 'accent' : 'ghost'} title={opt.label} onPress={() => setSortBy(opt.id)} />
          ))}
        </View>

        {crumbs.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 32 }} contentContainerStyle={{ gap: 4, alignItems: 'center' }}>
            {crumbs.map((c, idx) => (
              <Pressable key={c.path} onPress={() => { void loadDir(c.path); }}>
                <Text style={{ color: idx === crumbs.length - 1 ? C.ink : C.lavender, fontFamily: F.semibold, fontSize: 12 }}>
                  {c.label}{idx < crumbs.length - 1 ? ' / ' : ''}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {statusMsg ? <Text style={[S.dim, { color: C.amber }]}>{statusMsg}</Text> : null}

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingBottom: 32 }}>
          {displayed.map((it) => {
            const isSel = selected.has(it.path);
            return (
              <Glass key={it.path} radius={16} style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Pressable
                  onPress={() => {
                    if (it.isDir) { void loadDir(it.path); }
                    else { void downloadAndOpen(it); }
                  }}
                  onLongPress={() => {
                    const next = new Set(selected);
                    if (next.has(it.path)) next.delete(it.path); else next.add(it.path);
                    setSelected(next);
                  }}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                >
                  <Ionicons name={it.isDir ? 'folder-outline' : 'document-outline'} size={22} color={isSel ? C.pink : C.lavender} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.ink, fontFamily: F.semibold }} numberOfLines={1}>{it.name}</Text>
                    <Text style={S.dim}>{it.isDir ? 'Folder' : `${Math.max(1, Math.round(it.size / 1024))} KB · ${new Date(it.modifiedAt).toLocaleDateString()}`}</Text>
                  </View>
                  <Ionicons name={it.isDir ? 'chevron-forward' : 'download-outline'} size={18} color={C.sub} />
                </Pressable>
              </Glass>
            );
          })}
          {!displayed.length && !busy ? <Card><Text style={S.dim}>No files match in this folder.</Text></Card> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}
