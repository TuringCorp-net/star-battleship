# 引擎选型调研：UE5、网页引擎与《星际战舰》的下一步

> 2026-12-22｜只做调研，未改代码、未部署
> 口径：官方文档 > 一手实测 > 媒体转引；价格/体积为公开资料或本机实测，均标注来源。

## 0. 结论（TL;DR）

1. **UE 5.9 确实能跑在网页里**（2026-12-10/11 发布，Wasm64 + WebGPU，官方定位 **Experimental**）。但它不是「UE5 画面搬进浏览器」：
   - 桌面端用 **Mobile Deferred**、手机端 **Mobile Forward**；完整 Desktop Deferred 仍在调查；
   - **Nanite、Virtual Shadow Maps、硬件光追**明确不支持；Lumen 是否可用说法不一（官方未列为可用，ComputerBase 列为不支持，Epic 博客又提到桌面层 Lumen 的 bug）——不要当卖点；
   - 首包很重：官方 Third Person 模板 wasm **140MB**（Brotli 后 26MB）；2026-11 MegaJam 的 6 个网页游戏首包 **74–353MB**，M4 MacBook Air + Chrome 158 加载 **10–27 秒**；
   - 构建链路重：C++ 项目、Emscripten **6.0.10** 精确版本、Windows/Mac 编辑器；真实移植案例（8 核 16GB）**光链接一步约 25 分钟**；Epic 自己的云端构建要拉 **~86GB** 工作区、15–40 分钟；
   - 默认 **4GB 堆上限**、浏览器最低 Chromium 133 / iOS 27，且只走 WebGPU。
2. **对《星际战舰》现在不适合用 UE5**：这是个 3 分钟一局、链接即玩的街机 Roguelike，首包 74–353MB、加载 10–27s 与产品定位直接冲突（Poki：每多 1MB 会损失几个百分点玩家）；Web 端拿不到 UE5 招牌的 Nanite/Lumen 档效果；**本机 2 vCPU / 1.9GB 内存 / 28GB 可用盘 / 无 GPU，装不了也编不了**；WebGPU-only 也让现有的无 GPU 截图验收链路失效（Epic 自己用数据中心 GPU 跑自动化 + 真机台架）。
3. **网页上的「真实引擎」可用选项**（按推荐顺序）：
   - **Babylon.js 9.40**（Apache-2.0，代码优先，WebGPU + WebGL2 回退）：能力最全的网页 3D 引擎——PBR/OpenPBR、IBL、动态阴影、体积光、集群光照、节点粒子、Frame Graph、SSR/SSAO、物理、GUI；有免费开源桌面编辑器；最适合我们「TS + 零素材 + Agent 写代码」的工作流。
   - **PlayCanvas 2.25**（MIT，网页原生，**带浏览器编辑器**）：PBR、集群光照、阴影、IBL、SSAO、DoF、TAA、Bloom、GPU 粒子、WebGPU/WebGL2 回退；运行时约 1–2MB 量级（第三方数据），免费公共项目；最像「轻量 Unity」，适合想要编辑器的人；3D-first。
   - **Unity 6.6**（2026-09，WebGPU 进入**正式支持**）：浏览器里可用 compute shader、GPU skinning、VFX Graph、wasm64（最高 16GB 内存）、渐进式资源加载；但 Web 端**只有烘焙 GI**（不支持实时 GI、非方向光贴图），编辑器最低 8GB 内存 + GPU，需编辑器/云构建；空包 8MB+，实际 3D 游戏更大；适合重编辑器/资产管线/还要出原生版的项目。
   - **Godot 4.7**（2026-06，MIT）：对 Agent 最友好（文本场景、headless CLI、免费）；但 Web 导出**仅 WebGL2 / Compatibility**，官方明确不支持 WebGPU，Forward+/Mobile 不支持，C# 也不能导出 Web；视觉天花板低于前三者，适合 2D/轻 3D，不适合「特别真实」。
   - **Three.js 0.188**（当前 v2 的底座）：包最小、控制力最强，但不是完整引擎（光照/阴影/物理/粒子要自己写）；继续做 2D 霓虹就保留它，做「少写代码的写实 3D」不合适。
