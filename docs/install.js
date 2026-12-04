(() => {
    const panel = document.querySelector('.settings-content');
    if (!panel) return;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    const section = document.createElement('section');
    section.className = 'iphone-install';
    section.setAttribute('aria-label', '主屏幕与离线游玩');
    section.innerHTML = '<h3>主屏幕与离线游玩</h3><p class="iphone-status" role="status"></p>' +
        '<p class="iphone-help" hidden>在 Safari 中打开网址，点分享按钮，选择「添加到主屏幕」。' +
        '若显示「作为网页 App 打开」，请开启它。进入游戏后请横放手机。</p>' +
        '<button class="iphone-retry" type="button" hidden>重试保存离线资源</button>';
    section.querySelector('.iphone-help').hidden = !ios || Boolean(standalone);
    panel.insertBefore(section, document.getElementById('settings-resume'));
    const status = section.querySelector('.iphone-status');
    const retry = section.querySelector('.iphone-retry');
    let pending = false;
    async function prepare() {
        if (pending) return;
        if (!isSecureContext || !('serviceWorker' in navigator)) {
            status.textContent = '离线安装需要通过 HTTPS 网址打开。';
            return;
        }
        pending = true; retry.hidden = true;
        status.textContent = '正在保存离线资源，首次请保持联网。';
        try {
            const registration = await navigator.serviceWorker.register('./sw.js', {scope:'./'});
            if (!registration.active) await new Promise((resolve, reject) => {
                const worker = registration.installing || registration.waiting;
                if (!worker) { reject(new Error('No offline worker')); return; }
                const timeout = setTimeout(() => done(false), 90000);
                function done(success) {
                    clearTimeout(timeout);
                    worker.removeEventListener('statechange', changed);
                    success ? resolve() : reject(new Error('Offline install incomplete'));
                }
                function changed() {
                    if (worker.state === 'activated') done(true);
                    if (worker.state === 'redundant') done(false);
                }
                worker.addEventListener('statechange', changed);
                changed();
            });
            await navigator.serviceWorker.ready;
            status.textContent = '离线资源已准备好。系统清理缓存后，需要联网重新保存。';
            if (registration.waiting) status.textContent = '新版本已备好，关闭所有元海高窗口后重新进入即可更新。';
            registration.addEventListener('updatefound', () => {
                const worker = registration.installing;
                worker?.addEventListener('statechange', () => {
                    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                        status.textContent = '新版本已备好，关闭所有元海高窗口后重新进入即可更新。';
                    }
                });
            });
        } catch {
            status.textContent = '离线资源保存失败。检查网络与剩余存储后重试，联网仍可继续游玩。';
            retry.hidden = false;
        } finally { pending = false; }
    }
    retry.addEventListener('click', prepare);
    window.addEventListener('load', () => setTimeout(prepare, 3000), {once:true});
})();
