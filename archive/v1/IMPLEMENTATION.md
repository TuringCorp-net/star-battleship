# Star Battleship — 实现契约（所有开发 Agent 必读）

项目根目录：/home/uncleli/coding/AI Gaming/Star Battleship

## 必读文档（动手前必须全部读完）

1. **契约文件**：src/core/contracts.ts —— 所有跨模块接口、事件名、类型定义。**你的代码只能通过这里的接口与其他模块通信**。
2. **核心引擎**：src/core/loop.ts（GameLoop）、src/core/input.ts（KeyboardInput）、src/core/state.ts（GameState）
3. **集中数值**：data/balance.ts —— 所有数值必须从这里读，禁止硬编码。
4. **设计文档**：
   - Docs/Space-Battleship-GDD.md（第 17 章 = 技术实现映射，含目录结构）
   - Docs/Space-Battleship-Visual-Design.md（视觉规格：几何/配色/动画参数）
5. **参考实现**：/home/uncleli/coding/AI Gaming/Reference/Claude-of-Duty/src（学习其目录纪律与事件驱动写法；只看，不改）

## 硬性纪律

1. **目录所有权**：只写你自己负责的目录，绝不改别人的文件；需要跨模块功能时用 contracts.ts 的接口 + 事件总线。
2. **零外部资源**：禁止 import 任何 .png/.jpg/.glb/.mp3 文件，禁止 fetch/URL 外部地址。一切几何/纹理/音频代码生成。
3. **零每帧分配**：update() 内禁止 new 对象（用预分配 + ObjectPool）。用 contracts.ts 的 ObjectPool。
4. **数值集中**：读 data/balance.ts；新增数值追加到 balance.ts 并在文件头注释。
5. **事件驱动**：模块间通信用 EventBus（events.emit / events.on），禁止直接 import 其他业务模块的类。UI 层只订阅事件。
6. **严格 TypeScript**：tsconfig 开了 strict + noUnusedLocals + noUnusedParameters，必须零错误通过 `npx tsc --noEmit`。
7. **完成标准**：你的模块 `npx tsc --noEmit` 零错误（可先写其他模块的 stub 到 contracts 已有接口，但不许改 contracts 的既有签名——需要新增接口可以加，但要在文件头注明）。

## 模块分工与接口速查

### A. procgen/（工厂：所有视觉的基础）
- rng.ts：导出 mulberry32（contracts 里已有）
- texture.ts：实现 ProcGen.texture —— Canvas 256x256 噪声纹理（crack/crater/stripes/organic），缓存 key=type+seed+palette
- material.ts：实现 ProcGen.matBase/matDark/matGlow/matGlass/matEmissive（视觉文档 0.3.3 五工厂）
- geometry.ts：实现 ProcGen.roundedBox/lumpySphere/capsule（视觉文档 0.3.1 顶点扰动公式）

### B. scene/（背景与相机）
- starfield.ts：两层 Points 星空（视觉文档 5.1：远层 1500 颗 r80-120、近层 800 颗 r50-80）
- nebula.ts：Canvas 纹理星云平面 x3（5.2，色调随节点）
- planet.ts：程序化球体行星（5.3）
- camera.ts：固定机位 + shake(amp,dur) + setFov(target,dur)（第 8 章；BALANCE.camera）

### C. ship/（玩家战舰）
- hull.ts：程序化舰体（视觉文档第 1 章：舰首/中央/两翼/尾部）+ 导出 MOUNT_POINTS（6 挂载点坐标表）
- movement.ts：左右平移（BALANCE.ship.moveSpeed），输入来自 core/input
- shield.ts：护盾球（1.7：受击涟漪/低血呼吸/破碎动画），BALANCE.ship
- mainCannon.ts：主武器自动激光 + 主炮贯穿光束状态机（1.9：idle→charging→windup 0.3s→firing 0.6s→cooldown）
- 实现 ShipEntity 接口（contracts.ts），注册进 world.ship

