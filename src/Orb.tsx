import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Canvas, Circle, Fill, Points, Shader, Skia, RadialGradient, BlurMask, vec } from '@shopify/react-native-skia';
import { orbMaterials, orbShader, type OrbState } from './orbMaterial';
import { onLevel } from './voiceLevel';

export type { OrbState } from './orbMaterial';

const glassEffect = Skia.RuntimeEffect.Make(orbShader);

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
 * Alice's living orb: her lit core inside a swirling cloud of glowing specks. Each cloud layer is drawn once
 * and turned, scaled and faded on the native thread, so it costs nothing per frame in JavaScript. The cloud
 * breathes when idle, tightens and speeds up while she thinks, and swells with the voice that is talking
 * (yours while she listens, hers while she speaks; see voiceLevel.ts).
 */
type Layer = { k: number; spread: [number, number]; count: number; size: number; tone: 'light' | 'accent' | 'body'; swell: number };
const LAYERS: Layer[] = [
  { k: 1,  spread: [0.50, 0.78], count: 260, size: 0.018, tone: 'light',  swell: 0.10 },
  { k: -2, spread: [0.62, 0.98], count: 320, size: 0.022, tone: 'accent', swell: 0.16 },
  { k: 3,  spread: [0.72, 1.06], count: 300, size: 0.016, tone: 'light',  swell: 0.18 },
  { k: -1, spread: [0.86, 1.16], count: 220, size: 0.026, tone: 'accent', swell: 0.22 },
];
/** One loop of the slowest layer, per state. Faster layers turn a whole number of times per loop. */
const LOOP_MS: Record<OrbState, number> = { idle: 90000, listening: 40000, thinking: 16000, speaking: 50000 };
const CONTRACT: Record<OrbState, number> = { idle: 1, listening: 1.04, thinking: 0.9, speaking: 1.02 };

/** Deterministic pseudo-random numbers so the cloud looks the same every launch. */
function rand(seed: number) { let x = seed | 0; return () => { x = (x * 1664525 + 1013904223) | 0; return ((x >>> 0) % 100000) / 100000; }; }

/** Specks on a thick spherical shell, projected flat, split by depth so near ones are bigger and brighter. */
function cloud(c: number, r: number, layer: Layer, seed: number) {
  const next = rand(seed);
  const depth: { x: number; y: number }[][] = [[], [], []];
  for (let i = 0; i < layer.count; i++) {
    const u = next() * 2 - 1, t = next() * Math.PI * 2;
    const ring = Math.sqrt(1 - u * u);
    const radius = r * (layer.spread[0] + (layer.spread[1] - layer.spread[0]) * Math.pow(next(), 0.7));
    const x = c + Math.cos(t) * ring * radius, y = c + u * radius * 0.96, z = Math.sin(t) * ring;
    depth[z < -0.33 ? 0 : z < 0.33 ? 1 : 2].push(vec(x, y));
  }
  return depth;
}

export function Orb({ size = 220, state = 'idle' }: { size?: number; state?: OrbState }) {
  const material = orbMaterials[state];
  const [spin] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const [level] = useState(() => new Animated.Value(0));
  const [tighten] = useState(() => new Animated.Value(1));
  const reduce = useReduceMotion();
  const small = size <= 64;
  const stateRef = useRef(state); stateRef.current = state;

  useEffect(() => {
    spin.setValue(0);
    pulse.setValue(0);
    Animated.timing(tighten, { toValue: CONTRACT[state], duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (reduce || small) return;
    const orbit = Animated.loop(Animated.timing(spin, { toValue: 1, duration: LOOP_MS[state], easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    const pulseOptions = { duration: material.pulseMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false };
    const breathe = Animated.loop(Animated.sequence([Animated.timing(pulse, { ...pulseOptions, toValue: 1 }), Animated.timing(pulse, { ...pulseOptions, toValue: 0 })]));
    orbit.start(); breathe.start();
    return () => { orbit.stop(); breathe.stop(); };
  }, [material, pulse, reduce, small, spin, state, tighten]);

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
  const core = small ? r * 0.8 : r * 0.42;
  const clouds = useMemo(() => (small ? [] : LAYERS.map((l, i) => cloud(c, r, l, 7919 * (i + 1)))), [c, r, small]);
  const tone = (t: Layer['tone'], a: number) => hex(t === 'light' ? material.light : t === 'accent' ? material.accent : material.body, a);
  const coreScale = Animated.add(1, Animated.add(Animated.multiply(pulse, material.scale - 1), Animated.multiply(level, 0.12)));
  const glowOpacity = Animated.add(0.55, Animated.add(Animated.multiply(pulse, 0.2), Animated.multiply(level, 0.45)));

  return (
    <Animated.View style={{ width: box, height: box, alignSelf: 'center' }} accessible accessibilityRole="image" accessibilityLabel={`Alice is ${state}`}>
      {/* Soft light the cloud floats in. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glowOpacity }]}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Circle cx={c} cy={c} r={r * 0.95} color={hex(material.accent, 0.22)}><BlurMask blur={r * 0.4} style="normal" /></Circle>
        </Canvas>
      </Animated.View>
      {clouds.map((depth, i) => {
        const l = LAYERS[i];
        const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${360 * l.k}deg`] });
        const scale = Animated.multiply(tighten, Animated.add(1, Animated.add(Animated.multiply(pulse, l.swell * 0.25), Animated.multiply(level, l.swell))));
        const opacity = Animated.add(0.7, Animated.multiply(level, 0.3));
        return (
          <Animated.View key={i} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity, transform: [{ rotate }, { scale }] }]}>
            <Canvas style={StyleSheet.absoluteFill}>
              {depth.map((pts, d) => (
                <React.Fragment key={d}>
                  {d === 2 ? <Points points={pts} mode="points" style="stroke" strokeCap="round" strokeWidth={Math.max(2, r * l.size * 3)} color={tone(l.tone, 0.18)}><BlurMask blur={r * 0.03} style="normal" /></Points> : null}
                  <Points points={pts} mode="points" style="stroke" strokeCap="round" strokeWidth={Math.max(1, r * l.size * (0.55 + d * 0.35))} color={tone(l.tone, [0.28, 0.55, 0.95][d])} />
                </React.Fragment>
              ))}
            </Canvas>
          </Animated.View>
        );
      })}
      {/* Alice's lit core at the heart of the cloud. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ scale: coreScale }] }]}>
        <Canvas style={StyleSheet.absoluteFill}>
          {glassEffect ? <Fill><Shader source={glassEffect} uniforms={{
            radius: core, center: vec(c, c), body: material.body, light: material.light, accent: material.accent,
          }} /></Fill> : <Circle cx={c} cy={c} r={core}>
            <RadialGradient c={vec(c - core * 0.3, c - core * 0.4)} r={core * 1.45} colors={['#F2DFFF', '#7752C8', '#231143']} />
          </Circle>}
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
