import {fireworkItems, fireworkDuration, fireworkItem, isFireworkBox, aerialShapes, noveltyShapes, canonicalFireworkItem} from './firework-items.js';
import {crestPaths} from './crest-outline.js';

const key = 'yhg.handItems.v1';
const names = {none:'空手', sparkler:'烟花棒',
    ...Object.fromEntries(Object.entries(fireworkItems).map(([id,spec]) => [id,spec.name]))};
const boxItems = Object.keys(fireworkItems);
const slots = ['none','sparkler','firework_box','aerial'];
const maxBoxes = 32;
const icons = {
    none:'<path d="M6 13.2v-6a1.35 1.35 0 0 1 2.7 0v4-6a1.35 1.35 0 0 1 2.7 0v5.5-6.8a1.35 1.35 0 0 1 2.7 0v7-5.4a1.35 1.35 0 0 1 2.7 0v8.7l1.3-2.1c1.1-1.8 3-.6 2.2.9l-2.5 5.2c-1.1 2.2-3.1 3.7-5.6 3.7-2.4 0-4.1-1-5.4-3.2l-3.1-4.6c-1-1.5.6-2.9 1.8-1.8L7 14"/>',
    sparkler:'<path d="m3.5 21 10-12m1.5-3-.3-3m3.8 3.4 2-1.8m-3.1 5 3.4.4m-6.2 2.7 1 2.5m-6-8.6-2-.8"/><circle cx="15" cy="8.6" r="1.5"/>',
    firework_box:'<path d="m3.5 8 8.5-4 8.5 4-8.5 4zm0 0v10L12 22l8.5-4V8M12 12v10M8 6l8.5 4v3"/><path d="m5.8 11.4 3.2 1.5"/>',
    sphere:'<circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M12 8v8m-4-4h8"/>',
    heart:'<path d="M12 20S3 14.2 3 8.9C3 3.8 9.5 3.2 12 7.5c2.5-4.3 9-3.7 9 1.4C21 14.2 12 20 12 20Z"/>',
    star:'<path d="m12 2.6 2.9 6 6.6 1-4.8 4.6 1.1 6.6-5.8-3.1-5.8 3.1 1.1-6.6L2.5 9.6l6.6-1Z"/>',
    pistil:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>',
    brocade:'<path d="M12 3C3 4 1 11 4 20M12 3C6 5 5 13 8 22M12 3v19M12 3c6 2 7 10 4 19M12 3c9 1 11 8 8 17"/>',
    strobe:'<path d="m12 1 1.7 7.3L21 10l-7.3 1.7L12 19l-1.7-7.3L3 10l7.3-1.7ZM4 2v4M2 4h4m13 12v6m-3-3h6"/>',
    fish:'<path d="M3 8c4-8 9 9 16 0m-2-3 3 3-3 3M3 16c4 8 9-9 16 0m-2-3 3 3-3 3"/>',
    rocket:'<path d="m12 2 4 6v9H8V8Zm0 15v5m-4-8-4 4h4m8-4 4 4h-4M8 9h8"/>',
    jellyfish:'<path d="M3 11a9 9 0 0 1 18 0ZM6 12c-4 5 5 6 0 10m6-10c-4 5 4 6 0 10m6-10c-4 5 5 6 0 10"/>',
    groundspinner:'<path d="M20 8a8 8 0 1 0 0 8m0-13v5h-5M6 18l4-4m4-4 4-4"/><circle cx="12" cy="12" r="3"/>',
    wheel:'<circle cx="12" cy="10" r="7"/><path d="M12 3v14M5 10h14m-12-5 10 10m0-10L7 15m5 2v5m-5 0h10"/>',
    candle:'<path d="M9 12h6v10H9Zm3-3V2m-5 4 2 2m8-2-2 2"/><circle cx="12" cy="5" r="1.3"/>',
    crackers:'<path d="M12 2v20M4 5h6v4H4Zm10 2h6v4h-6ZM4 13h6v4H4Zm10 2h6v4h-6Z"/>',
    blessing:'<text x="12" y="17" text-anchor="middle" fill="currentColor" stroke="none" font-size="15" font-weight="700" font-family="system-ui,sans-serif">福</text>',
    medley:'<path d="m7 2 1.5 4.5L13 8l-4.5 1.5L7 14 5.5 9.5 1 8l4.5-1.5ZM17 10l1.4 4.6L23 16l-4.6 1.4L17 22l-1.4-4.6L11 16l4.6-1.4ZM17 2v4m-2-2h4"/>',
    year2027:'<text x="12" y="16" text-anchor="middle" fill="currentColor" stroke="none" font-size="8.1" font-weight="750" font-family="system-ui,sans-serif">2027</text><path d="M12 2v3M4 4l2 2m12 0 2-2M3 11H1m22 0h-2M5 20l2-2m10 0 2 2"/>',
    crest:crestPaths.map(path => '<polyline points="' +
        path.map(([x,y]) => (12+x*10).toFixed(3)+','+(12-y*10).toFixed(3)).join(' ') +
        '" fill="none" stroke="currentColor" stroke-width=".8"/>').join(''),
};

