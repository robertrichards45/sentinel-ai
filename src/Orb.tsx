import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Canvas, Circle, Path, Points, Skia, RadialGradient, BlurMask, vec } from '@shopify/react-native-skia';
import { orbMaterials, type OrbState } from './orbMaterial';
import { onLevel } from './voiceLevel';
import { getSettings, onSettings } from './settings';

export type { OrbState } from './orbMaterial';


function useReduceMotion() {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    let current = true;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      current = false;
      setReduce(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (current) setReduce(enabled);
    }).catch(() => {});
    return () => { current = false; listener.remove(); };
  }, []);
  return reduce;
}

const hex = ([r, g, b]: [number, number, number], a = 1) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;

/**
 * Alice's orb: one ball of swirling purple energy. A soft glowing core (no hard edge) inside a cloud of light
 * that is densest near the middle; some specks are short streaks along their direction of spin, so it reads as
 * motion. Specks add their light together where they overlap. Layers are drawn once and turned, scaled and
 * faded on the native thread, so it costs nothing per frame in JavaScript. It breathes when idle, swirls
 * faster and tightens while she thinks, and swells with the voice that's talking (see voiceLevel.ts).
 */
type Layer = { k: number; spread: [number, number]; count: number; tone: 'light' | 'accent'; swell: number };
const LAYERS: Layer[] = [
  { k: 1,  spread: [0.20, 0.55], count: 260, tone: 'light',  swell: 0.08 },
  { k: -2, spread: [0.30, 0.75], count: 300, tone: 'accent', swell: 0.12 },
  { k: 3,  spread: [0.40, 0.95], count: 280, tone: 'light',  swell: 0.16 },
  { k: -1, spread: [0.55, 1.10], count: 200, tone: 'accent', swell: 0.20 },
];
/** One loop of the slowest layer, per state. Faster layers turn a whole number of times per loop. */
const LOOP_MS: Record<OrbState, number> = { idle: 60000, listening: 30000, thinking: 12000, speaking: 36000 };
const CONTRACT: Record<OrbState, number> = { idle: 1, listening: 1.04, thinking: 0.9, speaking: 1.02 };
const ALPHAS = [0.1, 0.2, 0.34, 0.5];
/** Free movement: one loop of the wander path, how far it roams (share of size), and how far the rings swing (degrees). */
const WANDER_MS: Record<OrbState, number> = { idle: 17000, listening: 22000, thinking: 6500, speaking: 10500 };
const WANDER_AMP: Record<OrbState, number> = { idle: 0.1, listening: 0.035, thinking: 0.06, speaking: 0.08 };
const SWING_DEG: Record<OrbState, number> = { idle: 32, listening: 14, thinking: 48, speaking: 38 };
/** A smooth looping figure (Lissajous curve), sampled so Animated can follow it on the native thread. */
const WANDER_T = Array.from({ length: 49 }, (_, i) => i / 48);
const wanderX = WANDER_T.map((t) => Math.sin(2 * Math.PI * t) * 0.75 + Math.sin(6 * Math.PI * t + 0.9) * 0.25);
const wanderY = WANDER_T.map((t) => Math.sin(4 * Math.PI * t + 0.6) * 0.65 + Math.cos(2 * Math.PI * t) * 0.35);
/** Each ring or layer swings on its own axis and phase, so the parts move in different directions. */
function swingPath(phase: number, harmonic: number) { return WANDER_T.map((t) => Math.sin(2 * Math.PI * harmonic * t + phase)); }

