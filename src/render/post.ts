// 后处理：色散 + 暗角 + 颗粒 + 扫描线 + 去色 + 受击闪白
import * as THREE from 'three';
import { POST } from '../data/balance';

export interface PostUniforms {
  uTime: { value: number };
  uDesat: { value: number };
  uAberration: { value: number };
  uGrain: { value: number };
  uVignette: { value: number };
  uFlash: { value: number };
  uFlashColor: { value: THREE.Color };
  uScan: { value: number };
}

export function createPostShader() {
  const uniforms: PostUniforms = {
    uTime: { value: 0 },
    uDesat: { value: 0 },
    uAberration: { value: POST.aberration },
    uGrain: { value: POST.grain },
    uVignette: { value: POST.vignette },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color('#FF2D55') },
    uScan: { value: 0.05 },
  };

  const shader = {
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uDesat;
      uniform float uAberration;
      uniform float uGrain;
      uniform float uVignette;
      uniform float uFlash;
      uniform vec3 uFlashColor;
      uniform float uScan;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(443.897, 441.423));
        p += dot(p, p.yx + 19.19);
        return fract((p.x + p.y) * p.x);
      }

      void main() {
        vec2 uv = vUv;
        vec2 d = (uv - 0.5) * uAberration * 2.0;
        vec3 col;
        col.r = texture2D(tDiffuse, uv + d).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - d).b;

        // 去色（光矛瞬间世界失去颜色，只留金色）
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, vec3(lum), uDesat);

        // 扫描线
        float scan = sin(uv.y * 900.0) * 0.5 + 0.5;
        col *= 1.0 - uScan * scan;

        // 暗角
        vec2 v = uv - 0.5;
        float vig = 1.0 - uVignette * smoothstep(0.25, 0.95, dot(v, v) * 2.2);
        col *= vig;

        // 颗粒
        float g = hash(uv * vec2(1920.0, 1080.0) + fract(uTime * 37.0)) - 0.5;
        col += g * uGrain;

        // 受击闪白/闪红
        col = mix(col, uFlashColor, uFlash);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  };
  return { shader, uniforms };
}