function inventory(value, allowVirtual=true) {
    const mode=allowVirtual && ['normal','infinite','spectator'].includes(value?.mode)?value.mode:'normal';
    if (mode==='infinite' && value?.infinite===true) {
        const held=canonicalFireworkItem(value?.held);
        return {sparkler:true,...Object.fromEntries(boxItems.map(item=>[item,64])),
            held:held==='sparkler' || isFireworkBox(held)?held:'none',mode,infinite:true};
    }
    const sparkler = value?.sparkler === true;
    const result = {sparkler,mode,infinite:false};
    let room = 64;
    for (const item of boxItems) {
        const old = item.startsWith('aerial_sphere') ? value?.[item.replace('aerial_sphere','aerial_ring')] : 0;
        const retired = Number.isInteger(old) ? Math.max(0,old) : 0;
        const current = Number.isInteger(value?.[item]) ? Math.max(0,value[item]) : 0;
        const count = Math.min(room,current + retired);
        result[item] = count; room -= count;
    }
    const held = canonicalFireworkItem(value?.held);
    result.held = mode==='spectator'?'none':value?.held === 'sparkler' && sparkler ? 'sparkler' :
        isFireworkBox(held) && result[held] ? held : 'none';
    return result;
}

function readSolo() {
    let raw;
    try { raw = JSON.parse(localStorage.getItem(key)); } catch { /* Works without storage. */ }
    const boxes = Array.isArray(raw?.boxes) ? raw.boxes.map(migrateBox).filter(box => typeof box?.id === 'string' &&
        [box.x,box.y,box.z,box.litAt].every(Number.isFinite) && box.litAt >= 0 &&
        (!box.shape || box.shape === 'fountain' || box.shape === 'medley' || aerialShapes.includes(box.shape) || noveltyShapes.includes(box.shape)) &&
        (!box.litAt || box.litAt + fireworkDuration(box) > Date.now())).slice(0,maxBoxes) : [];
    return {inventory:inventory(raw?.inventory,false), boxes};
}

function migrateBox(box) {
    return box?.shape === 'ring' ? {...box,shape:'sphere'} :
        noveltyShapes.includes(box?.shape) ? {...box,size:'standard'} : box;
}

