/**
 * "Show Alice": the PHONE camera, watched by Alice while you talk (the glasses have no live video we can
 * reach). Works with the preview shown or hidden (Hide view).
 *
 * Frames (fixed 2026-12-05 after checking what was actually sent):
 *  - was 640x480, JPEG quality 0.25-0.35, unrotated (skipProcessing), and every frame was added to the
 *    conversation, so small print was unreadable and answers could be about an older frame;
 *  - now about 2 MP (4:3 when available), quality 0.6, correctly rotated, continuous autofocus; only the
 *    freshest frame is sent when you speak (OpenAI) and older pictures are dropped from the conversation;
 *  - "read this" / "look closer" takes a sharp picture on the spot (quality 0.92, focus settled first).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { live } from './live';
import { note } from './diary';
import { coachFrameMs } from './coach';
import { C, F, S } from './ui';
import { setLatestFrame, registerSharp, clearFrames, choosePictureSize, Frame } from './vision';
import { setCamera } from './deviceRoute';

export function LiveCamera({ onClose, hidden = false }: { onClose: () => void; hidden?: boolean }) {
  const [perm, ask] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [frames, setFrames] = useState(0);
  const [size, setSize] = useState<string | undefined>(undefined);
  const camReady = useRef(false);
  const errs = useRef(0);
  const sent = useRef(0);
  const shooting = useRef(false);

  useEffect(() => { if (perm && !perm.granted) ask(); }, [perm]);

  const shoot = async (quality: number): Promise<Frame | null> => {
    if (!cam.current || !camReady.current) return null;
    const p = await cam.current.takePictureAsync({ quality, base64: true, shutterSound: false, skipProcessing: false, exif: false });
    return p?.base64 ? { b64: p.base64, at: Date.now(), width: p.width, height: p.height, quality } : null;
  };

  useEffect(() => {
    if (live.state === 'off' || live.state === 'error') live.start();
    note('look-on', { hidden });
    setCamera('phone');
    live.addContext("Show Alice is on: you are now seeing the user's PHONE camera (live, refreshed about once a second). Pictures labeled \"shared\" are ones the user picked on purpose.");
    // Sharp close-up for "read this" / "look closer": let continuous autofocus settle, then a high-quality shot.
    registerSharp(async () => {
      for (let i = 0; i < 20 && shooting.current; i++) await new Promise((r) => setTimeout(r, 50));
      shooting.current = true;
      try { await new Promise((r) => setTimeout(r, 450)); const f = await shoot(0.92); if (f) note('look-sharp', { w: f.width, h: f.height, kb: Math.round(f.b64.length * 0.75 / 1024) }); return f; }
      finally { shooting.current = false; }
    });
    let last = 0, alive = true;
    // About 1 picture a second (about 3 a second in workout coach mode so movement shows).
    const t = setInterval(async () => {
      if (shooting.current || !camReady.current || live.state === 'off' || live.state === 'connecting' || Date.now() - last < coachFrameMs()) return;
      shooting.current = true; last = Date.now();
      try {
        const f = await shoot(coachFrameMs() < 1000 ? 0.45 : 0.6);
        if (alive && f) {
          setLatestFrame(f);
          if (live.streamFrame(f.b64)) { sent.current++; setFrames((n) => n + 1); }
          if (sent.current === 1) note('look-frame', { w: f.width, h: f.height, kb: Math.round(f.b64.length * 0.75 / 1024) });
        }
      } catch (e: any) { if (errs.current++ < 3) note('look-error', { msg: String(e?.message ?? e).slice(0, 120) }); }
      shooting.current = false;
    }, 100);
    return () => {
      alive = false; clearInterval(t); registerSharp(null); clearFrames(); setCamera('none');
      live.addContext('Show Alice is off: you no longer see the camera. Do not describe what you saw earlier as if it were still in front of the user.');
      note('look-off', { frames: sent.current, ready: camReady.current });
    };
  }, []);

  const onReady = async () => {
    camReady.current = true;
    try { const sizes = await cam.current?.getAvailablePictureSizesAsync(); const best = choosePictureSize(sizes ?? []); if (best) setSize(best); note('look-size', { best, n: sizes?.length ?? 0 }); } catch {}
  };
  const view = (style: any) => (
    <CameraView ref={cam} style={style} facing="back" pictureSize={size} autofocus="off" /* off = keep refocusing */ animateShutter={false}
      onCameraReady={onReady} onMountError={(e) => note('look-error', { msg: String(e?.message ?? e) })} />
  );

  if (!perm?.granted) return <Text style={[S.dim, { textAlign: 'center' }]}>Allow camera access so Alice can see.</Text>;
  // Hidden: the camera still runs (iOS needs it on screen), shrunk to a dot, so Alice sees but you don't.
  if (hidden) return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      <View style={{ width: 2, height: 2, overflow: 'hidden', opacity: 0.02 }}>{view({ width: 2, height: 2 })}</View>
      <Text style={[S.dim, { textAlign: 'center', fontFamily: F.regular }]}>● Alice sees your phone camera (view hidden)</Text>
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <View style={{ height: 260, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: C.line }}>{view({ flex: 1 })}</View>
      <Text style={[S.dim, { textAlign: 'center', fontFamily: F.regular }]}>Alice sees your phone camera. Say "what am I looking at?" or "read this" (she takes a sharper picture).</Text>
    </View>
  );
}
