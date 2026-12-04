export function createSettings({engine, controller, onRequestOpen, onRequestClose, onReset, getFrameLimit, setFrameLimit, getMovementFps, onQualityChange, getTimeAccess, setTime}) {
    const toggle = document.getElementById('settings-toggle');
    const panel = document.getElementById('settings-panel');
    const quality = panel.querySelector('.settings-quality');
    const renderSize = panel.querySelector('#settings-render-size');
    const frameLimit = panel.querySelector('#settings-frame-limit');
    const time = panel.querySelector('#settings-time');
    const timeLabel = panel.querySelector('#settings-time-label');
    function refreshTime() {
        const {mode, guest} = getTimeAccess();
        time.value = mode;
        time.disabled = guest;
        timeLabel.textContent = guest ? '校园时间（房主设置）' : '校园时间';
    }
    time.addEventListener('change', async () => {
        const choice = time.value;
        try { await setTime(choice); } finally { refreshTime(); }
    });
    const movementFps = panel.querySelector('#settings-movement-fps');
    const sensitivity = panel.querySelector('#settings-look-sensitivity');
    const sensitivityValue = panel.querySelector('#settings-sensitivity-value');
    const choices = Array.from(quality.querySelectorAll('input[name="game-quality"]'));
    const sensitivityKey = 'yhg.lookSensitivity';
    if (/Android|YuanHaiGaoApp\//i.test(navigator.userAgent)) {
        panel.querySelector('#settings-desktop').hidden = true;
    }

    function refreshRenderInfo() {
        const actual = engine.stats.renderResolution;
        if (!actual?.width || !actual.height) return;
        const target = actual.targetWidth + ' × ' + actual.targetHeight;
        const rendered = actual.width + ' × ' + actual.height;
        const ratio = Math.min(actual.width / actual.targetWidth, actual.height / actual.targetHeight);
        const percent = Math.round(100 * ratio) + '%';
        renderSize.textContent = '窗口 ' + target + ' · 主画面 ' + rendered + '（' + percent + '）';
        const fps = getMovementFps();
        movementFps.hidden = fps === null;
        movementFps.textContent = fps === null ? '' : '最近操作 ' + fps + ' 帧/秒';
    }
    function syncQuality() {
        const current = engine.getQuality();
        for (const choice of choices) choice.checked = choice.value === current;
        refreshRenderInfo();
    }

    function applySensitivity() {
        controller.lookSensitivity = sensitivity.valueAsNumber / 100;
        const percentage = sensitivity.value + '%';
        sensitivityValue.textContent = percentage;
        sensitivity.setAttribute('aria-valuetext', percentage);
    }
    try {
        const saved = Number(localStorage.getItem(sensitivityKey));
        if (Number.isFinite(saved) && saved >= Number(sensitivity.min) && saved <= Number(sensitivity.max)) {
            sensitivity.value = String(saved);
        }
    } catch { /* The slider remains available with browser storage disabled. */ }
    applySensitivity();
    sensitivity.addEventListener('input', applySensitivity);
    sensitivity.addEventListener('change', () => {
        applySensitivity();
        try { localStorage.setItem(sensitivityKey, sensitivity.value); } catch { /* Keep this session's value. */ }
    });

    toggle.addEventListener('click', onRequestOpen);
    panel.querySelector('#settings-reset').addEventListener('click', onReset);
    panel.querySelector('#settings-resume').addEventListener('click', onRequestClose);
    quality.addEventListener('change', event => {
        if (choices.includes(event.target) && event.target.checked) {
            onQualityChange();
            engine.setQuality(event.target.value);
            syncQuality();
        }
    });
    frameLimit.addEventListener('change', () => {
        setFrameLimit(frameLimit.value === 'auto' ? 'auto' : Number(frameLimit.value));
        refreshRenderInfo();
        frameLimit.value = String(getFrameLimit());
    });
    panel.addEventListener('cancel', event => {
        event.preventDefault();
        onRequestClose();
    });
    window.addEventListener('resize', () => { if (panel.open) requestAnimationFrame(refreshRenderInfo); });

    return {
        refreshRenderInfo,
        refreshTime,
        setOpen(open) {
            toggle.setAttribute('aria-expanded', String(open));
            if (open) {
                syncQuality();
                refreshTime();
                frameLimit.value = String(getFrameLimit());
                if (!panel.open) {
                    panel.showModal();
                    quality.querySelector(':checked')?.focus({preventScroll: true});
                }
            } else if (panel.open) {
                panel.close();
            }
        }
    };
}
