/* =========================================
   unlock.js — 音乐解锁工作台：队列与交互
   —— 职责：文件入队与校验（等待 / 超限 / 格式）/ 队列渲染与状态更新
            / 开始解码 / 批量下载 / ZIP 打包下载 / 页内试听（单一播放源）
            / 行退场桥接动画 / 移除与清空 / 读取首页暂存的文件
   —— 解码走 DecodioCore.decrypt(file)（js/decoder.js），约定返回
      { blob, ext, name }；完成态文件可试听 / 下载 / 打包（blob 引用全程复用）
   —— 加载顺序：unlock.html 中先加载 key-tables.js / decoder.js / handoff.js，
      最后加载本文件
   —— 全局状态收拢在 Decodio.state，不新增裸全局变量
   ========================================= */

window.Decodio = window.Decodio || { state: {} };

(function () {
    'use strict';

    const MARKER_EXTS = ['kgm', 'kgma', 'vpr'];
    // 酷狗新版导出是双后缀（如 xxx.kgm.flac）：先剥真实格式后缀，再看加密标记
    const INNER_FORMAT_EXTS = ['flac', 'mp3', 'ogg', 'm4a', 'wav', 'ape', 'aac', 'wma'];
    const MAX_FILE_SIZE = 64 * 1024 * 1024; // 64 MiB，与解码核心约定的一致上限
    const SVG_NS = 'http://www.w3.org/2000/svg';

    const STATUS_TEXT = {
        waiting: '等待中',
        working: '解码中',
        done: '已完成',
        failed: '失败',
        toobig: '超过 64 MiB'
    };

    Decodio.state.unlock = {
        queue: [],
        seq: 0,
        working: false,
        zipping: false,
        playingId: null,
        player: new Audio()
    };
    Decodio.state.unlock.player.addEventListener('ended', () => stopPlayback());

    const queueEl = document.getElementById('file-queue');
    const actionsEl = document.getElementById('workbench-actions');
    const summaryEl = document.getElementById('queue-summary');
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const btnDecode = document.getElementById('btn-decode');
    const btnDownloadAll = document.getElementById('btn-download-all');
    const btnZip = document.getElementById('btn-zip');
    const btnClear = document.getElementById('btn-clear');

    let dragDepth = 0;

    /* ----------
       工具函数
       ---------- */

    function getExt(name) {
        const dot = name.lastIndexOf('.');
        return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
    }

    // 识别加密标记后缀：xxx.kgm.flac → kgm，xxx.vpr → vpr
    function markerExt(name) {
        let n = name.toLowerCase();
        const lastDot = n.lastIndexOf('.');
        if (lastDot !== -1 && INNER_FORMAT_EXTS.includes(n.slice(lastDot + 1))) {
            n = n.slice(0, lastDot);
        }
        const dot = n.lastIndexOf('.');
        return dot === -1 ? '' : n.slice(dot + 1);
    }

    function baseName(name) {
        const dot = name.lastIndexOf('.');
        return dot === -1 ? name : name.slice(0, dot);
    }

    function formatSize(bytes) {
        if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(2) + ' MB';
        if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return bytes + ' B';
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function svgEl(tag, attrs) {
        const node = document.createElementNS(SVG_NS, tag);
        for (const key in attrs) node.setAttribute(key, attrs[key]);
        return node;
    }

    function musicIcon() {
        // Lucide "music"（lucide-static，ISC）
        const svg = svgEl('svg', { 'class': 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
        svg.append(
            svgEl('path', { d: 'M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19' }),
            svgEl('circle', { cx: '18', cy: '16', r: '3' }),
            svgEl('circle', { cx: '6', cy: '19', r: '3' })
        );
        return svg;
    }

    /* ----------
       队列行
       ---------- */

    function buildRow(item) {
        const row = el('div', 'file-item');
        row.dataset.id = item.id;
        row.appendChild(musicIcon());

        const info = el('div', 'file-info');
        const name = el('span', 'file-name', item.name);
        name.title = item.name;
        const meta = el('span', 'file-meta');
        meta.appendChild(el('span', 'file-size', formatSize(item.size)));
        meta.appendChild(el('span', 'file-reason'));
        info.append(name, meta);
        row.appendChild(info);

        const badge = el('span', 'file-badge');

        const download = document.createElement('a');
        download.className = 'file-btn file-download';
        download.title = '下载';
        download.setAttribute('aria-label', '下载 ' + item.name);
        download.hidden = true;
        const dlIcon = svgEl('svg', { 'class': 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
        // Lucide "download"
        dlIcon.append(
            svgEl('path', { d: 'M12 15V3' }),
            svgEl('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
            svgEl('path', { d: 'm7 10 5 5 5-5' })
        );
        download.appendChild(dlIcon);

        const play = el('button', 'file-btn file-play');
        play.type = 'button';
        play.title = '试听';
        play.hidden = true;
        // Lucide "play"
        const playIcon = svgEl('svg', { 'class': 'icon icon-play', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
        playIcon.append(svgEl('polygon', { points: '6 3 20 12 6 21 6 3' }));
        // Lucide "pause"
        const pauseIcon = svgEl('svg', { 'class': 'icon icon-pause', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
        pauseIcon.append(
            svgEl('rect', { x: '14', y: '4', width: '4', height: '16', rx: '1' }),
            svgEl('rect', { x: '6', y: '4', width: '4', height: '16', rx: '1' })
        );
        play.append(playIcon, pauseIcon);
        play.addEventListener('click', () => togglePlay(item));

        const remove = el('button', 'file-btn file-remove');
        remove.type = 'button';
        remove.title = '移除';
        remove.setAttribute('aria-label', '移除 ' + item.name);
        // Lucide "x"
        const xIcon = svgEl('svg', { 'class': 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
        xIcon.append(
            svgEl('path', { d: 'M18 6 6 18' }),
            svgEl('path', { d: 'm6 6 12 12' })
        );
        remove.appendChild(xIcon);
        remove.addEventListener('click', () => removeItem(item));

        row.append(badge, play, download, remove);
        item.el = row;
        updateRow(item);
        return row;
    }

    function updateRow(item) {
        const row = item.el;
        const badge = row.querySelector('.file-badge');
        badge.dataset.status = item.status;
        badge.textContent = STATUS_TEXT[item.status];
        row.dataset.status = item.status;

        const reason = row.querySelector('.file-reason');
        reason.textContent = item.reason ? '· ' + item.reason : '';

        const playing = Decodio.state.unlock.playingId === item.id;
        row.classList.toggle('is-playing', playing);
        const play = row.querySelector('.file-play');
        play.hidden = item.status !== 'done';
        play.setAttribute('aria-label', (playing ? '停止试听 ' : '试听 ') + item.name);

        const download = row.querySelector('.file-download');
        if (item.status === 'done') {
            download.href = item.url;
            download.download = item.outName;
            download.hidden = false;
        } else {
            download.hidden = true;
        }

        row.querySelector('.file-remove').hidden = item.status === 'working';
    }

    /* ----------
       行退场桥接
       离场行 absolute 脱流、悬浮原地淡出上滑，补位行用 FLIP 从旧位置平滑滑到新位置
       ---------- */

    function animateRowOut(row) {
        if (row.dataset.leaving) return;
        row.dataset.leaving = '1';
        const finish = () => {
            row.remove();
            refresh();
        };
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            finish();
            return;
        }

        // 先测量再脱流：flex 容器里 absolute 子项的静态位置是容器顶部而非原位，
        // 脱流后再读 offsetTop 会拿到错误坐标，行会瞬间跳到队列顶部
        const rowTop = row.offsetTop;
        const rowHeight = row.offsetHeight;
        const siblings = Array.from(row.parentElement.children).filter(
            (el) => el.classList.contains('file-item') && !el.classList.contains('is-leaving')
        );
        const index = siblings.indexOf(row);
        const after = siblings.slice(index + 1);
        const firstTop = new Map(after.map((el) => [el, el.offsetTop]));

        row.classList.add('is-leaving');
        row.style.top = rowTop + 'px';
        row.style.height = rowHeight + 'px';

        after.forEach((el) => {
            el.style.transition = 'none';
            const delta = firstTop.get(el) - el.offsetTop;
            if (delta) el.style.transform = 'translateY(' + delta + 'px)';
        });

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                after.forEach((el) => {
                    el.style.transition = '';
                    el.style.transform = '';
                });
                row.classList.add('is-fading');
            });
        });
        setTimeout(finish, 300);
    }

    /* ----------
       入队与移除
       ---------- */

    function addFiles(fileList) {
        let added = false;
        for (const file of fileList) {
            const dup = Decodio.state.unlock.queue.some(
                (item) => item.name === file.name && item.size === file.size
            );
            if (dup) continue;

            const ext = getExt(file.name);
            const item = {
                id: ++Decodio.state.unlock.seq,
                file: file,
                name: file.name,
                size: file.size,
                ext: ext,
                status: 'waiting',
                reason: '',
                blob: null,
                url: '',
                outName: '',
                el: null
            };
            if (file.size > MAX_FILE_SIZE) {
                item.status = 'toobig';
            } else if (!MARKER_EXTS.includes(markerExt(file.name))) {
                item.status = 'failed';
                item.reason = '仅支持 kgm / kgma / vpr';
            }
            Decodio.state.unlock.queue.push(item);
            queueEl.appendChild(buildRow(item));
            added = true;
        }
        if (added) refresh();
    }

    function removeItem(item) {
        if (Decodio.state.unlock.playingId === item.id) stopPlayback();
        if (item.url) URL.revokeObjectURL(item.url);
        const queue = Decodio.state.unlock.queue;
        const index = queue.indexOf(item);
        if (index !== -1) queue.splice(index, 1);
        if (item.el) animateRowOut(item.el);
        refresh();
    }

    function clearAll() {
        stopPlayback();
        const queue = Decodio.state.unlock.queue;
        const rows = queue.map((item) => item.el).filter(Boolean);
        queue.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); });
        queue.length = 0;
        // 清空不逐行波次：整列一起淡出后统一移除（reduced-motion 直接清）
        if (!rows.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            rows.forEach((row) => row.remove());
            refresh();
            return;
        }
        const doomed = new Set(rows);
        queueEl.classList.add('is-clearing');
        setTimeout(() => {
            doomed.forEach((row) => row.remove());
            queueEl.classList.remove('is-clearing');
            refresh();
        }, 220);
        refresh();
    }

    /* ----------
       页内试听：单一播放源，切歌即切换，停止即复位
       ---------- */

    function togglePlay(item) {
        const state = Decodio.state.unlock;
        if (state.playingId === item.id) {
            stopPlayback();
            return;
        }
        stopPlayback();
        state.player.src = item.url;
        state.player.play().catch(() => stopPlayback());
        state.playingId = item.id;
        updateRow(item);
    }

    function stopPlayback() {
        const state = Decodio.state.unlock;
        if (state.playingId === null) return;
        const prev = state.queue.find((candidate) => candidate.id === state.playingId);
        state.player.pause();
        state.playingId = null;
        if (prev) updateRow(prev);
    }

    /* ----------
       汇总与按钮状态
       ---------- */

    function buildSummary(queue) {
        const counts = { waiting: 0, working: 0, done: 0, failed: 0, toobig: 0 };
        queue.forEach((item) => { counts[item.status] += 1; });
        const parts = ['共 ' + queue.length + ' 个'];
        if (counts.waiting) parts.push('等待 ' + counts.waiting);
        if (counts.working) parts.push('解码中 ' + counts.working);
        if (counts.done) parts.push('完成 ' + counts.done);
        if (counts.failed) parts.push('失败 ' + counts.failed);
        if (counts.toobig) parts.push('超限 ' + counts.toobig);
        return parts.join(' · ');
    }

    function refresh() {
        const state = Decodio.state.unlock;
        const leaving = queueEl.querySelector('.file-item.is-leaving');
        const clearing = queueEl.classList.contains('is-clearing');
        queueEl.hidden = state.queue.length === 0 && !leaving && !clearing;
        actionsEl.hidden = state.queue.length === 0;
        const waiting = state.queue.filter((item) => item.status === 'waiting').length;
        const done = state.queue.filter((item) => item.status === 'done').length;
        const busy = state.working || state.zipping;
        btnDecode.disabled = busy || waiting === 0;
        btnClear.disabled = busy || state.queue.length === 0;
        btnDownloadAll.disabled = state.zipping || done === 0;
        btnZip.disabled = busy || done === 0;
        summaryEl.textContent = buildSummary(state.queue);
    }

    /* ----------
       批量下载
       ---------- */

    // 逐个触发保存，间隔触发避免浏览器拦下连续下载
    function downloadAll() {
        const done = Decodio.state.unlock.queue.filter(
            (item) => item.status === 'done' && item.url
        );
        done.forEach((item, index) => {
            setTimeout(() => {
                const a = document.createElement('a');
                a.href = item.url;
                a.download = item.outName;
                a.click();
            }, index * 300);
        });
    }

    /* ----------
       打包下载
       ---------- */

    // ZIP 内同名文件加序号，避免后写覆盖先写
    function uniqueName(name, used) {
        if (!used.has(name)) {
            used.add(name);
            return name;
        }
        const dot = name.lastIndexOf('.');
        const base = dot === -1 ? name : name.slice(0, dot);
        const ext = dot === -1 ? '' : name.slice(dot);
        let n = 2;
        while (used.has(base + '-' + n + ext)) n += 1;
        const finalName = base + '-' + n + ext;
        used.add(finalName);
        return finalName;
    }

    async function zipDownload() {
        const state = Decodio.state.unlock;
        if (state.zipping) return;
        const done = state.queue.filter((item) => item.status === 'done');
        if (done.length === 0) return;

        state.zipping = true;
        let zipError = '';
        const label = btnZip.querySelector('span');
        label.textContent = '打包中';
        refresh();
        try {
            const used = new Set();
            const entries = done.map((item) => ({ name: uniqueName(item.outName, used), blob: item.blob }));
            const zipBlob = await window.DecodioZip.build(entries, (cur, total) => {
                label.textContent = '打包中 ' + cur + '/' + total;
            });
            const url = URL.createObjectURL(zipBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'Decodio-unlocked.zip';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            label.textContent = '打包下载';
        } catch (err) {
            zipError = (err && err.message) ? err.message : '未知原因';
            console.warn('打包下载失败：', err);
            label.textContent = '打包失败';
            setTimeout(() => { label.textContent = '打包下载'; }, 1500);
        } finally {
            state.zipping = false;
            refresh();
            if (zipError) summaryEl.textContent = '打包失败：' + zipError;
        }
    }

    /* ----------
       解码
       ---------- */

    function decryptItem(file) {
        if (window.DecodioCore && typeof window.DecodioCore.decrypt === 'function') {
            return window.DecodioCore.decrypt(file);
        }
        return Promise.reject(new Error('解码核心未加载'));
    }

    async function startDecode() {
        const state = Decodio.state.unlock;
        if (state.working) return;
        const targets = state.queue.filter((item) => item.status === 'waiting');
        if (targets.length === 0) return;

        state.working = true;
        refresh();
        for (const item of targets) {
            item.status = 'working';
            item.reason = '';
            updateRow(item);
            refresh();
            try {
                const result = await decryptItem(item.file);
                item.blob = result.blob;
                item.url = URL.createObjectURL(result.blob);
                item.outName = result.name || (baseName(item.name) + (result.ext ? '.' + result.ext : ''));
                item.status = 'done';
            } catch (err) {
                item.status = 'failed';
                item.reason = (err && err.message) ? err.message : '解码失败';
            }
            updateRow(item);
            refresh();
        }
        state.working = false;
        refresh();
    }

    /* ----------
       拖拽与选择（整页都接收拖入，实际入队统一走 window 级 drop）
       ---------- */

    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInput.click();
        }
    });
    dropZone.addEventListener('dragenter', (e) => {
        e.preventDefault();
        dragDepth += 1;
        dropZone.classList.add('dragover');
    });
    dropZone.addEventListener('dragover', (e) => e.preventDefault());
    dropZone.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) dropZone.classList.remove('dragover');
    });
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDepth = 0;
        dropZone.classList.remove('dragover');
    });

    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDepth = 0;
        dropZone.classList.remove('dragover');
        addFiles(e.dataTransfer ? e.dataTransfer.files : []);
    });

    fileInput.addEventListener('change', () => {
        addFiles(fileInput.files);
        fileInput.value = '';
    });

    btnDecode.addEventListener('click', startDecode);
    btnDownloadAll.addEventListener('click', downloadAll);
    btnZip.addEventListener('click', zipDownload);
    btnClear.addEventListener('click', clearAll);

    /* ----------
       读取首页暂存的文件（handoff.js 已就绪时）
       ---------- */

    if (window.Decodio.handoff) {
        Decodio.handoff.consume()
            .then((files) => {
                if (files && files.length) addFiles(files);
            })
            .catch((err) => console.warn('暂存读取失败：', err));
    }
})();
