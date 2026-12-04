const key = 'yhg.handItems.v1';
const names = {none:'空手', sparkler:'烟花棒', firework_box:'烟花箱'};
const slots = ['none','sparkler','firework_box'];
const burstMs = 6000;
const maxBoxes = 32;
const icons = {
    none:'<path d="M6 13.2v-6a1.35 1.35 0 0 1 2.7 0v4-6a1.35 1.35 0 0 1 2.7 0v5.5-6.8a1.35 1.35 0 0 1 2.7 0v7-5.4a1.35 1.35 0 0 1 2.7 0v8.7l1.3-2.1c1.1-1.8 3-.6 2.2.9l-2.5 5.2c-1.1 2.2-3.1 3.7-5.6 3.7-2.4 0-4.1-1-5.4-3.2l-3.1-4.6c-1-1.5.6-2.9 1.8-1.8L7 14"/>',
    sparkler:'<path d="m3.5 21 10-12m1.5-3-.3-3m3.8 3.4 2-1.8m-3.1 5 3.4.4m-6.2 2.7 1 2.5m-6-8.6-2-.8"/><circle cx="15" cy="8.6" r="1.5"/>',
    firework_box:'<path d="m3.5 8 8.5-4 8.5 4-8.5 4zm0 0v10L12 22l8.5-4V8M12 12v10M8 6l8.5 4v3"/><path d="m5.8 11.4 3.2 1.5"/>',
};

function inventory(value) {
    const sparkler = value?.sparkler === true;
    const count = Number.isInteger(value?.firework_box) ? Math.max(0,Math.min(64,value.firework_box)) : 0;
    const held = value?.held === 'sparkler' && sparkler ? 'sparkler' :
        value?.held === 'firework_box' && count ? 'firework_box' : 'none';
    return {sparkler, firework_box:count, held};
}

function readSolo() {
    let raw;
    try { raw = JSON.parse(localStorage.getItem(key)); } catch { /* Works without storage. */ }
    const boxes = Array.isArray(raw?.boxes) ? raw.boxes.filter(box => typeof box?.id === 'string' &&
        [box.x,box.y,box.z,box.litAt].every(Number.isFinite) && box.litAt >= 0 &&
        (!box.litAt || box.litAt + burstMs > Date.now())).slice(0,maxBoxes) : [];
    return {inventory:inventory(raw?.inventory), boxes};
}