4. **我的建议**：
   - **本游戏下一步**：若要做视觉升级，推荐 **Babylon.js 9.4 的 3D/2.5D 重构**——保留 3 分钟一局、全向移动 + 冲刺 + 光矛 + 擦弹，换成真 3D 舰船/PBR/动态光/粒子/后处理/深空视差；预计首包 2–5MB 量级，同一 Worker URL，零新增基础设施，可复用现有玩法逻辑、数值、卡池、音频与文档。
   - **如果目标是「写实 3D 大世界」**：那是另一个项目。网页路线选 **PlayCanvas**（要编辑器）或 **Babylon**（要效果深度）；要商业引擎/资产管线/未来原生版选 **Unity 6.6**；**UE5 只在原生 Windows 游戏或 Pixel Streaming 演示时考虑**。
   - **如果只是想要「代码动画」那种惊艳感**：那是 WebGL/Shader 的强项（你上次看到的那些动画基本是这条路线），不需要引擎，更不需要 UE5。
   - **下一步（等你点头）**：先做 1 天的 **Babylon.js 视觉垂直切片**（同一局玩法、3D 渲染、WebGPU + WebGL2 回退），你看截图/手感后再决定是否全量重构 v3；投入小、可回退。

---

## 1. UE5 上网页：事实与限制

### 1.1 官方事实（UE 5.9，2026-12）

| 项 | 现状 |
| --- | --- |
| 发布时间 / 状态 | 2026-12-10/11 发布，距本报告约 11 天；官方 **Experimental**；Epic 自己说 Preview 有 bug、部分 Agent 代码后续会重写 |
| 运行方式 | WebAssembly（wasm64 + MEMORY64=2）+ WebGPU；**只走 WebGPU**，文档未提 WebGL 回退 |
| 渲染档 | 桌面 = **Mobile Deferred**；手机 = **Mobile Forward**；完整 Desktop Deferred「under investigation」 |
| 明确不支持 | **Nanite、Virtual Shadow Maps、硬件光追**；Lumen 状态不明确（见下） |
| 内存/浏览器 | 默认堆上限 **4GB**（为兼容 Safari/iOS 等无 Memory64 的浏览器）；最低 Chromium 133 / iOS 27；Chrome/Edge 参考浏览器 |
| 输入 | 键鼠、手柄、触屏 |
| 打包要求 | 当前需 **C++ 项目**（纯蓝图项目官方要求加一个 C++ 类）；Emscripten **6.0.10 精确版本**；Windows/Mac/Linux 编辑器可构建（文档以 Windows 为主）；打包需要 Python 3 |
| 构建耗时 | 官方：Third Person 模板首次 Shipping 约 15 分钟；社区真实移植（8 核 16GB）：**仅链接一步约 25 分钟**；Epic 云端 Agent run：拉 ~86GB 工作区 + 构建编辑器/游戏/烘焙 Lyra，15–40 分钟 |
| 产物大小 | 官方模板 wasm **140MB**（Brotli 后 26MB）；MegaJam 网页游戏首包 **74–353MB**（wasm 24–42MB） |
| 加载速度 | MacBook Air M4 + Chrome 158：**10–27 秒**（BrowserGaming 2026-12-05 实测 6 个 MegaJam 游戏，ComputerBase 转引） |
| 托管要求 | HTTPS、COOP: same-origin、COEP: require-corp、CORP: same-origin、正确 MIME、Range 206 原始字节、不即时压缩、Cache-Control: no-cache、可选 .br；Cloudflare Pages 单文件 25MiB（Epic 文档点名）；**Workers 静态资源同样 25MiB/文件** |
| 许可 | 游戏：单产品总收入超 $1M 后 5% 分成；非游戏行业席位授权门槛上调至 $10M（2026 EULA） |

**Lumen 的不确定性**：官方发行说明在 Web 段落只明确排除 Nanite/VSM/硬件光追，未说 Lumen 可用；ComputerBase 的整理表把 Lumen 列为「不支持」；Epic 博客又写到「一次 shader 格式变更给桌面层的 Lumen 带来逐帧噪声」。结论：**不要把 Lumen 当 Web 端的可用能力**，等 Epic 后续文档明确。

**纯蓝图**：官方文档仍要求 C++ 项目（加一个 C++ 类）；社区实测（Preview 2）称纯蓝图可直接打包，ComputerBase 仍写需 C++。以官方文档为准，视为不稳定。

### 1.2 为什么本项目现在不适合

