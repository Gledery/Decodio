# Decodio

Decode + Audio —— 一款极简的本地网页格式转换工具库~

一切转换都在浏览器本地完成：文件不出本机，零后端、零网络请求，双击 HTML 即用，不部署也能用

## 音乐解锁

酷狗加密音频本地还原：kgm / kgma / vpr → mp3 / flac

- 拖入或点击选择，支持批量，单个文件最大 64 MiB
- 解码完成后可试听、单个下载，或打包成 ZIP 一次带走
- 大队列打包用自研流式打包器（STORE + zip64），几百首也不撞内存
- 解码算法纯浏览器实现，密钥表内置，全程不依赖任何服务器

打开 [unlock.html](./unlock.html) 开始使用

## 更新日志

见 [changelog.html](./changelog.html)

## 致谢

解码算法参考 [unlock-music](https://gitlab.com/ix64/unlock-music)（MIT）；图标来自 [Lucide](https://lucide.dev)（ISC）

## 许可

[GPL-3.0](./LICENSE)