### D. turrets/（炮塔与弹道）
- registry.ts：5 种炮塔定义表（从 BALANCE.turrets 读数值，视觉文档第 2 章造型）
- behaviors/：gatling/missile/laser/flak/drone 五类行为（自动锁敌：world.queryTarget）
- projectiles.ts：弹道对象池 + 碰撞（视觉文档第 3 章造型；world.addProjectile）

### E. enemies/（敌人）
- registry.ts：9 种敌人定义（BALANCE.enemies，视觉文档第 4 章造型）
- behaviors/：每类行为（rock_split 分裂、gunboat 预警齐射、spitter 吐息、beetle 高耐久、swarmling 追踪）
- waves.ts：程序波次生成（BALANCE.difficulty + spawn），节点推进逻辑
- elite.ts：精英升级层（scale 1.4 + 发光核心 + x5 血条事件）
- boss.ts：碎星巨岩三阶段状态机（BALANCE.boss，视觉文档 4.5）
- 实现 EnemyEntity 接口

### F. roguelike/（构筑）
- exp.ts：经验/升级（BALANCE.xp.xpCurve），升级触发 'level:up' + choice:open
- cards.ts：技能卡定义表（GDD 8.6：白普通/紫阶段）
- choices.ts：三选一池生成（前置过滤：未拥有炮塔不出其技能；权重 BALANCE.choice）
- loadout.ts：本局构筑数据（挂载点/技能/强化）——战斗模块读它

### G. meta/（局外成长）
- progress.ts：碎片/炮塔等级/里程碑（BALANCE.meta）
- save.ts：localStorage 存取（版本化）

### H. audio/（程序化音频，视觉文档第 10 章配方）
- ctx.ts：AudioContext 惰性初始化
- sfx.ts：实现 AudioSys.play 全部音效（噪声+滤波+FM 合成）
- music.ts：循环 BGM 音序器三档（setMusicLevel）

### I. fx/（特效与反馈）
- particles.ts：Points 粒子池（爆炸三档 12/30/80、尾焰、拖尾、火花、涟漪——视觉文档第 6 章）
- feedback.ts：震动/闪光/慢动作（订阅 'fx:shake'/'fx:flash'/'fx:slowmo' 事件 → 驱动 camera + DOM overlay）

### J. ui/（DOM 覆盖层，视觉文档第 7 章 CSS 系统）
- index.css：全局 CSS 变量（--bg/--primary/--gold...，视觉文档 7.0 表）
- menu.ts / map.ts / hud.ts / choices.ts / result.ts / common.ts
- UI 只订阅事件，不直接 import 战斗模块；HUD 数值由事件推送（'shield:change' 等），每帧零 DOM 写入

### 装配（main.ts 由总负责 Agent 编写）
- 创建 renderer/scene/camera → ProcGen 实例 → AudioSys → BattleWorld → 各模块注册 → GameLoop
- 状态机：menu → map → battle ↔ (choice/shop) → result
- main.ts 不得 import 业务类，只做装配与事件连线

## 测试钩子（冒烟测试用，必须实现）

main.ts 暴露 window.__game = { state, world, ship, debug: { godMode(), spawnWave(), skipNode() } } —— 供 Playwright 冒烟测试驱动。debug 钩子在 URL 含 ?debug=1 时启用。

## 完成前自查清单

1. `npx tsc --noEmit` 零错误
2. 无外部资源引用
3. 无硬编码数值（全部走 balance.ts）
4. 无每帧 new（对象池/预分配）
5. 只改了自己的目录

## Debug 钩子规格（冒烟测试依赖，URL 含 ?debug=1 时启用）

main.ts 装配后暴露 window.__game：
```
window.__game = {
  state, world,
  ship: world.ship,
  debug: {
    addXp(n)      // 给玩家加经验（roguelike 提供）
    killAll()     // 击杀当前所有敌人（enemies 提供）
    skipNode()    // 跳过当前节点（enemies 提供）
    godMode()     // 无敌（ship 提供：护盾不扣）
  }
}
```
各模块提供对应函数给 main.ts 装配；模块内部不直接操作 window。
