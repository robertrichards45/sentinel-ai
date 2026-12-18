import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Canvas, Circle, Fill, Path, Shader, Skia, RadialGradient, BlurMask, vec } from '@shopify/react-native-skia';
import { orbMaterials, orbShader, type OrbState } from './orbMaterial';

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

/** One full turn of the slowest ring per state; faster rings turn a whole number of times per loop so it repeats seamlessly. */
const HUD_LOOP_MS: Record<OrbState, number> = { idle: 60000, listening: 24000, thinking: 15000, speaking: 36000 };

function hudPaths(c: number, r: number) {
  const B = () => Skia.PathBuilder.Make();
  const arc = (b: ReturnType<typeof B>, radius: number, start: number, sweep: number) =>
    b.addArc({ x: c - radius, y: c - radius, width: radius * 2, height: radius * 2 }, start, sweep);
  // Outer dial: 72 ticks, every sixth one longer, on a thin circle.
  const ticks = B(), ro = r * 1.16;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, len = i % 6 === 0 ? r * 0.09 : r * 0.04;
    ticks.moveTo(c + Math.cos(a) * ro, c + Math.sin(a) * ro);
    ticks.lineTo(c + Math.cos(a) * (ro - len), c + Math.sin(a) * (ro - len));
  }
  const dial = B().addCircle(c, c, ro);
  // Middle: four heavy segments of different lengths.
  const segments = B();
  for (const [a, b] of [[-20, 78], [82, 34], [138, 104], [268, 56]]) arc(segments, r * 0.99, a, b);
  // Inner: fine dashes with one gap, like a scanning ring.
  const dashes = B();
  for (let i = 0; i < 40; i++) if (i % 10 !== 9) arc(dashes, r * 0.8, i * 9, 5);
  // Thin guide circles framing the core.
  const guides = B().addCircle(c, c, r * 0.88).addCircle(c, c, r * 0.72);
  return { ticks: ticks.detach(), dial: dial.detach(), segments: segments.detach(), dashes: dashes.detach(), guides: guides.detach() };
}

export function Orb({ size = 220, state = 'idle' }: { size?: number; state?: OrbState }) {
  const material = orbMaterials[state];
  const [spin] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const reduce = useReduceMotion();
  const small = size <= 64;
  useEffect(() => {
    spin.setValue(0);
    pulse.setValue(0);
    if (reduce || small) return;
    const orbit = Animated.loop(Animated.timing(spin, {
      toValue: 1, duration: HUD_LOOP_MS[state], easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    const pulseOptions = { duration: material.pulseMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false };
    const breathe = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { ...pulseOptions, toValue: 1 }),
      Animated.timing(pulse, { ...pulseOptions, toValue: 0 }),
    ]));
    orbit.start();
    breathe.start();
    return () => { orbit.stop(); breathe.stop(); };
  }, [material, pulse, reduce, small, spin, state]);

  const turn = (k: number) => spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${360 * k}deg`] });
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, material.scale] });
  const glow = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });
  const box = size * 1.5; // room for the rings and glow
  const c = box / 2, r = size / 2;
  const core = r * 0.6;
  const paths = useMemo(() => hudPaths(c, r), [c, r]);
  const light = hex(material.light), accent = hex(material.accent);
  const w = (f: number) => Math.max(0.75, r * f);
  const layer = (k: number, children: React.ReactNode, opacity?: Animated.AnimatedInterpolation<number>) => (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: opacity ?? 1, transform: [{ rotate: turn(k) }] }]}>
      <Canvas style={StyleSheet.absoluteFill}>{children}</Canvas>
    </Animated.View>
  );

  return (
    <Animated.View style={{ width: box, height: box, alignSelf: 'center', transform: [{ scale }] }} accessible accessibilityRole="image" accessibilityLabel={`Alice is ${state}`}>
      <Canvas style={StyleSheet.absoluteFill}>
        {/* Soft light the rings sit in. */}
        <Circle cx={c} cy={c} r={r * 1.05} color={hex(material.accent, 0.16)}><BlurMask blur={r * 0.35} style="normal" /></Circle>
        {/* Glowing core: Alice's original lit sphere, smaller, at the centre of the rings. */}
        {glassEffect ? <Fill><Shader source={glassEffect} uniforms={{
          radius: small ? r : core, center: vec(c, c), body: material.body, light: material.light, accent: material.accent,
        }} /></Fill> : <Circle cx={c} cy={c} r={small ? r : core}>
          <RadialGradient c={vec(c - r * 0.2, c - r * 0.25)} r={core * 1.45} colors={['#F2DFFF', '#7752C8', '#231143']} />
        </Circle>}
        {!small ? <Path path={paths.guides} style="stroke" strokeWidth={w(0.008)} color={hex(material.light, 0.28)} /> : null}
        {small ? <Path path={paths.dial} style="stroke" strokeWidth={w(0.03)} color={hex(material.light, 0.45)} /> : null}
      </Canvas>
      {!small ? <>
        {layer(1, <>
          <Path path={paths.dial} style="stroke" strokeWidth={w(0.008)} color={hex(material.light, 0.35)} />
          <Path path={paths.ticks} style="stroke" strokeWidth={w(0.012)} strokeCap="round" color={hex(material.light, 0.6)} />
        </>)}
        {layer(-3, <>
          <Path path={paths.segments} style="stroke" strokeWidth={w(0.07)} color={hex(material.accent, 0.5)}><BlurMask blur={r * 0.06} style="normal" /></Path>
          <Path path={paths.segments} style="stroke" strokeWidth={w(0.045)} color={accent} />
        </>, glow)}
        {layer(5, <Path path={paths.dashes} style="stroke" strokeWidth={w(0.022)} strokeCap="round" color={light} />)}
      </> : null}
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
