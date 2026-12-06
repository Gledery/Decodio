/* =========================================
   decoder.js — KGM / VPR 解码核心
   —— 职责：校验 kgm / kgma / vpr 容器头 → 按音频规模选档解压公共掩码表
            → 逐字节还原音频 → 嗅探真实格式 → 产出 { blob, ext, name }
   —— 算法与常量语义来自 unlock-music（MIT），已与上游测试向量逐字节校验：
      生成侧自检见 tools/gen_key_tables.py，运行期校验见 tools/verify_decoder.mjs
   —— decryptBytes(bytes) 是核心入口（原地解密，返回 { data, ext }），
      decrypt(file) 包装 File 对象补齐 blob 与输出文件名，供 unlock.js 调用
   —— 依赖：key-tables.js 先行加载（提供 DecodioCore.KEY_TABLE_TIERS）
   —— 加载顺序：unlock.html 中 key-tables.js → 本文件 → handoff.js → unlock.js
   ========================================= */

window.DecodioCore = window.DecodioCore || {};

(function () {
    'use strict';

    const KGM_MAGIC = Uint8Array.of(
        0x7c, 0xd5, 0x32, 0xeb, 0x86, 0x02, 0x7f, 0x4b,
        0xa8, 0xaf, 0xa6, 0x8e, 0x0f, 0xff, 0x99, 0x14
    );
    const VPR_MAGIC = Uint8Array.of(
        0x05, 0x28, 0xbc, 0x96, 0xe9, 0xe4, 0x5a, 0x43,
        0x91, 0xaa, 0xbd, 0xd0, 0x7a, 0xf5, 0x36, 0x31
    );
    // vpr 在通用流程之外整体再异或的 17 字节差值表（unlock-music，MIT）
    const VPR_MASK_DIFF = Uint8Array.of(
        0x25, 0xdf, 0xe8, 0xa6, 0x75, 0x1e, 0x75, 0x0e,
        0x2f, 0x80, 0xf3, 0x2d, 0xb8, 0xb6, 0xe3, 0x11, 0x00
    );
    // MaskV2PreDef，272 字节（unlock-music，MIT）
    const MASK_V2_PRE_DEF = Uint8Array.of(
        0xb8, 0xd5, 0x3d, 0xb2, 0xe9, 0xaf, 0x78, 0x8c,
        0x83, 0x33, 0x71, 0x51, 0x76, 0xa0, 0xcd, 0x37,
        0x2f, 0x3e, 0x35, 0x8d, 0xa9, 0xbe, 0x98, 0xb7,
        0xe7, 0x8c, 0x22, 0xce, 0x5a, 0x61, 0xdf, 0x68,
        0x69, 0x89, 0xfe, 0xa5, 0xb6, 0xde, 0xa9, 0x77,
        0xfc, 0xc8, 0xbd, 0xbd, 0xe5, 0x6d, 0x3e, 0x5a,
        0x36, 0xef, 0x69, 0x4e, 0xbe, 0xe1, 0xe9, 0x66,
        0x1c, 0xf3, 0xd9, 0x02, 0xb6, 0xf2, 0x12, 0x9b,
        0x44, 0xd0, 0x6f, 0xb9, 0x35, 0x89, 0xb6, 0x46,
        0x6d, 0x73, 0x82, 0x06, 0x69, 0xc1, 0xed, 0xd7,
        0x85, 0xc2, 0x30, 0xdf, 0xa2, 0x62, 0xbe, 0x79,
        0x2d, 0x62, 0x62, 0x3d, 0x0d, 0x7e, 0xbe, 0x48,
        0x89, 0x23, 0x02, 0xa0, 0xe4, 0xd5, 0x75, 0x51,
        0x32, 0x02, 0x53, 0xfd, 0x16, 0x3a, 0x21, 0x3b,
        0x16, 0x0f, 0xc3, 0xb2, 0xbb, 0xb3, 0xe2, 0xba,
        0x3a, 0x3d, 0x13, 0xec, 0xf6, 0x01, 0x45, 0x84,
        0xa5, 0x70, 0x0f, 0x93, 0x49, 0x0c, 0x64, 0xcd,
        0x31, 0xd5, 0xcc, 0x4c, 0x07, 0x01, 0x9e, 0x00,
        0x1a, 0x23, 0x90, 0xbf, 0x88, 0x1e, 0x3b, 0xab,
        0xa6, 0x3e, 0xc4, 0x73, 0x47, 0x10, 0x7e, 0x3b,
        0x5e, 0xbc, 0xe3, 0x00, 0x84, 0xff, 0x09, 0xd4,
        0xe0, 0x89, 0x0f, 0x5b, 0x58, 0x70, 0x4f, 0xfb,
        0x65, 0xd8, 0x5c, 0x53, 0x1b, 0xd3, 0xc8, 0xc6,
        0xbf, 0xef, 0x98, 0xb0, 0x50, 0x4f, 0x0f, 0xea,
        0xe5, 0x83, 0x58, 0x8c, 0x28, 0x2c, 0x84, 0x67,
        0xcd, 0xd0, 0x9e, 0x47, 0xdb, 0x27, 0x50, 0xca,
        0xf4, 0x63, 0x63, 0xe8, 0x97, 0x7f, 0x1b, 0x4b,
        0x0c, 0xc2, 0xc1, 0x21, 0x4c, 0xcc, 0x58, 0xf5,
        0x94, 0x52, 0xa3, 0xf3, 0xd3, 0xe0, 0x68, 0xf4,
        0x00, 0x23, 0xf3, 0x5e, 0x0a, 0x7b, 0x93, 0xdd,
        0xab, 0x12, 0xb2, 0x13, 0xe8, 0x84, 0xd7, 0xa7,
        0x9f, 0x0f, 0x32, 0x4c, 0x55, 0x1d, 0x04, 0x36,
        0x52, 0xdc, 0x03, 0xf3, 0xf9, 0x4e, 0x42, 0xe9,
        0x3d, 0x61, 0xef, 0x7c, 0xb6, 0xb3, 0x93, 0x50
    );

    const MAX_AUDIO = 1 << 26; // 64 MiB，与 unlock.js 队列侧一致的上限
    // 酷狗新版导出是双后缀（如 xxx.kgm.flac），输出名要同时剥掉真实格式与加密标记
    const MARKER_EXTS = ['kgm', 'kgma', 'vpr'];
    const INNER_FORMAT_EXTS = ['flac', 'mp3', 'ogg', 'm4a', 'wav', 'ape', 'aac', 'wma'];
    const MIME_BY_EXT = {
        mp3: 'audio/mpeg',
        flac: 'audio/flac',
        ogg: 'audio/ogg',
        m4a: 'audio/mp4',
        wav: 'audio/wav',
        aac: 'audio/aac'
    };

    // 已解压掩码档缓存：档名 → Promise<Uint8Array>（缓存 Promise 本身，并发只解压一次）
    const maskCache = new Map();

    function fail(message) {
        throw new Error(message);
    }

    function magicMatches(bytes, magic) {
        for (let i = 0; i < magic.length; i++) {
            if (bytes[i] !== magic[i]) return false;
        }
        return true;
    }

    function readU32LE(bytes, offset) {
        return (bytes[offset] | (bytes[offset + 1] << 8) |
                (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
    }

    // 按解码结果嗅探真实音频格式，语义对齐 unlock-music 的 SniffAudioExt
    function sniffExt(d) {
        if (d[0] === 0x49 && d[1] === 0x44 && d[2] === 0x33) return 'mp3';                    // ID3
        if (d[0] === 0x66 && d[1] === 0x4c && d[2] === 0x61 && d[3] === 0x43) return 'flac';  // fLaC
        if (d[0] === 0x4f && d[1] === 0x67 && d[2] === 0x67 && d[3] === 0x53) return 'ogg';   // OggS
        if (d[4] === 0x66 && d[5] === 0x74 && d[6] === 0x79 && d[7] === 0x70) return 'm4a';   // ftyp
        if (d[0] === 0x52 && d[1] === 0x49 && d[2] === 0x46 && d[3] === 0x46 &&
            d[8] === 0x57 && d[9] === 0x41 && d[10] === 0x56 && d[11] === 0x45) return 'wav'; // RIFF…WAVE
        if (d[0] === 0xff && (d[1] & 0xf6) === 0xf0) return 'aac';                            // ADTS
        if (d[0] === 0xff && (d[1] & 0xe0) === 0xe0) return 'mp3';                            // MPEG 帧同步
        return '';
    }

    // 每字节掩码服务 16 字节音频（掩码下标 i>>4），据此选最小够用的档
    function pickTier(audioLen) {
        const tiers = window.DecodioCore.KEY_TABLE_TIERS;
        if (!Array.isArray(tiers) || tiers.length === 0) fail('掩码表未加载，请检查 key-tables.js 是否正常载入');
        const needed = (audioLen + 15) >> 4;
        for (let i = 0; i < tiers.length; i++) {
            if (tiers[i].bytes >= needed) return tiers[i];
        }
        fail('音频超出掩码表覆盖范围');
    }

    async function loadMask(tier) {
        if (maskCache.has(tier.name)) return maskCache.get(tier.name);
        const job = (async () => {
            const bin = atob(tier.gzipB64);
            const gz = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
            const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
            const mask = new Uint8Array(await new Response(stream).arrayBuffer());
            if (mask.length < tier.bytes) fail('掩码表解压结果不完整');
            return mask;
        })();
        maskCache.set(tier.name, job);
        try {
            return await job;
        } catch (err) {
            maskCache.delete(tier.name);
            throw err;
        }
    }

    // 解密主循环，原地写回 audio；与 tools/gen_key_tables.py 的参考实现逐行对应
    function decryptInPlace(audio, key1, mask, isVpr) {
        for (let i = 0; i < audio.length; i++) {
            let med8 = key1[i % 17] ^ audio[i];
            med8 ^= (med8 & 0xf) << 4;
            let msk8 = MASK_V2_PRE_DEF[i % 272] ^ mask[i >> 4];
            msk8 ^= (msk8 & 0xf) << 4;
            audio[i] = med8 ^ msk8;
            if (isVpr) audio[i] ^= VPR_MASK_DIFF[i % 17];
        }
        return audio;
    }

    // 核心入口：接受完整文件字节，原地解密，返回 { data, ext }
    async function decryptBytes(bytes) {
        if (bytes.length > MAX_AUDIO) fail('文件超过 64 MiB 上限');
        if (bytes.length < 0x30) fail('文件过小，不是有效的 kgm / kgma / vpr');

        let isVpr = false;
        if (magicMatches(bytes, VPR_MAGIC)) {
            isVpr = true;
        } else if (!magicMatches(bytes, KGM_MAGIC)) {
            fail('文件头不匹配，不是有效的 kgm / kgma / vpr');
        }

        const headerLen = readU32LE(bytes, 0x10);
        if (headerLen < 0x30 || headerLen > bytes.length) fail('容器头长度异常，文件可能已损坏');

        const audio = bytes.subarray(headerLen);
        if (audio.length === 0) fail('没有可解码的音频数据');

        const key1 = new Uint8Array(17); // 0x1c..0x2c 的 16 字节自有密钥，补 1 字节 0
        key1.set(bytes.subarray(0x1c, 0x2c));

        const mask = await loadMask(pickTier(audio.length));
        decryptInPlace(audio, key1, mask, isVpr);

        const ext = sniffExt(audio);
        if (!ext) fail('解码结果无法识别为已知音频格式，文件可能不是标准加密音频');
        return { data: audio, ext: ext };
    }

    // 输出命名：xxx.kgm.flac → xxx（真实格式由嗅探决定，两种后缀都剥）
    function stripKnownExt(name, exts) {
        const dot = name.lastIndexOf('.');
        if (dot === -1) return name;
        const ext = name.slice(dot + 1).toLowerCase();
        return exts.includes(ext) ? name.slice(0, dot) : name;
    }

    // 供 unlock.js 调用的完整入口：File 对象 → { blob, ext, name }
    async function decrypt(file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const result = await decryptBytes(bytes);

        const base = stripKnownExt(stripKnownExt(file.name, INNER_FORMAT_EXTS), MARKER_EXTS);
        return {
            blob: new Blob([result.data], { type: MIME_BY_EXT[result.ext] || 'application/octet-stream' }),
            ext: result.ext,
            name: base + '.' + result.ext
        };
    }

    window.DecodioCore.decrypt = decrypt;
    window.DecodioCore.decryptBytes = decryptBytes;
})();
