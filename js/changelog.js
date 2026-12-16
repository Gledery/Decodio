/* =========================================
   changelog.js — 更新日志页数据与渲染
   —— 职责：版本数据源、侧栏导航、版本卡渲染、滚动联动
   —— 加载顺序：changelog.html 底部唯一脚本
   —— 新版本往前插（versions[0] 为最新）
   ========================================= */

window.Decodio = window.Decodio || { state: {} };

(function () {
    // 版本级别：major / minor / patch，对应侧栏圆点与卡片左边框颜色
    const versions = [
        {
            version: '0.1.0',
            date: '2026-12-16',
            level: 'minor',
            changes: [
                '泥嚎，这里是Decodio！',
                '新增：音乐解锁功能',
                '新增：拖拽或点击入队功能',
                '新增：解码结果页内试听功能',
                '新增：单个 / 批量 / ZIP 打包下载功能',
                '新增：设计令牌与基础样式层',
                '新增：更新日志页',
                '文档：AGENTS.md 项目规则' 
            ]
        }
    ];

    Decodio.state.changelog = { versions: versions };

    const sidebarEl = document.getElementById('sidebar');
    const listEl = document.getElementById('version-list');
    const heroEl = document.getElementById('changelog-hero');

    function render() {
        versions.forEach((v) => {
            // 侧栏项
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'sidebar-item';
            item.dataset.version = v.version;
            const dot = document.createElement('span');
            dot.className = 'sidebar-dot';
            dot.dataset.level = v.level;
            const label = document.createElement('span');
            label.textContent = 'v' + v.version;
            item.append(dot, label);
            item.addEventListener('click', () => {
                const card = listEl.querySelector('[data-version="' + v.version + '"]');
                if (card) {
                    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    card.classList.add('highlight');
                    setTimeout(() => card.classList.remove('highlight'), 1600);
                }
            });
            sidebarEl.appendChild(item);

            // 版本卡
            const card = document.createElement('article');
            card.className = 'version-card';
            card.dataset.version = v.version;
            card.dataset.level = v.level;

            const header = document.createElement('div');
            header.className = 'version-header';
            const badge = document.createElement('span');
            badge.className = 'version-badge';
            badge.textContent = 'v' + v.version;
            const date = document.createElement('span');
            date.className = 'version-date';
            date.textContent = v.date;
            header.append(badge, date);

            const body = document.createElement('div');
            body.className = 'version-body-inner';
            v.changes.forEach((text) => {
                const line = document.createElement('p');
                line.className = 'change-item';
                line.textContent = text;
                body.appendChild(line);
            });

            card.append(header, body);
            listEl.appendChild(card);
        });
    }

    // 滚动联动：视口内最上方的版本卡高亮侧栏对应项
    function setupScrollSpy() {
        const cards = Array.from(listEl.querySelectorAll('.version-card'));
        const items = Array.from(sidebarEl.querySelectorAll('.sidebar-item'));
        if (cards.length === 0) return;

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const version = entry.target.dataset.version;
                items.forEach((it) => {
                    it.classList.toggle('active', it.dataset.version === version);
                });
            });
        }, { rootMargin: '-20% 0px -70% 0px' });

        cards.forEach((card) => observer.observe(card));
    }

    // 英雄区需要 JS 确认 DOM 后再触发（与 frostart changelog 同款处理）
    function setupHero() {
        if ('IntersectionObserver' in window) {
            const observer = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        heroEl.classList.add('animate-in');
                        observer.disconnect();
                    }
                });
            });
            observer.observe(heroEl);
        } else {
            heroEl.classList.add('animate-in');
        }
    }

    render();
    setupScrollSpy();
    setupHero();
})();
