# AGENTS.md — Star Battleship《星际战舰》项目规则

> 项目细节/进度/坑在 **MEMORY.md**（同目录，按需读）；总方法论在全局「大管家模式」。

## 项目是什么
- 俯视 2D 霓虹街机 Roguelike：一局 3 分钟，WASD + 冲刺 + 蓄力光矛，其余自动。
- 技术栈：Vite + TypeScript(strict) + Three.js r170 正交相机 + UnrealBloom；**零外部资源**（几何/纹理/音效/BGM 全代码生成）。
- 部署：Cloudflare **Worker 静态资源**（不用 Pages）→ https://star-battleship.zerglingzl.workers.dev

## 动手前先读
- `Docs/Space-Battleship-v2-Charter.md` —— v2 施工图（艺术方向/操作/系统/性能/验收）
- `src/data/balance.ts` —— 唯一数值真源
- `src/core/events.ts` —— 事件协议（改 UI 契约前必看）

## 常用命令
- 开发：`npm run dev`（5173）
- 验收：`npm run verify`（tsc + build）→ `npm run preview` → `npm run smoke`（21 项黑盒）
- 视觉验收：`node tools/qa-visual.mjs http://127.0.0.1:4173/`（三档分辨率截图 + 布局断言）
- 部署：`npm run deploy`（需 CLOUDFLARE_API_TOKEN）

## 开发纪律
- **只改自己负责的文件**；跨模块只通过 `core/events.ts` 与 `world/types.ts` 通信。
- 数值进 `balance.ts`；随机用 `Rng`（渲染路径禁 Math.random）。
- 每帧零分配：粒子/子弹/拾取全部池化。
- 无 GPU 环境用 `?fx=low`（关 bloom）；SwiftShader 下帧率 3~8fps 属正常，别据此判性能。
- 视觉改动必须自己截图看过再交付。

## 已知坑
- 多边形描边必须 opaque（否则 transparent 队列反盖填充）。
- 不要自定义 ShaderPass 做后处理（本机整屏发白）；后处理走 bloom + CSS。
- 测试处死玩家用 `__game.kill()`（god 会覆盖 takeDamage）。
- headless 下 `readPixels` 不可靠，验证用 `page.screenshot()` 解码。
