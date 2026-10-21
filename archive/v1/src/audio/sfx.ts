// ============================================================
// audio/sfx.ts — 音效合成函数库（AudioSys.play 全部 18 种 SfxName）
// 配方：GDD 10.1–10.5 + 实现任务清单。零音频文件，全部 Web Audio 合成。
// 纪律：音效短促（<1s）防堆积；大爆炸用 gain 包络 + 混响避免爆音；
//       未初始化（getAudio() 为 null）时全部静默 no-op，不抛错。
// ============================================================

import { getAudio } from './ctx';

// ---------- 共享工具 ----------

let noiseBuf: AudioBuffer | null = null;

/** 共享白噪声 buffer（创建一次；每次播放随机偏移，避免机械重复） */
function sharedNoise(actx: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    const len = Math.max(1, Math.floor(actx.sampleRate * 1.2));
    const buf = actx.createBuffer(1, len, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noiseBuf = buf;
  }
  return noiseBuf;
}

/** 白噪声源：t0 起播、dur 长度、rate 变速（>1 更亮更脆） */
export function noiseSource(actx: AudioContext, t0: number, dur: number, rate = 1): AudioBufferSourceNode {
  const src = actx.createBufferSource();
  src.buffer = sharedNoise(actx);
  src.playbackRate.value = rate;
  src.start(t0, Math.random() * 0.6);
  src.stop(t0 + dur);
  return src;
}

/** 指数衰减包络（瞬时起音，峰 peak → 0.0001，指数不可到 0） */
export function decay(actx: AudioContext, peak: number, dur: number, t0 = 0): GainNode {
  const g = actx.createGain();
  g.gain.setValueAtTime(peak, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  return g;
}

/** 快起音 + 指数衰减（attack→decay 两段包络，短促瞬态用） */
function blip(actx: AudioContext, peak: number, attack: number, dur: number, t0 = 0): GainNode {
  const g = actx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + dur);
  return g;
}

/** 频率指数扫频滤波（sweep 目标下限 1Hz，规避指数到 0 的非法值） */
function sweepFilter(actx: AudioContext, type: BiquadFilterType, from: number, to: number, dur: number, t0 = 0): BiquadFilterNode {
  const f = actx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(Math.max(from, 1), t0);
  f.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t0 + Math.max(dur, 0.001));
  return f;
}

/** 程序化大混响（ConvolverNode + 1.8s 指数衰减噪声 IR）——爆炸_l / 主炮用 */
let reverbSend: GainNode | null = null;
function getReverbSend(actx: AudioContext, dest: AudioNode): GainNode {
  if (!reverbSend) {
    const conv = actx.createConvolver();
    const sr = actx.sampleRate;
    const len = Math.floor(sr * 1.8);
    const ir = actx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    }
    conv.buffer = ir;
    const wet = actx.createGain();
    wet.gain.value = 0.4;
    const send = actx.createGain();
    send.gain.value = 1;
    send.connect(conv);
    conv.connect(wet);
    wet.connect(dest);
    reverbSend = send;
  }
  return reverbSend;
}

// ---------- 武器音效（GDD 10.1） ----------

/** 机枪：白噪声爆发 + 低通 1000→10Hz 指数衰减 0.3s */
export function playGunshot(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const src = noiseSource(a.actx, t, 0.32, 1.4);
  const lp = sweepFilter(a.actx, 'lowpass', 1000, 10, 0.3, t);
  const g = decay(a.actx, 0.55, 0.3, t);
  src.connect(lp); lp.connect(g); g.connect(a.sfx);
}

/** 导弹发射：噪声推进层 + 低频正弦滑音（400→90Hz）0.3s */
export function playMissile(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const src = noiseSource(a.actx, t, 0.32, 1.2);
  const bp = a.actx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 700;
  bp.Q.value = 0.8;
  const ng = decay(a.actx, 0.3, 0.3, t);
  src.connect(bp); bp.connect(ng); ng.connect(a.sfx);
  const osc = a.actx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(400, t);
  osc.frequency.exponentialRampToValueAtTime(90, t + 0.3);
  const og = decay(a.actx, 0.4, 0.3, t);
  osc.connect(og); og.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.32);
}

