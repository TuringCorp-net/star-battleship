// ============================================================
// procgen/material.ts — 材质五工厂（视觉文档 0.3.3）
// 发光一律走 matGlow（MeshBasicMaterial，不依赖光照恒亮）；
// 受光主体走 matBase/matDark（MeshStandardMaterial）；
// 半透明件走 matGlass（MeshPhongMaterial transparent+DoubleSide）。
// ============================================================
import * as THREE from 'three';

/** 所有受光主体：轻微卡通塑料感（roughness 0.5~0.8、metalness 0.2~0.4） */
export function matBase(hex: string, rough = 0.6, metal = 0.3): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
}

/** 深色结构件：高粗糙度 */
export function matDark(hex = '#37474F'): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8, metalness: 0.2 });
}

/**
 * 发光条带/弹道/核心：恒亮。r170 的 MeshBasicMaterial 无 intensity
 * 字段，亮度乘入颜色（intensity 0.4 → 颜色 *0.4）。
 */
export function matGlow(hex: string, intensity = 1.0): THREE.MeshBasicMaterial {
  const color = new THREE.Color(hex).multiplyScalar(intensity);
  return new THREE.MeshBasicMaterial({ color });
}

/** 护盾/驾驶舱/透镜：半透明 + 双面，emissive 默认关（'#000000'） */
export function matGlass(hex: string, opacity: number, emissive = '#000000'): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({
    color: hex,
    opacity,
    transparent: true,
    side: THREE.DoubleSide,
    emissive,
    emissiveIntensity: 0.25,
    specular: new THREE.Color(hex),
    shininess: 40,
  });
}

/** 受光又自发光（引擎口、核心、行星大气） */
export function matEmissive(hex: string, emissiveHex: string, intensity = 1.0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    emissive: emissiveHex,
    emissiveIntensity: intensity,
    roughness: 0.6,
    metalness: 0.3,
  });
}
