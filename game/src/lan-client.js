import {createLanInterface} from './lan-ui.js';
import {fireworkItems, fireworkItem, isFireworkBox, isNoveltyFirework, canonicalFireworkItem} from './firework-items.js';
import {normalizeLiveWeather, liveWeatherStatus} from './weather-data.js';

const homePort = '18761';
const initialStatus = '粘贴房主在「复制地址」里取得的玩家邀请链接。';
const sameWeb = () => /^https?:$/.test(location.protocol);
const hostedApp = () => location.origin === 'https://appassets.androidplatform.net' &&
    navigator.userAgent.includes('YuanHaiGaoApp/');

function fault(value) {
    return Object.assign(new Error(typeof value?.error === 'string' ? value.error : '无法连接房间，请检查 Wi-Fi 和房主地址。'),
        {code: value?.code || 'network'});
}

export function parseRoomAddress(raw, localInterfaceHint = false) {
    const text = String(raw || '').trim();
    if (!text || text.length > 290) throw fault({error:'请输入房主提供的局域网地址。'});
    const scheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text);
    let u;
    try { u = new URL(scheme ? text : 'http://' + text); }
    catch { throw fault({error:'地址格式不正确，请使用房主显示的地址。'}); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.pathname !== '/' && u.pathname !== '/index.html'))
        throw fault({error:'请使用房间首页的 HTTP 地址。'});
    if (!scheme && !u.port) u.port = homePort;
    const h = u.hostname.toLowerCase(), ip = h.split('.').map(Number);
    const numeric = /^\d+\.\d+\.\d+\.\d+$/.test(h);
    if (hostedApp() && (u.protocol !== 'http:' || !numeric))
        throw fault({error:'安卓端请使用房主显示的局域网 IPv4 地址。'});
    const local = h === 'localhost' || /^[a-z][a-z\d-]*$/.test(h) || h.endsWith('.local') ||
        (/^\[/.test(h) && (h === '[::1]' || /^\[(?:f[cd]|fe[89ab])/.test(h))) ||
        (numeric && (ip[0] === 10 || ip[0] === 127 ||
            (ip[0] === 192 && ip[1] === 168) || (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31) ||
            (ip[0] === 169 && ip[1] === 254) || (ip[0] === 100 && ip[1] >= 64 && ip[1] < 128)));
    // A campus Wi-Fi can issue ordinary unicast IPv4 addresses. A player invitation
    // opens the room as a top-level page, so its API calls remain on that origin.
    const numberedInvite = numeric && ip[0] > 0 && ip[0] < 224 && u.protocol === 'http:' &&
        u.searchParams.get('join') === '1';
    if (!local && u.origin !== location.origin && !numberedInvite && !(numeric && (hostedApp() || localInterfaceHint)))
        throw fault({error:'请粘贴房主复制的完整玩家邀请链接，保留端口和 ?join=1。'});
    return u.origin;
}

// Only the Android app's packaged page receives the native MessagePort. A browser
// joins other computers by navigating to the room homepage and then using same-origin requests.
function transport() {
    const pending = new Map();
    let sequence = 0;
    if (hostedApp()) window.yhgLanReply = (id, ok, payload) => {
        const done = pending.get(id);
        if (!done) return;
        pending.delete(id); clearTimeout(done.timer);
        if (ok && payload?.ok !== false) done.resolve(payload || {});
        else done.reject(fault(payload));
    };
    function native(method, ...args) {
        return new Promise((resolve, reject) => {
            const bridge = hostedApp() && window.YhgLan;
            if (!bridge || typeof bridge[method] !== 'function') {
                reject(fault({error:'联机组件尚未就绪，请稍后再试。'})); return;
            }
            const id = ++sequence;
            const timer = setTimeout(() => {
                pending.delete(id); reject(fault({error:'房间响应超时，请检查局域网连接。'}));
            }, 10000);
            pending.set(id, {resolve, reject, timer});
            try { bridge[method](id, ...args); }
            catch (err) { clearTimeout(timer); pending.delete(id); reject(err); }
        });
    }
    async function request(action, data, keepalive = false) {
        const body = new URLSearchParams(data).toString();
        if (hostedApp()) return native('request', action, body);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            const response = await fetch('/api/' + action, {method:'POST', mode:'same-origin', credentials:'omit',
                redirect:'error', cache:'no-store', keepalive, signal:controller.signal, body,
                headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8', 'X-YHG-Room':'1'}});
            let result;
            try { result = await response.json(); } catch { throw fault({error:'这个地址没有运行元海高房间。'}); }
            if (!response.ok || !result?.ok) throw fault(result);
            return result;
        } catch (error) {
            if (error.code && typeof error.code === 'string') throw error;
            throw fault(null);
        } finally { clearTimeout(timer); }
    }
    return {native, request};
}

function readPreference(storage, key) { try { return window[storage].getItem(key) || ''; } catch { return ''; } }
function remember(storage, key, value) {
    try {
        if (value) window[storage].setItem(key, value);
        else window[storage].removeItem(key);
    } catch { /* The current game still works without storage. */ }
}

export function createCampusLAN({getProfile, getPose, onPeers, onClock, onPanel, onWake, onRole, onWorld, getTimeMode, getClimate, onClimate, onSnowballs, getGameMode, onGameMode, onInventory, onSoloCommand}) {
    const io = transport(), isApp = hostedApp();
    let phase = 'offline', status = initialStatus, roomUrl = '', id = null, admin = false, room = '', token = '';
    let hosting = false, clockKey = '', clockOffset = 0, worldRevision = null, playersVersion = null, latest = 0, generation = 0;
    let timer = 0, syncing = false, foreground = !document.hidden, failures = 0, started = false, lastContact = 0;
    let peers = [], rosterKey = '', queuedWorld = Promise.resolve(), lastPoll = -Infinity;
    let inventoryVersion = -1, inventory = null, itemsSupported = false, itemsVersion = 0, nextItemRequest = 0;
    let climateVersion = 0, climateRevision = -1, roomClimate = null, climateOffset = 0, liveWeatherVersion = 0;
    let roomLiveKey = '';
    let snowballsVersion = 0, snowballsRevision = -1, snowballFlight = null, snowballRelease = null;
    let gameModesVersion = 0, gameModeRevision = -1, roomGameMode = null;
    const gameModes=['normal','infinite','spectator'];
    const seasons = ['auto','spring','summer','autumn','winter'], weathers = ['auto','clear','snow','live'];
    const upgradeNotice = '这个房间需要更新到 2.2 才能领用烟花道具。';
    const aerialUpgradeNotice = '升空礼花需要房主更新到 2.3，当前房间仍可使用烟花棒和烟花箱。';
    const patternUpgradeNotice = '2027 和校徽礼花需要房主更新到 2.4，当前房间可继续使用原有礼花。';
    const showUpgradeNotice = '祝福和超长混合礼花需要房主更新到 2.5。';
    const naturalUpgradeNotice = '双层、锦冠、闪星和游星礼花需要房主更新到 2.6。';
    const noveltyUpgradeNotice = '年节小烟火需要房主更新到 2.8。';
    const climateUpgradeNotice = '房主升级到 2.8 后可统一设置季节和天气。';
    const legacyEquipment = new Map();
    const hostTag = 'yhg.lanHost.' + location.origin;
    let hostKey = '', desktopInvite = '';
    const ui = createLanInterface({open:onPanel, join, say, leave:disconnect});
    ui.setAddress((!isApp && sameWeb() ? location.origin : readPreference('localStorage', 'yhg.lanAddress')) || '');
    function connected() { return phase === 'joined' || phase === 'retry'; }
    function render() {
        const loopback = roomUrl && /^(?:127\.|localhost$|\[::1\]$)/i.test(new URL(roomUrl).hostname);
        const invite = loopback ? desktopInvite : roomUrl;
        ui.render({phase, admin, id, status, native:isApp, hostBridge:!!window.YhgLan, url:invite, hosting, itemsSupported,
            aerialSupported:itemsVersion >= 2, patternSupported:itemsVersion >= 3, showSupported:itemsVersion >= 4,
            naturalSupported:itemsVersion >= 5, noveltySupported:itemsVersion >= 6});
    }
    function setPhase(value, message) { phase = value; status = message; render(); }
    function clock(value, now) {
        if (!value || !['real','day','night','cycle'].includes(value.mode) || !Number.isFinite(value.epoch) || !Number.isFinite(now)) return;
        const key = value.mode + '/' + value.epoch;
        const offset = now - Date.now();
        if (key === clockKey && Math.abs(offset - clockOffset) < 1200) return;
        clockKey = key; clockOffset = offset; onClock?.({mode:value.mode, epoch:value.epoch, now});
        onWake?.();
    }
    function acceptClimate(reply) {
        const priorLiveVersion=liveWeatherVersion;
        if (Number.isSafeInteger(reply.liveWeatherVersion) && reply.liveWeatherVersion>liveWeatherVersion)
            liveWeatherVersion=reply.liveWeatherVersion;
        if (Number.isSafeInteger(reply.climateVersion) && reply.climateVersion > climateVersion) {
            climateVersion = reply.climateVersion;
        }
        const value=reply.climate, now=reply.now;
        if (climateVersion < 1 || !value || !seasons.includes(value.season) ||
            !weathers.includes(value.weather) || !Number.isFinite(now)) return;
        if (value.weather==='live' && liveWeatherVersion<1) return;
        const live=liveWeatherVersion>=1 && value.live!=null ? normalizeLiveWeather(value.live,now) : null;
        if (value.live!=null && !live) return;
        const liveKey=live ? JSON.stringify(live) : '';
        const revision=Number.isSafeInteger(value.revision) && value.revision>=0 ? value.revision : 0;
        if (revision < climateRevision) return;
        const offset=now-Date.now();
        if (revision===climateRevision && roomClimate?.season===value.season &&
            roomClimate?.weather===value.weather && liveKey===roomLiveKey && priorLiveVersion===liveWeatherVersion &&
            Math.abs(offset-climateOffset)<1200) return;
        climateRevision=revision;climateOffset=offset;
        roomLiveKey=liveKey;
        roomClimate={season:value.season,weather:value.weather,...(live ? {live} : {})};
        onClimate?.({...roomClimate,...(live ? {live:{...live}} : {})},climateOffset);onWake?.();
    }
    function acceptSnowballs(reply) {
        if (Number.isSafeInteger(reply.snowballsVersion) && reply.snowballsVersion>snowballsVersion)
            snowballsVersion=reply.snowballsVersion;
        const state=reply.snowballs;
        if (snowballsVersion<1 || !state || !Number.isSafeInteger(state.revision) || state.revision<0 ||
            state.revision<=snowballsRevision || !Array.isArray(state.balls) || state.balls.length>50) return;
        const ids=new Set(),balls=[];
        for (const ball of state.balls) {
            if (!ball || !/^snow-\d{1,12}$/.test(ball.id) || ids.has(ball.id) ||
                !/^\d{1,12}$/.test(ball.owner) || !/^(?:\d{1,12})?$/.test(ball.holder) ||
                ![ball.x,ball.y,ball.z,ball.radius].every(Number.isFinite) ||
                Math.abs(ball.x)>2048 || Math.abs(ball.z)>2048 || Math.abs(ball.y)>512 ||
                ball.radius<.18 || ball.radius>.85) return;
            ids.add(ball.id);
            balls.push({id:String(ball.id),owner:String(ball.owner),holder:String(ball.holder),
                x:ball.x,y:ball.y,z:ball.z,radius:ball.radius});
        }
        snowballsRevision=state.revision;
        onSnowballs?.({revision:snowballsRevision,balls});onWake?.();
    }
    function acceptGameMode(reply) {
        if (Number.isSafeInteger(reply.gameModesVersion) && reply.gameModesVersion>gameModesVersion)
            gameModesVersion=reply.gameModesVersion;
        const value=reply.gameMode;
        if (gameModesVersion<1 || !value || !gameModes.includes(value.mode) ||
            !Number.isSafeInteger(value.revision) || value.revision<0 || value.revision<=gameModeRevision) return;
        gameModeRevision=value.revision;roomGameMode=value.mode;
        onGameMode?.(roomGameMode);onWake?.();
    }
    function reset() {
        clearTimeout(timer); timer = 0; syncing = false;
        token = ''; id = null; admin = false; room = ''; roomUrl = ''; hosting = false; failures = 0;
        clockKey = ''; worldRevision = playersVersion = null; latest = 0; peers = []; rosterKey = '';
        inventoryVersion = -1; inventory = null; itemsSupported = false; itemsVersion = 0; queuedWorld = Promise.resolve();
        climateVersion=0;climateRevision=-1;roomClimate=null;climateOffset=0;liveWeatherVersion=0;roomLiveKey='';
        snowballsVersion=0;snowballsRevision=-1;snowballFlight=null;snowballRelease=null;
        gameModesVersion=0;gameModeRevision=-1;roomGameMode=null;
        legacyEquipment.clear();
        onInventory?.(null);
        onPeers?.([]); onClock?.(null); onClimate?.(null,0); onSnowballs?.(null); onWorld?.(null); onGameMode?.(null); onRole?.({connected:false, admin:false});
        onWake?.();
    }
    function schedule(ms = 0) {
        clearTimeout(timer); timer = 0;
        if (connected() && !syncing && foreground) timer = setTimeout(sync, Math.max(ms, lastPoll + 75 - performance.now()));
    }
    function acceptInventory(reply, showGift = false) {
        if (Number.isSafeInteger(reply.itemsVersion) && reply.itemsVersion > itemsVersion) {
            itemsVersion = reply.itemsVersion; render();
        }
        const inv = reply.inventory, v = reply.inventoryVersion;
        if (!inv || !Number.isSafeInteger(v) || v < 0 || v <= inventoryVersion) return;
        inventoryVersion = v;
        const previous = inventory;
        legacyEquipment.clear();
        const held = canonicalFireworkItem(inv.held);
        const mode=gameModesVersion>=1 && gameModes.includes(inv.mode)?inv.mode:'normal';
        inventory = {sparkler:inv.sparkler === true,mode,infinite:mode==='infinite' && inv.infinite===true,
            held:held === 'sparkler' || isFireworkBox(held) ? held : 'none'};
        for (const item of Object.keys(fireworkItems)) {
            const current = Number.isInteger(inv[item]) ? Math.max(0,Math.min(64,inv[item])) : 0;
            const legacy = item.startsWith('aerial_sphere') ? item.replace('aerial_sphere','aerial_ring') : '';
            const retired = Number.isInteger(inv[legacy]) ? Math.max(0,Math.min(64,inv[legacy])) : 0;
            inventory[item] = Math.min(64,current + retired);
            if (itemsVersion < 4 && retired && !current) legacyEquipment.set(item,legacy);
        }
        onInventory?.({...inventory});
        if (showGift && previous) {
            const gifts = [];
            if (inventory.sparkler && !previous.sparkler) gifts.push('烟花棒');
            for (const [item,spec] of Object.entries(fireworkItems)) {
                const more = inventory[item] - (previous[item] || 0);
                if (more > 0) gifts.push(spec.name + ' ×' + more);
            }
            if (gifts.length) ui.notify('你收到了' + gifts.join('、'));
        }
        onWake?.();
    }
    function enterInventory(reply) {
        acceptGameMode(reply);
        nextItemRequest = 0; inventoryVersion = -1; inventory = null; queuedWorld = Promise.resolve();
        itemsSupported = !!reply.inventory && Number.isSafeInteger(reply.inventoryVersion);
        itemsVersion = Number.isSafeInteger(reply.itemsVersion) ? reply.itemsVersion : itemsSupported ? 1 : 0;
        if (itemsSupported) acceptInventory(reply);
        else onInventory?.({sparkler:false, firework_box:0, held:'none'});
    }
    function updatePlayers(players) {
        const names = JSON.stringify(players.map(p => [p.id,p.nickname,p.color,p.admin]));
        if (names !== rosterKey) { ui.people(players, id); rosterKey = names; }
        const next = players.filter(p => String(p.id) !== id).map(p => {
            const held = canonicalFireworkItem(p.held);
            return {id:String(p.id), nickname:p.nickname, color:p.color, x:p.x, y:p.y, z:p.z,
                yaw:p.yaw, state:p.movement, mode:gameModes.includes(p.mode)?p.mode:'normal',admin:!!p.admin, held:held === 'sparkler' || isFireworkBox(held) ? held : 'none'};
        });
        const changed = next.length !== peers.length || next.some((p,i) => {
            const old = peers[i];
            return p.id !== old.id || p.nickname !== old.nickname || p.color !== old.color || p.x !== old.x ||
                p.y !== old.y || p.z !== old.z || p.yaw !== old.yaw || p.state !== old.state || p.held !== old.held || p.mode!==old.mode;
        });
        if (changed) { peers = next; onPeers?.(peers); onWake?.(); }
    }
    async function sync() {
        timer = 0;
        if (syncing || !connected() || !foreground) return;
        syncing = true;
        lastPoll = performance.now();
        const at = generation, pose = getPose();
        let delay = pose.state === 'idle' && peers.length === 0 ? 400 : 200;
        try {
            const fields = {token, since:latest, x:pose.x, y:pose.y, z:pose.z, yaw:pose.yaw,
                movement:pose.state || 'idle', ...getProfile()};
            if (worldRevision !== null) fields.sinceWorld = worldRevision;
            if (playersVersion !== null) fields.sincePlayers = playersVersion;
            if (itemsSupported && inventoryVersion >= 0) fields.sinceInventory = inventoryVersion;
            if (snowballsVersion>=1 && snowballsRevision>=0) fields.sinceSnowballs=snowballsRevision;
            const snap = await io.request('sync', fields);
            if (generation !== at) return;
            if (phase === 'retry') setPhase('joined', '已恢复房间连接。');
            failures = 0; lastContact = Date.now();
            acceptGameMode(snap);acceptInventory(snap, true);
            if (Array.isArray(snap.players)) {
                updatePlayers(snap.players);
                playersVersion = snap.playersVersion ?? null;
            }
            if (Array.isArray(snap.messages)) {
                const fresh = snap.messages.filter(m => m.seq > latest);
                ui.append(fresh);
                for (const m of fresh) latest = Math.max(latest, m.seq);
            }
            if (Number.isFinite(snap.latest)) latest = Math.max(latest, snap.latest);
            if (snap.world && snap.world.revision !== worldRevision) {
                worldRevision = snap.world.revision; onWorld?.(snap.world); onWake?.();
            }
            clock(snap.time, snap.now);
            acceptClimate(snap);
            acceptSnowballs(snap);
        } catch (e) {
            if (at !== generation) return;
            // A sleeping phone may lose its player lease while still serving the
            // whole campus. Reclaim only this host's lease, keeping guests online.
            if ((e.code === 'gone' || e.code === 'expired') && admin && (hosting || hostKey) &&
                Date.now() - lastContact > 60000) {
                try {
                    const priorGameMode=roomGameMode;
                    const result = await io.request('join', isApp ? getProfile() : {...getProfile(),hostKey});
                    if (generation !== at) return;
                    id = String(result.id); token = result.token; admin = result.admin === true;
                    latest = 0; playersVersion = worldRevision = null; rosterKey = ''; clockKey = '';
                    lastContact = Date.now(); failures = 0; delay = 0;
                    gameModesVersion=0;gameModeRevision=-1;roomGameMode=null;
                    enterInventory(result);
                    snowballsVersion=0;snowballsRevision=-1;snowballFlight=null;snowballRelease=null;
                    setPhase('joined', '已回到房间 · ' + room + ' · 编号 #' + id);
                    clock(result.time, result.now); onRole?.({connected:true,admin});
                    acceptClimate(result);
                    acceptSnowballs(result);
                    if (admin && gameModesVersion>=1 && gameModes.includes(priorGameMode) && priorGameMode!=='normal')
                        await setGameMode(priorGameMode);
                } catch (error) {
                    if (generation !== at) return;
                    if (error.code === 'denied') { await disconnect(error.message, false); return; }
                    setPhase('retry','正在恢复房主连接。'); delay = 3000;
                }
                return;
            }
            if (e.code === 'gone' || e.code === 'denied' || e.code === 'expired' || e.code === 'kicked') {
                await disconnect(e.message, false); return;
            }
            failures++; delay = Math.min(5000, 500 * 2**Math.min(failures, 4));
            if (failures >= 2 && phase !== 'retry') {
                setPhase('retry','暂时联系不上房间，正在重连。');
                ui.notify(status); peers = []; playersVersion = null; onPeers?.([]); onWake?.();
            }
        } finally {
            if (generation === at) { syncing = false; schedule(delay); }
        }
    }
    async function join(create = false, raw = '') {
        if (phase !== 'offline') return false;
        ui.setDirectLink('');
        const at = ++generation;
        let prepared = false;
        const requestedTime = create ? getTimeMode?.() : null;
        const requestedClimate = getClimate?.();
        const requestedGameMode = getGameMode?.();
        try {
            if (!create) roomUrl = parseRoomAddress(raw || (!isApp && sameWeb() ? location.origin : ''));
            if (!isApp && (!sameWeb() || roomUrl !== location.origin)) {
                if (create) throw fault({error:'请在安卓应用或电脑房主程序中创建房间。'});
                const playerLink = roomUrl + '/?join=1';
                ui.setDirectLink(playerLink);
                setPhase('offline', '正在打开房主的网页。如果页面停在这里，可以点下方链接直接进入。');
                try { location.assign(playerLink); }
                catch { setPhase('offline', '浏览器没有打开房间。点下方链接，或把邀请粘贴到浏览器地址栏。'); }
                return false;
            }
            setPhase('joining', create ? '正在创建房间…' : '正在加入房间…');
            if (isApp) {
                const ready = create ? await io.native('start') : await io.native('connect', roomUrl);
                prepared = true;
                if (at !== generation) return false;
                if (create) roomUrl = parseRoomAddress(ready.address);
            }
            const profile = getProfile();
            const result = await io.request('join', !isApp && hostKey ? {...profile, hostKey} : profile);
            if (generation !== at) { io.request('leave', {token:result.token}).catch(() => {}); return false; }
            id = String(result.id); token = result.token; admin = result.admin === true; room = String(result.room || '');
            lastContact = Date.now();
            hosting = isApp && create;
            enterInventory(result);
            setPhase('joined', (admin ? '你是房主' : '已加入房间') + ' · ' + room + ' · 编号 #' + id);
            if (isApp && !create) remember('localStorage', 'yhg.lanAddress', roomUrl);
            ui.people([{id,...profile,admin}], id);
            onRole?.({connected:true,admin});
            clock(result.time, result.now); schedule(); ui.notify(status);
            acceptClimate(result);
            acceptSnowballs(result);
            if (hosting && admin && ['real','day','night','cycle'].includes(requestedTime)) await say('/time ' + requestedTime);
            if (admin && climateVersion>=1 && (hosting || result.climate?.revision===0) &&
                seasons.includes(requestedClimate?.season) && weathers.includes(requestedClimate?.weather) &&
                (requestedClimate.season!=='auto' || requestedClimate.weather!=='auto')) await setClimate(requestedClimate);
            if (admin && gameModesVersion>=1 && gameModes.includes(requestedGameMode) && requestedGameMode!=='normal')
                await setGameMode(requestedGameMode);
            return true;
        } catch (error) {
            if (at !== generation) return false;
            if (prepared && isApp) await io.native('stop').catch(() => {});
            const message = error.message || '无法加入房间。';
            reset(); setPhase('offline', message); ui.notify(message);
            return false;
        }
    }
    async function disconnect(message, notifyServer = true) {
        if (phase === 'offline' || phase === 'leaving') return;
        ++generation; clearTimeout(timer);
        const oldToken = token;
        setPhase('leaving', '正在离开房间…');
        if (notifyServer && oldToken) await io.request('leave',{token:oldToken},true).catch(() => {});
        if (isApp) await io.native('stop').catch(() => {});
        reset();
        const ended = typeof message === 'string' ? message : '已返回单人校园。';
        setPhase('offline', ended); ui.notify(ended);
    }
    function queueItem(action, fields) {
        if (!connected()) return Promise.resolve(false);
        if (!itemsSupported) { ui.notify(upgradeNotice); return Promise.resolve(false); }
        const at = generation, session = token;
        const run = async () => {
            if (!connected() || generation !== at || token !== session) return false;
            // Serialize item changes and retry a lost reply with the same id. A debit
            // or grant that already reached the host must not be applied a second time.
            const data = {token:session,...fields, requestId:String(++nextItemRequest)};
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const reply = await io.request(action, data);
                    if (generation !== at || token !== session) return false;
                    acceptInventory(reply);
                    if (reply.notice) ui.notify(reply.notice);
                    schedule(); return true;
                } catch (e) {
                    if (generation !== at || token !== session) return false;
                    if (attempt === 0 && (e.code === 'network' || e.code === 'timeout')) continue;
                    ui.notify(e.message); schedule(); return false;
                }
            }
        };
        queuedWorld = queuedWorld.then(run, run);
        return queuedWorld;
    }
    function itemUpgradeNotice(item) {
        const shape = fireworkItems[item]?.shape;
        if (isNoveltyFirework(item) && itemsVersion < 6) return noveltyUpgradeNotice;
        if (['pistil','brocade','strobe','fish'].includes(shape) && itemsVersion < 5) return naturalUpgradeNotice;
        if ((shape === 'blessing' || shape === 'medley') && itemsVersion < 4) return showUpgradeNotice;
        if ((shape === 'year2027' || shape === 'crest') && itemsVersion < 3) return patternUpgradeNotice;
        if (shape && shape !== 'fountain' && itemsVersion < 2) return aerialUpgradeNotice;
        return '';
    }
    function sendItemAction(change) {
        if (!change) return Promise.resolve(false);
        const notice = change.kind === 'equip' && itemUpgradeNotice(change.item);
        if (notice) {
            ui.notify(notice); return Promise.resolve(false);
        }
        if (change.kind === 'equip') return queueItem('world',{kind:'equip',item:legacyEquipment.get(change.item) || change.item});
        if (change.kind === 'place') return queueItem('world',{kind:'place',x:change.x,y:change.y,z:change.z});
        if (change.kind === 'ignite') return queueItem('world',{kind:'ignite',id:change.id});
        return Promise.resolve(false);
    }
    async function say(text) {
        if (phase === 'offline') {
            if (text.toLowerCase() === '/help') {
                ui.notify('输入 /give @s 烟花棒，/give @s 锦冠礼花 1 特大，或 /give @s 飞天水母 1。年节小烟火：窜天猴、水母、陀螺、转轮、彩珠筒、鞭炮，使用标准规格。/give @s 混合礼花 1 超长 领取三分钟混合礼花。季节和天气可在设置中调整。');
                return true;
            }
            if (!text.startsWith('/')) { ui.notify('请输入以 / 开头的单机指令。'); return false; }
            const result = await onSoloCommand?.(text);
            ui.notify(typeof result === 'string' ? result : result?.notice || '指令无效，输入 /help 查看用法。');
            return typeof result === 'string' || result?.ok === true;
        }
        if (!connected()) return false;
        if (/^\/(?:season|weather)(?:\s|$)/i.test(text) && climateVersion<1) {
            ui.notify(climateUpgradeNotice);return false;
        }
        if (/^\/weather\s+live(?:\s|$)/i.test(text) && liveWeatherVersion<1) {
            ui.notify('房主升级到 3.1 后可同步海林实时天气。');return false;
        }
        if (/^\/gamemode(?:\s|$)/i.test(text) && gameModesVersion<1) {
            ui.notify('房主升级到 3.0 后可设置游戏模式。');return false;
        }
        if (/^\/give(?:\s|$)/i.test(text)) {
            const [, ,alias, ,size] = text.trim().split(/\s+/);
            const item = fireworkItem(alias,size);
            if (!item) { ui.notify('物品或规格无效，输入 /help 查看用法。'); return false; }
            const notice = itemUpgradeNotice(item);
            if (notice) { ui.notify(notice); return false; }
        }
        if (/^\/give(?:\s|$)/i.test(text) && (admin || itemsSupported)) return queueItem('say',{text});
        const at = generation;
        try {
            const result = await io.request('say', {token,text});
            if (generation !== at) return false;
            acceptGameMode(result);acceptInventory(result);
            acceptClimate(result);
            acceptSnowballs(result);
            if (result.notice) ui.notify(result.notice);
            schedule(); return true;
        } catch (error) {
            if (generation === at) ui.notify(error.message);
            return false;
        }
    }
    function sendWorld(change) {
        if (!connected()) return Promise.resolve(false);
        const at = generation;
        const fields = change.kind === 'door' ? {kind:'door', id:change.id, open:String(!!change.open)} :
            change.kind === 'board' ? {kind:'board', text:change.text || ''} : null;
        if (!fields) return Promise.resolve(false);
        const run = async () => {
            if (at !== generation || !connected()) return false;
            try {
                await io.request('world', {token,...fields});
                if (at === generation) schedule();
                return at === generation;
            } catch (error) {
                if (at === generation) { worldRevision = null; ui.notify(error.message); schedule(); }
                return false;
            }
        };
        queuedWorld = queuedWorld.then(run, run);
        return queuedWorld;
    }
    function setClimate(value) {
        if (!connected()) return Promise.resolve(false);
        if (!admin) {ui.notify('季节和天气由房主统一设置。');return Promise.resolve(false);}
        if (climateVersion<1) {ui.notify(climateUpgradeNotice);return Promise.resolve(false);}
        if (value?.weather==='live' && liveWeatherVersion<1) {
            ui.notify('房主升级到 3.1 后可同步海林实时天气。');return Promise.resolve(false);
        }
        const fields={};
        if (value?.season!==undefined) fields.season=value.season;
        if (value?.weather!==undefined) fields.weather=value.weather;
        if (!Object.keys(fields).length || fields.season!==undefined && !seasons.includes(fields.season) ||
            fields.weather!==undefined && !weathers.includes(fields.weather)) return Promise.resolve(false);
        const at=generation, session=token;
        const run=async()=>{
            if (!connected() || generation!==at || session!==token || !admin) return false;
            try {
                const reply=await io.request('climate',{token:session,...fields});
                if (generation!==at || session!==token) return false;
                acceptClimate(reply);acceptSnowballs(reply);schedule();return true;
            } catch (error) {if(generation===at)ui.notify(error.message);return false;}
        };
        queuedWorld=queuedWorld.then(run,run);return queuedWorld;
    }
    function publishLiveWeather(value) {
        if (!connected() || !admin || climateVersion<1 || liveWeatherVersion<1 || roomClimate?.weather!=='live')
            return Promise.resolve(false);
        const snapshot=normalizeLiveWeather(value,Date.now()+climateOffset);
        if (!snapshot || liveWeatherStatus(snapshot,Date.now()+climateOffset)==='unavailable') return Promise.resolve(false);
        if (JSON.stringify(snapshot)===roomLiveKey) return Promise.resolve(true);
        const at=generation,session=token;
        const run=async()=>{
            if (!connected() || !admin || generation!==at || session!==token || liveWeatherVersion<1 || roomClimate?.weather!=='live') return false;
            try {
                const reply=await io.request('live-weather',{token:session,...snapshot});
                if (generation!==at || session!==token || !connected()) return false;
                acceptClimate(reply);schedule();return true;
            } catch { return false; }
        };
        queuedWorld=queuedWorld.then(run,run);return queuedWorld;
    }
    function sendSnowballAction(change) {
        if (!connected() || snowballsVersion<1) return Promise.resolve(false);
        const kind=change?.kind || change?.action;
        if (!['create','claim','move','release'].includes(kind)) return Promise.resolve(false);
        if (snowballRelease && kind!=='release') return Promise.resolve(false);
        const fields={kind};
        if (kind!=='create') {
            if (kind==='release' && !change.id) fields.id='';
            else if (/^snow-\d{1,12}$/.test(change.id)) fields.id=change.id;
            else return Promise.resolve(false);
        }
        const endpoint=kind==='release' && [change.x,change.y,change.z].every(Number.isFinite) &&
            Math.abs(change.x)<=2048 && Math.abs(change.z)<=2048 && Math.abs(change.y)<=512;
        if (kind==='create' || kind==='move' || endpoint) {
            if (![change.x,change.y,change.z].every(Number.isFinite) || Math.abs(change.x)>2048 ||
                Math.abs(change.z)>2048 || Math.abs(change.y)>512) return Promise.resolve(false);
            fields.x=change.x;fields.y=change.y;fields.z=change.z;
            if (change.radius!==undefined) {
                if (!Number.isFinite(change.radius) || change.radius<.18 || change.radius>.85) {
                    if(kind!=='release')return Promise.resolve(false);
                } else fields.radius=change.radius;
            }
        }
        const at=generation,session=token;
        if (snowballFlight) {
            // One network move only; a menu/teleport release may wait behind it.
            // Keep at most that single release rather than a stale movement queue.
            if (kind!=='release') return Promise.resolve(false);
            if (snowballRelease) return snowballRelease;
            const flight=snowballFlight;
            const pending=flight.then(()=>generation===at && session===token ? sendSnowballAction(fields) : false,
                ()=>false);
            snowballRelease=pending;
            pending.finally(()=>{if(snowballRelease===pending)snowballRelease=null;});
            return pending;
        }
        const request=(async()=>{
            try {
                const reply=await io.request('snowball',{token:session,...fields});
                if (generation!==at || session!==token || !connected()) return false;
                acceptSnowballs(reply);schedule();return true;
            } catch (error) {
                if (generation===at && session===token && kind!=='move') ui.notify(error.message);
                return false;
            } finally {
                if(generation===at && session===token)snowballFlight=null;
            }
        })();
        snowballFlight=request;return request;
    }
    function setGameMode(mode,target='@s') {
        if (!connected()) return Promise.resolve(false);
        if (!admin) {ui.notify('游戏模式由房主设置。');return Promise.resolve(false);}
        if (gameModesVersion<1) {ui.notify('房主升级到 3.0 后可设置游戏模式。');return Promise.resolve(false);}
        if (!gameModes.includes(mode) || !/^(?:@s|@p|#?\d{1,12})$/.test(String(target))) return Promise.resolve(false);
        const at=generation,session=token;
        const run=async()=>{
            if (!connected() || generation!==at || session!==token || !admin) return false;
            try {
                const reply=await io.request('gamemode',{token:session,mode,target});
                if (generation!==at || session!==token) return false;
                acceptGameMode(reply);acceptInventory(reply);acceptSnowballs(reply);schedule();return true;
            } catch (error) {if(generation===at)ui.notify(error.message);return false;}
        };
        queuedWorld=queuedWorld.then(run,run);return queuedWorld;
    }
    function setForeground(value) {
        if (foreground === !!value) return;
        foreground = !!value;
        if (foreground) schedule(); else { clearTimeout(timer); timer = 0; }
    }
    window.addEventListener('yhg-lan-ready', render);
    window.addEventListener('pagehide', event => {
        setForeground(false);
        if (!event.persisted && token && !isApp) io.request('leave', {token}, true).catch(() => {});
    });
    document.addEventListener('keydown', event => {
        if (!started || (!connected() && (phase !== 'offline' || event.key !== '/')) || document.documentElement.dataset.overlay || document.hidden || event.defaultPrevented ||
            event.isComposing || event.keyCode === 229 || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || '') || event.target?.isContentEditable) return;
        if (event.code !== 'KeyT' && event.key !== '/') return;
        event.preventDefault(); onPanel('chat');
        if (event.key === '/') ui.primeCommand();
    });
    render();
    return {setOpen:ui.setOpen, disconnect, setForeground, sendWorld, sendItemAction,sendSnowballAction,setGameMode,
        isConnected:connected, isHost:() => connected() && admin,
        hasClimateSupport:() => connected() && climateVersion>=1,
        hasLiveWeatherSupport:() => connected() && climateVersion>=1 && liveWeatherVersion>=1,
        hasSnowballSupport:() => connected() && snowballsVersion>=1,
        canParkMultipleSnowballs:() => connected() && snowballsVersion>=2,
        hasGameModeSupport:() => connected() && gameModesVersion>=1,
        getClimate:() => roomClimate ? {...roomClimate,...(roomClimate.live ? {live:{...roomClimate.live}} : {})} : null, setClimate, publishLiveWeather,
        setTime:mode => ['real','day','night','cycle'].includes(mode) ? say('/time ' + mode) : Promise.resolve(false),
        status:() => ({phase,connected:connected(),admin,id,room,peers:peers.length,mode:roomGameMode || 'normal'}),
        start() {
            if (started) return;
            started = true;
            if (isApp || !sameWeb()) return;
            const u = new URL(location.href);
            const supplied = new URLSearchParams(u.hash.slice(1)).get('host');
            const guest = u.searchParams.get('join') === '1';
            hostKey = supplied || (!guest ? readPreference('sessionStorage', hostTag) : '');
            if (guest && !supplied) remember('sessionStorage', hostTag, '');
            const hint = u.searchParams.get('invite');
            if (hostKey && /^(?:127\.|localhost$|\[::1\]$)/i.test(u.hostname) &&
                /^\d{1,3}(\.\d{1,3}){3}$/.test(hint || '') && !hint.startsWith('127.')) {
                try { desktopInvite = parseRoomAddress(u.protocol + '//' + hint + (u.port ? ':' + u.port : ''), true); }
                catch { /* Ignore a malformed launcher hint. */ }
            }
            if (supplied) {
                remember('sessionStorage', hostTag, supplied);
                u.hash = ''; history.replaceState(null,'',u.href);
            }
            if (hostKey || guest) join(false, location.origin);
        }};
}