/** Deterministic pseudo-random numbers so the cloud looks the same every launch. */
function rand(seed: number) { let x = seed | 0; return () => { x = (x * 1664525 + 1013904223) | 0; return ((x >>> 0) % 100000) / 100000; }; }
function gauss(next: () => number) { const u = Math.max(1e-6, next()), v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/** Dots and streaks for one layer, grouped by brightness so each group is one draw. */
function cloud(c: number, r: number, layer: Layer, seed: number) {
  const next = rand(seed);
  const dots: { x: number; y: number }[][] = ALPHAS.map(() => []);
  const streaks = ALPHAS.map(() => Skia.PathBuilder.Make());
  for (let i = 0; i < layer.count; i++) {
    const g = Math.min(1, Math.abs(gauss(next)) * 0.5);
    const rad = layer.spread[0] + (layer.spread[1] - layer.spread[0]) * g;
    const th = next() * Math.PI * 2, u = next() * 2 - 1, ring = Math.sqrt(1 - u * u);
    const x = Math.cos(th) * ring * rad, y = u * rad, z = Math.sin(th) * ring;
    const pr = Math.hypot(x, y), pa = Math.atan2(y, x);
    const near = (z + 1) / 2, inner = Math.max(0, 1 - pr);
    const bright = (0.07 + 0.32 * near) * (0.6 + 0.7 * inner);
    const bucket = Math.min(ALPHAS.length - 1, Math.max(0, Math.round((bright / 0.5) * (ALPHAS.length - 1))));
    const R = pr * r;
    if (next() < 0.3) {
      const len = (3 + 5 * next()) * (layer.k > 0 ? 1 : -1);
      const deg = (pa * 180) / Math.PI;
      streaks[bucket].addArc({ x: c - R, y: c - R, width: R * 2, height: R * 2 }, layer.k > 0 ? deg - len : deg, Math.abs(len));
    } else dots[bucket].push(vec(c + Math.cos(pa) * R, c + Math.sin(pa) * R));
  }
  return { dots, streaks: streaks.map((b) => b.detach()) };
}

/** Holographic HUD rings around the core (Customize → Orb): segmented arcs, tick marks and a dashed inner ring, each
 *  turning at its own speed in the orb's own colors. Built once; turned on the native thread. */
type Ring = { k: number; path: ReturnType<typeof Skia.PathBuilder.Make> extends { detach(): infer P } ? P : never; width: number; tone: 'light' | 'accent'; alpha: number };
function hudRings(c: number, r: number): Ring[] {
  const arc = (rad: number, segments: [number, number][]) => { const b = Skia.PathBuilder.Make(); for (const [from, sweep] of segments) b.addArc({ x: c - rad, y: c - rad, width: rad * 2, height: rad * 2 }, from, sweep); return b.detach(); };
  const ticks = (rad: number, n: number, long: number) => { const b = Skia.PathBuilder.Make(); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, len = i % long === 0 ? r * 0.07 : r * 0.03; b.moveTo(c + Math.cos(a) * rad, c + Math.sin(a) * rad); b.lineTo(c + Math.cos(a) * (rad + len), c + Math.sin(a) * (rad + len)); } return b.detach(); };
  const dashes = (rad: number, n: number) => arc(rad, Array.from({ length: n }, (_, i) => [(i * 360) / n, 360 / n / 2] as [number, number]));
  return [
    { k: 1, path: arc(r * 1.06, [[0, 78], [120, 78], [240, 78]]), width: Math.max(1.5, r * 0.022), tone: 'accent', alpha: 0.75 },
    { k: -1, path: ticks(r * 1.18, 72, 6), width: Math.max(1, r * 0.01), tone: 'light', alpha: 0.45 },
    { k: 2, path: dashes(r * 0.8, 36), width: Math.max(1, r * 0.012), tone: 'light', alpha: 0.35 },
    { k: -3, path: arc(r * 0.92, [[30, 22], [150, 22], [270, 22]]), width: Math.max(2, r * 0.03), tone: 'accent', alpha: 0.6 },
    { k: 0, path: arc(r * 1.32, [[0, 360]]), width: Math.max(0.8, r * 0.006), tone: 'accent', alpha: 0.22 },
  ];
}
function useOrbStyle() {
  const [style, setStyle] = useState(getSettings().orbStyle ?? 'hud');
  useEffect(() => onSettings((st) => setStyle(st.orbStyle ?? 'hud')), []);
  return style;
}

