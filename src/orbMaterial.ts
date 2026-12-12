export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

type RGB = [number, number, number];
type OrbMaterial = { body: RGB; light: RGB; accent: RGB; ring: string[]; spinMs: number; pulseMs: number; scale: number };

export const orbMaterials: Record<OrbState, OrbMaterial> = {
  idle: {
    body: [0.33, 0.19, 0.69], light: [0.92, 0.83, 1], accent: [0.69, 0.48, 1],
    ring: [], spinMs: 0, pulseMs: 2700, scale: 1.025,
  },
  listening: {
    body: [0.39, 0.19, 0.72], light: [1, 0.81, 0.98], accent: [0.96, 0.45, 0.81],
    ring: ['#E073BC00', '#E073BC00', '#F2AEE4', '#A98CFF', '#E073BC00'], spinMs: 3700, pulseMs: 880, scale: 1.055,
  },
  thinking: {
    body: [0.24, 0.22, 0.70], light: [0.78, 0.88, 1], accent: [0.36, 0.58, 1],
    ring: ['#668BFF00', '#668BFF00', '#ABC4FF', '#9181F6', '#668BFF00'], spinMs: 2300, pulseMs: 1450, scale: 1.03,
  },
  speaking: {
    body: [0.36, 0.21, 0.72], light: [0.98, 0.91, 1], accent: [0.70, 0.64, 1],
    ring: ['#B8A1FF00', '#B8A1FF00', '#E8D9FF', '#9B84F7', '#B8A1FF00'], spinMs: 5300, pulseMs: 1130, scale: 1.045,
  },
};

/** A lit sphere with an iridescent inner fold, an asymmetric rim and a soft halo. */
export const orbShader = `
uniform float radius;
uniform float2 center;
uniform float3 body;
uniform float3 light;
uniform float3 accent;

half4 main(float2 point) {
  float2 p = (point - center) / radius;
  float distance = length(p);
  float aa = 0.8 / radius;
  float edge = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, distance);
  float depth = sqrt(max(0.0, 1.0 - dot(p, p)));
  float3 normal = float3(p, depth);
  float illumination = clamp(dot(normal, normalize(float3(-0.53, -0.57, 0.69))), 0.0, 1.0);
  float3 color = mix(float3(0.09, 0.042, 0.20), body, sqrt(illumination));

  // Internal light bends over the face of the sphere.
  float fold = p.y + 0.49 * p.x + 0.60 * p.x * p.x - 0.38;
  float band = exp(-fold * fold * 30.0);
  color = mix(color, accent, band * (0.28 + 0.27 * depth));
  float foldEdge = fold + 0.07;
  color += light * exp(-foldEdge * foldEdge * 340.0) * depth * 0.13;

  float2 reflection = p - float2(-0.31, -0.44);
  float2 shaped = float2(reflection.x - 0.32 * reflection.y, reflection.y + 0.34 * reflection.x);
  float highlight = exp(-dot(shaped * float2(2.7, 4.7), shaped * float2(2.7, 4.7)));
  color = mix(color, light, 0.69 * highlight + 0.30 * highlight * highlight);

  float rim = smoothstep(0.73, 1.0, distance);
  float rimLight = clamp(0.38 + (-0.43 * p.y - 0.27 * p.x), 0.05, 1.0);
  color = mix(color, accent, rim * 0.34);
  color = mix(color, light, smoothstep(0.94, 1.0, distance) * rimLight);

  float halo = 0.23 * exp(-max(0.0, distance - 0.98) * 9.0) * (1.0 - smoothstep(1.27, 1.48, distance));
  float alpha = edge + (1.0 - edge) * halo;
  return half4(clamp(color, 0.0, 1.0) * edge + accent * halo * (1.0 - edge), alpha);
}
`;
