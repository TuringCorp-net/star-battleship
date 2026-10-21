// ============================================================
// 主武器（舰首自动激光，1.8）+ 主炮"贯穿光束"（1.9 状态机）
// 主武器：world.queryTarget 最近目标，每 mainFireInterval 秒开火，
//   炮口闪光（交替左右管）+ 瞄准线 + 0.25s 激光束；命中 +能量并
//   emit 'energy:change'；伤害 = mainDamage(DPS) x 间隔。
// 主炮：能量 0..1（时间 + 命中增长），满 emit 'energy:ready'；
//   fireMain()：idle -> windup(0.3s 聚能球收束) -> firing(0.6s
//   三层贯穿光束 + beamAll + 全屏闪光/大震/主炮音) -> cooldown。
// 事件：energy:change / energy:ready / mainCannon:fire /
//       fx:shake / fx:flash / audio:sfx
// 每帧零 new（全部 mesh 预创建 + 预分配向量）。
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EnemyEntity, EventBus, ProcGen } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import type { HullAnim } from './hull';

// ---- 旋钮（部分已收编 balance.ts：mainWeaponRange/mainCooldown） ----
const MAIN_WEAPON_RANGE = BALANCE.ship.mainWeaponRange;
const MAIN_COOLDOWN = BALANCE.ship.mainCooldown;
const BEAM_LENGTH = 26;            // 贯穿光束长度（视觉 1.9：贯穿到 z=-22）
const BEAM_CENTER_Z = -12.1;       // 光束中心 z（起点 -2.2 ~ 终点 -22）
const CHARGE_TIME = 0.3;           // 前摇
const FIRE_TIME = 0.6;             // 光束持续
const BEAM_FADE = 0.15;            // 光束淡出
const LASER_LIFE = 0.25;           // 主武器激光存续
const MUZZLE_FLASH_TIME = 0.05;    // 炮口闪光衰减
const CHARGE_PARTICLE_COUNT = 8;   // 蓄能粒子数
const CHARGE_PARTICLE_CYCLE = 0.6; // 粒子螺旋汇聚周期
const ENERGY_READY_FLASH = 0.8;    // 满能量金色双闪总时长
const LOW_ENERGY_PARTICLE = 0.7;   // 蓄能粒子出现阈值

// 局部坐标常量（只读）
const M_MUZZLE = new THREE.Vector3(0, 0.18, -2.15);
const M_CHARGE_POS = new THREE.Vector3(0, 0.3, -2.6);
const M_RING_POS = new THREE.Vector3(0, 0.18, -2.35);

type CannonState = 'idle' | 'windup' | 'firing' | 'cooldown';

export class MainCannon {
  energy = 0;

  private state: CannonState = 'idle';
  private stateTimer = 0;
  private beamFade = -1;           // >=0 = 光束淡出中
  private readyFlash = 0;          // 满能量金色双闪计时
  private fireTimer = 0;           // 主武器发射间隔
  private barrelIndex = 0;         // 左右管交替
  private laserTimer = 0;          // 主武器激光存续
  private muzzleFlash = 0;         // 炮口闪光衰减
  private target: EnemyEntity | null = null;
  private laserTarget = new THREE.Vector3(); // 开火瞬间目标世界坐标
  private time = 0;

  private aimLine: THREE.Mesh;
  private laserBeam: THREE.Mesh;
  private muzzleRing: THREE.Mesh;
  private chargeBall: THREE.Mesh;
  private chargeRings: THREE.Mesh[];
  private beamGroup: THREE.Group;
  private beamGlow: THREE.Mesh;
  private beamGlass: THREE.Mesh;
  private beamCore: THREE.Mesh;
  private chargeParticles: THREE.Mesh[];

  // 预分配临时量
  private _muzzleW = new THREE.Vector3();
  private _tW = new THREE.Vector3();
  private _mid = new THREE.Vector3();
  private _c = new THREE.Color();
  private _cyan = new THREE.Color('#00E5FF');
  private _gold = new THREE.Color('#FFD54F');

