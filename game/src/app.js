import { beginIntro } from './intro.js';
import { createFramePacing } from './frame-pacing.js';
import { PlayerController } from './controller.js';
import { createEngine } from './engine.js';
import { createDoorSystem } from './doors.js';
import { createCampusMap } from './campus-map.js';
import { createSettings } from './settings.js';
import { setupTouchControls } from './touch.js';
import { createFrameLoop } from './frame-loop.js';
import { createPlayerProfile } from './profile.js';
import { createCampusActivities } from './activities.js';
import { createCampusLAN } from './lan-client.js';
import { createHeldItems } from './held-items.js';
import { climatePreferences } from './climate-state.js';
import { createSnowballs } from './snowballs.js';
import { createCleanScreen } from './clean-screen.js';
import { createLiveWeather } from './live-weather.js';
import { liveWeatherStatus } from './weather-data.js';

const find = id => document.getElementById(id);
const canvas = find('scene');
const intro = find('intro');
const hud = find('hud');
const androidApp = navigator.userAgent.includes('YuanHaiGaoApp/');
const needsNativeHeat = androidApp && location.hostname === 'appassets.androidplatform.net';
if (!androidApp) find('settings-panel').querySelector('a.feedback').target = '_blank';
document.documentElement.dataset.touch = String(androidApp || matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0);

const validFrameLimits = [24, 30, 60];
function readFrameLimit() {
    try {
        const limit = Number(localStorage.getItem('yhg.frameLimit'));
        if (validFrameLimits.includes(limit)) return limit;
    } catch { /* Use the default if the browser disables storage. */ }
    return 'auto';
}

function readClimatePreference() {
    try {
        const value = climatePreferences(JSON.parse(localStorage.getItem('yhg.climate') || 'null'));
        return {season:value.season, weather:value.weather};
    }
    catch { return climatePreferences(null); }
}

const gameModes = new Set(['normal', 'infinite', 'spectator']);
function readGameMode() {
    try { const mode = localStorage.getItem('yhg.gameMode'); return gameModes.has(mode) ? mode : 'normal'; }
    catch { return 'normal'; }
}

async function bin(id) {

    const node = find(id);

    if (node.dataset.src) {

        const response = await fetch(node.dataset.src);

        if (!response.ok) throw new Error('本机模型加载失败，请重新打开应用。');

        node.remove();

        return response.arrayBuffer();

    }

    const text = node.textContent.trim();

    const bytes = typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(text) : unpack(text);

    node.remove();

    const raw = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));

    return new Response(raw).arrayBuffer();

}


function unpack(text) {

    const n = text.length * .75 - (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);

    const buffer = new Uint8Array(n);

    const chunkSize = 256 * 1024;

    for (let i = 0, offset = 0; i < text.length; i += chunkSize) {

        const decoded = atob(text.slice(i, i + chunkSize));

        for (let j = 0; j < decoded.length; j++) buffer[offset++] = decoded.charCodeAt(j);

    }

    return buffer;

}

function containsPoint(polygon, x, z) {

    let inside = false;

    let [ax, az] = polygon[polygon.length - 1];

    for (const [bx, bz] of polygon) {

        if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) inside = !inside;

        ax = bx;

        az = bz;

    }

    return inside;

}


function activeFloor(floors, position) {

    const {x, y, z} = position;

    return floors.find(floor => y >= floor.minY && y < floor.maxY && containsPoint(floor.polygon, x, z));

}

