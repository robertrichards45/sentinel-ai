import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Canvas, Circle, Fill, Shader, Skia, SweepGradient, RadialGradient, BlurMask, vec } from '@shopify/react-native-skia';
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

export function Orb({ size = 220, state = 'idle' }: { size?: number; state?: OrbState }) {
  const material = orbMaterials[state];
  const [spin] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const reduce = useReduceMotion();
  useEffect(() => {
    spin.setValue(0);
    pulse.setValue(0);
    if (reduce || size <= 64) return;
    const orbit = material.spinMs ? Animated.loop(Animated.timing(spin, {
      toValue: 1, duration: material.spinMs, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    })) : null;
    const pulseOptions = { duration: material.pulseMs, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false };
    const breathe = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { ...pulseOptions, toValue: 1 }),
      Animated.timing(pulse, { ...pulseOptions, toValue: 0 }),
    ]));
    orbit?.start();
    breathe.start();
    return () => { orbit?.stop(); breathe.stop(); };
  }, [material, pulse, reduce, size, spin]);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, material.scale] });
  const box = size * 1.5; // room for the glow
  const c = box / 2, r = size / 2;

  return (
    <Animated.View style={{ width: box, height: box, alignSelf: 'center', transform: [{ scale }] }} accessible accessibilityRole="image" accessibilityLabel={`Alice is ${state}`}>
      <Canvas style={StyleSheet.absoluteFill}>
        {glassEffect ? <Fill><Shader source={glassEffect} uniforms={{
          radius: r, center: vec(c, c), body: material.body, light: material.light, accent: material.accent,
        }} /></Fill> : <Circle cx={c} cy={c} r={r}>
          <RadialGradient c={vec(c - r * 0.3, c - r * 0.4)} r={r * 1.45} colors={['#F2DFFF', '#7752C8', '#231143']} />
        </Circle>}
      </Canvas>
      {size > 64 && material.ring.length > 0 ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Circle cx={c} cy={c} r={r * 1.13} style="stroke" strokeWidth={Math.max(1, r * 0.025)}>
            <SweepGradient c={vec(c, c)} colors={material.ring} positions={[0, 0.44, 0.72, 0.82, 1]} />
          </Circle>
        </Canvas>
      </Animated.View> : null}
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
