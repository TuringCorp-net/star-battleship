// ============================================================
// 程序化音频：全部 WebAudio 合成，零音频文件
// 分层：master(限幅) ← [sfxBus | musicBus ← 3 档 tierBus] + 混响发送
// 三条纪律：音高抖动走种子随机 / 所有节点用完即断 / 调度器 lookahead ≥ 0.1s
// ============================================================
import { AUDIO } from '../data/balance';
import { Rng } from '../core/rng';
import type { SfxName } from '../core/events';

type OscType = OscillatorType;

/** 节点/声部计量：调试用，证明没有节点泄漏 */
interface Meter {
  /** 仍在发声的源节点（osc / bufferSource） */
  alive: number;
  /** 累计创建过的源节点 */
  created: number;
  /** 仍存活的声部（Voice） */
  voices: number;
}

/** 音频专用种子随机：音高 / 声像 / 混响抖动，不碰 Math.random */
const rng = new Rng(0xa17d10);
const pitchJitter = (): number => 1 + (rng.next() * 2 - 1) * 0.08;
const panJitter = (): number => (rng.next() * 2 - 1) * 0.16;

const hz = (root: number, semis: number): number => root * Math.pow(2, semis / 12);

// ---------- 音乐数据 ----------
interface TierCfg {
  bpm: number;
  /** 主音基频（Hz） */
  root: number;
  /** 8 小节和弦进行，每项是相对主音的半音偏移（小调） */
  prog: readonly (readonly number[])[];
}

const TIERS: readonly TierCfg[] = [
  // 0 菜单：极简氛围，100 BPM
  { bpm: 100, root: 55, prog: [[0, 3, 7], [0, 3, 7], [8, 12, 15], [8, 12, 15], [5, 8, 12], [5, 8, 12], [7, 10, 14], [7, 10, 14]] },
  // 1 战斗：124 BPM，i i VI VII iv III VI V
  { bpm: 124, root: 55, prog: [[0, 3, 7], [0, 3, 7], [8, 12, 15], [7, 10, 14], [5, 8, 12], [3, 7, 10], [8, 12, 15], [7, 11, 14]] },
  // 2 Boss：136 BPM，低音区 + 增四/降二度张力
  { bpm: 136, root: 49, prog: [[0, 3, 7], [0, 3, 7], [0, 3, 7], [6, 10, 13], [0, 3, 7], [1, 5, 8], [6, 10, 13], [7, 11, 14]] },
];

const tierGain = [0.9, 1.1, 1.15] as const;

/** 16 步低音行进（相对和弦根音的半音数，null = 休止） */
const BASS_MARCH: readonly (number | null)[] = [0, null, 0, null, 7, null, 0, null, 12, null, 7, null, 0, null, 10, null];
const BASS_DRIVE: readonly (number | null)[] = [0, null, 12, 0, 7, null, 0, 12, 0, null, 12, 7, 0, 10, 12, null];
const BASS_BOSS: readonly (number | null)[] = [0, 0, 12, 0, 7, 0, 12, 0, 0, 0, 12, 7, 0, 10, 12, 6];

/** 16 步琶音（和弦音色板索引 0..5） */
const ARP_A: readonly number[] = [0, 2, 1, 2, 3, 2, 1, 2, 4, 2, 1, 2, 3, 5, 3, 2];
const ARP_B: readonly number[] = [3, 4, 2, 4, 5, 4, 2, 4, 3, 5, 4, 2, 5, 4, 2, 1];
const ARP_BOSS: readonly number[] = [0, 3, 1, 3, 2, 3, 1, 3, 4, 3, 1, 3, 2, 5, 2, 3];

/** 调色板索引 → 半音偏移（相对主音） */
function voicing(chord: readonly number[]): number[] {
  const [a, b, c] = chord;
  return [a, b, c, a + 12, b + 12, c + 12];
}

// ---------- 声部：一次音效 / 一个音符的所有节点 ----------
class Voice {
  private readonly nodes: AudioNode[] = [];
  private readonly inputNode: GainNode;
  private live = 0;
  private closed = false;

  constructor(
    ctx: AudioContext,
    dest: AudioNode,
    wet: AudioNode | null,
    wetAmount: number,
    pan: number,
    private readonly meter: Meter,
  ) {
    const out = ctx.createGain();
    out.gain.value = 1;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(p);
    p.connect(dest);
    this.nodes.push(out, p);
    if (wet && wetAmount > 0.001) {
      const w = ctx.createGain();
      w.gain.value = wetAmount;
      p.connect(w);
      w.connect(wet);
      this.nodes.push(w);
    }
    this.inputNode = out;
    this.meter.voices++;
  }

  get input(): GainNode {
    return this.inputNode;
  }

  track(node: AudioNode): void {
    this.nodes.push(node);
  }

  /** 启动一个源节点；结束（自然或 stop）时自动断开整条链 */
  play(src: AudioScheduledSourceNode, start: number, end: number): void {
    this.meter.created++;
    this.meter.alive++;
    this.live++;
    src.onended = () => {
      this.meter.alive--;
      this.live--;
      if (this.live <= 0) this.close();
    };
    src.start(start);
    src.stop(Math.max(start + 0.01, end));
  }

  /** 若没声部（例如参数被跳过）就立刻回收 */
  seal(): void {
    if (this.live <= 0) this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.meter.voices--;
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* 已断开 */
      }
    }
    this.nodes.length = 0;
  }
}

interface OscOpts {
  f: number;
  to?: number;
  glide?: number;
  type?: OscType;
  gain: number;
  a?: number;
  h?: number;
  d?: number;
  detune?: number;
  lp?: number;
  lpTo?: number;
  hp?: number;
  hpTo?: number;
  q?: number;
}

interface NoiseOpts {
  f: number;
  to?: number;
  sweep?: number;
  ft?: BiquadFilterType;
  q?: number;
  rate?: number;
  gain: number;
  a?: number;
  h?: number;
  d?: number;
}

