/* =========================================
   handoff.js — 首页 → 工具页的文件暂存交接
   —— 职责：把拖入首页的 File 对象写入本地 IndexedDB（库 decodio / store files），
            工具页加载后读回并清除暂存
   —— Firefox 等在 file:// 下禁用 IndexedDB：available() 返回 false，
      页面据此降级为普通跳转，不做暂存
   —— 加载顺序：index.html 与 unlock.html 中，均在页面私有脚本之前
   —— 全局挂载在 Decodio.handoff，不新增裸全局变量
   ========================================= */

window.Decodio = window.Decodio || { state: {} };

(function () {
    'use strict';

    const DB_NAME = 'decodio';
    // v2：v1 时期残留过结构不兼容的 files store（autoIncrement bug），
    // 升级时删除重建；只升版本号才能让 onupgradeneeded 重新跑起来
    const DB_VERSION = 2;
    const STORE_FILES = 'files';

    let dbPromise = null;

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            if (!('indexedDB' in window)) {
                reject(new Error('IndexedDB 不可用'));
                return;
            }
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (db.objectStoreNames.contains(STORE_FILES)) {
                    db.deleteObjectStore(STORE_FILES);
                }
                // 自动递增主键：put(file) 不带 key 才合法（File 本身作为值存取）
                db.createObjectStore(STORE_FILES, { autoIncrement: true });
            };
            request.onsuccess = () => {
                const db = request.result;
                // 旧标签页在新版本请求升级时主动让路，避免 onblocked 卡死
                db.onversionchange = () => db.close();
                resolve(db);
            };
            request.onerror = () => reject(request.error || new Error('IndexedDB 打开失败'));
            request.onblocked = () => reject(new Error('IndexedDB 被占用'));
        }).catch((err) => {
            // 打开失败不缓存结果，下次调用重试
            dbPromise = null;
            throw err;
        });
        return dbPromise;
    }

    async function available() {
        try {
            await openDb();
            return true;
        } catch (err) {
            return false;
        }
    }

    // 写入前先清空旧暂存，保证 consume 读到的一定是最近一批
    async function stage(fileList) {
        const db = await openDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_FILES, 'readwrite');
            const store = tx.objectStore(STORE_FILES);
            store.clear();
            for (const file of fileList) {
                store.put(file);
            }
            tx.oncomplete = () => resolve(fileList.length);
            tx.onerror = () => reject(tx.error || new Error('暂存写入失败'));
            tx.onabort = () => reject(tx.error || new Error('暂存写入中止'));
        });
    }

    async function consume() {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_FILES, 'readwrite');
            const store = tx.objectStore(STORE_FILES);
            const getAll = store.getAll();
            store.clear();
            tx.oncomplete = () => resolve(getAll.result || []);
            tx.onerror = () => reject(tx.error || new Error('暂存读取失败'));
        });
    }

    window.Decodio.handoff = {
        available: available,
        stage: stage,
        consume: consume
    };
})();