- **产品定位冲突**：3 分钟一局、死了立刻重开、链接即玩。74–353MB 首包 + 10–27s 加载，会把「即开即玩」变成「等下载」。Poki 的经验：每多 1MB 会损失几个百分点玩家。
- **拿不到 UE5 的招牌效果**：UE5 的辨识度来自 Nanite/Lumen/VSM/光追 + 高精度资产；Web 端这些基本被拿掉/降级，只剩 Mobile 渲染档。**换引擎 ≠ 换到 UE5 画面**。
- **构建门槛**：本机 2 vCPU / 1.9GB RAM / 28GB 可用盘 / 无独立 GPU；UE 编辑器推荐 32GB RAM + 8GB VRAM；需要 Emscripten + C++ + 编辑器/云主机；首次打包 15–40 分钟；还要处理 COOP/COEP/Range 托管（Workers 25MiB 限制 ⇒ 得走 R2+Worker 或 itch.io）。
- **验收链路变脆**：UE Web 只支持 WebGPU；本机无 GPU，headless 浏览器要 SwiftShader/Chrome 才能跑 WebGPU；Epic 自己用数据中心 GPU 跑自动化 + 真机台架。我们现在的「逐屏截图 + 冒烟 + E2E」会大幅变慢/变脆。
- **不等于少写代码**：UE 的编辑器/蓝图并不等于 Agent 少写代码——资产是二进制 .uasset，场景/材质/Niagara/UMG 多在 GUI 里做；我们的优势是代码/程序化生成。用 UE 反而把工作从「写代码」转成「开编辑器 + 云构建 + 调资产」。

### 1.3 什么时候 UE5 才值得

- 做**原生 Windows 游戏**（完整 Lumen/Nanite/VSM/光追），Steam/itch 分发；
- 做 **Pixel Streaming** 演示/私域体验（云端 GPU 渲染、浏览器看视频；按并发 GPU 时长付费，公开免费游戏不经济）；
- 或 6–12 个月后 UE Web 的 Desktop Deferred / Lumen / 打包体积成熟，且项目本身就是重 3D 游戏——到那时再评估。

---

## 2. 网页「真实引擎」横评

| 方案 | 类型 / 许可 | 渲染 / WebGPU | 网页显示能力 | 首包量级 | 构建 / 部署 | 主要限制 | 匹配度 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Babylon.js 9.40** | 网页原生引擎库 / Apache-2.0 | WebGPU + WebGL2 自动回退 | PBR/OpenPBR(alpha)、IBL 与动态 IBL 阴影、集群光照、纹理面光源、体积光、SSR/SSAO、Bloom/DoF/色调映射、节点粒子编辑器/流场、Frame Graph、Havok 物理、GUI、音频、3DGS | 按功能 tree-shake，通常几 MB 内（未实测） | npm + Vite 秒级构建；直接放 Workers 静态资源 | 无完整「Unity 式」编辑器主流程（Editor 为免费开源桌面应用，社区维护）；3D 资产/美术仍需解决 | **最贴我们**：TS 代码优先、零素材程序化、效果能力最深、同 URL 部署 |
| **PlayCanvas 2.25** | 网页原生引擎 / MIT | WebGPU + WebGL2 自动回退 | PBR（clearcoat/anisotropy/sheen/transmission）、集群光照、阴影/cookie、面积光、IBL、SSAO/DoF/TAA/Bloom/HDR/色调映射、GPU 粒子、3DGS、compute | 运行时约 1–2MB 量级（第三方 2026-07；不含资源） | 云编辑器 + 代码；导出后放 Workers；免费公共项目，Personal $15/月 | 3D-first，复杂 2D 不适配；编辑器在云端；生态小于 Unity/Babylon | 适合想要「编辑器 + 轻量网页引擎」的 3D/2.5D 新项目 |
| **Unity 6.6** | 完整商业引擎 / C# | WebGPU **正式支持**（6.6 起）+ WebGL2 | URP PBR、实时阴影、后处理；WebGPU 下可用 compute shader、GPU skinning、indirect、VFX Graph；wasm64 最高 16GB；渐进式资源加载 | 空包约 8MB+（第三方 2026-06）；实际 3D 游戏通常几十 MB | 需 Unity Editor（最低 8GB RAM + GPU，本机不行）或云构建；编辑器/资产管线重 | Web **仅烘焙 GI**（无实时 GI、非方向光贴图）；WebGPU 下仍有 async compute/动态分辨率/cubemap array 等缺失；Safari/Firefox 扩展支持不齐；构建/发布链路重 | 适合商业 3D/多平台/未来要原生；不适合 3 分钟即开即玩 |
| **Godot 4.7** | 完整开源引擎 / MIT | **仅 WebGL2 / Compatibility**；官方不支持 WebGPU | PBR、阴影、环境、后处理（WebGL2 档，能力有限）；wasm64 | 约 10–20MB（第三方/模板量级） | Editor 轻量、文本场景、headless CLI，对 Agent 最友好；导出即静态站 | Forward+/Mobile 不支持 Web；C# 不能导出 Web（仅 GDScript）；WebGL2 天花板低；Safari WebGL2 有兼容问题 | 适合免费/2D/轻 3D/agent 工作流；**不是**「特别真实」路线 |
| **Three.js 0.188** | 渲染库 / MIT | WebGL2 / WebGPU(TSL) | 全靠自己写；v2 已实现 bloom + 2D 矢量 + 粒子 | v2 整包 **684KB**（JS 632KB raw / **174KB gzip**） | Vite 秒级；Workers 静态资源 | 不是完整引擎；PBR/阴影/物理/粒子/后处理需自建 | 继续 2D 霓虹就保留；写实 3D 不划算 |
| **UE 5.9 Web** | 完整商业引擎 / C++ | **仅 WebGPU** | Mobile Deferred（桌面）/ Mobile Forward（手机）；Nanite/VSM/光追不支持；Lumen 不明确 | 74–353MB（MegaJam）；模板 wasm 140MB | UE 编辑器 + Emscripten 6.0.10；打包 15–40 分钟；托管有 COOP/COEP/Range/25MiB 门槛 | 实验性、体积大、加载慢、构建重、4GB 堆、浏览器覆盖窄 | 现在不适合本游戏 |
| **UE5 原生 / Pixel Streaming** | 完整 UE5 | 原生 / 云端渲染视频流 | 完整 Lumen/Nanite/VSM/光追 | 原生 5–30GB；串流首包近零 | 需 32GB+ Windows 主机/云 GPU；串流按并发 GPU 付费 | 不是网页原生；串流成本/延迟/容量 | 仅原生游戏或演示/私域 |

