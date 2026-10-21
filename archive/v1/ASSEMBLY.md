# Star Battleship 装配方案（整合阶段执行）

## main.ts 最终装配顺序

1. 基础：renderer/scene/camera/events/world/input/state/loop（已就绪）
2. procgen: const proc = new ProcGenImpl()
3. scene: const bg = createBackground(scene, proc)  → background.update(dt)
4. audio: const audio = new AudioSysImpl(); 用户手势时 audio.init()
5. meta: const meta = new MetaSystem(events)  → 存档 load
6. roguelike: const rogue = new RoguelikeSystem(events, proc)  → 引用 meta 的 mods
7. ship: const ship = createShip({ world, proc, input, events })
   world.ship = ship
8. turrets: const turretSys = new TurretSystem(world, proc, events, rogue.loadout)
   turretSys.attachToShip(ship)  → 挂到 MOUNT_POINTS 锚点
9. enemies: const enemySys = new EnemySystem(world, proc, events, { nodeIndex })
10. fx: const fxSys = new FXSystem(scene, camera, events, loop)
11. ui: const ui = new UISystem(root, events, state, meta)
12. debug 钩子: window.__game = { state, world, ship, debug: { addXp, killAll, skipNode, godMode } }
13. 事件连线：
    - enemy killed → rogue.onEnemyKilled(xp)
    - node:complete → 下一节点 / run:end
    - choice:open → state.pause('choice')
    - ui:choiceSelected → rogue.applyChoice → state.resume()
    - run:start → enemySys.start(nodeIndex=0) → state battle
    - run:end → result UI → state('result')

## 事件流（核心循环）

menu --开始--> map --出击--> battle
battle: enemySys 生成波次 → ship 自动打 → 敌人死亡 → rogue 经验
        → 升级 → choice:open → state.pause('choice') → UI 三选一
        → ui:choiceSelected → applyChoice → resume
        → 节点完成 → node:complete → 下一节点 或 shop 或 boss
        → Boss 死 → run:end victory → result
ship 护盾归零 → run:end defeat → result
result --再来一局--> map --返回--> menu