export interface AudioDebug {
  ready: boolean;
  state: string;
  tier: number;
  intensity: number;
  bpm: number;
  step: number;
  bar: number;
  barInSection: number;
  section: number;
  stepsEmitted: number;
  /** 输出峰值（-1..1，带衰减保持）与 RMS，仅 debug 模式有值 */
  peak: number;
  rms: number;
  sfxPlayed: number;
  lastSfx: string;
  hidden: boolean;
  sfx: Meter;
  music: Meter;
}

export class AudioSys {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private tierBus: GainNode[] = [];
  private reverbSend: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  // 仅 ?debug=1 时接在限幅器后的电平表：证明真的输出声音，并用来校准混音
  private analyser: AnalyserNode | null = null;
  private analyserBuf: Float32Array<ArrayBuffer> | null = null;
  private peakHold = 0;
  private rmsNow = 0;

  private started = false;
  private hidden = false;
  private intensity = 0;
  private tier = 0;
  private step = 0;
  private nextTime = 0;
  private stepsEmitted = 0;
  private sfxPlayed = 0;
  private lastSfx = '';
  private readonly lastPlayAt = new Map<SfxName, number>();

  private readonly sfxMeter: Meter = { alive: 0, created: 0, voices: 0 };
  private readonly musicMeter: Meter = { alive: 0, created: 0, voices: 0 };