/** 激光：锯齿波 800→200Hz 扫频（0.22s） */
export function playLaser(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const osc = a.actx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(800, t);
  osc.frequency.exponentialRampToValueAtTime(200, t + 0.22);
  const lp = a.actx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2200;
  const g = blip(a.actx, 0.26, 0.005, 0.22, t);
  osc.connect(lp); lp.connect(g); g.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.24);
}

/** 防空炮：150Hz 正弦短促"砰"（下坠到 70Hz）+ 噪声瞬态 */
export function playFlak(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const osc = a.actx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(70, t + 0.14);
  const g = decay(a.actx, 0.5, 0.16, t);
  osc.connect(g); g.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.18);
  const src = noiseSource(a.actx, t, 0.1, 1.6);
  const lp = sweepFilter(a.actx, 'lowpass', 900, 200, 0.1, t);
  const ng = decay(a.actx, 0.22, 0.1, t);
  src.connect(lp); lp.connect(ng); ng.connect(a.sfx);
}

// ---------- 爆炸三档（GDD 10.2：噪声 + 正弦分层，大型加混响） ----------

/** 小型爆炸：噪声 + 100Hz 正弦，0.2s */
export function playExplosionS(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const src = noiseSource(a.actx, t, 0.22, 1.0);
  const lp = sweepFilter(a.actx, 'lowpass', 900, 150, 0.2, t);
  const ng = decay(a.actx, 0.35, 0.2, t);
  src.connect(lp); lp.connect(ng); ng.connect(a.sfx);
  const osc = a.actx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 100;
  const og = decay(a.actx, 0.25, 0.2, t);
  osc.connect(og); og.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.22);
}

/** 中型爆炸：双噪声层 + 80Hz 正弦，0.4s */
export function playExplosionM(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const src1 = noiseSource(a.actx, t, 0.45, 1.1);
  const lp1 = sweepFilter(a.actx, 'lowpass', 1400, 120, 0.4, t);
  const g1 = decay(a.actx, 0.5, 0.4, t);
  src1.connect(lp1); lp1.connect(g1); g1.connect(a.sfx);
  const src2 = noiseSource(a.actx, t, 0.4, 0.55);
  const lp2 = sweepFilter(a.actx, 'lowpass', 500, 60, 0.4, t);
  const g2 = decay(a.actx, 0.4, 0.4, t);
  src2.connect(lp2); lp2.connect(g2); g2.connect(a.sfx);
  const osc = a.actx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(130, t);
  osc.frequency.exponentialRampToValueAtTime(80, t + 0.28);
  const og = decay(a.actx, 0.45, 0.4, t);
  osc.connect(og); og.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.42);
}

/** 大型爆炸：双噪声层 + 60Hz 正弦 0.8s + 大混响 + 起爆瞬态 */
export function playExplosionL(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const reverb = getReverbSend(a.actx, a.sfx);
  const src1 = noiseSource(a.actx, t, 0.85, 1.0);
  const lp1 = sweepFilter(a.actx, 'lowpass', 1600, 80, 0.8, t);
  const g1 = decay(a.actx, 0.6, 0.8, t);
  src1.connect(lp1); lp1.connect(g1); g1.connect(a.sfx); g1.connect(reverb);
  const src2 = noiseSource(a.actx, t, 0.8, 0.5);
  const lp2 = sweepFilter(a.actx, 'lowpass', 600, 40, 0.8, t);
  const g2 = decay(a.actx, 0.55, 0.8, t);
  src2.connect(lp2); lp2.connect(g2); g2.connect(a.sfx); g2.connect(reverb);
  const osc = a.actx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(110, t);
  osc.frequency.exponentialRampToValueAtTime(60, t + 0.5);
  const og = decay(a.actx, 0.6, 0.8, t);
  osc.connect(og); og.connect(a.sfx); og.connect(reverb);
  osc.start(t); osc.stop(t + 0.85);
  const crack = noiseSource(a.actx, t, 0.08, 2.0);
  const hp = a.actx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1800;
  const cg = decay(a.actx, 0.45, 0.08, t);
  crack.connect(hp); hp.connect(cg); cg.connect(a.sfx);
}

