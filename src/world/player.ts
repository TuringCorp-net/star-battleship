// 玩家战舰：移动 / 冲刺 / 护盾 / 光矛 / 视觉
import * as THREE from 'three';
import { Renderer } from '../render/renderer';
import { makeShip, glowSprite, type ShipView } from '../render/shapes';
import { C } from '../render/palette';
import { PLAYER, WORLD } from '../data/balance';
import { clamp, damp, dampAngle } from '../core/math2';
import type { Input } from '../core/input';
import type { World } from './world';

export class Player {
  x = 0;
  y = -300;
  vx = 0;
  vy = 0;
  radius: number = PLAYER.radius;
  shield: number = PLAYER.shield;
  maxShield: number = PLAYER.shield;
  energy: number = 0;
  aim = Math.PI / 2;
  invuln = 0;
  dashT = 0;
  dashCd = 0;
  hitFlash = 0;
  shieldFlash = 0;
  charging = false;
  chargeT = 0;
  dead = false;
  sinceHit = 99;
  dashCdScale = 1;
  chargeScale = 1;
  speedScale = 1;
  regenScale = 1;
  lanceScale = 1;
  aimX = 0;
  aimY = 400;

  readonly view: ShipView;
  private group: THREE.Group;
  private trail: THREE.Sprite[] = [];
  private chargeBeam: THREE.Mesh;
  private chargeMat: THREE.MeshBasicMaterial;