async function boot() {
    const sequence = beginIntro();
    let [[campusBuffer, studentBuffer]] = await Promise.all([
        Promise.all([bin('asset-campus'), bin('asset-student')]), sequence.gameMarkPainted,
    ]);
    const config = find('game-data');
    const {world, plan} = JSON.parse(config.textContent);
    config.remove();
    const engine = await createEngine(canvas, () => campusBuffer, () => studentBuffer, undefined, {world, plan});
    campusBuffer = studentBuffer = null;
    let localClimate = readClimatePreference(), roomClimate = null, climateOffset = 0;
    let localGameMode = readGameMode(), roomGameMode = 'normal';
    engine.setClimate(localClimate);
    const mobile = {moveX: 0, moveY: 0, run: false, jump: false};
    const touch = setupTouchControls({mobile});
    const controller = new PlayerController({camera: engine.camera, domElement: canvas, world, getMobileInput: touch.read});
    const doors = createDoorSystem({scene: engine.scene, controller, doors: world.doors || [], camera: engine.camera});
    const floors = world.interior || [];
    const doorPrompt = find('door-prompt');
    const doorAction = find('door-action');
    const doorName = find('door-name');
    let playing = false, pageActive = true, overlay = null, currentDoor = null, currentActivity = null, currentItem = null, currentSnowball = null, interaction = null, currentFloor = null;
    let snowballs = null, cleanScreen = null, weatherClient = null;
    let localWeatherState = {snapshot:null, status:'unavailable', loading:false, error:''};
    let livePolicyKey = '', lastPublishedWeather = '', publishingWeather = 0, publishWeatherError = '';
    let nextMapDraw = 0, nextDoorCheck = 0, nextClimateDisplay = 0, renderedFrames = 0;
    let frameLimit = readFrameLimit(), thermalLevel = 0, reportedThermal = null, coolingTimer = 0;
    const activities = createCampusActivities({scene:engine.scene, controller, world, plan,
        onRequestBoard: open => setOverlay(open ? 'blackboard' : null),
        sendRoomNote: text => lan.sendWorld({kind:'board', text})});
    let portraitColor = null;
    function refreshPortrait() {
        const {color} = profile.value();
        if (overlay !== 'settings' || !isForeground() || !canRender() || color === portraitColor) return;
        if (engine.paintPortrait(find('profile-preview'), color)) portraitColor = color;
    }
    const profile = createPlayerProfile({onChange: value => {
        engine.setProfile(value);
        refreshPortrait();
    }});
    engine.setProfile(profile.value());

    const pacing = createFramePacing();
    let sampledYaw = controller.orbitYaw, sampledPitch = controller.orbitPitch;
    function effectiveLimit() {
        return pacing.limit(frameLimit, thermalLevel, engine.getQuality() === 'power');
    }
    function canRender() {
        return thermalLevel < 4 && (!needsNativeHeat || reportedThermal !== null);
    }
    function showThermalStatus() {
        const paused = thermalLevel >= 4;
        hud.classList.toggle('cooling', paused);
        find('thermal-pause').hidden = !paused;
        const note = find('thermal-note');
        note.hidden = thermalLevel === 0;
        if (paused) note.textContent = '系统温度过高，校园画面已暂停，降温稳定后自动继续。';
        else if (thermalLevel === 3) note.textContent = '系统报告严重温控，当前帧率上限为 ' + effectiveLimit() + ' 帧。';
        else if (thermalLevel > 0) note.textContent = '系统报告' + (thermalLevel === 1 ? '轻度' : '中度') + '温控，仍按你的帧率设置运行。';
    }

    function refreshInteraction() {
        if (controller.gameMode === 'spectator' || controller.safeReturnPending) {
            currentDoor = currentActivity = currentItem = currentSnowball = interaction = null;
            doorPrompt.hidden = true;
            return;
        }
        currentActivity = activities.candidate();
        currentDoor = doors.candidate();
        const item = items.candidate();
        const snow = snowballs?.candidate();
        // A nearby box can always be lit. The generic "place" action yields to a
        // door, chalkboard or basketball hoop when either is already in reach.
        interaction = snow?.kind === 'snowball-release' ? snow :
            item?.kind === 'ignite' ? item : currentActivity || currentDoor || item || snow;
        const target = interaction;
        currentItem = item && target === item ? item : null;
        currentSnowball = snow && target === snow ? snow : null;
        doorPrompt.hidden = !target;
        if (!target) return;
        const {busy, blocked, targetOpen, action, name} = target;
        const verb = busy && !blocked && target === currentDoor ? (targetOpen ? '正在开门' : '正在关门') : action;
        doorPrompt.disabled = Boolean(busy || blocked);
        if (doorAction.textContent !== verb || doorName.textContent !== name) {
            doorAction.textContent = verb;
            doorName.textContent = name;
            doorPrompt.setAttribute('aria-label', verb + ' · ' + name);
        }
    }
    function refreshPosition() {
        pacing.pause();
        sampledYaw = controller.orbitYaw;
        sampledPitch = controller.orbitPitch;
        touch.clear();
        controller.clearInput();
        activities.reset();
        snowballs?.reset();
        currentFloor = activeFloor(floors, controller.position);
        refreshInteraction();
        map.draw(currentFloor);
        nextMapDraw = nextDoorCheck = 0;
    }
    function resetPlayer() {
        controller.reset();
        if (!lan.isConnected()) doors.reset();
        refreshPosition();
    }
    const map = createCampusMap({world, plan, controller, onRequestOpen: () => setOverlay('map'),
        onRequestClose: () => setOverlay(null), onTeleport: refreshPosition});
    const settings = createSettings({engine, controller, onRequestOpen: () => setOverlay('settings'),
        onRequestClose: () => setOverlay(null), onReset: () => { resetPlayer(); setOverlay(null); },
        getFrameLimit: () => frameLimit,
        onFireworkSoundChange: volume => engine.setFireworkVolume(volume),
        onRefreshLiveWeather:async () => {
            syncLiveWeatherPolicy();
            const key = livePolicyKey;
            if (!key || !weatherClient) return false;
            const result = await weatherClient.refresh({force:true});
            return key === livePolicyKey && result.status !== 'unavailable' && !result.error;
        },
        onGameModeChange:async mode => {
            if (!gameModes.has(mode)) return false;
            if (lan.isConnected()) {
                if (!lan.isHost() || !lan.hasGameModeSupport()) return false;
                try { return await lan.setGameMode(mode); }
                finally { refreshGameModeDisplay(); loop.wake(); }
            }
            localGameMode = mode;
            try { localStorage.setItem('yhg.gameMode', mode); } catch { /* Session preference. */ }
            applyGameModePolicy();
            return true;
        },
        onClimateChange: async value => {
            const choice = climatePreferences(value);
            const preference = {season:choice.season, weather:choice.weather};
            if (lan.isConnected()) {
                if (!lan.isHost() || !lan.hasClimateSupport()) return false;
                if (preference.weather === 'live' && !lan.hasLiveWeatherSupport()) return false;
                try { return await lan.setClimate(preference); }
                finally { refreshClimateDisplay(); loop.wake(); }
            }
            localClimate = preference;
            try { localStorage.setItem('yhg.climate', JSON.stringify(preference)); } catch { /* Session preference. */ }
            applyClimatePolicy();
            loop.wake();
            return true;
        },
        getMovementFps: pacing.fps, onQualityChange: pacing.changed,
        getTimeAccess: () => ({mode:engine.getDayMode(), guest:lan.isConnected() && !lan.isHost()}),
        setTime: mode => {
            if (lan.isConnected()) return lan.setTime(mode);
            engine.setLocalDayMode(mode);
            loop.wake();
        },
        setFrameLimit: value => {
            if (value !== 'auto' && !validFrameLimits.includes(value)) return;
            if (value !== frameLimit) pacing.changed();
            frameLimit = value;
            try { localStorage.setItem('yhg.frameLimit', String(value)); } catch { /* Session setting. */ }
            showThermalStatus();
        }});

    function isForeground() {
        return pageActive && !document.hidden && window.yhgAppActive !== false;
    }
    function tick(now, dt) {
        // Substep the world on slower devices; never catch up time spent in a menu.
        let remaining = dt;
        // Parked refreshes deliberately use zero simulation time. A pending
        // safe landing still checks its own wall-clock retry deadline.
        if (!(dt > 0)) {
            if (controller.safeReturnPending) controller.update(0);
            snowballs?.update(0);
        }
        while (remaining > .00001) {
            const step = Math.min(remaining, .075);
            doors.update(step);
            controller.update(step);
            snowballs?.update(step);
            remaining -= step;
        }
        activities.update(dt);
        items.update();
        if (now >= nextDoorCheck) {
            refreshInteraction();
            nextDoorCheck = now + 95;
        }
        engine.frame(controller, dt, true);
        if (now >= nextClimateDisplay) {
            refreshClimateDisplay();
            nextClimateDisplay = now + 1000;
        }
        const looking = Math.abs(controller.orbitYaw - sampledYaw) + Math.abs(controller.orbitPitch - sampledPitch) > .0001;
        pacing.sample(now, controller.state !== 'idle' || looking);
        sampledYaw = controller.orbitYaw;
        sampledPitch = controller.orbitPitch;
        renderedFrames++;
        if (now >= nextMapDraw) {
            currentFloor = activeFloor(floors, controller.position);
            map.draw(currentFloor);
            nextMapDraw = now + 125;
        }
    }
    const loop = createFrameLoop({render: tick, getLimit: effectiveLimit,
        getThermalLevel: () => thermalLevel,
        getIdleRefreshMs() {
            const sky = engine.getDayIdleRefreshMs(), sparks = engine.getFireworkRefreshMs();
            const weather = engine.getWeatherRefreshMs();
            const rolling = snowballs?.refreshMs() || 0;
            const landing = controller.safeReturnPending ? 1000 : 0;
            let refresh = sky || sparks;
            if (sky && sparks) refresh = Math.min(sky, sparks);
            if (weather > 0) refresh = refresh > 0 ? Math.min(refresh, weather) : weather;
            if (landing > 0) refresh = refresh > 0 ? Math.min(refresh, landing) : landing;
            return rolling > 0 ? refresh > 0 ? Math.min(refresh, rolling) : rolling : refresh;
        },
        isIdle: () => controller.state === 'idle' && !controller.keys.size &&
            !mobile.moveX && !mobile.moveY && !mobile.jump && !mobile.descend &&
            !doors.isAnimating() && !activities.isAnimating() &&
            !snowballs?.isAnimating() && !engine.remotePlayersMoving()});
    const items = createHeldItems({controller, world, engine, wake:loop.wake, bindTouchButton:touch.bindButton,
        sendRoomAction: change => lan.sendItemAction(change)});
    let roomClock = null, clockOffset = 0;
    function placeNewArrival({connected}) {
        settings.refreshTime();
        applyClimatePolicy();
        applyGameModePolicy();
        if (!connected) return;
        const gate = world.spawn;
        const slot = (Number(lan.status().id) - 1) % 50;
        // Only separate fresh arrivals at the gate. Someone already exploring a
        // classroom or a court joins the room at their existing position.
        if (!gate || !(slot > 0) || Math.hypot(controller.position.x - gate.x, controller.position.z - gate.z) > .12) return;
        const across = [0, 1.3, -1.3, 2.6, -2.6][slot % 5];
        const forward = 1.4 + Math.floor(slot / 5) * 1.15;
        const c = Math.cos(gate.yaw), s = Math.sin(gate.yaw);
        if (controller.teleportTo({x:gate.x + across*c + forward*s, z:gate.z + across*s - forward*c, yaw:gate.yaw})) refreshPosition();
    }
    const lan = createCampusLAN({
        getProfile:profile.value, getTimeMode:engine.getDayMode, getGameMode:() => localGameMode,
        onGameMode(mode) {
            roomGameMode = gameModes.has(mode) ? mode : 'normal';
            applyGameModePolicy();
        },
        getClimate:() => localClimate,
        onClimate(value, offset = 0) {
            climateOffset = value && Number.isFinite(offset) ? offset : 0;
            roomClimate = value ? climatePreferences(value, Date.now() + climateOffset) : null;
            applyClimatePolicy();
            loop.wake();
        },
        getPose: () => ({x:controller.position.x, y:controller.position.y, z:controller.position.z,
            yaw:controller.yaw, state:controller.enabled ? controller.state : 'idle'}),
        onPanel:setOverlay, onWake:loop.wake,
        onSoloCommand:items.command,
        onInventory:items.setRoomInventory,
        onSnowballs:state => { snowballs?.setRoomState(state); loop.wake(); },
        onRole:placeNewArrival,
        onPeers(peers) {
            if (engine.syncRemotePlayers(peers)) loop.wake();
        },
        onWorld(shared) {
            const doorsChanged = doors.setRoomDoors(shared?.doors ?? null);
            const boardChanged = activities.setRoomNote(shared?.board ?? null);
            items.setRoomBoxes(shared?.boxes ?? (shared ? [] : null), shared ? clockOffset : 0);
            if (doorsChanged || boardChanged) { refreshInteraction(); loop.wake(); }
        },
        onClock(clock) {
            if (clock) {
                const offset = clock.now - Date.now();
                if (roomClock?.epoch === clock.epoch && roomClock.mode === clock.mode && Math.abs(offset - clockOffset) < 1200) return;
                clockOffset = offset;
                engine.setRoomDayMode(clock.mode, clock.epoch, offset);
            } else {
                engine.clearRoomDayMode();
            }
            roomClock = clock;
            settings.refreshTime();
            loop.wake();
        },
    });
    snowballs = createSnowballs({scene:engine.scene, controller, world,
        getClimate:engine.getClimateState, getSnowGround:engine.getSnowGround,
        getHeldItem:engine.getHeldItem,
        getSession:() => ({connected:lan.isConnected(), id:lan.status().id, supported:lan.hasSnowballSupport(),
            multiple:lan.canParkMultipleSnowballs()}),
        sendAction:change => lan.sendSnowballAction(change),
        onChange:() => { nextDoorCheck = 0; loop.wake(); }, wake:loop.wake});
    cleanScreen = createCleanScreen({canToggle:() => playing && !overlay && controller.enabled,
        onChange:hidden => { engine.setSceneUIHidden(hidden); loop.wake(); }});
    const cleanScreenToggle = find('clean-screen-toggle');
    if (cleanScreenToggle) touch.bindButton(cleanScreenToggle);
    weatherClient = createLiveWeather({
        now:() => Date.now() + (lan.isConnected() ? climateOffset : 0),
        onUpdate(state) {
            // Only this provider owns the local cache. Shared room snapshots
            // never enter it, even when another host has newer weather data.
            localWeatherState = state;
            if (!lan.isConnected()) applyClimatePolicy();
            else refreshClimateDisplay();
            publishCurrentLiveWeather(state);
            loop.wake();
        },
    });
    localWeatherState = weatherClient.getState();
    function desiredLiveSource() {
        if (!playing || !isForeground()) return '';
        if (!lan.isConnected()) return localClimate.weather === 'live' ? 'solo' : '';
        if (!lan.isHost() || !lan.hasLiveWeatherSupport() || roomClimate?.weather !== 'live') return '';
        const room = lan.status();
        return 'room:' + room.room + ':' + room.id;
    }
    function syncLiveWeatherPolicy() {
        if (!weatherClient) return;
        const key = desiredLiveSource();
        if (key === livePolicyKey) return;
        // Change identity before synchronous provider callbacks. A room-to-room
        // transition must also abort the old request when both hosts use live.
        livePolicyKey = key;
        lastPublishedWeather = ''; publishingWeather = 0; publishWeatherError = '';
        weatherClient.setEnabled(false);
        if (key) weatherClient.setEnabled(true);
    }
    function publishCurrentLiveWeather(report) {
        const key = desiredLiveSource();
        if (!key.startsWith('room:') || key !== livePolicyKey || !report.snapshot || report.status === 'unavailable') return;
        const snapshot = report.snapshot;
        const signature = key + ':' + snapshot.fetchedAt + ':' + snapshot.observedAt + ':' + snapshot.code;
        if (lastPublishedWeather === signature) return;
        lastPublishedWeather = signature; publishingWeather++; publishWeatherError = '';
        Promise.resolve(lan.publishLiveWeather(snapshot)).then(ok => {
            if (livePolicyKey !== key) return;
            if (!ok) {
                if (lastPublishedWeather === signature) lastPublishedWeather = '';
                publishWeatherError = '天气已获取，暂未同步到房间；稍后可再次刷新。';
            }
        }).catch(() => {
            if (livePolicyKey !== key) return;
            if (lastPublishedWeather === signature) lastPublishedWeather = '';
            publishWeatherError = '暂时无法同步房间天气。';
        }).finally(() => {
            if (livePolicyKey !== key) return;
            publishingWeather = Math.max(0, publishingWeather - 1);
            refreshClimateDisplay(); loop.wake();
        });
    }
    function refreshGameModeDisplay() {
        const online = lan.isConnected();
        settings.setGameModeState({mode:controller.gameMode || 'normal', online,
            isHost:online && lan.isHost(), supported:!online || lan.hasGameModeSupport()});
    }
    function applyGameModePolicy() {
        const online = lan.isConnected();
        const mode = online ? lan.hasGameModeSupport() ? roomGameMode : 'normal' : localGameMode;
        items.setGameMode(localGameMode);
        if (controller.gameMode !== mode) {
            snowballs?.reset();
            controller.setGameMode(mode);
            refreshPosition();
        }
        touch.setSpectator(mode === 'spectator');
        refreshGameModeDisplay();
        loop.wake();
    }
    function refreshClimateDisplay() {
        const state = engine.getClimateState();
        const online = lan.isConnected();
        settings.setClimateState({...state, ...(state.preference || {}), online,
            isHost:online && lan.isHost(), supported:!online || lan.hasClimateSupport(),
            liveSupported:!online || lan.hasLiveWeatherSupport()});
        if (online) {
            const snapshot = roomClimate?.live || null;
            const host = lan.isHost();
            const local = weatherClient?.getState() || localWeatherState;
            settings.setLiveWeatherState({snapshot, status:liveWeatherStatus(snapshot, Date.now() + climateOffset),
                loading:host && (local.loading || publishingWeather > 0),
                error:host ? publishWeatherError || local.error : ''});
        } else settings.setLiveWeatherState(weatherClient?.getState() || localWeatherState);
        map.setSeason(state.resolvedSeason);
        refreshGameModeDisplay();
    }
    function applyClimatePolicy() {
        const online = lan.isConnected();
        // Older rooms keep their established summer view. Their local seasonal
        // preference is restored on leaving and is never overwritten by a host.
        const preference = online ? roomClimate && lan.hasClimateSupport() ? roomClimate :
            {season:'summer', weather:'clear'} : localClimate.weather === 'live' ?
                {...localClimate, live:localWeatherState.snapshot} : localClimate;
        engine.setClimate(preference, online && roomClimate ? climateOffset : 0);
        refreshClimateDisplay();
        syncLiveWeatherPolicy();
    }
    applyClimatePolicy();
    applyGameModePolicy();
    function syncActivity() {
        const active = playing && !overlay && isForeground() && canRender();
        engine.setEffectsActive(active);
        snowballs?.setActive(active);
        controller.enabled = active;
        touch.suspend(!active);
        controller.clearInput();
        if (!active) {
            cleanScreen?.restore();
            pacing.pause();
            controller.exitPointerLock();
        }
        loop.setActive(active);
        lan.setForeground(isForeground());
        syncLiveWeatherPolicy();
        refreshPortrait();
    }
    function applyThermal(level, couldRender) {
        thermalLevel = level;
        showThermalStatus();
        if (couldRender !== canRender()) syncActivity();
        else if (canRender()) loop.wake();
        if (overlay === 'settings') settings.refreshRenderInfo();
    }
    window.yhgThermal = level => {
        if (!Number.isInteger(level) || level < 0 || level > 6 || level === reportedThermal) return;
        const couldRender = canRender();
        reportedThermal = level;
        clearTimeout(coolingTimer);
        // Escalate immediately. Only release a restriction after a stable, cooler reading.
        if (level < thermalLevel) coolingTimer = setTimeout(() => applyThermal(level, canRender()), 30000);
        else applyThermal(level, couldRender);
    };
    window.yhgThermal(window.yhgThermalLevel);
    function setOverlay(next) {
        if (!playing || overlay === next) return;
        const previous = overlay;
        overlay = next;
        document.documentElement.dataset.overlay = overlay || '';
        syncActivity();
        const opener = previous === 'map' ? 'campus-map-open' : previous === 'blackboard' ? 'door-prompt'
            : previous === 'chat' && lan.isConnected() ? 'lan-chat-open' : 'settings-toggle';
        if (previous === 'settings') settings.setOpen(false);
        if (previous === 'map') map.setOpen(false);
        if (previous === 'blackboard') activities.setBoardOpen(false);
        if (previous === 'room' || previous === 'chat') lan.setOpen(null);
        canvas.inert = Boolean(overlay);
        hud.hidden = Boolean(overlay);
        if (next === 'settings') { refreshClimateDisplay(); settings.setOpen(true); refreshPortrait(); }
        else if (next === 'map') map.setOpen(true);
        else if (next === 'blackboard') activities.setBoardOpen(true);
        else if (next === 'room' || next === 'chat') lan.setOpen(next);
        else if (previous) {
            // Touch and mouse players can resume movement immediately. Keyboard users return to their launcher.
            (document.documentElement.dataset.touch === 'true' ? canvas : find(opener)).focus({preventScroll:true});
        }
    }
    window.yhgBack = () => {
        if (!overlay) return false;
        setOverlay(overlay === 'room' ? 'settings' : null);
        return true;
    };
    window.yhgActive = value => { window.yhgAppActive = Boolean(value); syncActivity(); };
    document.addEventListener('visibilitychange', syncActivity);
    window.addEventListener('pagehide', () => { pageActive = false; cleanScreen?.restore(); loop.setActive(false); engine.setEffectsActive(false); snowballs?.setActive(false); livePolicyKey = ''; lastPublishedWeather = ''; publishingWeather = 0; publishWeatherError = ''; weatherClient?.setEnabled(false); lan.setForeground(false); pacing.pause(); touch.clear(); controller.clearInput(); });
    window.addEventListener('pageshow', () => { pageActive = true; syncActivity(); });
    for (const type of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup']) {
        document.addEventListener(type, loop.wake, {capture:true, passive:true});
    }
    document.addEventListener('pointermove', event => {
        if (event.buttons || event.pointerType === 'touch' || controller.pointerLocked) loop.wake();
    }, {capture:true, passive:true});

    const lock = find('lock');
    lock.addEventListener('click', () => {
        setOverlay(null);
        if (controller.enabled) controller.requestPointerLock();
    });
    function useInteraction() {
        if (!controller.enabled || controller.gameMode === 'spectator' || controller.safeReturnPending) return false;
        refreshInteraction();
        if (doorPrompt.hidden || doorPrompt.disabled) return false;
        if (currentSnowball) {
            if (snowballs.interact(currentSnowball.id) && currentSnowball.kind === 'snowball') touch.setRunning(false);
        } else if (currentItem) items.interact(currentItem.id);
        else if (interaction === currentActivity) activities.interact(currentActivity.id);
        else doors.interact(currentDoor.id, lan.isConnected() ? change => lan.sendWorld(change) : null);
        refreshInteraction();
        loop.wake();
        if (!overlay) canvas.focus({preventScroll:true});
        return true;
    }
    doorPrompt.addEventListener('click', useInteraction);
    document.addEventListener('keydown', event => {
        if (!playing || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'Escape' && overlay) {
            event.preventDefault();
            window.yhgBack();
            return;
        }
        if (overlay || !controller.enabled) return;
        if (event.code === 'KeyM') { event.preventDefault(); setOverlay('map'); }
        if (event.code === 'KeyR') resetPlayer();
        if (event.code === 'KeyE' && useInteraction()) event.preventDefault();
    });
    window.addEventListener('resize', loop.wake);
    canvas.addEventListener('webglcontextrestored', () => { loop.wake(); refreshPortrait(); });
    canvas.addEventListener('campusresolutionchange', () => {
        pacing.changed();
        loop.wake();
        if (overlay === 'settings') settings.refreshRenderInfo();
    });
    syncActivity();
    resetPlayer();
    // Warm the first playable view behind the second mark, including shader compilation.
    if (isForeground() && canRender()) {
        engine.frame(controller, 0, true);
        renderedFrames++;
    }
    await sequence.finished;
    playing = true;
    hud.hidden = false;
    intro.hidden = true;
    document.documentElement.dataset.intro = 'done';
    document.documentElement.dataset.game = 'playing';
    canvas.focus({preventScroll:true});
    syncActivity();
    lan.start();
    window.campusStatus = () => ({
        playing, overlay, frameLimit, movementFps:pacing.fps(), effectiveFrameLimit: effectiveLimit(), thermalLevel, renderedFrames,
        gameMode:controller.gameMode, safeReturnPending:Boolean(controller.safeReturnPending), uiHidden:cleanScreen?.isHidden(),
        quality: engine.getQuality(), effectiveQuality: engine.stats.effectiveQuality, renderResolution: engine.stats.renderResolution,
        position: {x:controller.position.x, y:controller.position.y, z:controller.position.z},
        yaw:controller.yaw, cameraYaw:controller.cameraYaw, zoom:engine.camera.zoom,
        camera:{x:engine.camera.position.x, y:engine.camera.position.y, z:engine.camera.position.z},
        movement:controller.state, running:controller.running, runToggle:mobile.run,
        grounded:controller.grounded, clips:engine.stats.studentClips,
        campusMeshes:engine.stats.campusMeshes, floor:currentFloor?.floor ?? null,
        door:currentDoor ? {...currentDoor} : null, doors:doors.states(),
        profile:profile.value(), activity:currentActivity ? {...currentActivity} : null,
        items:items.status(), itemAction:currentItem ? {...currentItem} : null, fireworks:engine.getFireworkStats(),
        daylight:engine.getDaylightState(), remotePlayers:engine.getRemotePlayerStats(),
        climate:engine.getClimateState(), snow:engine.getSnowStats(), fireworkAudio:engine.getFireworkAudioStats(),
        liveWeather:{source:livePolicyKey, publishing:publishingWeather,
            ...(lan.isConnected() ? {snapshot:roomClimate?.live || null,
                status:liveWeatherStatus(roomClimate?.live, Date.now() + climateOffset)} : weatherClient.getState())},
        snowballs:snowballs?.status(),
        lan:lan.status(),
    });
}

boot().catch(error => {
    console.error(error);
    document.documentElement.dataset.intro = 'error';
    document.documentElement.dataset.game = 'error';
    find('intro-reason').textContent = androidApp
        ? '请重新打开游戏。如果问题持续，请检查 Android 系统 WebView 或 Chrome 更新。'
        : '请重新打开游戏，或使用支持 WebGL 2 的浏览器。';
    find('intro-error').hidden = false;
    find('intro-retry').addEventListener('click', () => location.reload());
});
