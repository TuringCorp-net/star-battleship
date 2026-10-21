# 星际战舰 · Space Battleship v2

三分钟一局的俯视霓虹街机 Roguelike：你只控制**走位、冲刺、光矛**三件事，其余全自动。
Vite + TypeScript + Three.js（当 2D 渲染器用），**零外部资源**——所有几何、纹理、音效、音乐都由代码生成。

## 玩法

- **WASD / 方向键**：全向飞行
- **空格 / Shift**：冲刺（0.14s，0.22s 无敌，穿过敌人不受伤）
- **鼠标瞄准 + 左键长按**：蓄力光矛（满能量才能放，满蓄 ×1.6 伤害）
- **擦弹**：敌弹贴脸掠过 → 充能 + 连击，风险换收益
- **ESC / P**：暂停

航线：0:00 起航 → 0:45 精英 → 1:45 精英 → 2:45 精英 → 3:00 「碎星巨岩」Boss。死亡或通关后一键重开。
局内升级三选一（新武器 / 武器强化 / 舰体强化）；局外碎片可在船坞买永久强化。

## 命令

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run verify     # tsc + vite build
npm run preview    # 4173
npm run smoke      # 黑盒冒烟（需先起 preview）
npm run deploy     # verify + wrangler deploy
```

调试参数：`?debug=1`（暴露 `window.__game`）、`?fx=low`（关闭泛光，适合无 GPU 的 CI）。

## 结构

```
src/
  core/       主循环（固定 120Hz）、输入、随机、事件总线、数学
  render/     渲染器 + 泛光、程序化纹理、矢量造型、背景、屏震
  world/      世界容器、玩家、弹道、拾取物、粒子/冲击波/光束
  weapons/    六种武器（机炮/蜂群/棱镜/引力/电弧/无人机）
  enemies/    3 族群 × 4 型 + 精英 + Boss + 波次导演
  build/      经验、三选一、卡牌与构筑
  meta/       localStorage 存档
  ui/         DOM/CSS 界面（HUD / 菜单 / 三选一 / 结算 / 暂停）
  audio/      WebAudio 合成音效与 BGM
  data/       balance.ts —— 唯一数值真源
```

设计文档：`Docs/Space-Battleship-v2-Charter.md`（施工图）、`Docs/Space-Battleship-GDD.md`（初版设计）、`Docs/Space-Battleship-Visual-Design.md`（初版视觉）。
v1 源码归档在 `archive/v1/`。

## 部署

Cloudflare Worker 静态资源（`wrangler.toml` 的 `assets` 指向 `dist`）：
```bash
export CLOUDFLARE_API_TOKEN=...
npx wrangler deploy
```
生产：https://star-battleship.zerglingzl.workers.dev