  constructor(renderer: Renderer, private world: World) {
    this.view = makeShip();
    this.group = this.view.group;
    this.group.position.set(this.x, this.y, 12);
    renderer.scene.add(this.group);

    for (let i = 0; i < 5; i++) {
      const s = glowSprite(C.cyan, 60, 0).translateX(0).translateY(0);
      s.position.z = 11;
      renderer.scene.add(s);
      this.trail.push(s);
    }

    this.chargeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(C.gold),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.chargeBeam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.chargeMat);
    this.chargeBeam.position.z = 25;
    this.chargeBeam.visible = false;
    renderer.scene.add(this.chargeBeam);
  }

  reset(): void {
    this.x = 0;
    this.y = -300;
    this.vx = this.vy = 0;
    this.shield = this.maxShield;
    this.energy = 0;
    this.invuln = 0;
    this.dashT = 0;
    this.dashCd = 0;
    this.dead = false;
    this.charging = false;
    this.chargeT = 0;
    this.sinceHit = 99;
    this.group.visible = true;
    for (const t of this.trail) t.material.opacity = 0;
    this.chargeBeam.visible = false;
    this.world.emitter.emit('hp:change', { hp: this.shield, max: this.maxShield });
    this.world.emitter.emit('energy:change', { energy: this.energy, max: PLAYER.energyMax });
  }

  addEnergy(v: number): void {
    this.energy = clamp(this.energy + v, 0, PLAYER.energyMax);
    this.world.emitter.emit('energy:change', { energy: this.energy, max: PLAYER.energyMax });
  }

  update(dt: number, input: Input): void {
    if (this.dead) return;
    this.invuln = Math.max(0, this.invuln - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.shieldFlash = Math.max(0, this.shieldFlash - dt);
    this.sinceHit += dt;

    // 瞄准
    this.aimX = input.hasMouse ? input.mouseX : this.x;
    this.aimY = input.hasMouse ? input.mouseY : this.y + 400;
    const wantAim = Math.atan2(this.aimY - this.y, this.aimX - this.x);
    this.aim = dampAngle(this.aim, wantAim, 18, dt);

    // 移动
    const ax = input.axis();
    const speed = PLAYER.speed * this.speedScale;
    const targetVx = ax.x * speed;
    const targetVy = ax.y * speed;
    const tau = ax.x === 0 && ax.y === 0 ? PLAYER.decelTau : PLAYER.accelTau;
    this.vx = damp(this.vx, targetVx, 1 / tau, dt);
    this.vy = damp(this.vy, targetVy, 1 / tau, dt);

    // 冲刺
    if (input.wasPressed('Space', 'ShiftLeft', 'ShiftRight') && this.dashCd <= 0) {
      this.dashCd = PLAYER.dashCooldown * this.dashCdScale;
      this.dashT = PLAYER.dashTime;
      this.invuln = Math.max(this.invuln, PLAYER.dashInvuln);
      const len = Math.hypot(ax.x, ax.y);
      const dx = len > 0.1 ? ax.x / len : Math.cos(this.aim);
      const dy = len > 0.1 ? ax.y / len : Math.sin(this.aim);
      this.vx = dx * PLAYER.dashSpeed;
      this.vy = dy * PLAYER.dashSpeed;
      this.world.fx.burst(this.x, this.y, 18, 240, C.cyan, 0.4, 16);
      this.world.fx.ring(this.x, this.y, 12, 90, C.cyan, 0.3);
      this.world.shake(3);
      this.world.sfx('dash', this.x, this.y, 0.6);
    }
    if (this.dashT > 0) {
      this.dashT -= dt;
      this.trail.forEach((s, i) => {
        const k = 1 - i / this.trail.length;
        s.position.set(this.x - this.vx * 0.012 * (i + 1), this.y - this.vy * 0.012 * (i + 1), 11);
        s.material.opacity = 0.22 * k;
        s.scale.set(46 * k, 46 * k, 1);
      });
    } else {
      for (const s of this.trail) s.material.opacity = Math.max(0, s.material.opacity - dt * 3);
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.x = clamp(this.x, WORLD.playLeft, WORLD.playRight);
    this.y = clamp(this.y, WORLD.playBottom, WORLD.playTop - 60);
    if (this.x === WORLD.playLeft || this.x === WORLD.playRight) this.vx *= 0.2;
    if (this.y === WORLD.playBottom || this.y === WORLD.playTop - 60) this.vy *= 0.2;

    // 护盾回复
    if (this.sinceHit > PLAYER.shieldRegenDelay && this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + PLAYER.shieldRegenRate * this.regenScale * dt);
      this.world.emitter.emit('hp:change', { hp: this.shield, max: this.maxShield });
    }

    // 光矛充能
    this.addEnergy(PLAYER.energyRegenPerSec * this.chargeScale * dt);

    const holding = input.mouseDown || input.isDown('KeyJ');
    if (holding && this.energy >= PLAYER.energyMax) {
      this.charging = true;
      this.chargeT = Math.min(PLAYER.lanceChargeTime, this.chargeT + dt);
    } else if (this.charging) {
      this.charging = false;
      const charge = 1 + (this.chargeT / PLAYER.lanceChargeTime) * (PLAYER.lanceOvercharge - 1);
      this.chargeT = 0;
      if (this.energy >= PLAYER.energyMax) {
        this.world.fireLance(this.aim, charge);
      }
    }

    this.updateView(dt);
  }

  private updateView(dt: number): void {
    this.group.position.set(this.x, this.y, 12);
    // 面向速度方向轻微倾斜
    const tilt = clamp(this.vx / PLAYER.speed, -1, 1) * 0.22;
    this.group.rotation.z = damp(this.group.rotation.z, tilt, 8, dt);

    // 引擎火焰
    const throttle = clamp(Math.hypot(this.vx, this.vy) / PLAYER.speed, 0.25, 1);
    this.view.engines.forEach((e, i) => {
      const flick = 0.85 + Math.sin(this.world.time * 26 + i * 2.1) * 0.15;
      e.scale.set(24 * throttle * flick, 34 * throttle * flick, 1);
      e.material.opacity = 0.55 + throttle * 0.3;
    });

    // 护盾环：受击时闪现
    const sf = this.shieldFlash / 0.35;
    this.view.shieldMat.opacity = Math.max(0, sf) * 0.85;
    this.view.shield.rotation.z += dt * 1.2;
    this.view.shield.visible = sf > 0.01;

    // 无敌闪烁
    this.group.visible = this.invuln > 0 ? Math.floor(this.invuln * 18) % 2 === 0 : true;

    // 炮塔转向最近敌人
    const target = this.world.nearestEnemy(this.x, this.y, 900);
    for (const t of this.view.turrets) {
      if (target) {
        const wx = this.x + t.group.position.x;
        const wy = this.y + t.group.position.y;
        const a = Math.atan2(target.y - wy, target.x - wx);
        t.barrel.rotation.z = dampAngle(t.barrel.rotation.z, a - Math.PI / 2, 10, dt);
      } else {
        t.barrel.rotation.z = dampAngle(t.barrel.rotation.z, this.aim - Math.PI / 2, 8, dt);
      }
    }

    // 蓄力光束预览 / 就绪瞄准线
    if (this.charging) {
      const k = this.chargeT / PLAYER.lanceChargeTime;
      this.chargeBeam.visible = true;
      this.chargeBeam.position.set(this.x + Math.cos(this.aim) * 400, this.y + Math.sin(this.aim) * 400, 5);
      this.chargeBeam.rotation.z = this.aim - Math.PI / 2;
      this.chargeBeam.scale.set(2 + k * 8, 800, 1);
      this.chargeMat.opacity = 0.15 + k * 0.5;
    } else if (this.energy >= PLAYER.energyMax) {
      const pulse = 0.08 + 0.04 * Math.sin(this.world.time * 6);
      this.chargeBeam.visible = true;
      this.chargeBeam.position.set(this.x + Math.cos(this.aim) * 400, this.y + Math.sin(this.aim) * 400, 5);
      this.chargeBeam.rotation.z = this.aim - Math.PI / 2;
      this.chargeBeam.scale.set(1.6, 800, 1);
      this.chargeMat.opacity = pulse;
    } else {
      this.chargeBeam.visible = false;
    }
  }

  takeDamage(dmg: number): void {
    if (this.dead || this.invuln > 0 || this.dashT > 0) return;
    this.shield -= dmg;
    this.sinceHit = 0;
    this.invuln = PLAYER.invulnAfterHit;
    this.shieldFlash = 0.35;
    this.hitFlash = 0.2;
    this.world.shake(12);
    this.world.hitstop(0.05);
    this.world.sfx('player_hit', this.x, this.y);
    this.world.emitter.emit('flash', { color: '#FF2D55', seconds: 0.24, alpha: 0.24 });
    this.world.fx.burst(this.x, this.y, 16, 220, C.danger, 0.4, 12);
    this.world.emitter.emit('hp:change', { hp: Math.max(0, this.shield), max: this.maxShield });
    if (this.shield <= 0) {
      this.shield = 0;
      this.dead = true;
      this.group.visible = false;
      this.world.fx.burst(this.x, this.y, 80, 520, C.cyan, 1.0, 24);
      this.world.fx.ring(this.x, this.y, 20, 300, C.cyan, 0.9);
      this.world.shake(26);
      this.world.sfx('shield_break', this.x, this.y);
    }
  }
}