export function Orb({ size = 220, state = 'idle' }: { size?: number; state?: OrbState }) {
  const orbStyle = useOrbStyle();
  const material = orbMaterials[state];
  const [spin] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const [level] = useState(() => new Animated.Value(0));
  const [tighten] = useState(() => new Animated.Value(1));
  const [wander] = useState(() => new Animated.Value(0));
  const [amp] = useState(() => new Animated.Value(0));
  const [swing] = useState(() => new Animated.Value(0));
  const reduce = useReduceMotion();
  const small = size <= 64;
  const stateRef = useRef(state); stateRef.current = state;

  useEffect(() => {
    spin.setValue(0);
    pulse.setValue(0);
    Animated.timing(tighten, { toValue: CONTRACT[state], duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (reduce || small) { amp.setValue(0); swing.setValue(0); return; }
    // Ease into the new mood's range of motion instead of jumping.
    Animated.timing(amp, { toValue: WANDER_AMP[state], duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    Animated.timing(swing, { toValue: SWING_DEG[state] / 48, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    const roam = Animated.loop(Animated.timing(wander, { toValue: 1, duration: WANDER_MS[state], easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    roam.start();
    const orbit = Animated.loop(Animated.timing(spin, { toValue: 1, duration: LOOP_MS[state], easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    const pulseOptions = { duration: material.pulseMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false };
    const breathe = Animated.loop(Animated.sequence([Animated.timing(pulse, { ...pulseOptions, toValue: 1 }), Animated.timing(pulse, { ...pulseOptions, toValue: 0 })]));
    orbit.start(); breathe.start();
    return () => { orbit.stop(); breathe.stop(); roam.stop(); };
  }, [amp, material, pulse, reduce, small, spin, state, swing, tighten, wander]);

  // Follow the voice: rise fast, fall slowly, like a level meter. Only the matching voice counts.
  useEffect(() => {
    if (reduce || small) return;
    let decay: ReturnType<typeof setTimeout> | null = null;
    const off = onLevel((v, who) => {
      const s = stateRef.current;
      if (!((s === 'speaking' && who === 'alice') || (s === 'listening' && who === 'you'))) return;
      Animated.timing(level, { toValue: v, duration: 70, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      if (decay) clearTimeout(decay);
      decay = setTimeout(() => Animated.timing(level, { toValue: 0, duration: 420, useNativeDriver: true }).start(), 160);
    });
    return () => { off(); if (decay) clearTimeout(decay); level.setValue(0); };
  }, [level, reduce, small]);

  const box = size * 1.5; // room for the cloud and glow
  const c = box / 2, r = size / 2;
  const clouds = useMemo(() => (small ? [] : LAYERS.map((l, i) => cloud(c, r, l, 7919 * (i + 1)))), [c, r, small]);
  const rings = useMemo(() => (small || orbStyle !== 'hud' ? [] : hudRings(c, r)), [c, r, small, orbStyle]);
  const rgb = (v: [number, number, number], a: number) => hex(v, a);
  const tone = (t: Layer['tone'], a: number) => rgb(t === 'light' ? material.light : material.accent, a);
  const core = r * (small ? 0.62 : 0.36);
  const coreScale = Animated.add(1, Animated.add(Animated.multiply(pulse, 0.12), Animated.multiply(level, 0.3)));
  const glowOpacity = Animated.add(0.6, Animated.add(Animated.multiply(pulse, 0.15), Animated.multiply(level, 0.35)));
  // Where the whole orb has drifted to, plus a slight lean into the direction it is moving.
  const roamX = Animated.multiply(wander.interpolate({ inputRange: WANDER_T, outputRange: wanderX }), Animated.multiply(amp, size));
  const roamY = Animated.multiply(wander.interpolate({ inputRange: WANDER_T, outputRange: wanderY }), Animated.multiply(amp, size));
  const lean = Animated.multiply(wander.interpolate({ inputRange: WANDER_T, outputRange: swingPath(1.2, 1) }), Animated.multiply(amp, 60))
    .interpolate({ inputRange: [-10, 10], outputRange: ['-10deg', '10deg'] });
  /** A 3D tilt for one part: its own axis mix, phase and speed. */
  const tilt = (i: number, strength: number) => {
    const deg = (ph: number, h: number) => Animated.multiply(wander.interpolate({ inputRange: WANDER_T, outputRange: swingPath(ph, h) }), Animated.multiply(swing, 48 * strength))
      .interpolate({ inputRange: [-90, 90], outputRange: ['-90deg', '90deg'] });
    return [{ perspective: box * 3 }, { rotateX: deg(i * 1.7, 1 + (i % 2)) }, { rotateY: deg(i * 2.3 + 0.8, i % 3 === 0 ? 2 : 1) }];
  };

  return (
    <Animated.View style={{ width: box, height: box, alignSelf: 'center', transform: [{ translateX: roamX }, { translateY: roamY }, { rotate: lean }] }} accessible accessibilityRole="image" accessibilityLabel={`Alice is ${state}`}>
      {/* The light the energy sits in. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glowOpacity }]}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Circle cx={c} cy={c} r={r * 1.35}>
            <RadialGradient c={vec(c, c)} r={r * 1.35} colors={[rgb(material.accent, 0.32), rgb(material.body, 0.18), rgb(material.body, 0)]} positions={[0, 0.5, 1]} />
          </Circle>
        </Canvas>
      </Animated.View>
      {clouds.map((layerCloud, i) => {
        const l = LAYERS[i];
        const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${360 * l.k}deg`] });
        const scale = Animated.multiply(tighten, Animated.add(1, Animated.add(Animated.multiply(pulse, l.swell * 0.3), Animated.multiply(level, l.swell))));
        const opacity = Animated.add(0.75, Animated.multiply(level, 0.25));
        return (
          <Animated.View key={i} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity, transform: [...tilt(i, 0.35), { rotate }, { scale }] }]}>
            <Canvas style={StyleSheet.absoluteFill}>
              {ALPHAS.map((a, b) => (
                <React.Fragment key={b}>
                  {layerCloud.dots[b].length ? <Points points={layerCloud.dots[b]} mode="points" style="stroke" strokeCap="round" strokeWidth={Math.max(1, r * (0.008 + 0.012 * b / 3))} color={tone(l.tone, a)} blendMode="plus" /> : null}
                  <Path path={layerCloud.streaks[b]} style="stroke" strokeCap="round" strokeWidth={Math.max(0.8, r * (0.007 + 0.01 * b / 3))} color={tone(l.tone, a)} blendMode="plus" />
                </React.Fragment>
              ))}
            </Canvas>
          </Animated.View>
        );
      })}
      {rings.map((ring, i) => {
        const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${360 * ring.k}deg`] });
        const opacity = Animated.add(0.7, Animated.add(Animated.multiply(pulse, 0.15), Animated.multiply(level, 0.3)));
        return (
          <Animated.View key={'ring' + i} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity, transform: [...tilt(i + 3, 1), { rotate }, { scale: tighten }] }]}>
            <Canvas style={StyleSheet.absoluteFill}>
              <Path path={ring.path} style="stroke" strokeCap="round" strokeWidth={ring.width} color={tone(ring.tone, ring.alpha)} blendMode="plus" />
            </Canvas>
          </Animated.View>
        );
      })}
      {/* The glowing heart: soft, no hard edge, brightest in the middle. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ scale: coreScale }] }]}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Circle cx={c} cy={c} r={core * 1.6} blendMode="plus">
            <RadialGradient c={vec(c, c)} r={core * 1.6} colors={[rgb(material.light, 0.8), rgb(material.accent, 0.55), rgb(material.body, 0.3), rgb(material.accent, 0)]} positions={[0, 0.3, 0.6, 1]} />
          </Circle>
        </Canvas>
      </Animated.View>
    </Animated.View>
  );
}

/** Soft coloured lights behind every screen (static, drawn once). */
export function Backdrop({ mood = 'idle' }: { mood?: OrbState }) {
  const { width: w, height: h } = useWindowDimensions();
  const warm = mood === 'listening';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#05060F' }]}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Circle cx={w * 0.12} cy={h * 0.12} r={w * 0.62} color={warm ? '#6241AE' : '#41436F'} opacity={0.38}><BlurMask blur={110} style="normal" /></Circle>
        <Circle cx={w} cy={h * 0.48} r={w * 0.5} color={warm ? '#683C72' : '#28485D'} opacity={0.25}><BlurMask blur={110} style="normal" /></Circle>
      </Canvas>
    </View>
  );
}

/** Animated equaliser bars for "listening". */
export function VoiceBars({ active }: { active: boolean }) {
  const [vals] = useState(() => [0, 1, 2, 3, 4, 5, 6].map(() => new Animated.Value(0.3)));
  const reduce = useReduceMotion();
  useEffect(() => {
    if (!active || reduce) { vals.forEach((v, i) => v.setValue(reduce && active ? 0.3 + (3 - Math.abs(3 - i)) * 0.1 : 0.3)); return; }
    const loops = vals.map((v, i) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 380 + i * 40, delay: i * 70, useNativeDriver: true, isInteraction: false }),
      Animated.timing(v, { toValue: 0.3, duration: 380 + i * 40, useNativeDriver: true, isInteraction: false }),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [active, reduce, vals]);
  const colors = ['#59D8FF', '#8C9BFF', '#B9A2FF', '#FF9AE6', '#B9A2FF', '#8C9BFF', '#59D8FF'];
  return (
    <View style={{ flexDirection: 'row', gap: 6, height: 44, alignItems: 'center', alignSelf: 'center' }} accessibilityElementsHidden>
      {vals.map((v, i) => (
        <Animated.View key={i} style={{ width: 6, height: 44, borderRadius: 3, backgroundColor: colors[i], transform: [{ scaleY: v }] }} />
      ))}
    </View>
  );
}