---

## 3. 「真实感」到底由什么决定

1. **UE5 的视觉招牌 ≠ 引擎名字**：是 Nanite（海量几何）+ Lumen（全局光照/反射）+ VSM + 硬件光追 + 高精度资产 + 后处理共同堆出来的；UE Web 端这些基本被拿掉/降级。因此「换 UE5」不会自动带来「UE5 画面」。
2. **网页引擎能给的**：PBR 材质（金属/粗糙度/清漆/各向异性/透射）、IBL 环境光、实时阴影、集群动态光、SSR/SSAO、Bloom/DoF/TAA/色调映射、体积光、GPU 粒子、compute（WebGPU）。Babylon/PlayCanvas 已覆盖；Unity WebGPU 覆盖到 URP + VFX Graph；Godot Web 停在 WebGL2。
3. **真正拉开差距的是资产**：写实需要 PBR 贴图（albedo/normal/roughness/metalness/AO）、HDRI、高模、动画。**零外部资源的程序化 = 风格化，不是照片级**。
   - 《星际战舰》的身份是零素材霓虹；3D 化后仍可走「风格化写实」（金属舰体、发光引擎、程序化岩石、深空雾/星云），但不是照片级。
   - 若要做照片级，必须放开素材政策（CC0 PBR/HDRI/模型，或自建生成管线），并按 MB 控制首包。
4. **WebGPU 覆盖**：caniuse 2026-11 全球支持率 **88.46%**；Poki 2026-06 玩家覆盖 **68%**（预计年底接近普及）；Firefox 到 165 仍默认关闭 WebGPU，Safari 26+ 部分支持（iOS 26+）。所以任何 **WebGPU-only** 的产品（UE Web、Unity 的 WebGPU-only 档）都会排除 Firefox/旧 Safari；带 WebGL2 回退的 Babylon/PlayCanvas 覆盖接近全部。
5. **那些「大模型写代码做的动画」**：基本是 Canvas/WebGL/GLSL/Three.js 的代码渲染，不是 UE5。它们证明的是 shader/后期/运动设计的威力——这部分我们已有能力（v2 就是用 174KB gzip 的 JS 画出现在的画面）。

