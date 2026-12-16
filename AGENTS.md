# AGENTS.md

给 AI Agent 看的。人类请看 [README.md](./README.md)

---

## 0. 记忆与文档导航

动手前先查这些地方，避免重复踩坑或推翻已有决策：

- **本文件**：项目定位、红线、架构、设计语言、提交规范——一切已定决策的权威
- **docs/dev/**：工程决策记录与过程稿（算法调研、保真校验结论、架构取舍、各类 plan）——**本地工作区，已 gitignore，永不入库**，本文档没写到的细节先来这里找
- **用户和项目本地记忆**：辅助索引，仓库外不可见

新做完一轮调研、审计或踩了值得记的坑，在 docs/dev/ 沉淀一份中性口吻的记录（只写结论和依据，不写对话过程）；需要仓库访问者看到的结论写进本文档或 README，docs/dev/ 本身只留本地

---

## 1. 项目定位与红线（已确认，勿重新讨论）

- **Decodio**（Decode + Audio）：浏览器格式转换工具集，愿景是长成大集合（参考 VERT.sh）
- **优先自用**：公开仓库、零宣发，纯开源留档。一切打磨按自己用标准，不按公开项目标准加戏
- **纯浏览器解码、零后端**——不是 Node 包装 exe；解码算法公开（unlock-music 有完整先例）
- **file:// 双击可用是硬约束**：相对路径；**禁止 ES Module import**（file:// 下被 CORS 拦截）；普通 `<script>` 按依赖顺序加载；需要后台线程时用 Blob URL Worker，不能用 file:// 路径直接 `new Worker`；本地数据一律走用户拖入的 File 对象，不依赖 fetch 本地文件
- 第一阶段只做**音乐解锁**：kgm / vpr（kgma 视调研）→ mp3 / flac 等真实格式，支持批量
- 许可证 **GPL-3.0** 全文；部署暂缓，想部署随时开 Cloudflare Pages

### 参考资源

- **unlock-music**（MIT，算法参考）：GitHub 原仓已下架，镜像在 [Gitee](https://gitee.com/ix64/unlock-music) / [GitLab](https://gitlab.com/ix64/unlock-music)
- **PhasWer-Site 图片转换工具**（本地 `Documents\GitHub\PhasWer-Site`）：**好用的通用功能模式**参考源——页内预览、批量下载、打包下载这类能力的实现可参考（功能逻辑是维护者自己的思考）；**图片转换功能本身不迁移、不做图片工具页**；外观与交互年久失修且多为 AI 代做，**不参考**
- **VERT**（架构参考，AGPL-3.0）：[VERT-sh/VERT](https://github.com/VERT-sh/VERT)，ffmpeg.wasm + magick.wasm + pandoc.wasm
- **保真校验**：用维护者手上的 `kgm-decoder-windows-amd64.exe` 对真实样本逐字节对比（需要维护者提供 exe + 加密样本文件）

---

## 2. 集合架构

- **根目录多 html 页面 + `index.html` 卡片导航首页**（结构参考 PhasWer-Site）
- **每个新工具 = 一个新 html + 一张卡片**；重引擎（ffmpeg.wasm 等）未来按需懒加载
- 跨工具共享逻辑放 `js/`，工具私有逻辑内联或独立文件按规模决定
- **全局可变状态收拢在 `Decodio.state`**，不要新增裸 `let` 全局变量
- **文件头必须有职责注释块**：每个 JS 模块顶部写明「文件名 — 一句话职责 / 加载顺序」，CSS 文件同样要有分层说明

---

## 3. 设计原则（继承 frostart / PhasWer-Site）

- **令牌优先**：颜色、半透明底色、阴影、圆角、间距、动效时长、缓动曲线，全部从 `tokens.css` 取变量，禁止硬编码十六进制色值或魔法数字。需要新令牌就加到这里
- **交互反馈，按压强度与元素大小成反比**：所有可交互元素都要有 hover 和 active 状态。小按钮 active 用 `transform: scale(0.85)`；大卡片/大元素 active 接近 `scale(0.9)`。配合短时长 transition + 弹性缓动产生拟物按压手感。**这是核心设计语言，不要改成 0.96 之类的标准值**
- **hover 原则上不用 `translateY`**：小按钮 hover 一律走 `scale(1.05~1.1)` + 底色变量。唯一例外是大容器（如上传区）可以 `translateY(-2px)` 配阴影抬升
- **不要用 `transition: all`**：必须列出实际变化的属性
- **不引入框架 / 构建工具**：原生 HTML / CSS / JS，保持代码可直接阅读。第三方库一律按需懒加载
- **尊重 `prefers-reduced-motion`**：新增持续型动画（脉冲、循环 keyframes）时确认在 reduced-motion 下也被关掉
- **入场动画**：CSS `@starting-style` 为主，滚动触发用 IntersectionObserver（老内核回退）。不要用 `setTimeout` 人工延迟防鬼畜
- **实际视觉效果由人类检查**：改完界面后不要自行开浏览器 Agent、自动化截图去验收渲染效果，代码层自查（语法、引用、诊断）照常做
- **UI 改动参照设计 skill 库**：impeccable（防 AI 感清单、craft floor）为主参照；apple-design（Apple 式界面与流体动效）、emil-design-eng（UI 打磨与动效决策）、make-interfaces-feel-better（微交互质感）、uicraft（生产级 web UI 与可访问性）、animate / find-animation-opportunities / improve-animations / animation-vocabulary（动效设计、审计与术语反查）按需取用——这套是 UI 工作的常规参照，不是一次性流程

---

## 4. 提交信息与 git 工作流

- **git 操作全部由维护者在 GitHub Desktop 手动完成，Agent 不自动 commit / push**
- **一步一个 commit，一个 commit 只做一件事**；完成后 Agent 主动给中文 commit 标题建议
- **开发节奏：一次只做一个点，逐个审核**
- **changelog 只在发版时更新**：日常修复、小改动不逐条写 changelog.js，攒到发版一起整理
- **格式：`类别：简述`**（全角冒号），类别与未来的 changelog 同表：

  | 类别 | 含义 |
  |------|------|
  | **新增** | 新功能、新文件 |
  | **修复** | Bug 修复 |
  | **优化** | 性能或体验提升 |
  | **变更** | 对已有行为或外观的修改 |
  | **重构** | 代码结构调整，不改变行为 |
  | **清理** | 删除无用代码或文件 |
  | **规范化** | 统一格式或规范 |
  | **样式** | 纯视觉设计调整 |
  | **移除** | 移除功能或元素 |
  | **文档** | 文档增改 |

### 发版流程

- **功能冻结**：维护者实测主干可用，才启动发版
- **changelog 定稿**：js/changelog.js 的版本条目往前插，写用户视角的改动（`类别：简述`，与 commit 同表），日期取发版日
- **README 校准**：仓库门面与实际功能一致（功能、用法、致谢、许可链接）
- **打 tag**：维护者在 GitHub Desktop 手动打 `vX.Y.Z`，Agent 不碰 git
- 版本号遵循语义化：minor 走完计划阶段、patch 只修问题；对外发布过的版本号不复用

---

## 5. 文风

写给用户看的文案（UI 文案、提示文字等）遵循：

- **句末不加句号**，列表条目也一样
- 不用 `「」` `『』` 这类符号
- 技术描述准确严谨，语气轻松、不端着、不官腔
- hint 只说明用途和用法，不描述实现（不写"数据写入存储"这类机器视角的废话）

---

## 6. 设计语言双向同步

视觉语言（毛玻璃、动态光斑、Kaomoji 彩蛋、按压手感）继承自 [frostart](https://github.com/Gledery/frostart) / [PhasWer-Site](https://github.com/Gledery/PhasWer-Site)，两边互相搬。改一边的交互范式时要考虑是否该同步到另一边
