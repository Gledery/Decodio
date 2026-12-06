#!/usr/bin/env node
/* =========================================
   verify_decoder.mjs — 浏览器解码核心的 Node 侧逐字节校验
   —— 模拟 window 环境加载 js/key-tables.js + js/decoder.js，
      对 tools/samples 测试向量跑 decryptBytes，与标准答案逐字节比对
   —— 运行：node tools/verify_decoder.mjs（需 Node 18+，内置 DecompressionStream）
   —— 测试样本不入库（tools/samples 已 gitignore），本脚本只在本地校验时使用
   ========================================= */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.window = globalThis;
eval(readFileSync(join(ROOT, 'js', 'key-tables.js'), 'utf8'));
eval(readFileSync(join(ROOT, 'js', 'decoder.js'), 'utf8'));

const core = globalThis.window.DecodioCore;
if (!core || !Array.isArray(core.KEY_TABLE_TIERS) || typeof core.decryptBytes !== 'function') {
    console.error('加载失败：DecodioCore 未就绪');
    process.exit(1);
}

// enc / dec 为加密样本与解密标准答案；expectExt 为解密后的真实格式
const CASES = [
    { enc: 'test_kugou_kgm.dat', dec: 'test_kugou_kgm_right.dat', expectExt: 'mp3' }
];

let failed = false;
for (const c of CASES) {
    const encBytes = new Uint8Array(readFileSync(join(ROOT, 'tools', 'samples', c.enc)));
    const expect = new Uint8Array(readFileSync(join(ROOT, 'tools', 'samples', c.dec)));
    const { data, ext } = await core.decryptBytes(encBytes);

    let firstDiff = -1;
    if (data.length !== expect.length) {
        firstDiff = Math.min(data.length, expect.length);
    } else {
        for (let i = 0; i < data.length; i++) {
            if (data[i] !== expect[i]) { firstDiff = i; break; }
        }
    }

    if (firstDiff !== -1 || ext !== c.expectExt) {
        failed = true;
        console.error(`x ${c.enc}：校验不一致（首处差异 ${firstDiff}，ext=${ext || '空'}，期望 ${c.expectExt}）`);
    } else {
        console.log(`o ${c.enc} -> ${data.length} 字节逐字节一致（ext=${ext}）`);
    }
}

// 命名用例：酷狗双后缀输入要剥两层（真实格式 + 加密标记），格式以嗅探为准
{
    const encBytes = new Uint8Array(readFileSync(join(ROOT, 'tools', 'samples', 'test_kugou_kgm.dat')));
    const file = new File([encBytes], 'demo_song.kgm.flac');
    const { name } = await core.decrypt(file);
    if (name !== 'demo_song.mp3') {
        failed = true;
        console.error(`x 命名：demo_song.kgm.flac -> ${name}（期望 demo_song.mp3）`);
    } else {
        console.log(`o 命名：demo_song.kgm.flac -> ${name}`);
    }
}

process.exit(failed ? 1 : 0);
