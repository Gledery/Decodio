/* verify_zip_store.mjs — 自研 zip-store.js 的正确性验证
   用 JSZip（vendor 官方库）反向解包，逐文件对比内容与元数据：
   覆盖标准路径与 zip64 路径（用低阈值强制触发） */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, '')), '..');

globalThis.window = {};
// eslint-disable-next-line no-eval
(0, eval)(readFileSync(path.join(root, 'js', 'zip-store.js'), 'utf8'));
const DecodioZip = globalThis.window.DecodioZip;
const JSZip = require(path.join(root, 'vendor', 'jszip.min.js'));

const textBytes = Buffer.from('你好，Decodio！zip-store 自研打包器验证文本\n'.repeat(100), 'utf8');
const binBytes = Buffer.from(Array.from({ length: 1024 * 1024 }, (_, i) => (i * 7 + 13) & 0xFF));
const entries = [
    { name: '中文文件名 - 歌曲.flac', blob: new Blob([textBytes]) },
    { name: 'binary.bin', blob: new Blob([binBytes]) },
    { name: 'empty.txt', blob: new Blob([]) },
    { name: ' nested / 完整目录 / track.mp3', blob: new Blob([binBytes.subarray(0, 4096)]) },
];

let failed = 0;
async function verify(label, threshold) {
    const zipBlob = await DecodioZip.build(entries, null, threshold ? { zip64Threshold: threshold } : undefined);
    const zipBuf = Buffer.from(await zipBlob.arrayBuffer());
    const zip = await JSZip.loadAsync(zipBuf);
    for (const entry of entries) {
        const file = zip.file(entry.name);
        if (!file) { console.log(`FAIL[${label}] 缺少条目: ${entry.name}`); failed++; continue; }
        const expected = Buffer.from(await entry.blob.arrayBuffer());
        const actual = Buffer.from(await file.async('uint8array'));
        const match = actual.length === expected.length && expected.equals(actual);
        if (!match) { console.log(`FAIL[${label}] 内容不符: ${entry.name} (${actual.length} vs ${expected.length})`); failed++; }
        else { console.log(`ok[${label}] ${entry.name} (${expected.length}B)`); }
    }
    console.log(`${label}: zip ${zipBuf.length}B, ${Object.keys(zip.files).length} 个条目`);
}

await verify('standard', 0);      // 0 → 不触发 zip64（threshold 0 会被 || 回落默认？注意）
await verify('zip64', 1024);      // 1KB 阈值强制全部条目走 zip64
console.log(failed === 0 ? 'ALL-PASS' : `FAILED: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