---

## 4. 针对《星际战舰》的路线对比

| 路线 | 首包 / 加载 | 视觉上限 | 周期 / 风险 | 结论 |
| --- | --- | --- | --- | --- |
| **A. 保持 v2 2D，继续打磨** | 684KB / 即时 | 风格化 2D 霓虹上限内继续提升 | 低（数小时级） | 若你喜欢当前画风，这是性价比最高；但不是「引擎/真实感」路线 |
| **B. Babylon.js 3D/2.5D 重构 v3** | 2–5MB / 1–2s | 风格化 3D：PBR 舰体、动态光、阴影、体积星云、GPU 粒子、后处理 | 1–2 天（大管家模式）；中风险：3D 可读性、低端机性能、美术方向 | **推荐**：视觉跃迁明显 + 保持即开即玩 + 零新增基础设施 |
| **C. PlayCanvas 3D 重构 v3** | 1–3MB / 1–2s | 与 B 同档；编辑器可人工搭场景 | 1–2 天；中风险；需要接受云编辑器 | 若你更想要「编辑器 + 更小运行时」，选它 |
| **D. Unity 6.6 WebGPU 重构** | 20–50MB+ / 5–15s | URP 级 + VFX Graph；烘焙 GI，无实时 GI | 3–5 天+，需云构建/编辑器；高风险 | 为了「真实引擎」名头付出太大，不适合 3 分钟街机 |
| **E. UE5 Web 重构** | 74–353MB / 10–27s+ | Mobile 档，Nanite/VSM/RT 不可用；Lumen 不确定 | 数周 + 云主机；很高风险；本机做不了 | **不建议现在做** |
| **F. UE5 原生 / Pixel Streaming** | 数 GB 安装 / 或云 GPU | 完整 UE5 | 数周；需要 Windows 32GB+ 主机或云 GPU 预算 | 只有改产品形态（原生/串流演示）才考虑 |

---

## 5. 建议的下一步

**先做 1 天的 Babylon.js 视觉垂直切片（不碰线上 v2）**：

- 同屏 1 个 3D 程序化玩家舰、3 类敌人、陨石、金色贯穿光矛、爆炸/受击粒子；PBR + IBL + 动态光 + 阴影 + Bloom/色调映射/颗粒/暗角；WebGPU → WebGL2 回退；1280×720 与 1920×1080 截图；记录首包体积与帧率。
- 你看了截图/手感后给 go/no-go：go 就按大管家模式全量重构 v3（复用契约/数值/卡池/敌人逻辑，重写渲染与美术层，v2 归档为 `archive/v2`，v3 部署到同一 URL 并打标签）。
- 如果你更想先做「写实 3D 新项目」：另立 charter，选项 = PlayCanvas（网页+编辑器）或 Unity 6.6（商业引擎/资产管线/未来原生）；UE5 仅在原生/串流场景讨论。

**我的推荐**：先做 Babylon.js 切片（B 路线）。它最符合「用引擎实时构建世界、少写底层渲染代码、把精力放在玩法和交互」，同时不牺牲我们最值钱的东西——链接即玩、零门槛、可随时重开。

---

## 6. 证据与链接

### UE 5.9 Web
- 发行说明（Web Platform 段、Wasm 要求）：https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5-9-release-notes?lang=en-US
- 打包文档（环境、输出、托管、itch.io、限制）：https://dev.epicgames.com/documentation/unreal-engine/packaging-your-project-for-webassembly?lang=en-US
- Epic 官方复盘（Agent swarm、云构建 86GB/15–40 分钟、设备台架、Lumen 噪声、iOS 30fps 等）：https://www.unrealengine.com/news/how-we-shipped-unreal-engine-5-9-for-the-web-with-an-agent-swarm
- 硬件要求（32GB RAM / 8GB VRAM）：https://dev.epicgames.com/documentation/unreal-engine/hardware-and-software-specifications-for-unreal-engine?lang=en-US
- 真实移植笔记（Genex，8 核 16GB 链接 25 分钟、视频/在线/后处理限制）：https://github.com/genex-games/genex-desktop/blob/078880b75aaae0ba1c02555b8aecbe02bf8f3733/src/plugins/unreal/skills/unreal-web.md
- MegaJam 实测首包/加载（ComputerBase 转引 BrowserGaming）：https://www.computerbase.de/news/gaming/unreal-engine-5-9-sieben-tage-700-codeaenderungen-und-jede-menge-ki.100782/
- 首包 353MB/许可/引擎现状：https://www.scenegamers.com/en/artikel/unreal-engine-5-9-is-here-browser-gaming-makes-a-return-source-code-can-now-be.html
- 浏览器/渲染限制整理（NeoTeo）：https://www.neoteo.com/pt/unreal-engine-59-no-navegador-requisitos-e-limites

