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

## 引擎调研（2026-12-22，未改代码）
- 报告：`Docs/Engine-Research-2026-12.md`。问题：能否换 UE5 / 网页可用的真实引擎。
- 结论：**UE 5.9 Web 实验性、不适合本游戏**——只走 WebGPU，桌面 Mobile Deferred / 手机 Mobile Forward，Nanite/VSM/硬件光追不支持，Lumen 不明确；首包 74–353MB（MegaJam 实测）、加载 10–27s；需 C++ + Emscripten 6.0.10，8 核 16GB 链接约 25 分钟；本机 2 vCPU/1.9GB/28GB/无 GPU 编不了；Workers 单文件 25MiB 也放不下 wasm。
- 网页真实引擎：**Babylon.js 9.40**（代码优先，能力最全）、**PlayCanvas 2.25**（带编辑器、运行时小）、**Unity 6.6**（WebGPU 正式，但 Web 仅烘焙 GI、编辑器/云构建重）、**Godot 4.7**（仅 WebGL2，无 WebGPU）。
- 建议：本游戏走 **Babylon.js 3D/2.5D 重构 v3**（保持 3 分钟即开即玩，首包 2–5MB 量级，同 URL）；先做 1 天视觉垂直切片再决定全量重构；UE5 只考虑原生或 Pixel Streaming；写实新项目另立 charter（PlayCanvas/Unity）。
- 状态：**用户 2026-12-22 晚暂缓（「先不着急了，晚点再说」）**；未动线上 v2、未部署；报告 + 构建实测已备，随时可开工。

## Babylon 构建实测（2026-12-22 晚）
- 本机 2 vCPU / 1.9GB 能编：根路径导入 `@babylonjs/core` 约 5 分钟 / RSS 1.2GB+ / 产物 7.5MB（**不可取**）；按模块深导入 **47.6s / 峰值 699MB / dist 2.7MB（主 JS gzip 413KB）**，可行。→ v3 必须深导入；全量预计 1–2 分钟、0.8–1.2GB，必要时 esbuild/云端构建兜底。
- 首次 npm install 约 1–2 分钟 / node_modules 143MB；纯 JS 无原生编译。
- 本机无 GPU，运行时帧率不能在此验收；WebGPU+WebGL2 回退，需真机（用户 Mac）测帧率。