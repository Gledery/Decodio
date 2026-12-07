#!/usr/bin/env node
/* =========================================
   verify_real.mjs — 真实样本全量逐字节比对：本仓库解码核心 vs 上游 exe
   —— 需要 tools/samples/ 有 *.kgm.flac 加密样本（已 gitignore，仅本地），
      以及 tools/samples/exe_work/ 里上游 kgm-decoder -k 的输出 *.kgm.mp3
   —— 运行：node tools/verify_real.mjs（需 Node 18+，内置 DecompressionStream）
   ========================================= */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = join(ROOT, 'tools', 'samples');
const EXE_WORK = join(SAMPLES, 'exe_work');

globalThis.window = globalThis;
eval(readFileSync(join(ROOT, 'js', 'key-tables.js'), 'utf8'));
eval(readFileSync(join(ROOT, 'js', 'decoder.js'), 'utf8'));

const core = globalThis.window.DecodioCore;
if (!core || typeof core.decryptBytes !== 'function') {
    console.error('加载失败：DecodioCore 未就绪');
    process.exit(1);
}

// 加密样本 xxx.kgm.flac；exe 输出为同名去掉 .flac 加上 .mp3
const encFiles = readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith('.kgm.flac'));
if (encFiles.length === 0) {
    console.log('tools/samples/ 里没有 *.kgm.flac 样本，跳过真实样本比对');
    process.exit(0);
}

let failed = false;
for (const enc of encFiles) {
    const exeOut = join(EXE_WORK, enc.slice(0, -5) + '.mp3');
    if (!existsSync(exeOut)) {
        failed = true;
        console.error(`x ${enc}：缺 exe 输出，请先跑 kgm-decoder -k tools/samples/exe_work`);
        continue;
    }
    const ours = await core.decryptBytes(new Uint8Array(readFileSync(join(SAMPLES, enc))));
    const expect = new Uint8Array(readFileSync(exeOut));

    let firstDiff = -1;
    if (ours.data.length !== expect.length) {
        firstDiff = Math.min(ours.data.length, expect.length);
    } else {
        for (let i = 0; i < ours.data.length; i++) {
            if (ours.data[i] !== expect[i]) { firstDiff = i; break; }
        }
    }

    if (firstDiff !== -1) {
        failed = true;
        console.error(`x ${enc}：不一致（首处差异 ${firstDiff}，本方 ${ours.data.length} B / exe ${expect.length} B，嗅探 ext=${ours.ext || '空'}）`);
    } else {
        console.log(`o ${enc} -> ${expect.length} B 逐字节一致（嗅探 ext=${ours.ext}）`);
    }
}

process.exit(failed ? 1 : 0);