### 网页引擎
- PlayCanvas 图形能力：https://developer.playcanvas.com/user-manual/graphics/ ；版本 2.25.0；价格/开源：https://playcanvas.com/plans
- Babylon.js 9.0 特性与 9.40：https://doc.babylonjs.com/whats-new ；Editor：https://editor.babylonjs.com/
- Unity 6.6 WebGPU 特性/限制：https://docs.unity.com/en-us/engine/6000.6/manual/platform-specific/webgl/develop/graphics/web-gpu ；限制（GI/readback/格式等）：https://docs.unity.com/en-us/engine/6000.6/manual/platform-specific/webgl/develop/graphics/web-gpu/limitations
- Unity 6.6 发布（WebGPU 正式、wasm64 16GB、VFX Graph）：https://www.digitaltoday.co.kr/en/view/99057/unity-releases-unity-6-6-to-improve-development-and-build-speeds
- Unity 编辑器要求（8GB RAM、GPU）：https://docs.unity3d.com/6000.0/Documentation/Manual/system-requirements.html
- Godot Web 导出（仅 WebGL2、无 WebGPU、C# 限制）：https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html ；4.7 发布标签：https://api.github.com/repos/godotengine/godot/releases/tags/4.7-stable
- WebGPU 覆盖率：https://caniuse.com/webgpu （2026-11 全球 88.46%）；https://web-platform-dx.github.io/web-features-explorer/features/webgpu/ （Firefox 未支持）；Poki 68%（2026-06）：https://poki.com/blog/building-web-browser-games-2026
- 第三方引擎对比（PlayCanvas 1–2MB、Unity 空包 8MB+、Godot 4.7）：https://app.cinevva.com/guides/unity-godot-playcanvas-web （第三方数据，仅作量级参考）
- Cloudflare Workers 静态资源限制（单文件 25MiB、文件数）：https://developers.cloudflare.com/workers/platform/limits/

### 本机实测（2026-12-22）
- 服务器：2 vCPU（Intel Xeon Platinum 8175M）、1.9GB RAM、28GB 可用磁盘、无 NVIDIA GPU（无 nvidia-smi；仅 /dev/dri/card0）、Playwright 浏览器未安装。
- 当前 v2 产物：dist 684KB；JS 632KB raw / 174KB gzip；CSS 40KB。

---

## 7. 追加实测：Babylon.js 这台机器能不能编（2026-12-22 晚）

测试工程：``~/.dsh/tmp/babylon-spike``（Vite 6 + TS + ``@babylonjs/core`` 9.40；场景含 PBR、1024 阴影、GlowLayer、2000 粒子、DefaultRenderingPipeline）。

| 写法 | 构建耗时 | 峰值内存 | 产物 |
| --- | --- | --- | --- |
| 根路径导入 ``import {...} from '@babylonjs/core'`` | ~5 分钟 | 进程 RSS 1.2GB+（swap 1.4GB） | dist 7.5MB；主 JS 7.2MB（gzip 1.66MB） |
| 深导入（按模块 ``@babylonjs/core/...``） | **47.6 秒** | **699MB** | dist **2.7MB / 102 文件**；主 JS 1.68MB（gzip 413KB）；全部 JS gzip 约 569KB |

- 首次 ``npm install``：约 1–2 分钟，node_modules 143MB；纯 JS，无原生编译、无 GPU/Emscripten 依赖。
- 结论：**2 vCPU / 1.9GB 能编，但必须深导入**；全量游戏加入 WebGPU、更多材质/粒子后预计 1–2 分钟、峰值 0.8–1.2GB（估计），必要时用 esbuild 或 GitHub Actions 兜底。产物 2.7MB、单文件 <2MB，远低于 Workers 单文件 25MiB 上限，可直接放现有 Worker。
- 运行时性能无法在本机测（无 GPU；headless SwiftShader 下 v2 也只有 3–8fps）；需在真实 GPU（用户 Mac）上验帧率。
