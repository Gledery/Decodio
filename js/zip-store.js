/* =========================================
   zip-store.js — 极简 ZIP 打包器：STORE 模式 + Blob 分段引用
   —— 职责：把 [{ name, blob }] 打成单个 zip Blob，只打包不压缩
      （音频已是压缩格式，deflate 纯烧 CPU 且几乎不减体积）
   —— 设计动机：JSZip 的 generateAsync 会把全部数据拼成一个巨型
      Uint8Array 再转 Blob，几百首 GB 级队列会撞浏览器内存上限
      （实测报「can't construct the Blob」）；这里按文件分块引用，
      CRC 分块计算，内存峰值恒定在十几 MB
   —— 支持 zip64（单文件或定位超 4 GiB 时自动启用）
   —— 加载顺序：unlock.html 中 decoder.js 之后、unlock.js 之前
   ========================================= */

window.DecodioZip = (function () {
    'use strict';

    const CHUNK_SIZE = 8 * 1024 * 1024; // CRC 分块读取的块大小
    const U32_MAX = 0xFFFFFFFF;

    const CRC_TABLE = (function () {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            table[n] = c >>> 0;
        }
        return table;
    })();

    async function crc32(blob) {
        let crc = 0xFFFFFFFF;
        for (let off = 0; off < blob.size; off += CHUNK_SIZE) {
            const chunk = new Uint8Array(
                await blob.slice(off, Math.min(off + CHUNK_SIZE, blob.size)).arrayBuffer()
            );
            for (let i = 0; i < chunk.length; i++) crc = CRC_TABLE[(crc ^ chunk[i]) & 0xFF] ^ (crc >>> 8);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    function u16(view, off, value) { view.setUint16(off, value, true); }
    function u32(view, off, value) { view.setUint32(off, value >>> 0, true); }
    function u64(view, off, value) {
        u32(view, off, value % 0x100000000);
        u32(view, off + 4, Math.floor(value / 0x100000000));
    }

    function dosDateTime(date) {
        const time = ((date.getHours() & 0x1F) << 11) | ((date.getMinutes() & 0x3F) << 5) | (Math.floor(date.getSeconds() / 2) & 0x1F);
        const day = (((date.getFullYear() - 1980) & 0x7F) << 9) | (((date.getMonth() + 1) & 0xF) << 5) | (date.getDate() & 0x1F);
        return { time: time, day: day };
    }

    function alloc(bytes) { return new DataView(new ArrayBuffer(bytes)); }

    // Local file header（30B 固定段）：method 固定 STORE，flags 固定 UTF-8 文件名
    function localHeader(nameLen, extraLen, crc, size, time, day) {
        const view = alloc(30);
        u32(view, 0, 0x04034b50);
        u16(view, 4, 20);
        u16(view, 6, 0x0800);
        u16(view, 8, 0);
        u16(view, 10, time);
        u16(view, 12, day);
        u32(view, 14, crc);
        u32(view, 18, size);
        u32(view, 22, size);
        u16(view, 26, nameLen);
        u16(view, 28, extraLen);
        return new Uint8Array(view.buffer);
    }

    // zip64 的 local extra（0x0001）：uncomp + comp 各 8 字节
    function localZip64Extra(size) {
        const view = alloc(20);
        u16(view, 0, 0x0001);
        u16(view, 2, 16);
        u64(view, 4, size);
        u64(view, 12, size);
        return new Uint8Array(view.buffer);
    }

    // Central directory header（46B 固定段）：zip64 时 size/offset 用 0xFFFFFFFF 占位、真实值进 extra
    function centralHeader(nameLen, extraLen, crc, size, offset, time, day, zip64) {
        const view = alloc(46);
        u32(view, 0, 0x02014b50);
        u16(view, 4, 20);
        u16(view, 6, 20);
        u16(view, 8, 0x0800);
        u16(view, 10, 0);
        u16(view, 12, time);
        u16(view, 14, day);
        u32(view, 16, crc);
        u32(view, 20, zip64 ? U32_MAX : size);
        u32(view, 24, zip64 ? U32_MAX : size);
        u16(view, 28, nameLen);
        u16(view, 30, extraLen);
        u16(view, 32, 0);
        u16(view, 34, 0);
        u16(view, 36, 0);
        u32(view, 38, 0);
        u32(view, 42, zip64 ? U32_MAX : offset);
        return new Uint8Array(view.buffer);
    }

    // zip64 的 central extra（0x0001）：uncomp + comp + local header offset 各 8 字节
    function centralZip64Extra(size, offset) {
        const view = alloc(28);
        u16(view, 0, 0x0001);
        u16(view, 2, 24);
        u64(view, 4, size);
        u64(view, 12, size);
        u64(view, 20, offset);
        return new Uint8Array(view.buffer);
    }

    function eocd64(total, cdSize, cdOffset) {
        const view = alloc(56);
        u32(view, 0, 0x06064b50);
        u64(view, 4, 44);
        u16(view, 12, 20);
        u16(view, 14, 20);
        u32(view, 16, 0);
        u32(view, 20, 0);
        u64(view, 24, total);
        u64(view, 32, total);
        u64(view, 40, cdSize);
        u64(view, 48, cdOffset);
        return new Uint8Array(view.buffer);
    }

    function eocd64Locator(eocd64Offset) {
        const view = alloc(20);
        u32(view, 0, 0x07064b50);
        u32(view, 4, 0);
        u64(view, 8, eocd64Offset);
        u32(view, 16, 1);
        return new Uint8Array(view.buffer);
    }

    function eocd(total, cdSize, cdOffset, zip64) {
        const view = alloc(22);
        u32(view, 0, 0x06054b50);
        u16(view, 4, 0);
        u16(view, 6, 0);
        u16(view, 8, zip64 ? 0xFFFF : total);
        u16(view, 10, zip64 ? 0xFFFF : total);
        u32(view, 12, zip64 ? U32_MAX : cdSize);
        u32(view, 16, zip64 ? U32_MAX : cdOffset);
        u16(view, 20, 0);
        return new Uint8Array(view.buffer);
    }

    // build(entries, onProgress, opts)：entries = [{ name, blob }]
    // onProgress(cur, total) 在每个文件处理完（CRC + 入链）后回调
    // opts.zip64Threshold 可调低以测试 zip64 路径，默认 0xFFFFFFFF
    async function build(entries, onProgress, opts) {
        const threshold = (opts && opts.zip64Threshold) || U32_MAX;
        const now = dosDateTime(new Date());
        const parts = [];
        const centrals = [];
        let offset = 0;

        for (let i = 0; i < entries.length; i++) {
            const nameBytes = new TextEncoder().encode(entries[i].name);
            const blob = entries[i].blob;
            const entryOffset = offset;
            const crc = await crc32(blob);
            const size = blob.size;
            const zip64 = size >= threshold || entryOffset >= threshold;

            let localPart;
            if (zip64) {
                const extra = localZip64Extra(size);
                localPart = new Blob([localHeader(nameBytes.length, extra.length, crc, U32_MAX, now.time, now.day), nameBytes, extra, blob]);
            } else {
                localPart = new Blob([localHeader(nameBytes.length, 0, crc, size, now.time, now.day), nameBytes, blob]);
            }
            parts.push(localPart);
            offset += localPart.size;

            let centralPart;
            if (zip64) {
                const cExtra = centralZip64Extra(size, entryOffset);
                centralPart = new Blob([centralHeader(nameBytes.length, cExtra.length, crc, size, entryOffset, now.time, now.day, true), nameBytes, cExtra]);
            } else {
                centralPart = new Blob([centralHeader(nameBytes.length, 0, crc, size, entryOffset, now.time, now.day, false), nameBytes]);
            }
            centrals.push(centralPart);
            if (onProgress) onProgress(i + 1, entries.length);
        }

        const cdBlob = new Blob(centrals);
        const cdSize = cdBlob.size;
        const cdOffset = offset;
        // EOCD 任一字段超限（数量 / 大小 / 定位）即启用 EOCD64
        const eocdZip64 = entries.length > 0xFFFF || cdSize >= threshold || cdOffset >= threshold;

        if (eocdZip64) {
            parts.push(cdBlob);
            parts.push(new Blob([eocd64(entries.length, cdSize, cdOffset)]));
            const eocd64Offset = cdOffset + cdSize;
            parts.push(new Blob([eocd64Locator(eocd64Offset)]));
            parts.push(new Blob([eocd(entries.length, cdSize, cdOffset, true)]));
        } else {
            parts.push(cdBlob);
            parts.push(new Blob([eocd(entries.length, cdSize, cdOffset, false)]));
        }

        return new Blob(parts, { type: 'application/zip' });
    }

    return { build: build };
})();
