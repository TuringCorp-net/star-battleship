// 程序化纹理：全部 Canvas 生成，缓存复用（零外部资源）
import * as THREE from 'three';

const cache = new Map<string, THREE.Texture>();

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, key: string): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  cache.set(key, t);
  return t;
}

/** 柔和光点（粒子、尾焰、尘埃） */
export function glowTexture(): THREE.Texture {
  const key = 'glow';
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, x] = canvas(128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return finish(c, key);
}

/** 敌弹：实心核 + 亮环 + 外晕（保证可读性） */
export function ringBulletTexture(): THREE.Texture {
  const key = 'ringbullet';
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, x] = canvas(128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return finish(c, key);
}

/** 我方弹：细长光条 */
export function streakTexture(): THREE.Texture {
  const key = 'streak';
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, x] = canvas(64);
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.62, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  // 横向柔化
  const gx = x.createLinearGradient(0, 0, 64, 0);
  gx.addColorStop(0, 'rgba(0,0,0,1)');
  gx.addColorStop(0.5, 'rgba(0,0,0,0)');
  gx.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = gx;
  x.fillRect(0, 0, 64, 64);
  return finish(c, key);
}

/** 星点：核心锐利 + 极小晕 */
export function starTexture(): THREE.Texture {
  const key = 'star';
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, x] = canvas(64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return finish(c, key);
}

/** 冲击波环 */
export function ringTexture(): THREE.Texture {
  const key = 'ring';
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, x] = canvas(256);
  x.strokeStyle = 'rgba(255,255,255,0.95)';
  x.lineWidth = 6;
  x.beginPath();
  x.arc(128, 128, 112, 0, Math.PI * 2);
  x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.35)';
  x.lineWidth = 18;
  x.beginPath();
  x.arc(128, 128, 112, 0, Math.PI * 2);
  x.stroke();
  return finish(c, key);
}

export function disposeTextures(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}