export function createHeldItems({controller, engine, sendRoomAction, wake, bindTouchButton}) {
    const solo = readSolo();
    let soloMode='normal';
    const soloInfinite=inventory({mode:'infinite',infinite:true,held:'none'});
    const soloSpectator=inventory({mode:'spectator',held:'none'});
    let roomInventory = null, roomBoxes = null, clockOffset = 0;
    const empty = inventory(null);
    const inRoom = () => roomInventory !== null || roomBoxes !== null;
    const bag = () => inRoom() ? roomInventory || empty :
        soloMode==='infinite'?soloInfinite:soloMode==='spectator'?soloSpectator:solo.inventory;
    const boxes = () => inRoom() ? roomBoxes || [] : solo.boxes;
    const hud = document.getElementById('hud');
    const bar = document.createElement('div');
    bar.id = 'hand-items'; bar.hidden = true;
    bar.setAttribute('role','group'); bar.setAttribute('aria-label','手持物品');
    const hint = document.createElement('div');
    hint.id = 'hand-item-hint'; hint.hidden = true; hint.setAttribute('role','status');
    hud.append(bar,hint);
    const buttons = new Map();
    let selectedAerial = 'aerial_sphere', optionKey = '';
    for (const [i,item] of slots.entries()) {
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.handItem = item;
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            (icons[item] || icons.sphere) + '</svg><span></span>';
        button.title = (names[item] || '升空礼花') + '（' + (i+1) + '）';
        button.addEventListener('click', () => {
            if (!controller.enabled) return;
            equip(item === 'aerial' ? selectedAerial : item);
            controller.domElement?.focus?.({preventScroll:true});
        });
        bindTouchButton?.(button);
        bar.append(button); buttons.set(item,button);
    }
    const aerialChoice = document.createElement('select');
    aerialChoice.id = 'hand-aerial-choice'; aerialChoice.hidden = true;
    aerialChoice.setAttribute('aria-label','选择礼花形状与规格');
    aerialChoice.addEventListener('change', () => {
        if (!controller.enabled) return;
        const item = aerialChoice.value;
        if (!isFireworkBox(item) || fireworkItems[item].shape === 'fountain' || !bag()[item]) return;
        selectedAerial = item; equip(item); present();
        controller.domElement?.focus?.({preventScroll:true});
    });
    bar.append(aerialChoice);
    let busy = null, busyTimer, hintTimer, nextExpiry = Infinity, sequence = 0;
    let lastHeld, lastBoxes, lastOffset, wasRoom = false;
    const tips = new Set();
    function message(text) {
        clearTimeout(hintTimer); hint.textContent = text; hint.hidden = false;
        hintTimer = setTimeout(() => { hint.hidden = true; }, 3700);
    }
    function persist() {
        try { localStorage.setItem(key,JSON.stringify(solo)); } catch { /* Keep this session's items. */ }
    }
    function present(notify=true) {
        const own = bag(), list = boxes(), offset = inRoom() ? clockOffset : 0;
        if (wasRoom !== inRoom()) {
            wasRoom = inRoom(); tips.clear(); clearTimeout(hintTimer); hint.hidden = true;
        }
        const handChanged = lastHeld !== own.held;
        if (handChanged) {
            lastHeld = own.held;
            engine.setHeldItem(own.held);
        }
        if (list !== lastBoxes || offset !== lastOffset) {
            if (list !== lastBoxes) controller.setPlacedFireworks?.(list);
            lastBoxes = list; lastOffset = offset;
            engine.setFireworkBoxes(list, offset);
            nextExpiry = Infinity;
            if (!inRoom()) for (const b of list) if (b.litAt) nextExpiry = Math.min(nextExpiry,b.litAt + fireworkDuration(b));
        }
        const aerials = boxItems.filter(item => fireworkItems[item].shape !== 'fountain' && own[item]);
        if (aerials.includes(own.held)) selectedAerial = own.held;
        else if (!aerials.includes(selectedAerial) && aerials.length) selectedAerial = aerials[0];
        bar.hidden = own.mode==='spectator' || !own.sparkler && !boxItems.some(item => own[item]);
        for (const [slot, button] of buttons) {
            const item = slot === 'aerial' ? selectedAerial : slot;
            button.hidden = slot === 'aerial' ? !aerials.length : item !== 'none' && !own[item];
            button.disabled = Boolean(busy);
            button.setAttribute('aria-pressed', String(item === own.held));
            button.setAttribute('aria-label', isFireworkBox(item) ? names[item] + (own.infinite?'，无限':'，余 ' + own[item] + ' 个') : names[item]);
            button.title = names[item] + '（' + (slots.indexOf(slot)+1) + '）';
            if (slot === 'aerial') button.firstElementChild.innerHTML = icons[fireworkItems[item].shape];
            const count = button.lastElementChild;
            count.hidden = !isFireworkBox(item); count.textContent = count.hidden ? '' : own.infinite?'∞':String(own[item]);
        }
        const options = aerials.map(item => item + ':' + (own.infinite?'∞':own[item])).join(',');
        if (options !== optionKey) {
            optionKey = options;
            const elements = aerials.map(item => {
                const option = document.createElement('option');
                option.value = item; option.textContent = names[item] + ' ×' + (own.infinite?'∞':own[item]);
                return option;
            });
            aerialChoice.replaceChildren(...elements);
        }
        aerialChoice.value = selectedAerial;
        aerialChoice.hidden = aerials.length < 2;
        aerialChoice.disabled = Boolean(busy);
        if (notify) wake?.();
    }
    function endPending() {
        clearTimeout(busyTimer); busy = null;
    }
    function reconcile() {
        if (!busy) return;
        const {change} = busy, own = bag(), list = boxes();
        if ((change.kind === 'equip' && own.held === change.item) ||
            (change.kind === 'place' && list.some(b => Math.hypot(b.x-change.x,b.z-change.z)<.15)) ||
            (change.kind === 'ignite' && !list.some(b => b.id === change.id && !b.litAt))) endPending();
    }
    function submit(change) {
        if (busy) return false;
        const pending = {change};
        busy = pending; present();
        Promise.resolve().then(() => sendRoomAction(change)).then(ok => {
            if (busy !== pending) return;
            if (!ok) endPending();
            else {
                reconcile();
                if (busy) busyTimer = setTimeout(() => { if (busy === pending) {endPending();present();} }, 5000);
            }
            present();
        }).catch(() => {
            if (busy !== pending) return;
            endPending(); present(); message('房间未收到操作，请再试一次。');
        });
        return true;
    }
    function equip(item) {
        const own = bag();
        if (own.mode==='spectator') return false;
        if (busy || own.held === item || (item !== 'none' && !own[item])) return false;
        if (inRoom()) return submit({kind:'equip',item});
        own.held = item; persist(); present(); showEquipTip(item); return true;
    }
    function showEquipTip(item) {
        if (item === 'none' || tips.has(item)) return;
        tips.add(item);
        message(item === 'sparkler' ? '靠近已放下的烟花箱，可以点燃。' : '走到室外空地，面朝要放置的位置。');
    }
    document.addEventListener('keydown', event => {
        if (!controller.enabled || event.defaultPrevented || event.repeat || event.isComposing ||
            event.altKey || event.ctrlKey || event.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName) ||
            event.target?.isContentEditable) return;
        const idx = ['Digit1','Digit2','Digit3','Digit4'].indexOf(event.code);
        const item = slots[idx] === 'aerial' ? selectedAerial : slots[idx];
        if (idx >= 0 && equip(item)) event.preventDefault();
    });
    function update() {
        if (nextExpiry > Date.now()) return;
        solo.boxes = solo.boxes.filter(b => !b.litAt || b.litAt + fireworkDuration(b) > Date.now());
        persist(); present();
    }
    function spot() {
        const p = controller.position, yaw = controller.yaw;
        const x = p.x + Math.sin(yaw)*1.28, z = p.z - Math.cos(yaw)*1.28;
        if (boxes().length >= maxBoxes || boxes().some(b => Math.hypot(b.x-x,b.z-z) < .72)) return null;
        return controller.outdoorPlacementAt(x,z);
    }
    function nearby() {
        const p = controller.position;
        if (!controller.grounded || controller.indoor) return null;
        let best = null, distance = 2.5;
        for (const b of boxes()) {
            if (b.litAt || Math.abs(b.y-p.y)>1) continue;
            const d = Math.hypot(b.x-p.x,b.z-p.z);
            if (d > distance || !controller.hasLineOfSight({x:p.x,y:p.y+.55,z:p.z},{x:b.x,y:b.y+.24,z:b.z})) continue;
            distance = d; best = b;
        }
        return best;
    }
    function candidate() {
        const own = bag();
        if (own.mode==='spectator') return null;
        if (own.held === 'sparkler') {
            const b = nearby();
            if (b) {
                const item = boxItems.find(item => fireworkItems[item].shape === (b.shape || 'fountain') &&
                    (fireworkItems[item].size || 'medium') === (b.size || 'medium'));
                return {id:'ignite-'+b.id,kind:'ignite',name:'烟花棒',
                    action:'点燃' + (names[item] || '烟花箱'),busy:Boolean(busy)};
            }
        }
        if (isFireworkBox(own.held) && spot())
            return {id:'place-box',kind:'place',name:own.infinite?'无限物资':'剩余 '+own[own.held]+' 个',action:'放置'+names[own.held],busy:Boolean(busy)};
        return null;
    }
    function interact(id) {
        if (busy) return false;
        const own = bag();
        if (own.mode==='spectator') return false;
        if (id === 'place-box' && isFireworkBox(own.held) && own[own.held] > 0) {
            const ground = spot();
            if (!ground) return false;
            if (inRoom()) return submit({kind:'place',...ground});
            const spec = fireworkItems[own.held];
            solo.boxes = [...solo.boxes, {id:'local-'+Date.now().toString(36)+'-'+(++sequence),
                ...ground,litAt:0,shape:spec.shape,...(spec.size ? {size:spec.size} : {})}];
            if (!own.infinite && --own[own.held] === 0) own.held = 'none';
        } else if (own.held === 'sparkler') {
            const b = nearby();
            if (!b || id !== 'ignite-'+b.id) return false;
            if (inRoom()) return submit({kind:'ignite',id:b.id});
            solo.boxes = solo.boxes.map(box => box === b ? {...box,litAt:Date.now()} : box);
        } else return false;
        persist(); present(); return true;
    }
    function command(raw) {
        if (inRoom()) return {ok:false,notice:'联机物品由房主发放。'};
        const [verb,target,alias,amount,size,...extra] = String(raw).trim().split(/\s+/);
        const item = fireworkItem(alias,size);
        const quantity = amount === undefined ? 1 : /^\d{1,2}$/.test(amount) ? Number(amount) : 0;
        if (verb?.toLowerCase() !== '/give' || !['@s','@p','1','#1'].includes(target) || (!isFireworkBox(item) && item !== 'sparkler') ||
            quantity<1 || quantity>64 || extra.length || (item==='sparkler' && quantity!==1))
            return {ok:false,notice:'用法：/give @s 烟花棒，/give @s 祝福礼花 1 特大，/give @s 混合礼花 1 超长，或 /give @s 飞天水母 1。年节小烟火使用固定标准规格。'};
        const own = solo.inventory;
        if (soloMode==='infinite') return {ok:true,notice:'无限模式已拥有全部物品，可直接在物品栏选择。'};
        if (soloMode==='spectator') return {ok:false,notice:'请先离开旁观模式再领取物品。'};
        if (item === 'sparkler' && own.sparkler) return {ok:true,notice:'你已经有一支永久闪烁的烟花棒。'};
        if (isFireworkBox(item) && boxItems.reduce((sum,box) => sum+own[box],0)+quantity>64)
            return {ok:false,notice:'烟花箱与各类礼花合计最多携带 64 个。'};
        if (item === 'sparkler') own.sparkler = true;
        else own[item] += quantity;
        persist(); present();
        return {ok:true,notice: item === 'sparkler' ? '已获得烟花棒，回到校园后可在物品栏选中。' :
            '已获得 '+quantity+' 个'+names[item]+'，回到校园后可在物品栏选中。'};
    }
    function setRoomInventory(value) {
        const before = bag().held, requested = busy?.change.kind === 'equip';
        roomInventory = value == null ? null : inventory(value);
        if (value == null) endPending(); else reconcile();
        present();
        if (requested && before !== bag().held) showEquipTip(bag().held);
    }
    function setRoomBoxes(value, offsetMs=0) {
        roomBoxes = Array.isArray(value) ? value.map(migrateBox) : null;
        clockOffset = Number.isFinite(offsetMs) ? offsetMs : 0;
        if (roomBoxes == null) endPending(); else reconcile();
        present();
    }
    function setGameMode(value) {
        if (!['normal','infinite','spectator'].includes(value)) return false;
        // Room inventory metadata is authoritative; never rewrite the solo bag
        // with a host's mode or with the virtual all-items presentation.
        if (!inRoom()) soloMode=value;
        endPending();present();return true;
    }
    present(false);
    return {candidate,interact,command,setRoomInventory,setRoomBoxes,setGameMode,update,
        status:() => ({...bag(), room:inRoom(), boxes:boxes().map(b=>({...b}))})};
}
