// ============================================================
// audio/music.ts — 循环 BGM 音序器
// lookahead 调度：25ms 定时器、提前 0.1s 排程（GDD 17.2）。
// BPM 120 四小节循环（Am → F → C → G）：低音方波行进 + 三角波琶音 + 噪声打击鼓。
// 三档 setMusicLevel：0=仅低音垫底 1=全编曲 2=加速(BPM 135)+低音加强。
// 节流：单次 tick 最多补排 16 步（防后台积压一次性爆发）；stop 清理全部已排程音符。
// ============================================================

import { getAudio } from './ctx';
import { decay, noiseSource } from './sfx';

// ---------- 乐句数据 ----------
const BARS = 4;
const STEPS_PER_BAR = 16;              // 16 分音符网格
const TOTAL_STEPS = BARS * STEPS_PER_BAR; // 64 步
const BASS_ROOTS = [110, 87.31, 130.81, 98];  // A2 F2 C3 G2（每小节根音）
const CHORDS: ReadonlyArray<readonly number[]> = [
  [220, 261.63, 329.63],   // Am
  [174.61, 220, 261.63],   // F
  [261.63, 329.63, 392],   // C
  [196, 246.94, 293.66],   // G
];
const BPM_BASE = 120;
const BPM_FAST = 135;
const LOOKAHEAD = 0.1;                 // 提前排程窗口（秒）
const TICK_MS = 25;                    // 定时器间隔（毫秒）
const MAX_SCHEDULE_PER_TICK = 16;      // 节流上限

/** 循环 BGM 音序器 */
export class MusicSequencer {
  private timer: number | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private level: 0 | 1 | 2 = 0;
  private scheduled: { src: AudioScheduledSourceNode; end: number }[] = [];

  /** 启动音序器（幂等；音频未初始化时 no-op，等 init 后由调用方再次 start） */
  start(level: 0 | 1 | 2): void {
    if (this.timer !== null) { this.setLevel(level); return; }
    const a = getAudio(); if (!a) return;
    this.level = level;
    this.nextNoteTime = a.actx.currentTime + 0.06;
    this.step = 0;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  /** 切换强度档位（不打断循环：编曲密度/速度即时生效） */
  setLevel(level: 0 | 1 | 2): void {
    this.level = level;
  }

  /** 停止：清定时器 + 停掉所有已排程的音符 */
  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const { src } of this.scheduled) {
      try { src.stop(); } catch { /* 已停止的音源忽略 */ }
    }
    this.scheduled.length = 0;
  }

  private get bpm(): number {
    return this.level === 2 ? BPM_FAST : BPM_BASE;
  }

  private tick(): void {
    const a = getAudio(); if (!a) return;
    const horizon = a.actx.currentTime + LOOKAHEAD;
    let guard = 0;
    while (this.nextNoteTime < horizon && guard < MAX_SCHEDULE_PER_TICK) {
      this.scheduleStep(this.step, this.nextNoteTime);
      this.advance();
      guard++;
    }
    // 清理已播完的引用，数组不无限增长
    const now = a.actx.currentTime;
    this.scheduled = this.scheduled.filter(({ end }) => end > now);
  }

  private advance(): void {
    const sixteenth = 60 / this.bpm / 4;   // 16 分音符时长（秒）
    this.nextNoteTime += sixteenth;
    this.step = (this.step + 1) % TOTAL_STEPS;
  }

  private track(src: AudioScheduledSourceNode, end: number): void {
    this.scheduled.push({ src, end });
  }

  private scheduleStep(step: number, t0: number): void {
    const a = getAudio(); if (!a) return;
    const bar = Math.floor(step / STEPS_PER_BAR);
    const s = step % STEPS_PER_BAR;
    const isBeat = s % 4 === 0;
    const is8th = s % 2 === 0;
    const fast = this.level === 2;

    // 低音：所有档位都有；档 0 退化为垫底长音（每小节一音）
    if (isBeat) {
      const root = BASS_ROOTS[bar];
      if (this.level === 0) this.bassPad(root, t0);
      else this.bassHit(root, t0, fast ? 0.5 : 0.38, fast ? 2 : 1);
    }
    if (this.level === 0) return;

    // 三角波琶音（档 2：16 分音符快速琶音；档 1：8 分音符）
    const chord = CHORDS[bar];
    if (fast) {
      this.arpeggio(chord[s % chord.length], t0, 0.22);
    } else if (is8th) {
      this.arpeggio(chord[Math.floor(s / 2) % chord.length], t0, 0.2);
    }

    // 噪声打击鼓：底鼓 1/3 拍、军鼓 2/4 拍、踩镲 8 分（档 2 更响）
    if (s === 0 || s === 8) this.kick(t0);
    if (s === 4 || s === 12) this.snare(t0);
    if (is8th) this.hat(t0, fast ? 0.14 : 0.09);
  }

  /** 低音方波行进（短促下压，marching）；档 2 低八度叠加 = 低音加强 */
  private bassHit(freq: number, t0: number, peak: number, octave: number): void {
    const a = getAudio(); if (!a) return;
    const osc = a.actx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = freq / octave;
    const lp = a.actx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = decay(a.actx, peak, 0.38, t0);
    osc.connect(lp); lp.connect(g); g.connect(a.music);
    osc.start(t0); osc.stop(t0 + 0.4);
    this.track(osc, t0 + 0.4);
  }

  /** 低音垫底（档 0：柔和正弦低八度长音，一 bar 一音） */
  private bassPad(freq: number, t0: number): void {
    const a = getAudio(); if (!a) return;
    const dur = (60 / this.bpm) * 4;   // 一小节时长
    const osc = a.actx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq / 2;
    const g = a.actx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.3);
    g.gain.setValueAtTime(0.22, t0 + Math.max(dur - 0.15, 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(a.music);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
    this.track(osc, t0 + dur + 0.02);
  }

  /** 三角波琶音（短音） */
  private arpeggio(freq: number, t0: number, peak: number): void {
    const a = getAudio(); if (!a) return;
    const osc = a.actx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const g = decay(a.actx, peak, 0.11, t0);
    osc.connect(g); g.connect(a.music);
    osc.start(t0); osc.stop(t0 + 0.13);
    this.track(osc, t0 + 0.13);
  }

  /** 底鼓：正弦 150→50Hz 下坠 */
  private kick(t0: number): void {
    const a = getAudio(); if (!a) return;
    const osc = a.actx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t0);
    osc.frequency.exponentialRampToValueAtTime(50, t0 + 0.1);
    const g = decay(a.actx, 0.5, 0.14, t0);
    osc.connect(g); g.connect(a.music);
    osc.start(t0); osc.stop(t0 + 0.16);
    this.track(osc, t0 + 0.16);
  }

  /** 军鼓：带通噪声 */
  private snare(t0: number): void {
    const a = getAudio(); if (!a) return;
    const src = noiseSource(a.actx, t0, 0.12, 1.2);
    const bp = a.actx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.9;
    const g = decay(a.actx, 0.26, 0.1, t0);
    src.connect(bp); bp.connect(g); g.connect(a.music);
    this.track(src, t0 + 0.12);
  }

  /** 踩镲：高通噪声短音 */
  private hat(t0: number, peak: number): void {
    const a = getAudio(); if (!a) return;
    const src = noiseSource(a.actx, t0, 0.04, 1.6);
    const hp = a.actx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6000;
    const g = decay(a.actx, peak, 0.035, t0);
    src.connect(hp); hp.connect(g); g.connect(a.music);
    this.track(src, t0 + 0.04);
  }
}
