const seasons = new Set(['auto', 'spring', 'summer', 'autumn', 'winter']);
const weatherModes = new Set(['auto', 'clear', 'snow']);
const gameModes = new Set(['normal', 'infinite', 'spectator']);
const seasonNames = {spring:'春季', summer:'夏季', autumn:'秋季', winter:'冬季'};

export function createSettings({engine, controller, onRequestOpen, onRequestClose, onReset, getFrameLimit, setFrameLimit, getMovementFps, onQualityChange, getTimeAccess, setTime,
    onClimateChange = () => false, onFireworkSoundChange = () => {}, onGameModeChange = () => false}) {
    const toggle = document.getElementById('settings-toggle');
    const panel = document.getElementById('settings-panel');
    const quality = panel.querySelector('.settings-quality');
    const renderSize = panel.querySelector('#settings-render-size');
    const frameLimit = panel.querySelector('#settings-frame-limit');
    const time = panel.querySelector('#settings-time');
    const timeLabel = panel.querySelector('#settings-time-label');
    const season = panel.querySelector('#settings-season');
    const weather = panel.querySelector('#settings-weather');
    const climateStatus = panel.querySelector('#settings-climate-status');
    const soundVolume = panel.querySelector('#settings-firework-volume');
    const soundValue = panel.querySelector('#settings-firework-volume-value');
    const gameMode = panel.querySelector('#settings-game-mode');
    const gameModeStatus = panel.querySelector('#settings-game-mode-status');
    let gameModeState = {mode:'normal', online:false, isHost:false, supported:true};
    let gameModeRevision = 0, gameModeBusy = false, gameModeError = '';
    function refreshGameMode() {
        gameMode.value = gameModeState.mode;
        const readonly = gameModeState.online && (!gameModeState.supported || !gameModeState.isHost);
        gameMode.disabled = readonly || gameModeBusy;
        let message = gameModeState.mode === 'spectator' ? '自由飞行旁观，不能使用物品或操作校园设施。' :
            gameModeState.mode === 'infinite' ? '物资无限使用，移动和碰撞规则不变。' : '按现有物资游玩校园。';
        if (gameModeState.online && !gameModeState.supported) message = '房主更新后才能分配游戏模式。';
        else if (gameModeState.online && !gameModeState.isHost) message += '你的模式由房主通过指令分配。';
        else if (gameModeBusy) message = '正在切换模式…';
        else if (gameModeState.online) message += '这里仅切换你自己的模式。';
        gameModeStatus.textContent = gameModeError || message;
    }
    function setGameModeState(state = {}) {
        gameModeRevision++;
        gameModeState = {...gameModeState, ...state, mode:gameModes.has(state.mode) ? state.mode : gameModeState.mode};
        gameModeError = '';
        refreshGameMode();
    }
    async function changeGameMode() {
        if (gameMode.disabled) return;
        const choice = gameMode.value;
        if (!gameModes.has(choice)) { refreshGameMode(); return; }
        const previous = gameModeState, revision = gameModeRevision;
        gameModeState = {...gameModeState, mode:choice};
        gameModeBusy = true;
        gameModeError = '';
        refreshGameMode();
        try {
            const accepted = await onGameModeChange(choice);
            if (accepted === false && revision === gameModeRevision) {
                gameModeState = previous;
                gameModeError = '暂时无法切换，请稍后再试。';
            }
        } catch {
            if (revision === gameModeRevision) {
                gameModeState = previous;
                gameModeError = '暂时无法切换，请稍后再试。';
            }
        } finally {
            gameModeBusy = false;
            refreshGameMode();
        }
    }
    gameMode.addEventListener('change', changeGameMode);
    refreshGameMode();
    let climateState = {season:'auto', weather:'auto', online:false, isHost:false, supported:true};
    let climateRevision = 0, climateBusy = false, climateError = '';
    function refreshClimate() {
        season.value = climateState.season;
        weather.value = climateState.weather;
        const readonly = climateState.online && (!climateState.supported || !climateState.isHost);
        season.disabled = weather.disabled = readonly || climateBusy;
        const notes = [];
        const current = seasonNames[climateState.resolvedSeason];
        if (current) notes.push('当前：' + current + ' · ' + (climateState.resolvedWeather === 'snow' ? '飘雪' : '晴天') + '。');
        if (climateState.online && !climateState.supported) notes.push('房主更新游戏后可设置季节和天气。');
        else if (climateState.online && !climateState.isHost) notes.push('季节和天气由房主统一设置。');
        else if (climateState.online) notes.push(climateBusy ? '正在同步设置…' : '修改后同房间同步。');
        else notes.push('自动模式跟随现实日期。');
        if (climateState.weather === 'snow' && climateState.resolvedSeason !== 'winter') notes.push('飘雪仅在冬季出现。');
        climateStatus.textContent = climateError || notes.join('');
    }
    function setClimateState(state = {}) {
        climateRevision++;
        climateState = {...climateState, ...state,
            season:seasons.has(state.season) ? state.season : climateState.season,
            weather:weatherModes.has(state.weather) ? state.weather : climateState.weather};
        climateError = '';
        refreshClimate();
    }
    async function changeClimate() {
        if (season.disabled || weather.disabled) return;
        const previous = climateState, revision = climateRevision;
        const choice = {season:season.value, weather:weather.value};
        if (!seasons.has(choice.season) || !weatherModes.has(choice.weather)) { refreshClimate(); return; }
        climateState = {...climateState, ...choice};
        climateBusy = true;
        climateError = '';
        refreshClimate();
        try {
            const accepted = await onClimateChange(choice);
            if (accepted === false && revision === climateRevision) {
                climateState = previous;
                climateError = '暂时无法更改，请稍后再试。';
            }
        } catch {
            if (revision === climateRevision) climateState = previous;
            climateError = '暂时无法更改，请稍后再试。';
        } finally {
            climateBusy = false;
            refreshClimate();
        }
    }
    season.addEventListener('change', changeClimate);
    weather.addEventListener('change', changeClimate);
    refreshClimate();

    const soundKey = 'yhg.fireworkVolume';
    let fireworkVolume = .35;
    try {
        const saved = localStorage.getItem(soundKey);
        const number = Number(saved);
        if (saved !== null && Number.isFinite(number) && number >= 0 && number <= 1) fireworkVolume = number;
    } catch { /* The session volume still works without browser storage. */ }
    function applyFireworkVolume(value, save = false) {
        const number = Number(value);
        if (!Number.isFinite(number)) return;
        fireworkVolume = Math.max(0, Math.min(1, number));
        soundVolume.value = String(Math.round(fireworkVolume * 100));
        const label = fireworkVolume === 0 ? '已关闭' : soundVolume.value + '%';
        soundValue.textContent = label;
        soundVolume.setAttribute('aria-valuetext', label);
        onFireworkSoundChange(fireworkVolume);
        if (save) try { localStorage.setItem(soundKey, String(fireworkVolume)); } catch { /* Keep the session volume. */ }
    }
    applyFireworkVolume(fireworkVolume);
    soundVolume.addEventListener('input', () => applyFireworkVolume(soundVolume.valueAsNumber / 100));
    soundVolume.addEventListener('change', () => applyFireworkVolume(soundVolume.valueAsNumber / 100, true));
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
        setClimateState,
        setGameModeState,
        getFireworkSoundVolume: () => fireworkVolume,
        setFireworkSoundVolume: value => applyFireworkVolume(value, true),
        setOpen(open) {
            toggle.setAttribute('aria-expanded', String(open));
            if (open) {
                syncQuality();
                refreshTime();
                refreshClimate();
                refreshGameMode();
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
