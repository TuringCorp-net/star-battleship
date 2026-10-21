# MEMORY — Star Battleship《星际战舰》项目记忆

> 2026-08-17 v1 立项；2026-10-20 v2 全量重构。设计文档在 `Docs/`，v1 源码归档 `archive/v1/`。

## 当前状态（2026-10-20 深夜 v2 交付）
- **线上**：https://star-battleship.zerglingzl.workers.dev （Cloudflare Worker 静态资源）
- **规模**：33 个 TS 文件 + CSS，约 8.7k 行（v1 9.1k）；零外部资源（几何/纹理/音效/BGM 全部代码生成）。
- **技术栈**：Vite 6 + TS 5.7 strict + Three.js r170（**正交相机当 2D 渲染器**）+ UnrealBloom；DOM/CSS UI；localStorage 存档。
- **验收**：`npm run verify` 通过；`npm run smoke` 21/21；`node tools/qa-visual.mjs` 三档分辨率（1280/1600/1920）全过；确定性全流程测试（tick 快进）180s 到 Boss 并通关；dodge-bot 存活约 148s（≈2:28）。
- **开发方式**：大管家模式——主 Agent 搭骨架（契约/渲染/世界/主循环/玩家），4 个子 Agent 并行做 美术 / UI / 音频 / 卡牌，主 Agent 整合+验收+调平衡。

## v2 核心设计（取代 v1 的 3D 追尾）
- **视角**：俯视 2D 霓虹（"深海声呐/蓝图"风），世界 1600×900 设计单位，正交相机，Boss 登场拉远到 0.9 倍。
- **操作**：WASD 全向移动；空格/Shift 冲刺（0.14s，无敌 0.22s，CD 1.1s）；鼠标瞄准 + 左键长按蓄力 → 松开放**贯穿光矛**（唯一暖色 金 #FFC24B）；擦弹充能+连击；ESC 暂停。
- **一局 3 分钟**：0:45/1:45/2:45 精英，3:00 Boss「碎星巨岩」三阶段（16000 血，阶段 60%/25%）。无星图节点，死亡即重开。
- **六种武器**（全部是动词）：链炮（叠射速/弹跳/穿透）、蜂群导弹（齐射/燃烧）、棱镜激光（叠伤/分裂/破甲）、引力雷（聚怪/坍缩）、电弧（连锁/感电）、无人机（数量/拦截）。
- **卡池 28 张**：6 新武器 + 12 武器强化（每武器 2 路线 ×3 层）+ 10 舰体强化；抽卡权重 35/45/20，每 3 级保底新武器。
- **局外**：碎片 → 船坞 6 条永久强化（伤害/护盾/充能/冲刺/起始武器/碎片收益），存 localStorage。

## 关键实现点 / 坑
- **渲染排序**：`poly()` 的描边层必须 opaque，否则进入 transparent 队列盖住填充（v2 早期舰船全白的根因）。
- **EffectsComposer 自定义 ShaderPass 会整屏发白**（本机 SwiftShader），已改为 **bloom(Three 官方) + CSS 后处理**（暗角/扫描线/颗粒/受击闪白/去色滤镜）。
- **背景时间不能用 performance.now()**（fbm 精度崩坏出现横条），改为累积 dt。
- **相机 z=100**，场景 z 0..40（v1 相机在 z=10 导致物体被裁掉）。
- **god() 会永久覆盖 player.takeDamage**，测试处死玩家要用 `__game.kill()`（走原型链调用）。
- 三选一卡片入场动画从 opacity 0 起会因限帧整屏空白 → 已改 0.55 起 + 620ms settled 兜底。
- 平衡旋钮集中在 `src/data/balance.ts`（含 TUNING 全局倍率）；世界/武器/敌人数值都从那里读。

## 调试钩子（?debug=1）
`window.__game`：`start() / tick(seconds) / addXp(n) / pickFirst() / killAll() / god() / kill() / skipToBoss() / setCam(x,y,zoom)`，以及 world/weapons/prog/ui/renderer。

## Git
- 仓库：https://github.com/TuringCorp-net/star-battleship （public）
- 远程走 **SSH**（`git@github.com:...`，~/.ssh/config 已映射 ssh.github.com:443）；`gh` 未登录，建仓用 `GH_TOKEN=~/.dsh/secrets/gh-token`。
- v2 首发提交 `032b064`，标签 **v2.0.0**（annotated）；`node_modules/dist/.wrangler` 已 ignore。
- `src/` 已由符号链接改为真实目录（提交前物化，克隆即可构建）。

## 部署
```bash
export CLOUDFLARE_API_TOKEN=...   # 见 ~/.bashrc
npm run deploy                    # = tsc + vite build + wrangler deploy
```
Worker 配置：`wrangler.toml`（assets → dist，SPA 回退，`src/worker.ts` 透传 ASSETS）。国内直连 workers.dev 有 DNS 污染，需代理验证。