// ============================================================
// audio/index.ts — 音频系统实现与单例
// AudioSysImpl：init / play / setMusicLevel / dispose（契约 AudioSys）
// 触发途径：直接 audioSys.play(name)；或 events.emit('audio:sfx', { name })
//           （经 attach(events) 订阅，main.ts 装配时可选调用）。
// 纪律：未 init 前所有 play 为 no-op；engine 持续声随音乐档位开关。
// ============================================================

import type { AudioSys, EventBus, SfxName } from '../core/contracts';
import { initAudio } from './ctx';
import {
  EngineVoice,
  playBossHorn,
  playChoice,
  playEliteHorn,
  playExplosionL,
  playExplosionM,
  playExplosionS,
  playFlak,
  playGunshot,
  playLaser,
  playLevelup,
  playLock,
  playMainCannon,
  playMissile,
  playShieldBreak,
  playShieldHit,
  playUiClick,
  playWarning,
} from './sfx';
import { MusicSequencer } from './music';

/** 一次性音效 → 合成函数映射（engine 是持续声，不走这里，由 engine 声道管理） */
const SFX_PLAYERS: Record<SfxName, () => void> = {
  gunshot: playGunshot,
  missile: playMissile,
  laser: playLaser,
  flak: playFlak,
  explosion_s: playExplosionS,
  explosion_m: playExplosionM,
  explosion_l: playExplosionL,
  shield_hit: playShieldHit,
  shield_break: playShieldBreak,
  warning: playWarning,
  lock: playLock,
  levelup: playLevelup,
  choice: playChoice,
  ui_click: playUiClick,
  main_cannon: playMainCannon,
  boss_horn: playBossHorn,
  elite_horn: playEliteHorn,
  engine: () => { /* 占位：play('engine') 在 play() 中特判处理 */ },
};

export class AudioSysImpl implements AudioSys {
  private music = new MusicSequencer();
  private engine = new EngineVoice();
  private musicLevel: 0 | 1 | 2 = 0;
  private engineEnabled = false;
  private detached: (() => void) | null = null;

  /** 用户手势后调用；幂等。成功后启动 BGM（当前档位，默认 0=低音垫底） */
  init(): void {
    if (!initAudio()) return;
    this.music.start(this.musicLevel);
  }

  play(name: SfxName): void {
    if (name === 'engine') {
      this.engineEnabled = true;
      this.applyEngine();
      return;
    }
    // 未初始化时合成函数内部判空 no-op
    SFX_PLAYERS[name]();
  }

  setMusicLevel(level: 0 | 1 | 2): void {
    this.musicLevel = level;
    this.music.setLevel(level);
    this.applyEngine();
  }

  /** 订阅事件总线 'audio:sfx'（main.ts 装配时可选调用；重复 attach 自动先退订） */
  attach(events: EventBus): void {
    this.detach();
    this.detached = events.on('audio:sfx', (p) => {
      const name = p.name;
      if (name === 'engine' || Object.prototype.hasOwnProperty.call(SFX_PLAYERS, name)) {
        this.play(name as SfxName);
      }
    });
  }

  dispose(): void {
    this.music.stop();
    this.engine.stop();
    this.detach();
  }

  /** 引擎声：音乐档 0（菜单）关闭；1/2（战斗/Boss）按需开启 */
  private applyEngine(): void {
    if (!this.engineEnabled || this.musicLevel === 0) {
      this.engine.setVolume(0);
      return;
    }
    this.engine.start();
    this.engine.setVolume(1);
  }

  private detach(): void {
    if (this.detached) {
      this.detached();
      this.detached = null;
    }
  }
}

/** 全局单例 */
export const audioSys: AudioSysImpl = new AudioSysImpl();