// ---------- 护盾（GDD 10.5） ----------

/** 护盾受击：短促高频滴（1400→900Hz）+ 噪声粒子 */
export function playShieldHit(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const osc = a.actx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1400, t);
  osc.frequency.exponentialRampToValueAtTime(900, t + 0.06);
  const og = decay(a.actx, 0.3, 0.07, t);
  osc.connect(og); og.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.09);
  const src = noiseSource(a.actx, t, 0.05, 2.2);
  const hp = a.actx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2200;
  const ng = decay(a.actx, 0.18, 0.05, t);
  src.connect(hp); hp.connect(ng); ng.connect(a.sfx);
}

/** 护盾破碎：碎裂噪声 + 锯齿下行滑音（900→120Hz） */
export function playShieldBreak(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const src = noiseSource(a.actx, t, 0.35, 1.8);
  const hp = a.actx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1200;
  const ng = decay(a.actx, 0.45, 0.3, t);
  src.connect(hp); hp.connect(ng); ng.connect(a.sfx);
  const osc = a.actx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(900, t);
  osc.frequency.exponentialRampToValueAtTime(120, t + 0.3);
  const lp = a.actx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1600;
  const og = decay(a.actx, 0.3, 0.3, t);
  osc.connect(lp); lp.connect(og); og.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.32);
}

// ---------- 警告与锁定（GDD 10.5） ----------

/** 低护盾心跳：lub-dub 双低频脉冲；0.8s 触发间隔由调用方（护盾<30% 状态机）控制 */
export function playWarning(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  for (let i = 0; i < 2; i++) {
    const t0 = t + i * 0.18;
    const osc = a.actx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t0);
    osc.frequency.exponentialRampToValueAtTime(55, t0 + 0.1);
    const g = decay(a.actx, i === 0 ? 0.42 : 0.3, 0.14, t0);
    osc.connect(g); g.connect(a.sfx);
    osc.start(t0); osc.stop(t0 + 0.16);
  }
}

/** 锁敌完成：1kHz 0.05s 短哔 */
export function playLock(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const osc = a.actx.createOscillator();
  osc.type = 'square';
  osc.frequency.value = 1000;
  const g = decay(a.actx, 0.24, 0.05, t);
  osc.connect(g); g.connect(a.sfx);
  osc.start(t); osc.stop(t + 0.06);
}

// ---------- UI / 升级（短促上行双音） ----------

function ascendingPair(actx: AudioContext, f1: number, f2: number, dest: AudioNode): void {
  const t = actx.currentTime;
  const pair = [f1, f2];
  for (let i = 0; i < 2; i++) {
    const t0 = t + i * 0.1;
    const osc = actx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = pair[i];
    const g = blip(actx, 0.28, 0.004, 0.14, t0);
    osc.connect(g); g.connect(dest);
    osc.start(t0); osc.stop(t0 + 0.16);
  }
}

/** 升级：C5→E5 上行双音（大三度） */
export function playLevelup(): void {
  const a = getAudio(); if (!a) return;
  ascendingPair(a.actx, 523.25, 659.25, a.sfx);
}

/** 三选一弹出：E5→B5 上行双音（纯五度，与升级区分） */
export function playChoice(): void {
  const a = getAudio(); if (!a) return;
  ascendingPair(a.actx, 659.25, 987.77, a.sfx);
}

