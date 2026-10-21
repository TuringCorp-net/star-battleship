// ============================================================
// audio/ctx.ts — AudioContext 惰性单例
// 用户手势后调用 initAudio() 创建；未初始化前 getAudio() 返回 null，
// 所有合成入口必须先判空（no-op 由调用方保证，不抛错）。
// 总线结构：master(0.85) → sfx / music / engine 三条子总线。
// ============================================================

/** 音频总线包：主输出下挂 3 条子总线（sfx/music/engine），全部合成都汇入这里 */
export interface AudioBundle {
  readonly actx: AudioContext;
  readonly sfx: GainNode;      // 音效总线
  readonly music: GainNode;    // 音乐总线
  readonly engine: GainNode;   // 引擎持续声总线
}

let bundle: AudioBundle | null = null;

function buildBundle(actx: AudioContext): AudioBundle {
  const master = actx.createGain();
  master.gain.value = 0.85;
  master.connect(actx.destination);

  const sfx = actx.createGain();
  sfx.gain.value = 1;
  sfx.connect(master);

  const music = actx.createGain();
  music.gain.value = 0.55;
  music.connect(master);

  const engine = actx.createGain();
  engine.gain.value = 0.7;
  engine.connect(master);

  return { actx, sfx, music, engine };
}

/** 初始化（幂等）：必须在用户手势（点击/按键）后调用；失败/不支持时返回 null */
export function initAudio(): AudioBundle | null {
  if (bundle) {
    if (bundle.actx.state === 'suspended') void bundle.actx.resume();
    return bundle;
  }
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  const actx = new AC();
  bundle = buildBundle(actx);
  if (actx.state === 'suspended') void actx.resume();
  return bundle;
}

/** 取当前音频包；未初始化返回 null。所有 play* 入口必须先判空。 */
export function getAudio(): AudioBundle | null {
  if (bundle && bundle.actx.state === 'suspended') void bundle.actx.resume();
  return bundle;
}

/** 显式恢复（页面从后台切回、浏览器自动挂起后调用） */
export function resumeAudio(): void {
  if (bundle && bundle.actx.state === 'suspended') void bundle.actx.resume();
}
