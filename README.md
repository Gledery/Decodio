# Decodio

Decode + Audio —— 一款极简的本地网页格式转换工具库~

所有的转换都在浏览器里完成，文件不会离开你的电脑

## 音乐解锁

酷狗加密音频本地还原：kgm / kgma / vpr → mp3 / flac

- 拖入或点击选择，支持批量，单个文件最大 64 MiB
- 解码完成后可试听、单个下载，或打包成 ZIP 一次带走
- 大队列打包由自研流式打包器完成（STORE 模式 + zip64 格式），几百首歌也不会撑爆内存
- 解码在浏览器里完成，密钥表也内置在页面中，全程不需要联网

打开 [unlock.html](./unlock.html) 开始使用

## 更新日志

见 [changelog.html](./changelog.html)

## 致谢

解码算法参考 [unlock-music](https://gitlab.com/ix64/unlock-music)（MIT）；图标来自 [Lucide](https://lucide.dev)（ISC）

## 许可

[GPL-3.0](./LICENSE)