export function createHeldItems({controller, engine, sendRoomAction, wake, bindTouchButton}) {
    const solo = readSolo();
    let roomInventory = null, roomBoxes = null, clockOffset = 0;
    const empty = inventory(null);
    const inRoom = () => roomInventory !== null || roomBoxes !== null;
    const bag = () => inRoom() ? roomInventory || empty : solo.inventory;
    const boxes = () => inRoom() ? roomBoxes || [] : solo.boxes;
    const hud = document.getElementById('hud');
    const bar = document.createElement('div');
    bar.id = 'hand-items'; bar.hidden = true;
    bar.setAttribute('role','group'); bar.setAttribute('aria-label','手持物品');
    const hint = document.createElement('div');
    hint.id = 'hand-item-hint'; hint.hidden = true; hint.setAttribute('role','status');
    hud.append(bar,hint);
    const buttons = new Map();
    for (const [i,item] of slots.entries()) {
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.handItem = item;
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            icons[item] + '</svg><span></span>';
        button.title = names[item] + '（' + (i+1) + '）';
        button.addEventListener('click', () => {
            if (!controller.enabled) return;
            equip(item);
            controller.domElement?.focus?.({preventScroll:true});
        });
        bindTouchButton?.(button);
        bar.append(button); buttons.set(item,button);
    }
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
            if (!inRoom()) for (const b of list) if (b.litAt) nextExpiry = Math.min(nextExpiry,b.litAt + burstMs);
        }
        bar.hidden = !own.sparkler && !own.firework_box;
        for (const [item, button] of buttons) {
            button.hidden = item !== 'none' && !own[item];
            button.disabled = Boolean(busy);
            button.setAttribute('aria-pressed', String(item === own.held));
            button.setAttribute('aria-label', item === 'firework_box' ? '烟花箱，余 ' + own.firework_box + ' 个' : names[item]);
            const count = button.lastElementChild;
            count.hidden = item !== 'firework_box'; count.textContent = count.hidden ? '' : String(own.firework_box);
        }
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
        const idx = ['Digit1','Digit2','Digit3'].indexOf(event.code);
        if (idx >= 0 && equip(slots[idx])) event.preventDefault();
    });
    function update() {
        if (nextExpiry > Date.now()) return;
        solo.boxes = solo.boxes.filter(b => !b.litAt || b.litAt + burstMs > Date.now());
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
        if (own.held === 'sparkler') {
            const b = nearby();
            if (b) return {id:'ignite-'+b.id,kind:'ignite',name:'烟花棒',action:'点燃烟花箱',busy:Boolean(busy)};
        }
        if (own.held === 'firework_box' && spot())
            return {id:'place-box',kind:'place',name:'剩余 '+own.firework_box+' 个',action:'放置烟花箱',busy:Boolean(busy)};
        return null;
    }
    function interact(id) {
        if (busy) return false;
        const own = bag();
        if (id === 'place-box' && own.held === 'firework_box' && own.firework_box > 0) {
            const ground = spot();
            if (!ground) return false;
            if (inRoom()) return submit({kind:'place',...ground});
            solo.boxes = [...solo.boxes, {id:'local-'+Date.now().toString(36)+'-'+(++sequence),...ground,litAt:0}];
            if (--own.firework_box === 0) own.held = 'none';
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
        const [verb,target,alias,amount,...extra] = String(raw).trim().split(/\s+/);
        const item = {sparkler:'sparkler','烟花棒':'sparkler',firework_box:'firework_box','烟花箱':'firework_box'}[alias?.toLowerCase()];
        const quantity = amount === undefined ? 1 : /^\d{1,2}$/.test(amount) ? Number(amount) : 0;
        if (verb?.toLowerCase() !== '/give' || !['@s','@p','1','#1'].includes(target) || !slots.slice(1).includes(item) ||
            quantity<1 || quantity>64 || extra.length || (item==='sparkler' && quantity!==1))
            return {ok:false,notice:'用法：/give @s 烟花棒 或 /give @s 烟花箱 3（1–64 个）。'};
        const own = solo.inventory;
        if (item === 'sparkler' && own.sparkler) return {ok:true,notice:'你已经有一支永久闪烁的烟花棒。'};
        if (item === 'firework_box' && own.firework_box+quantity>64) return {ok:false,notice:'每人最多携带 64 个烟花箱。'};
        if (item === 'sparkler') own.sparkler = true;
        else own.firework_box += quantity;
        persist(); present();
        return {ok:true,notice: item === 'sparkler' ? '已获得烟花棒，回到校园后可在物品栏选中。' : '已获得 '+quantity+' 个烟花箱，回到校园后可在物品栏选中。'};
    }
    function setRoomInventory(value) {
        const before = bag().held, requested = busy?.change.kind === 'equip';
        roomInventory = value == null ? null : inventory(value);
        if (value == null) endPending(); else reconcile();
        present();
        if (requested && before !== bag().held) showEquipTip(bag().held);
    }
    function setRoomBoxes(value, offsetMs=0) {
        roomBoxes = Array.isArray(value) ? value : null;
        clockOffset = Number.isFinite(offsetMs) ? offsetMs : 0;
        if (roomBoxes == null) endPending(); else reconcile();
        present();
    }
    present(false);
    return {candidate,interact,command,setRoomInventory,setRoomBoxes,update,
        status:() => ({...bag(), room:inRoom(), boxes:boxes().map(b=>({...b}))})};
}