  // ------------------------------------------------------------
  // 生命周期
  // ------------------------------------------------------------
  init(): void {
    if (this.started) {
      this.resume();
      return;
    }
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.ctx = ctx;
    this.buildGraph(ctx);

    this.noiseBuf = this.makeNoise(ctx, 2.6);

    this.started = true;
    this.nextTime = ctx.currentTime + 0.12;
    this.applyTier(this.intensity, 0.05);

    window.setInterval(() => this.pump(), 25);
    this.bindVisibility();
    this.bindUnlock();

    // ?debug=1 时暴露调试句柄（音频节点计数 / 调度状态）
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as Record<string, unknown>).__audio = this;
    }

    void ctx.resume().catch(() => undefined);
  }

  resume(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    this.nextTime = ctx.currentTime + 0.08;
    if (this.tier !== this.intensity) this.applyTier(this.intensity, 0.08);
  }

  /** 0 = 菜单氛围 / 1 = 战斗 / 2 = Boss；切换在下一个 16 分音符上用 setTargetAtTime 交叉淡化 */
  setMusic(intensity: number): void {
    const next = Math.max(0, Math.min(2, Math.round(intensity)));
    if (next === this.intensity) return;
    this.intensity = next;
    if (!this.started || !this.ctx || this.ctx.state !== 'running') return;
    if (next !== this.tier) this.applyTier(next, 0.14);
  }

  // ------------------------------------------------------------
  // 音频图
  // ------------------------------------------------------------
  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = AUDIO.master;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 10;
    limiter.ratio.value = 3.2;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.22;
    master.connect(limiter);
    if (new URLSearchParams(location.search).has('debug')) {
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      an.smoothingTimeConstant = 0;
      limiter.connect(an);
      an.connect(ctx.destination);
      this.analyser = an;
      this.analyserBuf = new Float32Array(an.fftSize);
    } else {
      limiter.connect(ctx.destination);
    }

    const sfx = ctx.createGain();
    sfx.gain.value = AUDIO.sfx;
    sfx.connect(master);
    this.sfxBus = sfx;

    const music = ctx.createGain();
    music.gain.value = AUDIO.music;
    music.connect(master);

    this.tierBus = [0, 1, 2].map(() => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(music);
      return g;
    });

    // 程序化混响：噪声 IR，零外部资源
    const conv = ctx.createConvolver();
    conv.buffer = this.makeImpulse(ctx, 2.0, 0.55);
    const ret = ctx.createGain();
    ret.gain.value = 0.5;
    const send = ctx.createGain();
    send.gain.value = 1;
    send.connect(conv);
    conv.connect(ret);
    ret.connect(master);
    this.reverbSend = send;
  }

  private makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    const r = new Rng(0x51a7);
    for (let i = 0; i < len; i++) d[i] = r.next() * 2 - 1;
    return buf;
  }

  private makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buf = ctx.createBuffer(2, len, rate);
    const pre = Math.floor(rate * 0.012);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      const r = new Rng(0x9e37 + ch * 7919);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        if (i < pre) {
          d[i] = 0;
          continue;
        }
        const n = r.next() * 2 - 1;
        lp = lp * 0.74 + n * 0.26;
        const k = (i - pre) / (len - pre);
        const env = Math.pow(1 - k, decay);
        d[i] = (n * 0.62 + lp * 0.62) * env;
      }
    }
    return buf;
  }

  private bindVisibility(): void {
    document.addEventListener('visibilitychange', () => {
      const ctx = this.ctx;
      if (!ctx) return;
      if (document.hidden) {
        this.hidden = true;
        void ctx.suspend().catch(() => undefined);
      } else {
        this.hidden = false;
        this.nextTime = ctx.currentTime + 0.08;
        void ctx.resume().catch(() => undefined);
        if (this.tier !== this.intensity) this.applyTier(this.intensity, 0.1);
      }
    });
  }

  private bindUnlock(): void {
    const unlock = (): void => {
      const ctx = this.ctx;
      if (!ctx) return;
      void ctx.resume().catch(() => undefined);
      this.nextTime = ctx.currentTime + 0.08;
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  private applyTier(tier: number, tau: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < this.tierBus.length; i++) {
      const target = i === tier ? tierGain[i] : 0;
      // 平滑切换，绝不 setValue 硬切
      this.tierBus[i].gain.setTargetAtTime(target, now, i === tier ? tau : Math.max(0.12, tau));
    }
    this.tier = tier;
  }

  // ------------------------------------------------------------
  // 合成基元
  // ------------------------------------------------------------
  private sfxVoice(rev: number, pan = 0): Voice | null {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return null;
    return new Voice(ctx, this.sfxBus, this.reverbSend, rev, pan, this.sfxMeter);
  }

  private musicVoice(rev: number, pan = 0): Voice | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const bus = this.tierBus[this.tier];
    if (!bus) return null;
    if (this.musicMeter.voices > 48) return null;
    return new Voice(ctx, bus, this.reverbSend, rev, pan, this.musicMeter);
  }

  /** 指数包络；返回结束时间 */
  private env(g: GainNode, t0: number, peakIn: number, aIn = 0.005, hIn = 0, dIn = 0.2): number {
    const peak = Math.max(0.0004, peakIn);
    const a = Math.max(0.002, aIn);
    const h = Math.max(0, hIn);
    const d = Math.max(0.015, dIn);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    if (h > 0.002) g.gain.exponentialRampToValueAtTime(Math.max(0.0005, peak * 0.82), t0 + a + h);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + h + d);
    return t0 + a + h + d + 0.02;
  }

  private osc(v: Voice, t0: number, dur: number, o: OscOpts): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const start = Math.max(0, t0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(10, o.f), start);
    if (o.to !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(10, o.to), start + Math.max(0.006, o.glide ?? dur));
    }
    if (o.detune) osc.detune.setValueAtTime(o.detune, start);
    v.track(osc);
    let tail: AudioNode = osc;
    if (o.hp !== undefined) {
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.Q.value = o.q ?? 0.7;
      f.frequency.setValueAtTime(Math.max(20, o.hp), start);
      if (o.hpTo !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.hpTo), start + dur);
      tail.connect(f);
      tail = f;
      v.track(f);
    }
    if (o.lp !== undefined) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.q ?? 0.9;
      f.frequency.setValueAtTime(Math.max(30, o.lp), start);
      if (o.lpTo !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.lpTo), start + dur);
      tail.connect(f);
      tail = f;
      v.track(f);
    }
    const g = ctx.createGain();
    const end = this.env(g, start, o.gain, o.a, o.h, o.d ?? Math.max(0.03, dur * 0.8));
    tail.connect(g);
    g.connect(v.input);
    v.track(g);
    v.play(osc, start, end);
  }

  private nse(v: Voice, t0: number, dur: number, o: NoiseOpts): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const start = Math.max(0, t0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter();
    f.type = o.ft ?? 'bandpass';
    f.Q.value = o.q ?? 0.9;
    f.frequency.setValueAtTime(Math.max(30, o.f), start);
    if (o.to !== undefined) {
      f.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), start + Math.max(0.006, o.sweep ?? dur));
    }
    const g = ctx.createGain();
    const end = this.env(g, start, o.gain, o.a, o.h, o.d ?? Math.max(0.03, dur * 0.8));
    src.connect(f);
    f.connect(g);
    g.connect(v.input);
    v.track(src);
    v.track(f);
    v.track(g);
    v.play(src, start, end);
  }

  // ------------------------------------------------------------
  // 音效
  // ------------------------------------------------------------
  play(name: SfxName): void {
    const ctx = this.ctx;
    if (!this.started || !ctx || this.hidden || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const last = this.lastPlayAt.get(name) ?? -1;
    const gap = name === 'shoot_chain' || name === 'hit' ? 0.035 : 0.045;
    if (now - last < gap) return;
    if (this.sfxMeter.voices > 32) return;
    this.lastPlayAt.set(name, now);
    this.lastSfx = name;
    this.sfxPlayed++;

    const p = pitchJitter();
    const pan = name.startsWith('ui_') ? 0 : panJitter();
    const rev = name === 'boss_horn' || name === 'elite_horn' || name === 'shield_break' ? 0.42 : 0.17;
    const v = this.sfxVoice(rev, pan);
    if (!v) return;
    const t = now + 0.004;
    try {
      this.renderSfx(name, v, t, p);
    } finally {
      v.seal();
    }
  }

  private renderSfx(name: SfxName, v: Voice, t: number, p: number): void {
    const F = (x: number): number => x * p;
    switch (name) {
      // ---------- 武器 ----------
      case 'shoot_chain': {
        // 瞬态 + 弹体 + 金属泛音
        this.nse(v, t, 0.045, { ft: 'highpass', f: F(3400), q: 0.7, gain: 0.18, a: 0.001, d: 0.035 });
        this.nse(v, t, 0.09, { ft: 'bandpass', f: F(1500), to: F(620), q: 1.1, gain: 0.12, a: 0.002, d: 0.075 });
        this.osc(v, t, 0.07, { type: 'square', f: F(430), to: F(190), gain: 0.06, a: 0.002, d: 0.06, lp: 2600 });
        break;
      }
      case 'shoot_missile': {
        this.nse(v, t, 0.3, { ft: 'bandpass', f: F(1500), to: F(480), q: 0.9, gain: 0.15, a: 0.004, d: 0.26 });
        this.osc(v, t, 0.26, { type: 'sine', f: F(190), to: F(58), gain: 0.12, a: 0.004, d: 0.24 });
        this.osc(v, t, 0.2, { type: 'sawtooth', f: F(270), to: F(120), gain: 0.045, a: 0.004, d: 0.18, lp: 1400, lpTo: 500 });
        break;
      }
      case 'shoot_lance': {
        this.osc(v, t, 0.44, { type: 'sine', f: F(120), to: F(44), gain: 0.17, a: 0.004, d: 0.4 });
        this.osc(v, t, 0.34, { type: 'sawtooth', f: F(260), to: F(88), gain: 0.07, a: 0.004, d: 0.3, lp: 1100, lpTo: 300 });
        this.nse(v, t, 0.38, { ft: 'lowpass', f: F(900), to: F(220), q: 0.7, gain: 0.12, a: 0.004, d: 0.34 });
        break;
      }
      case 'lance_fire': {
        // 蓄满释放：三层低频 + 瞬态裂响 + 金属尾
        this.osc(v, t, 0.85, { type: 'sine', f: F(90), to: F(27), gain: 0.3, a: 0.004, d: 0.8 });
        this.osc(v, t + 0.045, 0.6, { type: 'sine', f: F(64), to: F(26), gain: 0.16, a: 0.006, d: 0.56 });
        this.osc(v, t, 0.6, { type: 'sawtooth', f: F(185), to: F(42), gain: 0.11, a: 0.004, d: 0.55, lp: 1300, lpTo: 180, q: 1.2 });
        this.nse(v, t, 0.52, { ft: 'lowpass', f: F(1300), to: F(150), q: 0.7, gain: 0.2, a: 0.003, d: 0.48 });
        this.nse(v, t, 0.06, { ft: 'highpass', f: F(5200), q: 0.7, gain: 0.1, a: 0.001, d: 0.05 });
        this.osc(v, t, 0.28, { type: 'triangle', f: F(1500), to: F(320), gain: 0.05, a: 0.003, d: 0.25 });
        break;
      }
      case 'laser_loop': {
        this.osc(v, t, 0.12, { type: 'sawtooth', f: F(920), to: F(520), gain: 0.045, a: 0.003, d: 0.1, lp: 2800, q: 1.4 });
        this.nse(v, t, 0.1, { ft: 'bandpass', f: F(3400), q: 1.5, gain: 0.06, a: 0.002, d: 0.085 });
        this.osc(v, t, 0.08, { type: 'square', f: F(1620), to: F(760), gain: 0.025, a: 0.002, d: 0.07, lp: 4200 });
        break;
      }
      case 'arc': {
        this.nse(v, t, 0.13, { ft: 'highpass', f: F(4600), to: F(1200), q: 2.6, gain: 0.18, a: 0.001, d: 0.11 });
        this.osc(v, t, 0.1, { type: 'square', f: F(1450), to: F(320), gain: 0.055, a: 0.002, d: 0.085 });
        this.osc(v, t, 0.08, { type: 'triangle', f: F(2500), to: F(1600), gain: 0.028, a: 0.002, d: 0.07 });
        this.osc(v, t, 0.13, { type: 'sawtooth', f: F(120), to: F(56), gain: 0.05, a: 0.002, d: 0.11, lp: 500 });
        break;
      }
      case 'implode': {
        // 先吸后塌：上升噪声 + 上扬锯齿，0.4s 后低频塌陷
        this.nse(v, t, 0.46, { ft: 'bandpass', f: F(170), to: F(1900), q: 2.4, gain: 0.15, a: 0.34, d: 0.1 });
        this.osc(v, t, 0.46, { type: 'sawtooth', f: F(48), to: F(170), gain: 0.09, a: 0.3, d: 0.14, lp: 420, lpTo: 1400 });
        this.osc(v, t + 0.4, 0.7, { type: 'sine', f: F(120), to: F(32), gain: 0.2, a: 0.005, d: 0.62 });
        this.nse(v, t + 0.4, 0.4, { ft: 'lowpass', f: F(900), to: F(110), q: 0.7, gain: 0.13, a: 0.004, d: 0.36 });
        break;
      }
      // ---------- 命中 / 击杀 ----------
      case 'hit': {
        this.nse(v, t, 0.03, { ft: 'highpass', f: F(3200), q: 0.8, gain: 0.06, a: 0.001, d: 0.024 });
        this.osc(v, t, 0.03, { type: 'triangle', f: F(780), to: F(520), gain: 0.035, a: 0.001, d: 0.026 });
        break;
      }
      case 'graze': {
        this.osc(v, t, 0.07, { type: 'sine', f: F(1520), to: F(2700), gain: 0.05, a: 0.003, d: 0.06 });
        this.osc(v, t + 0.02, 0.06, { type: 'sine', f: F(2450), to: F(3400), gain: 0.026, a: 0.003, d: 0.05 });
        this.nse(v, t, 0.05, { ft: 'highpass', f: F(6200), q: 0.7, gain: 0.035, a: 0.001, d: 0.04 });
        break;
      }
      case 'kill_s': {
        this.nse(v, t, 0.14, { ft: 'lowpass', f: F(1500), to: F(480), q: 0.7, gain: 0.12, a: 0.002, d: 0.12 });
        this.osc(v, t, 0.16, { type: 'sine', f: F(150), to: F(54), gain: 0.13, a: 0.002, d: 0.14 });
        this.osc(v, t, 0.1, { type: 'square', f: F(220), to: F(90), gain: 0.035, a: 0.002, d: 0.09, lp: 900 });
        break;
      }
      case 'kill_m': {
        this.nse(v, t, 0.28, { ft: 'bandpass', f: F(620), to: F(220), q: 0.75, gain: 0.18, a: 0.002, d: 0.25 });
        this.osc(v, t, 0.3, { type: 'sine', f: F(110), to: F(37), gain: 0.18, a: 0.002, d: 0.27 });
        this.osc(v, t, 0.2, { type: 'sawtooth', f: F(200), to: F(70), gain: 0.055, a: 0.002, d: 0.18, lp: 1000, lpTo: 300 });
        this.nse(v, t, 0.06, { ft: 'highpass', f: F(2800), q: 0.8, gain: 0.06, a: 0.001, d: 0.05 });
        break;
      }
      case 'kill_l': {
        this.osc(v, t, 1.0, { type: 'sine', f: F(80), to: F(24), gain: 0.26, a: 0.003, d: 0.95 });
        this.nse(v, t, 0.8, { ft: 'lowpass', f: F(900), to: F(90), q: 0.8, gain: 0.2, a: 0.002, d: 0.75 });
        this.osc(v, t, 0.55, { type: 'sawtooth', f: F(120), to: F(35), gain: 0.09, a: 0.002, d: 0.5, lp: 700, lpTo: 150 });
        this.nse(v, t, 0.1, { ft: 'highpass', f: F(3000), q: 0.8, gain: 0.09, a: 0.001, d: 0.08 });
        // 二次塌陷，制造"远场回响"
        this.osc(v, t + 0.13, 0.5, { type: 'sine', f: F(60), to: F(30), gain: 0.11, a: 0.01, d: 0.46 });
        this.nse(v, t + 0.13, 0.32, { ft: 'lowpass', f: F(420), to: F(90), q: 0.8, gain: 0.09, a: 0.006, d: 0.3 });
        break;
      }
      case 'player_hit': {
        this.nse(v, t, 0.18, { ft: 'bandpass', f: F(1250), q: 1.4, gain: 0.17, a: 0.002, d: 0.16 });
        this.osc(v, t, 0.18, { type: 'square', f: F(320), to: F(88), gain: 0.08, a: 0.002, d: 0.16, lp: 1600 });
        this.osc(v, t, 0.26, { type: 'sine', f: F(92), to: F(48), gain: 0.13, a: 0.003, d: 0.23 });
        this.nse(v, t + 0.02, 0.12, { ft: 'highpass', f: F(5200), q: 1.1, gain: 0.05, a: 0.004, d: 0.1 });
        break;
      }
      case 'shield_break': {
        this.osc(v, t, 1.0, { type: 'sawtooth', f: F(290), to: F(30), gain: 0.14, a: 0.005, d: 0.95, lp: 2400, lpTo: 140, q: 1.1 });
        this.nse(v, t, 0.7, { ft: 'bandpass', f: F(950), to: F(300), q: 0.6, gain: 0.2, a: 0.004, d: 0.65 });
        this.nse(v, t, 0.26, { ft: 'highpass', f: F(6200), q: 0.7, gain: 0.075, a: 0.002, d: 0.23 });
        this.osc(v, t, 0.4, { type: 'triangle', f: F(1250), to: F(210), gain: 0.06, a: 0.003, d: 0.36 });
        this.osc(v, t, 0.8, { type: 'sine', f: F(72), to: F(30), gain: 0.16, a: 0.006, d: 0.72 });
        break;
      }
      // ---------- 成长 / UI ----------
      case 'level_up': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          this.osc(v, t + i * 0.07, i === notes.length - 1 ? 0.42 : 0.2, {
            type: 'triangle', f: F(f), gain: 0.09 - i * 0.008, a: 0.006, d: i === notes.length - 1 ? 0.36 : 0.18, lp: 5200,
          });
          this.osc(v, t + i * 0.07, 0.16, { type: 'sine', f: F(f * 2), gain: 0.022, a: 0.004, d: 0.14 });
        });
        this.nse(v, t, 0.55, { ft: 'highpass', f: F(3200), to: F(9000), q: 0.8, gain: 0.045, a: 0.4, d: 0.12 });
        this.osc(v, t + 0.21, 0.5, { type: 'sine', f: F(2093), gain: 0.03, a: 0.01, d: 0.44 });
        break;
      }
      case 'pick_card': {
        this.osc(v, t, 0.08, { type: 'square', f: F(880), gain: 0.06, a: 0.002, d: 0.07, lp: 5000 });
        this.osc(v, t + 0.06, 0.1, { type: 'square', f: F(1320), gain: 0.045, a: 0.002, d: 0.09, lp: 6000 });
        this.osc(v, t + 0.12, 0.13, { type: 'sine', f: F(1760), gain: 0.032, a: 0.004, d: 0.11 });
        this.nse(v, t, 0.04, { ft: 'highpass', f: F(5600), q: 0.7, gain: 0.035, a: 0.001, d: 0.032 });
        break;
      }
      case 'ui_hover': {
        this.osc(v, t, 0.045, { type: 'sine', f: F(1250), gain: 0.022, a: 0.003, d: 0.038 });
        this.osc(v, t, 0.03, { type: 'triangle', f: F(2500), gain: 0.008, a: 0.002, d: 0.025 });
        break;
      }
      case 'ui_click': {
        this.osc(v, t, 0.055, { type: 'square', f: F(720), to: F(620), gain: 0.045, a: 0.002, d: 0.05, lp: 3200 });
        this.nse(v, t, 0.028, { ft: 'highpass', f: F(4200), q: 0.7, gain: 0.045, a: 0.001, d: 0.022 });
        this.osc(v, t + 0.01, 0.05, { type: 'sine', f: F(1120), gain: 0.025, a: 0.002, d: 0.04 });
        break;
      }
      // ---------- 演出 ----------
      case 'elite_horn': {
        // 两声音阶：D3 → G3，号角式锯齿 + 五度泛音
        const notes = [146.83, 196.0];
        notes.forEach((f, i) => {
          const at = t + i * 0.34;
          this.osc(v, at, 0.55, { type: 'sawtooth', f: F(f), gain: 0.1, a: 0.05, h: 0.16, d: 0.34, lp: 1700, lpTo: 900, q: 1.2 });
          this.osc(v, at, 0.5, { type: 'sawtooth', f: F(f), detune: 9, gain: 0.055, a: 0.06, h: 0.14, d: 0.3, lp: 1500, lpTo: 800 });
          this.osc(v, at, 0.45, { type: 'triangle', f: F(f * 1.5), gain: 0.03, a: 0.05, d: 0.38 });
        });
        this.osc(v, t, 0.95, { type: 'sine', f: F(73.4), gain: 0.08, a: 0.08, d: 0.85 });
        this.nse(v, t, 0.7, { ft: 'bandpass', f: F(520), to: F(900), q: 0.6, gain: 0.06, a: 0.2, d: 0.48 });
        break;
      }
      case 'boss_horn': {
        // 低频压场：sub + 失谐锯齿 + 低通噪声 + 金属簇
        this.osc(v, t, 1.5, { type: 'sine', f: F(55), to: F(27), gain: 0.28, a: 0.06, h: 0.5, d: 0.9 });
        this.osc(v, t, 1.4, { type: 'sawtooth', f: F(41.2), to: F(28), gain: 0.11, a: 0.09, h: 0.4, d: 0.85, lp: 320, lpTo: 90, q: 1.4 });
        this.osc(v, t, 1.2, { type: 'sawtooth', f: F(82.4), to: F(41), detune: 14, gain: 0.07, a: 0.1, h: 0.35, d: 0.7, lp: 420, lpTo: 140 });
        this.nse(v, t, 1.4, { ft: 'lowpass', f: F(280), to: F(80), q: 0.6, gain: 0.15, a: 0.12, d: 1.2 });
        this.nse(v, t + 0.05, 0.22, { ft: 'highpass', f: F(2200), q: 0.9, gain: 0.05, a: 0.02, d: 0.18 });
        this.osc(v, t + 0.02, 0.9, { type: 'triangle', f: F(220), to: F(146), gain: 0.04, a: 0.08, d: 0.8 });
        break;
      }
      case 'warning': {
        this.osc(v, t, 0.11, { type: 'square', f: F(880), gain: 0.06, a: 0.004, d: 0.09, lp: 2400 });
        this.osc(v, t + 0.16, 0.13, { type: 'square', f: F(660), gain: 0.06, a: 0.004, d: 0.11, lp: 2200 });
        this.nse(v, t, 0.05, { ft: 'bandpass', f: F(1400), q: 1.2, gain: 0.035, a: 0.001, d: 0.04 });
        break;
      }
      case 'pickup': {
        this.osc(v, t, 0.06, { type: 'sine', f: F(1420), to: F(1780), gain: 0.04, a: 0.002, d: 0.05 });
        this.osc(v, t + 0.02, 0.06, { type: 'sine', f: F(2130), gain: 0.022, a: 0.002, d: 0.05 });
        break;
      }
      case 'dash': {
        this.nse(v, t, 0.16, { ft: 'highpass', f: F(2900), to: F(700), q: 0.7, gain: 0.13, a: 0.004, d: 0.14 });
        this.osc(v, t, 0.14, { type: 'sine', f: F(280), to: F(920), gain: 0.065, a: 0.004, d: 0.12 });
        this.osc(v, t, 0.11, { type: 'sawtooth', f: F(180), to: F(620), gain: 0.028, a: 0.004, d: 0.09, lp: 2200 });
        break;
      }
      case 'game_over': {
        this.osc(v, t, 1.25, { type: 'sawtooth', f: F(320), to: F(58), gain: 0.13, a: 0.01, d: 1.15, lp: 2000, lpTo: 190, q: 1.1 });
        this.osc(v, t, 1.4, { type: 'sine', f: F(90), to: F(28), gain: 0.19, a: 0.008, d: 1.3 });
        this.nse(v, t, 1.0, { ft: 'lowpass', f: F(620), to: F(100), q: 0.7, gain: 0.1, a: 0.02, d: 0.9 });
        this.osc(v, t + 0.5, 0.9, { type: 'triangle', f: F(160), to: F(78), gain: 0.05, a: 0.05, d: 0.8 });
        break;
      }
      case 'victory': {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((f, i) => {
          this.osc(v, t + i * 0.115, 0.42, { type: 'triangle', f: F(f), gain: 0.085, a: 0.006, d: 0.36, lp: 6000 });
          this.osc(v, t + i * 0.115, 0.3, { type: 'sine', f: F(f * 1.5), gain: 0.02, a: 0.01, d: 0.26 });
        });
        this.osc(v, t, 1.1, { type: 'sine', f: F(130.8), gain: 0.07, a: 0.03, d: 1.0 });
        this.nse(v, t, 0.8, { ft: 'highpass', f: F(4000), to: F(10000), q: 0.8, gain: 0.04, a: 0.5, d: 0.25 });
        break;
      }
    }
  }

  // ------------------------------------------------------------
  // 调度器（16 分音符 + lookahead）
  // ------------------------------------------------------------
  private pump(): void {
    const ctx = this.ctx;
    if (!ctx || !this.started || this.hidden) return;
    if (ctx.state !== 'running') return;
    if (this.tier !== this.intensity) this.applyTier(this.intensity, 0.14);
    this.readLevel();

    const now = ctx.currentTime;
    // 页面挂起/长卡顿后不追帧，直接对齐到现在，避免"爆音雨"
    if (this.nextTime < now - 0.05) this.nextTime = now + 0.06;
    const lookahead = 0.18;
    let guard = 0;
    while (this.nextTime < now + lookahead && guard++ < 64) {
      this.emitStep(this.step, this.nextTime);
      this.nextTime += 60 / TIERS[this.tier].bpm / 4;
      this.step++;
    }
  }

  /** 调试电平表：峰值保持 + RMS 平滑（生产模式没有 analyser，直接返回） */
  private readLevel(): void {
    const an = this.analyser;
    const buf = this.analyserBuf;
    if (!an || !buf) return;
    an.getFloatTimeDomainData(buf);
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      const a = x < 0 ? -x : x;
      if (a > peak) peak = a;
      sum += x * x;
    }
    this.peakHold = Math.max(peak, this.peakHold * 0.82);
    this.rmsNow = this.rmsNow * 0.7 + Math.sqrt(sum / buf.length) * 0.3;
  }

  private emitStep(step: number, t: number): void {
    if (!this.ctx) return;
    const cfg = TIERS[this.tier];
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const barInSec = bar % 8;
    const section = Math.floor(bar / 8) % 4;
    const chord = cfg.prog[barInSec % cfg.prog.length];
    const barDur = (60 / cfg.bpm) * 4;
    this.stepsEmitted++;

    if (this.tier === 0) {
      this.menuStep(t, s, barInSec, section, chord, cfg.root, barDur);
      return;
    }
    this.grooveStep(t, s, barInSec, section, chord, cfg.root, barDur, this.tier === 2);
  }

  /** 菜单：极简氛围（铺底 + 长低音 + 稀疏钟音 + 噪声呼吸） */
  private menuStep(
    t: number, s: number, barInSec: number, section: number,
    chord: readonly number[], root: number, barDur: number,
  ): void {
    if (s === 0 && barInSec % 2 === 0) {
      this.pad(t, chord, root + (section === 1 ? 12 : 0), barDur * 1.85, 0.1);
    }
    if (s === 0 && barInSec === 0) {
      this.drone(t, root, barDur * 3.7, 0.11);
    }
    if (s === 0 && (barInSec === 2 || barInSec === 5 || (section === 3 && barInSec === 7))) {
      const tone = chord[(barInSec + section) % chord.length];
      this.bell(t, hz(root, tone + 36), 0.05);
    }
    if (s === 8 && barInSec === 7) {
      this.noiseSwell(t, 0.036, barDur * 0.45);
    }
  }

  /** 战斗 / Boss：低音行进 + 琶音 + 鼓点 + 铺底，每 8 小节换段落 */
  private grooveStep(
    t: number, s: number, barInSec: number, section: number,
    chord: readonly number[], root: number, barDur: number, boss: boolean,
  ): void {
    const vox = voicing(chord);
    const c0 = chord[0];

    // 段落头：镲 + 低频冲击（明确的分段感）
    if (s === 0 && barInSec === 0) {
      this.crash(t, boss ? 0.075 : 0.05);
      this.impact(t, boss ? 0.15 : 0.1);
    }
    // 段落尾小节：军鼓滚奏 + 上升噪声，把乐句推到下一段
    if (barInSec === 7) {
      if (s >= 8) {
        this.snare(t, 0.045 + (s - 8) * 0.006);
        if (s === 12 || s === 14) this.tom(t, 0.085);
      }
      if (s === 8) this.riser(t, boss ? 0.1 : 0.07, barDur * 0.5);
    }

    // ---- 鼓点 ----
    const kickSteps = boss
      ? [0, 3, 6, 8, 11, 14]
      : section === 2
        ? [0, 8]
        : section === 3
          ? [0, 4, 6, 8, 12, 14]
          : [0, 4, 8, 12];
    if (kickSteps.includes(s)) this.kick(t, boss ? 0.46 : section === 2 ? 0.3 : 0.4);

    const snareSteps = section === 2 ? [12] : [4, 12];
    if (snareSteps.includes(s)) this.snare(t, section === 2 ? 0.08 : 0.12);
    if (section === 3 && (s === 7 || s === 15)) this.snare(t, 0.045);

    if (section !== 2 && s % (boss ? 1 : 2) === 0) {
      const accent = s % 4 === 0;
      this.hat(t, accent ? 0.05 : 0.028, accent ? 1 : 0);
      if (!boss && section >= 1 && s % 4 === 2) this.hat(t, 0.02, 0.6);
    }

    // ---- 低音行进 ----
    const bassSeq = boss ? BASS_BOSS : section === 1 || section === 3 ? BASS_DRIVE : BASS_MARCH;
    const boff = bassSeq[s];
    if (boff !== null) {
      const f = hz(root, c0 + boff);
      const g = boss ? 0.19 : section === 2 ? 0.12 : 0.155;
      this.bassNote(t, f, g, boss ? 0.15 : 0.22, section === 2);
    }

    // ---- 琶音 ----
    const arpPat = boss ? ARP_BOSS : section === 3 ? ARP_B : ARP_A;
    const arpOn = section !== 2 || barInSec >= 4;
    const gate = !boss && section === 0 ? s % 2 === 0 : true;
    if (arpOn && gate) {
      const idx = arpPat[s];
      if (idx >= 0) {
        const lift = boss || section === 1 || section === 3 ? 12 : 0;
        const f = hz(root, vox[idx] + 12 + lift);
        const pan = s % 2 === 0 ? -0.28 : 0.28;
        this.arpNote(t, f, boss ? 0.048 : 0.05, boss ? 0.1 : 0.13, pan, section !== 2);
        if ((boss || section === 3) && s % 4 === 0) {
          this.arpNote(t + 0.085, f * 2, 0.02, 0.08, -pan, true);
        }
      }
    }

    // ---- 铺底 / 铜管 ----
    if (section === 2) {
      if (barInSec === 0 && s === 0) this.pad(t, chord, root, barDur * 3.6, 0.065);
    } else if (barInSec % 2 === 0 && s === 0) {
      this.pad(t, chord, root, barDur * 1.8, boss ? 0.028 : 0.034);
    }
    if (boss && (s === 0 || s === 8)) this.stab(t, chord, root, 0.05);
    if (section === 3 && s === 0 && barInSec % 2 === 0) {
      this.lead(t, hz(root, chord[2] + 24), 0.035, barDur * 1.7);
    }
  }

  // ------------------------------------------------------------
  // 音乐音色
  // ------------------------------------------------------------
  private bassNote(t: number, f: number, gain: number, dur: number, dark: boolean): void {
    const v = this.musicVoice(0.12);
    if (!v) return;
    this.osc(v, t, dur, { type: 'sawtooth', f, gain, a: 0.008, d: dur, lp: dark ? 230 : 430, lpTo: dark ? 120 : 200, q: 1.2 });
    this.osc(v, t, dur * 1.05, { type: 'sine', f: Math.max(30, f * 0.5), gain: gain * 0.7, a: 0.01, d: dur * 1.05 });
    v.seal();
  }

  private arpNote(t: number, f: number, gain: number, dur: number, pan: number, bright: boolean): void {
    const v = this.musicVoice(0.24, pan);
    if (!v) return;
    this.osc(v, t, dur, { type: 'triangle', f, gain, a: 0.004, d: dur, lp: bright ? 5200 : 1500, q: 1.1 });
    this.osc(v, t, dur * 0.6, { type: 'square', f: f * 2, gain: gain * 0.16, a: 0.003, d: dur * 0.6, lp: 6200 });
    v.seal();
  }

  private pad(t: number, chord: readonly number[], root: number, dur: number, gain: number): void {
    const v = this.musicVoice(0.34);
    if (!v) return;
    const per = gain / Math.max(1, chord.length);
    chord.forEach((semi, i) => {
      const f = hz(root, semi + 12);
      this.osc(v, t, dur, {
        type: 'sawtooth', f, detune: i % 2 === 0 ? -7 : 7, gain: per,
        a: Math.min(dur * 0.3, 0.7), h: dur * 0.35, d: dur * 0.5, lp: 880, lpTo: 480, q: 1.4,
      });
    });
    this.osc(v, t, dur, { type: 'sine', f: hz(root, chord[0]), gain: per * 0.9, a: Math.min(dur * 0.25, 0.6), h: dur * 0.4, d: dur * 0.5 });
    v.seal();
  }

  private drone(t: number, root: number, dur: number, gain: number): void {
    const v = this.musicVoice(0.2);
    if (!v) return;
    this.osc(v, t, dur, { type: 'sine', f: root, gain, a: 0.9, h: dur * 0.35, d: dur * 0.5 });
    this.osc(v, t, dur, { type: 'sawtooth', f: root, detune: 6, gain: gain * 0.35, a: 1.1, h: dur * 0.3, d: dur * 0.5, lp: 240, lpTo: 180, q: 1.2 });
    v.seal();
  }

  private bell(t: number, f: number, gain: number): void {
    const v = this.musicVoice(0.45);
    if (!v) return;
    this.osc(v, t, 1.8, { type: 'sine', f, gain, a: 0.006, d: 1.7 });
    this.osc(v, t, 1.1, { type: 'triangle', f: f * 2.01, gain: gain * 0.35, a: 0.004, d: 1.0 });
    this.osc(v, t + 0.34, 1.4, { type: 'sine', f: f * 1.5, gain: gain * 0.2, a: 0.01, d: 1.3 });
    v.seal();
  }

  private lead(t: number, f: number, gain: number, dur: number): void {
    const v = this.musicVoice(0.32);
    if (!v) return;
    this.osc(v, t, dur, { type: 'triangle', f, gain, a: 0.09, h: dur * 0.5, d: dur * 0.4, lp: 3200 });
    this.osc(v, t, dur * 0.8, { type: 'sine', f: f * 2, gain: gain * 0.25, a: 0.08, d: dur * 0.7 });
    v.seal();
  }

  private stab(t: number, chord: readonly number[], root: number, gain: number): void {
    const v = this.musicVoice(0.18);
    if (!v) return;
    chord.forEach((semi) => {
      this.osc(v, t, 0.3, { type: 'sawtooth', f: hz(root, semi), gain, a: 0.012, h: 0.08, d: 0.2, lp: 760, lpTo: 320, q: 1.3 });
    });
    this.osc(v, t, 0.32, { type: 'sine', f: hz(root, chord[0] - 12), gain: gain * 2.2, a: 0.01, d: 0.28 });
    v.seal();
  }

  private kick(t: number, gain: number): void {
    const v = this.musicVoice(0.06);
    if (!v) return;
    this.osc(v, t, 0.2, { type: 'sine', f: 132, to: 42, glide: 0.15, gain, a: 0.002, d: 0.17 });
    this.nse(v, t, 0.02, { ft: 'highpass', f: 3000, q: 0.7, gain: gain * 0.12, a: 0.001, d: 0.016 });
    v.seal();
  }

  private snare(t: number, gain: number): void {
    const v = this.musicVoice(0.16);
    if (!v) return;
    this.nse(v, t, 0.14, { ft: 'bandpass', f: 1900, q: 0.8, gain: gain * 0.9, a: 0.001, d: 0.12 });
    this.osc(v, t, 0.09, { type: 'triangle', f: 195, to: 120, gain: gain * 0.45, a: 0.002, d: 0.075 });
    v.seal();
  }

  private hat(t: number, gain: number, tone: number): void {
    const v = this.musicVoice(0.05, tone * 0.25 - 0.12);
    if (!v) return;
    this.nse(v, t, 0.035, { ft: 'highpass', f: 8400, q: 0.8, gain, a: 0.001, d: 0.03 });
    v.seal();
  }

  private tom(t: number, gain: number): void {
    const v = this.musicVoice(0.18);
    if (!v) return;
    this.osc(v, t, 0.24, { type: 'sine', f: 190, to: 92, gain, a: 0.003, d: 0.21 });
    this.nse(v, t, 0.05, { ft: 'bandpass', f: 900, q: 1.2, gain: gain * 0.3, a: 0.002, d: 0.04 });
    v.seal();
  }

  private crash(t: number, gain: number): void {
    const v = this.musicVoice(0.3);
    if (!v) return;
    this.nse(v, t, 1.1, { ft: 'highpass', f: 5200, q: 0.6, gain, a: 0.004, d: 1.0 });
    this.nse(v, t, 0.4, { ft: 'bandpass', f: 8200, q: 0.9, gain: gain * 0.5, a: 0.002, d: 0.36 });
    v.seal();
  }

  private impact(t: number, gain: number): void {
    const v = this.musicVoice(0.2);
    if (!v) return;
    this.osc(v, t, 0.45, { type: 'sine', f: 62, to: 28, gain, a: 0.004, d: 0.4 });
    this.nse(v, t, 0.3, { ft: 'lowpass', f: 360, to: 90, q: 0.7, gain: gain * 0.7, a: 0.003, d: 0.27 });
    v.seal();
  }

  private riser(t: number, gain: number, dur: number): void {
    const v = this.musicVoice(0.4);
    if (!v) return;
    this.nse(v, t, dur, { ft: 'bandpass', f: 380, to: 6200, q: 1.5, gain, a: dur * 0.8, d: dur * 0.2 });
    v.seal();
  }

  private noiseSwell(t: number, gain: number, dur: number): void {
    const v = this.musicVoice(0.5);
    if (!v) return;
    this.nse(v, t, dur, { ft: 'highpass', f: 900, to: 4200, q: 0.8, gain, a: dur * 0.75, d: dur * 0.25 });
    v.seal();
  }

  // ------------------------------------------------------------
  // 调试
  // ------------------------------------------------------------
  debug(): AudioDebug {
    const ctx = this.ctx;
    const bar = Math.floor(this.step / 16);
    const cfg = TIERS[this.tier];
    return {
      ready: this.started,
      state: ctx ? ctx.state : 'none',
      tier: this.tier,
      intensity: this.intensity,
      bpm: cfg.bpm,
      step: this.step,
      bar,
      barInSection: bar % 8,
      section: Math.floor(bar / 8) % 4,
      stepsEmitted: this.stepsEmitted,
      peak: Math.round(this.peakHold * 1000) / 1000,
      rms: Math.round(this.rmsNow * 10000) / 10000,
      sfxPlayed: this.sfxPlayed,
      lastSfx: this.lastSfx,
      hidden: this.hidden,
      sfx: { ...this.sfxMeter },
      music: { ...this.musicMeter },
    };
  }
}

export const audio = new AudioSys();