  constructor(
    private world: BattleWorld,
    private events: EventBus,
    private root: THREE.Object3D,
    proc: ProcGen,
    private anim: HullAnim
  ) {
    // 瞄准线（1.8：锁定目标时可见）
    const aimMat = proc.matGlow('#4FC3F7');
    aimMat.transparent = true;
    aimMat.opacity = 0.35;
    this.aimLine = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 1), aimMat);
    this.aimLine.visible = false;
    root.add(this.aimLine);

    // 主武器激光束（单位盒，按距离缩放）
    const laserMat = proc.matGlow('#00E5FF');
    laserMat.transparent = true;
    laserMat.opacity = 0.6;
    this.laserBeam = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1), laserMat);
    this.laserBeam.visible = false;
    root.add(this.laserBeam);

    // 主炮炮口环（能量可视化：亮度随能量，满时金色双闪）
    this.muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.02, 8, 16), proc.matGlow('#00E5FF'));
    this.muzzleRing.position.copy(M_RING_POS);
    root.add(this.muzzleRing);

    // 聚能球（前摇）：几何半径 0.8，scale 0.3->1.0 easeIn（1.9）
    const ballMat = proc.matGlow('#FFF59D');
    ballMat.transparent = true;
    this.chargeBall = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), ballMat);
    this.chargeBall.position.copy(M_CHARGE_POS);
    this.chargeBall.visible = false;
    root.add(this.chargeBall);

    // 聚能球周围 3 圈收束环（正交环笼）
    this.chargeRings = [];
    for (let i = 0; i < 3; i++) {
      const rmat = proc.matGlow('#FFF59D');
      rmat.transparent = true;
      rmat.opacity = 0.5;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.02, 6, 16), rmat);
      ring.position.copy(M_CHARGE_POS);
      if (i === 0) ring.rotation.x = Math.PI / 2;
      else if (i === 1) ring.rotation.y = Math.PI / 2;
      ring.visible = false;
      root.add(ring);
      this.chargeRings.push(ring);
    }

    // 贯穿光束三层（1.9）：glow 外光 / glass 晕层 / 白芯
    this.beamGroup = new THREE.Group();
    this.beamGroup.position.set(0, 0.3, BEAM_CENTER_Z);
    root.add(this.beamGroup);
    const glowMat = proc.matGlow('#FFF59D');
    glowMat.transparent = true;
    glowMat.opacity = 0.9;
    this.beamGlow = new THREE.Mesh(new THREE.BoxGeometry(BALANCE.ship.mainBeamWidth, 0.5, BEAM_LENGTH), glowMat);
    this.beamGlass = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.7, BEAM_LENGTH), proc.matGlass('#FFD54F', 0.25));
    this.beamCore = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, BEAM_LENGTH), proc.matGlow('#FFFFFF'));
    (this.beamCore.material as THREE.MeshBasicMaterial).transparent = true;
    this.beamGroup.add(this.beamGlow, this.beamGlass, this.beamCore);
    this.beamGroup.visible = false;

    // 蓄能粒子 x8（能量 >70% 后螺旋汇聚，1.9）
    this.chargeParticles = [];
    for (let i = 0; i < CHARGE_PARTICLE_COUNT; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4), proc.matGlow('#FFD54F'));
      p.visible = false;
      root.add(p);
      this.chargeParticles.push(p);
    }
  }

  get canFire(): boolean {
    return this.state === 'idle' && this.energy >= 1;
  }

  /** 玩家主动释放（ShipEntity.fireMain 入口） */
  fireMain(): void {
    if (this.state !== 'idle' || this.energy < 1) return;
    this.state = 'windup';
    this.stateTimer = CHARGE_TIME;
    this.energy = 0;
    this.readyFlash = 0;
    this.chargeBall.visible = true;
    this.chargeBall.scale.setScalar(0.3);
    for (const r of this.chargeRings) {
      r.visible = true;
      r.scale.setScalar(1.5);
      (r.material as THREE.MeshBasicMaterial).opacity = 0.5;
    }
    this.events.emit('energy:change', { energy: 0, max: 1 });
    this.events.emit('fx:shake', { amp: 0.05, dur: 0.3 }); // 预震
  }

  /** 局内强化接口 */
  addEnergy(v: number): void {
    if (v <= 0) return;
    const wasFull = this.energy >= 1;
    this.energy = Math.min(1, this.energy + v);
    this.events.emit('energy:change', { energy: this.energy, max: 1 });
    if (!wasFull && this.energy >= 1) this.onReady();
  }

  update(dt: number, time: number): void {
    this.time = time;

    // ---- 主炮状态机 ----
    switch (this.state) {
      case 'windup': {
        this.stateTimer -= dt;
        const p = 1 - Math.max(0, this.stateTimer) / CHARGE_TIME; // 0..1
        const ease = p * p;                                       // easeIn
        this.chargeBall.scale.setScalar(0.3 + 0.7 * ease);
        const rs = Math.max(0.1, 1.5 - 0.84 * ease);              // 收束环 0.9->0.4
        for (const r of this.chargeRings) {
          r.scale.setScalar(rs);
          (r.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.5 * ease;
        }
        if (this.stateTimer <= 0) this.startFiring();
        break;
      }
      case 'firing': {
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) {
          this.state = 'cooldown';
          this.stateTimer = MAIN_COOLDOWN;
          this.beamFade = BEAM_FADE;
        }
        break;
      }
      case 'cooldown': {
        this.stateTimer -= dt;
        if (this.beamFade >= 0) {
          this.beamFade -= dt;
          const p = Math.max(0, this.beamFade) / BEAM_FADE; // 1..0
          this.setBeamOpacity(p);
          if (this.beamFade <= 0) this.beamGroup.visible = false;
        }
        if (this.stateTimer <= 0) this.state = 'idle';
        break;
      }
      case 'idle':
        break;
    }

    this.updateMainWeapon(dt);
    this.updateEnergy(dt);
  }

  dispose(): void {
    const geoms: THREE.BufferGeometry[] = [];
    const disposeGroup = (g: THREE.Object3D) => {
      g.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) geoms.push(m.geometry);
      });
      g.removeFromParent();
    };
    disposeGroup(this.beamGroup);
    disposeGroup(this.aimLine);
    disposeGroup(this.laserBeam);
    disposeGroup(this.muzzleRing);
    disposeGroup(this.chargeBall);
    for (const r of this.chargeRings) disposeGroup(r);
    for (const p of this.chargeParticles) disposeGroup(p);
    for (const g of geoms) g.dispose();
  }

  // ---------- 主武器 ----------
  private updateMainWeapon(dt: number): void {
    // 炮口世界坐标（root 仅 x 平移）
    this._muzzleW.set(this.root.position.x + M_MUZZLE.x, M_MUZZLE.y, M_MUZZLE.z);
    this.target = this.world.queryTarget(this._muzzleW, MAIN_WEAPON_RANGE);

    // 瞄准线：锁定目标时可见（提示当前自动锁定对象）
    if (this.target) {
      this.target.root.getWorldPosition(this._tW);
      this._mid.copy(this._muzzleW).add(this._tW).multiplyScalar(0.5);
      this.aimLine.position.set(this._mid.x - this.root.position.x, this._mid.y, this._mid.z);
      this.aimLine.lookAt(this._tW);
      this.aimLine.scale.set(1, 1, Math.max(0.01, this._muzzleW.distanceTo(this._tW)));
      this.aimLine.visible = true;
    } else {
      this.aimLine.visible = false;
    }

    // 发射间隔
    this.fireTimer += dt;
    if (this.target && this.fireTimer >= BALANCE.ship.mainFireInterval) {
      this.fireTimer = 0;
      this.barrelIndex ^= 1; // 左右管交替（1.8）
      this.target.root.getWorldPosition(this._tW);
      this.laserTarget.copy(this._tW);
      // 伤害 = DPS x 间隔
      this.target.takeDamage(BALANCE.ship.mainDamage * BALANCE.ship.mainFireInterval, { from: this._muzzleW, kind: 'normal' });
      // 激光束 + 炮口闪光
      this.laserTimer = LASER_LIFE;
      this.muzzleFlash = MUZZLE_FLASH_TIME;
      this.updateLaserVisual();
      this.flashMuzzle(1);
      // 命中充能 + 事件
      this.addEnergy(BALANCE.ship.mainEnergyGainPerHit);
      this.events.emit('audio:sfx', { name: 'laser' });
    }

    // 激光束存续
    if (this.laserTimer > 0) {
      this.laserTimer -= dt;
      this.updateLaserVisual();
      if (this.laserTimer <= 0) this.laserBeam.visible = false;
    }
    // 炮口闪光衰减
    if (this.muzzleFlash > 0) {
      this.muzzleFlash -= dt;
      this.flashMuzzle(Math.max(0, this.muzzleFlash) / MUZZLE_FLASH_TIME);
    }
  }

  private updateLaserVisual(): void {
    const endW = this.laserTarget;
    this._mid.copy(this._muzzleW).add(endW).multiplyScalar(0.5);
    this.laserBeam.position.set(this._mid.x - this.root.position.x, this._mid.y, this._mid.z);
    this.laserBeam.lookAt(endW);
    this.laserBeam.scale.set(1, 1, Math.max(0.01, this._muzzleW.distanceTo(endW)));
    this.laserBeam.visible = true;
  }

  private flashMuzzle(k: number): void {
    const g = this.anim.muzzleGlows[this.barrelIndex];
    if (!g) return;
    this._c.copy(g.base).multiplyScalar(1 + k * 2); // 峰值 x3，0.05s 衰减
    g.mat.color.copy(this._c);
  }

  // ---------- 能量与可视化 ----------
  private updateEnergy(dt: number): void {
    if (this.energy < 1) {
      this.energy = Math.min(1, this.energy + dt / BALANCE.ship.mainEnergyTimeFull);
      if (this.energy >= 1) this.onReady();
    }
    if (this.readyFlash > 0) this.readyFlash = Math.max(0, this.readyFlash - dt);

    // 炮口环：随能量变亮（0.3 + 0.7e），满时金色双闪（1.9）
    const ringMat = this.muzzleRing.material as THREE.MeshBasicMaterial;
    this._c.copy(this._cyan).lerp(this._gold, this.energy);
    let k = 0.3 + 0.7 * this.energy;
    if (this.readyFlash > 0) {
      const half = (ENERGY_READY_FLASH - this.readyFlash) % 0.4; // 两次闪，间隔 0.4s
      k *= 1 + (half < 0.15 ? 1 - half / 0.15 : 0);
    }
    this._c.multiplyScalar(k);
    ringMat.color.copy(this._c);

    // 蓄能粒子：能量 >70% 后 8 粒螺旋汇聚到炮口（速度 3u/s，0.6s 周期）
    const show = this.energy >= LOW_ENERGY_PARTICLE && this.state === 'idle';
    for (let i = 0; i < this.chargeParticles.length; i++) {
      const p = this.chargeParticles[i];
      p.visible = show;
      if (!show) continue;
      const prog = (this.time / CHARGE_PARTICLE_CYCLE + i * 0.125) % 1;
      const r = 0.9 * (1 - prog);
      const a = (i / CHARGE_PARTICLE_COUNT) * Math.PI * 2 + prog * Math.PI * 4;
      p.position.set(
        r * Math.cos(a),
        M_CHARGE_POS.y + 0.3 * r * Math.sin(a),
        M_CHARGE_POS.z - 0.4 + 0.4 * prog
      );
    }
  }

  private onReady(): void {
    this.energy = 1;
    this.readyFlash = ENERGY_READY_FLASH;
    this.events.emit('energy:ready', {});
    this.events.emit('energy:change', { energy: 1, max: 1 });
    this.events.emit('audio:sfx', { name: 'lock' }); // 充能提示音
  }

  private startFiring(): void {
    this.state = 'firing';
    this.stateTimer = FIRE_TIME;
    this.chargeBall.visible = false;
    for (const r of this.chargeRings) r.visible = false;
    this.beamGroup.visible = true;
    this.setBeamOpacity(1);
    this.beamFade = -1;
    // 全屏贯穿伤害
    this.world.beamAll(BALANCE.ship.mainBeamDamage, this.root.position.x, BALANCE.ship.mainBeamWidth / 2);
    this.events.emit('mainCannon:fire', {});
    this.events.emit('fx:flash', { color: '#FFF59D', dur: 0.2 }); // 全屏白闪
    this.events.emit('fx:shake', { amp: 0.2, dur: 0.3 });         // 大震
    this.events.emit('audio:sfx', { name: 'main_cannon' });
  }

  private setBeamOpacity(p: number): void {
    (this.beamGlow.material as THREE.MeshBasicMaterial).opacity = 0.9 * p;
    (this.beamGlass.material as THREE.MeshPhongMaterial).opacity = 0.25 * p;
    (this.beamCore.material as THREE.MeshBasicMaterial).opacity = p;
  }
}