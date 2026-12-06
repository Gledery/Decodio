# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

静态 HTML / CSS / 原生 JS，无框架无构建（刻意决定，file:// 双击可用是硬约束）；跨工具共享逻辑放 js/，工具私有逻辑按规模内联或独立文件

## Users

- 主用户：维护者本人（灰鸢 Gledery），桌面 Windows + Chromium 系浏览器，场景是拿到酷狗加密音频后立即解锁自用
- 次要受众：公开仓库的自然访客（零宣发），以及未来自己扩展新工具时的自己

## Product Purpose

Decodio 是浏览器格式转换工具集：一切转换在浏览器本地完成，文件不出本机。第一阶段是音乐解锁（酷狗 kgm/kgma/vpr → mp3/flac），愿景是长成多工具集合。成功 = 解锁流程快到不假思索。

## Positioning

同类工具需要部署或联网加载资源；Decodio 的差异点是 file:// 双击可用 + 零依赖零网络，密钥资源内联进脚本文件，浏览器原生 API 解压。

## Operating Context

- 使用环境：本地文件系统双击打开（file:// 协议），不部署（将来可选 Cloudflare Pages）
- 保真校验：用本地 kgm-decoder exe 对真实样本逐字节比对
- 素材：酷狗缓存目录的 .kgm/.kgma 与会员下载的 .vpr

## Capabilities and Constraints

- 硬约束：file:// 下禁 ES Module、禁 fetch 本地资源、Worker 仅 Blob URL；纯浏览器解码零后端
- 格式：kgm/kgma/vpr 输入，mp3/flac 等真实格式输出，支持批量，单文件上限 64 MiB
- 密钥：公共掩码表 69.8 MiB，gzip 前缀分档 + base64 内联，原生 DecompressionStream 解压
- 未决：kgma 与 kgm 是否同算法（待真实样本验证）；vpr 算法已验证可行
- 明确不做：深浅色切换（纯浅色）、Kaomoji 彩蛋（原型阶段）、后端、框架、构建工具

## Brand Commitments

- 名称 Decodio（Decode + Audio），GPL-3.0 全文开源
- 设计语言继承 frostart / PhasWer-Site（毛玻璃、光斑、令牌体系、按压手感 scale 0.85/0.9），两边互相搬
- 文风：句末无句号、不用「」、轻松不官腔、hint 只说用途不写实现
- 主题色靛蓝 #5b6ee1（家族同源）

## Evidence on Hand

- 上游测试向量与逐字节验证结论（docs/dev/2026-12-06-UI原型与解码核心决策.md）
- 本地校验工具 kgm-decoder-windows-amd64.exe（gitignored）
- 现有 UI 原型（index/unlock/changelog + css/js）作为 incumbent 证据，新方向确认后将被替换
- 暂无：真实加密样本、正式 logo、真实用户反馈

## Product Principles

1. 工具属性优先：每个像素为「快点拿到解锁文件」服务，拒绝落地页套路
2. 自用标准：不为假想访客加戏，但公开仓库的体面要保住
3. 家族一致：frostart 的令牌与手感即法律，新页面是家族新成员不是新物种
4. 零依赖：浏览器原生 API 够用就不引库，file:// 双击可用是底线

## Accessibility & Inclusion

- 尊重 prefers-reduced-motion（家族既有约定）
- 拖拽区有键盘等价操作（点击/回车选择文件）
- 桌面优先；移动端保证不烂（不横向滚动、可点击）即可
