const seasons = new Set(['auto', 'spring', 'summer', 'autumn', 'winter']);
const weatherModes = new Set(['auto', 'clear', 'snow', 'live']);
const gameModes = new Set(['normal', 'infinite', 'spectator']);
const weatherNames = {clear:'晴天', cloudy:'多云', fog:'雾', rain:'下雨', snow:'飘雪', thunderstorm:'雷阵雨'};
const liveTimeFormatter = (() => {
    try { return new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}); }
    catch { return null; }
})();
function liveTime(value) {
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value) > 8.64e15) return '未知';
    const date = new Date(value);
    if (liveTimeFormatter) return liveTimeFormatter.format(date);
    return new Date(value + 28800000).toISOString().slice(5, 16).replace('T', ' ');
}
function textIfChanged(node, value) { if (node.textContent !== value) node.textContent = value; }
const seasonNames = {spring:'春季', summer:'夏季', autumn:'秋季', winter:'冬季'};

export function createSettings({engine, controller, onRequestOpen, onRequestClose, onReset, getFrameLimit, setFrameLimit, getMovementFps, onQualityChange, getTimeAccess, setTime,
    onClimateChange = () => false, onFireworkSoundChange = () => {}, onGameModeChange = () => false,
    onRefreshLiveWeather = () => false}) {
    const toggle = document.getElementById('settings-toggle');
    const panel = document.getElementById('settings-panel');
    const tabs = Array.from(panel.querySelectorAll('[role="tab"]'));
    const mark = document.querySelector('#intro-brand img');
    if (mark) panel.querySelector('#settings-brand').src = mark.src;
    function selectTab(active, focus = false) {
        for (const tab of tabs) {
            const selected = active === tab;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
        }
        if (focus) active.focus({preventScroll:true});
    }
    for (const tab of tabs) {
        tab.addEventListener('click', () => selectTab(tab));
        tab.addEventListener('keydown', event => {
            const index = tabs.indexOf(tab);
            const next = {ArrowRight:index + 1, ArrowLeft:index - 1, Home:0, End:tabs.length - 1}[event.key];
            if (next === undefined) return;
            event.preventDefault();
            selectTab(tabs[(next + tabs.length) % tabs.length], true);
        });
    }
    const quality = panel.querySelector('.settings-quality');
    const renderSize = panel.querySelector('#settings-render-size');
    const frameLimit = panel.querySelector('#settings-frame-limit');
    const time = panel.querySelector('#settings-time');
    const timeLabel = panel.querySelector('#settings-time-label');
    const season = panel.querySelector('#settings-season');
    const weather = panel.querySelector('#settings-weather');
    const climateStatus = panel.querySelector('#settings-climate-status');
    const liveOption = weather.querySelector('option[value="live"]');
    const liveBox = panel.querySelector('#settings-live-weather');
    const liveSummary = panel.querySelector('#settings-live-summary');
    const liveStatus = panel.querySelector('#settings-live-state');
    const liveTimes = panel.querySelector('#settings-live-times');
    const liveRefresh = panel.querySelector('#settings-live-refresh');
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
    let climateState = {season:'auto', weather:'auto', online:false, isHost:false, supported:true, liveSupported:true};
    let climateRevision = 0, climateBusy = false, climateError = '';
    let liveWeatherState = {snapshot:null, status:'unavailable', loading:false, error:false};
    let liveRevision = 0, liveRefreshBusy = false, liveRefreshError = '';
    function refreshLiveWeather() {
        const selected = climateState.weather === 'live';
        liveBox.hidden = !selected;
        const readonly = climateState.online && (!climateState.isHost || !climateState.supported || climateState.liveSupported !== true);
        const busy = liveRefreshBusy || liveWeatherState.loading;
        liveRefresh.disabled = !selected || readonly || climateBusy || busy;
        textIfChanged(liveRefresh, busy ? '正在更新…' : '刷新天气');
        liveBox.setAttribute('aria-busy', String(busy));
        const snapshot = liveWeatherState.snapshot;
        const details = [snapshot && liveWeatherState.status === 'unavailable' ? '海林市最近资料' : '海林市'];
        if (snapshot) {
            details.push(weatherNames[snapshot.condition] || '天气资料');
            if (Number.isFinite(snapshot.tempC)) details.push(snapshot.tempC.toFixed(1) + '°C');
            if (Number.isFinite(snapshot.cloudCover)) details.push('云量 ' + Math.round(snapshot.cloudCover) + '%');
            if (Number.isFinite(snapshot.windSpeed)) details.push('风速 ' + snapshot.windSpeed.toFixed(1) + ' m/s');
        } else details.push('尚未取得天气资料');
        textIfChanged(liveSummary, details.join(' · '));
        const notes = [];
        if (busy) notes.push(climateState.online && !climateState.isHost ? '房主正在更新天气。' : '正在获取天气。');
        if (liveWeatherState.status === 'fresh' && snapshot) notes.push('使用最近获取的模型天气。');
        else if (liveWeatherState.status === 'stale' && snapshot) notes.push('使用缓存天气，数据已超过常规刷新间隔。');
        else notes.push('实时资料暂不可用，当前按预设天气显示；网络恢复后自动重试。');
        if (liveWeatherState.error && snapshot) notes.push('最近一次更新暂时失败，保留最近获取的资料。');
        if (climateState.online && climateState.liveSupported !== true) notes.push('实时天气需要房间升级到 3.1。');
        else if (climateState.online && !climateState.isHost) notes.push('由房主获取并同步，无需在本机刷新。');
        else notes.push('约每 15 分钟更新，不使用设备定位。');
        if (liveRefreshError) notes.push(liveRefreshError);
        textIfChanged(liveStatus, notes.join(''));
        liveTimes.hidden = !snapshot;
        textIfChanged(liveTimes, snapshot ? '模型数据：' + liveTime(snapshot.observedAt) + ' · 最近获取：' + liveTime(snapshot.fetchedAt) + '（北京时间）' : '');
    }
    function setLiveWeatherState(state = {}) {
        state = state && typeof state === 'object' ? state : {};
        liveRevision++;
        const value = state.snapshot;
        const snapshot = value && typeof value === 'object' && weatherNames[value.condition] &&
            Number.isFinite(value.observedAt) && value.observedAt > 0 && value.observedAt <= 8.64e15 &&
            Number.isFinite(value.fetchedAt) && value.fetchedAt > 0 && value.fetchedAt <= 8.64e15 ? value : null;
        liveWeatherState = {snapshot, status:snapshot && ['fresh','stale'].includes(state.status) ? state.status : 'unavailable',
            loading:state.loading === true, error:Boolean(state.error)};
        liveRefreshError = '';
        refreshLiveWeather();
    }
    async function refreshLiveWeatherNow() {
        if (liveRefresh.disabled) return;
        const revision = liveRevision;
        liveRefreshBusy = true;
        liveRefreshError = '';
        refreshLiveWeather();
        try {
            const accepted = await onRefreshLiveWeather();
            if (accepted === false && revision === liveRevision) liveRefreshError = '暂时无法刷新，稍后会自动重试。';
        } catch {
            if (revision === liveRevision) liveRefreshError = '暂时无法刷新，稍后会自动重试。';
        } finally {
            liveRefreshBusy = false;
            refreshLiveWeather();
        }
    }
    liveRefresh.addEventListener('click', refreshLiveWeatherNow);
    function refreshClimate() {
        season.value = climateState.season;
        weather.value = climateState.weather;
        const readonly = climateState.online && (!climateState.supported || !climateState.isHost);
        season.disabled = weather.disabled = readonly || climateBusy;
        if (liveOption) liveOption.disabled = climateState.online && climateState.liveSupported !== true;
        const notes = [];
        const current = seasonNames[climateState.resolvedSeason];
        if (current) notes.push('当前：' + current + ' · ' + (weatherNames[climateState.resolvedWeather] || '晴天') + '。');
        if (climateState.online && !climateState.supported) notes.push('房主更新游戏后可设置季节和天气。');
        else if (climateState.online && !climateState.isHost) notes.push('季节和天气由房主统一设置。');
        else if (climateState.online) notes.push(climateBusy ? '正在同步设置。' : '修改后同步给同学。');
        else if (climateState.weather !== 'live') notes.push('自动模式跟随真实日期。');
        if (climateState.online && climateState.supported && climateState.liveSupported !== true) notes.push('实时天气需要房间升级到 3.1。');
        if (climateState.weather === 'snow' && climateState.resolvedSeason !== 'winter') notes.push('手动飘雪仅在冬季出现。');
        if (climateState.resolvedSeason === 'winter') notes.push('空手到中心广场或西足球场，点「滚个雪球」后向前走。');
        textIfChanged(climateStatus, climateError || notes.join(''));
        refreshLiveWeather();
    }
    function setClimateState(state = {}) {
        climateRevision++;
        climateState = {...climateState, ...state,
            season:seasons.has(state.season) ? state.season : climateState.season,
            weather:weatherModes.has(state.weather) ? state.weather : climateState.weather,
            liveSupported:state.online === true ? state.liveSupported === true :
                state.liveSupported === undefined ? climateState.liveSupported : state.liveSupported === true};
        climateError = '';
        refreshClimate();
    }
    async function changeClimate() {
        if (season.disabled || weather.disabled) return;
        const previous = climateState, revision = climateRevision;
        const choice = {season:season.value, weather:weather.value};
        if (!seasons.has(choice.season) || !weatherModes.has(choice.weather) ||
            choice.weather === 'live' && climateState.online && climateState.liveSupported !== true) { refreshClimate(); return; }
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
            if (revision === climateRevision) {
                climateState = previous;
                climateError = '暂时无法更改，请稍后再试。';
            }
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
        setLiveWeatherState,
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
                    tabs.find(tab => tab.tabIndex === 0)?.focus({preventScroll:true});
                }
            } else if (panel.open) {
                panel.close();
            }
        }
    };
}