/** UI 点击：短 click（高通噪声瞬态） */
export function playUiClick(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const src = noiseSource(a.actx, t, 0.03, 1.0);
  const hp = a.actx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1500;
  const ng = decay(a.actx, 0.2, 0.03, t);
  src.connect(hp); hp.connect(ng); ng.connect(a.sfx);
}

// ---------- 主炮 / 号角 ----------

/** 主炮：0.8s 多谐波（55Hz 锯齿 + 110/165Hz 正弦）+ 噪声底 + 大混响 */
export function playMainCannon(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const reverb = getReverbSend(a.actx, a.sfx);
  const layers: ReadonlyArray<readonly [OscillatorType, number, number]> = [
    ['sawtooth', 55, 0.5],
    ['sine', 110, 0.3],
    ['sine', 165, 0.2],
  ];
  for (const [type, freq, vol] of layers) {
    const osc = a.actx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const lp = a.actx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = blip(a.actx, vol, 0.01, 0.78, t);
    osc.connect(lp); lp.connect(g); g.connect(a.sfx); g.connect(reverb);
    osc.start(t); osc.stop(t + 0.82);
  }
  const src = noiseSource(a.actx, t, 0.8, 0.8);
  const nlp = sweepFilter(a.actx, 'lowpass', 2000, 200, 0.8, t);
  const ng = decay(a.actx, 0.4, 0.8, t);
  src.connect(nlp); nlp.connect(ng); ng.connect(a.sfx); ng.connect(reverb);
}

/** Boss 登场号角：60Hz 锯齿三连音 */
export function playBossHorn(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  for (let i = 0; i < 3; i++) {
    const t0 = t + i * 0.22;
    const osc = a.actx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 60;
    const lp = a.actx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = blip(a.actx, 0.5, 0.02, 0.24, t0);
    osc.connect(lp); lp.connect(g); g.connect(a.sfx);
    osc.start(t0); osc.stop(t0 + 0.28);
  }
}

/** 精英登场号角：锯齿波两音上行（A3→E4，纯五度） */
export function playEliteHorn(): void {
  const a = getAudio(); if (!a) return;
  const t = a.actx.currentTime;
  const notes = [220, 329.63];
  for (let i = 0; i < 2; i++) {
    const t0 = t + i * 0.16;
    const osc = a.actx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = notes[i];
    const lp = a.actx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    const g = blip(a.actx, 0.32, 0.015, 0.22, t0);
    osc.connect(lp); lp.connect(g); g.connect(a.sfx);
    osc.start(t0); osc.stop(t0 + 0.26);
  }
}

// ---------- 引擎持续声（GDD 10.3；带音量控制，音乐档 0 时关闭） ----------

/** 持续低频锯齿（55Hz）+ 次谐波正弦 + 低通；音量由 AudioSysImpl 按音乐档位控制 */
export class EngineVoice {
  private out: GainNode | null = null;
  private oscs: OscillatorNode[] = [];

  /** 启动持续引擎声（幂等）；起音默认静音，由 setVolume 决定实际响度 */
  start(): void {
    if (this.out) return;
    const a = getAudio(); if (!a) return;
    const out = a.actx.createGain();
    out.gain.value = 0;
    out.connect(a.engine);
    const saw = a.actx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 55;
    const sub = a.actx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 55;
    const lp = a.actx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    saw.connect(lp); sub.connect(lp); lp.connect(out);
    saw.start(); sub.start();
    this.oscs = [saw, sub];
    this.out = out;
  }

  /** 音量渐变（0..1，0.15s 淡入/淡出） */
  setVolume(v: number): void {
    const a = getAudio(); if (!a || !this.out) return;
    const t = a.actx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(v, t + 0.15);
  }

  /** 停止并释放节点（淡出 0.1s） */
  stop(): void {
    const a = getAudio(); if (!a || !this.out) return;
    const t = a.actx.currentTime;
    const out = this.out;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + 0.1);
    for (const o of this.oscs) o.stop(t + 0.12);
    this.oscs = [];
    this.out = null;
  }
}
