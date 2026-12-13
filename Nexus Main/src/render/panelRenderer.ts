import * as THREE from "three";

export type ThreePanelEffectProps = {
  mode: "glass" | "glow" | "liquid";
  quality?: "fidelity" | "performance";
  colorA: string;
  colorB: string;
  intensity: number;
  depth?: number;
  reflection?: boolean;
  active: boolean;
};

const hexToRgb01 = (hex: string) => {
  const value = String(hex || "").replace("#", "").trim();
  const fallback = [0.45, 0.55, 1];
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return fallback;
  return [
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
  ];
};

export function createPanelRenderer(canvas: HTMLCanvasElement, props: ThreePanelEffectProps) {
  const { mode, quality, colorA, colorB, intensity, active, depth, reflection } = props;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  camera.position.z = 1;

  const uniforms = {
    uTime: { value: 0 },
    uColorA: { value: new THREE.Color(...hexToRgb01(colorA)) },
    uColorB: { value: new THREE.Color(...hexToRgb01(colorB)) },
    uIntensity: { value: Math.max(0.1, Math.min(2.2, intensity)) },
    uActive: { value: active ? 1 : 0.55 },
    uDepth: { value: depth ?? 1.0 },
    uReflection: { value: reflection ? 1 : 0 },
    uGlowOnly: { value: mode === "glow" ? 1 : 0 },
    uMode: { value: mode === "glow" ? 1 : mode === "liquid" ? 2 : 0 },
    uRefraction: { value: mode === "liquid" ? 1 : 0 },
    uChromatic: {
      value:
        mode === "liquid"
          ? quality === "fidelity"
            ? 0.9
            : 0.72
          : 0,
    },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    dithering: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uIntensity;
      uniform float uActive;
      uniform float uGlowOnly;
      uniform float uDepth;
      uniform float uReflection;
      uniform float uMode;
      uniform float uRefraction;
      uniform float uChromatic;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec2 uv = vUv;
        float pulse = 0.5 + 0.5 * sin(uTime * 0.85);
        float wave = sin((uv.x + uTime * 0.035) * 7.0) * sin((uv.y - uTime * 0.03) * 5.0);
        vec3 grad = mix(uColorA, uColorB, clamp(uv.y * 0.88 + 0.12 + wave * 0.06, 0.0, 1.0));
        float grain = hash(uv * 110.0) * 0.03 + hash(gl_FragCoord.xy * 0.5) * 0.02;

        float alpha;
        if (uMode > 1.5) {
          float t = uTime * 0.32;
          float waveA = sin((uv.x + t) * 9.0) * cos((uv.y - t * 0.8) * 8.0);
          float waveB = sin((uv.y * 11.0 - t * 1.2) + cos(uv.x * 7.0 + t * 0.5));
          float liquid = (waveA + waveB) * 0.5;
          vec2 distortion = vec2(
            sin((uv.y + t) * 12.0) + cos((uv.x - t) * 10.0),
            cos((uv.x + t * 0.8) * 11.0) - sin((uv.y - t) * 9.0)
          ) * (0.0042 * uRefraction * (0.8 + 0.2 * uActive));
          float edge = 1.0 - min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) * 2.0;
          float rim = smoothstep(0.2, 0.98, edge);
          vec3 base = mix(uColorA, uColorB, clamp(uv.y + liquid * 0.08 + distortion.y * 8.0, 0.0, 1.0));
          vec3 splitA = mix(base, uColorA, 0.24 + 0.3 * rim);
          vec3 splitB = mix(base, uColorB, 0.24 + 0.3 * (1.0 - rim));
          vec3 shifted = mix(splitA, splitB, clamp(0.5 + distortion.x * 24.0, 0.0, 1.0));
          grad = mix(base, shifted, clamp(uChromatic, 0.0, 1.0));
          float highlight = smoothstep(0.18, 1.0, sin((uv.x + uv.y + t * 0.35) * 8.0) * 0.5 + 0.5);
          float sheen = 0.12 + 0.2 * highlight;
          alpha = (0.14 + sheen + rim * 0.16) * uIntensity * (0.74 + 0.26 * uActive);
        } else if (uGlowOnly > 0.5) {
          float edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
          float ring = smoothstep(0.17, 0.03, edge);
          alpha = ring * (0.25 + 0.45 * pulse) * uIntensity * (0.72 + 0.28 * uActive);
          grad = mix(grad, vec3(1.0), 0.18);
        } else {
          // Elegant Glass Mode (uMode == 0) — Clean, polished, no noise
          // Base glass color gradient
          vec3 glassBase = mix(uColorA, uColorB, clamp(uv.y, 0.0, 1.0));

          // Stable reflection line (no moving sweep drift across panels).
          float sweepCoord = uv.x + uv.y * 0.5;
          float sweepLine1 = smoothstep(0.06, 0.0, abs(fract(sweepCoord) - 0.5));
          float sweepLine2 = smoothstep(0.15, 0.0, abs(fract(sweepCoord + 0.2) - 0.5));
          float sheen = (sweepLine1 * 0.35 + sweepLine2 * 0.12) * uDepth * uReflection;

          // Clean, soft inner glow
          float edgeX = min(uv.x, 1.0 - uv.x);
          float edgeY = min(uv.y, 1.0 - uv.y);
          float edge = min(edgeX, edgeY) * 2.0;
          float innerRim = smoothstep(0.4, 0.0, edge) * 0.12 * uDepth;

          // Combine lighting passes
          float frosting = grain * 0.6 * uDepth;
          float lightAdd = sheen + innerRim + frosting;

          grad = glassBase + lightAdd;

          // Base alpha provides the tint, lightAdd boosts opacity to simulate solids/reflections
          float baseAlpha = 0.06 * uDepth;
          alpha = (baseAlpha + lightAdd * 0.75) * uIntensity * (0.55 + 0.45 * uActive);
        }
        gl_FragColor = vec4(grad, clamp(alpha, 0.0, 1.0));
      }
    `,
  });

  const geometry = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    powerPreference:
      mode === "liquid" && quality === "fidelity"
        ? "high-performance"
        : "default",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  return {
    renderer, scene, camera, uniforms,
    setProps(current: ThreePanelEffectProps) {
      uniforms.uColorA.value.setRGB(...hexToRgb01(current.colorA));
      uniforms.uColorB.value.setRGB(...hexToRgb01(current.colorB));
      uniforms.uIntensity.value = Math.max(0.1, Math.min(2.2, current.intensity));
      uniforms.uActive.value = current.active ? 1 : 0.55;
      uniforms.uDepth.value = current.depth ?? 1.0;
      uniforms.uReflection.value = current.reflection ? 1 : 0;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}

export type PanelRenderer = ReturnType<typeof createPanelRenderer>;
