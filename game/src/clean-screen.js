const controls = '#joystick, #touch-jump, #touch-descend, #flight-down';
const interactive = 'button, a, input, select, textarea, [role="button"], [tabindex]';
const editing = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog[open], [role="dialog"]';

// This hides presentation only: the game continues to render and its movement,
// camera, jump and flight controls remain available without painted controls.
export function createCleanScreen({canToggle = () => true, onChange = () => {}} = {}) {
    const root = document.documentElement, game = document.getElementById('game');
    const hud = document.getElementById('hud'), canvas = document.getElementById('scene');
    const button = document.getElementById('clean-screen-toggle');
    const notice = document.createElement('div');
    notice.id = 'clean-screen-hint';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.textContent = '即将隐藏界面；在画面中部双指轻点，或按 H 恢复。';
    notice.hidden = true;
    game.append(notice);
    let hidden = false, pending = false, disposed = false, hintTimer = null;
    const inertBefore = new Map(), listeners = [], touches = new Map();
    let gesture = null;
    const allowed = node => !!node?.closest?.(controls);
    const editable = node => !!node?.closest?.(editing);
    function available() {
        if (disposed || document.hidden) return false;
        try { return Boolean(canToggle()); } catch { return false; }
    }
    function listen(target, type, fn, options = false) {
        target.addEventListener(type, fn, options);
        listeners.push([target, type, fn, options]);
    }
    function clearGesture() { touches.clear(); gesture = null; }
    function gateControls() {
        for (const node of hud.querySelectorAll(interactive)) {
            if (allowed(node) || inertBefore.has(node)) continue;
            inertBefore.set(node, Boolean(node.inert));
            node.inert = true;
        }
    }
    function cancelHint() {
        if (hintTimer !== null) clearTimeout(hintTimer);
        hintTimer = null;
        pending = false;
        notice.hidden = true;
    }
    function restore() {
        cancelHint();
        clearGesture();
        delete root.dataset.cleanScreen;
        button.setAttribute('aria-pressed', 'false');
        for (const [node, value] of inertBefore) node.inert = value;
        inertBefore.clear();
        if (!hidden) return false;
        hidden = false;
        onChange(false);
        return true;
    }
    function hide() {
        cancelHint();
        if (!available()) return false;
        hidden = true;
        root.dataset.cleanScreen = 'true';
        button.setAttribute('aria-pressed', 'true');
        gateControls();
        canvas.focus({preventScroll:true});
        onChange(true);
        return true;
    }
    function toggle() {
        if (disposed) return false;
        if (hidden || pending) { restore(); return true; }
        if (!available()) return false;
        pending = true;
        notice.hidden = false;
        hintTimer = setTimeout(hide, 1000);
        return true;
    }
    listen(button, 'click', toggle);
    listen(document, 'keydown', event => {
        if ((event.code !== 'KeyH' && event.key?.toLowerCase() !== 'h') || event.repeat ||
            event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || editable(event.target)) return;
        if (!hidden && !pending && !available()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        toggle();
    }, true);
    function gatePointer(event) {
        if (hidden && hud.contains(event.target) && !allowed(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }
    listen(document, 'pointerdown', gatePointer, {capture:true, passive:false});
    listen(document, 'click', gatePointer, true);
    listen(document, 'contextmenu', gatePointer, true);
    listen(document, 'pointerdown', event => {
        if (!hidden || event.pointerType !== 'touch') return;
        const now = performance.now();
        const point = {x:event.clientX, y:event.clientY, time:now};
        // A stick-plus-jump input must not be mistaken for the restore gesture.
        const eligible = event.target === canvas && !editable(event.target);
        if (!touches.size) gesture = eligible ? {start:now, valid:true, points:new Map()} : null;
        touches.set(event.pointerId, point);
        if (!gesture) return;
        gesture.points.set(event.pointerId, point);
        if (!eligible || touches.size > 2 || now-gesture.start > 160) gesture.valid = false;
        if (gesture.points.size === 2) {
            const [a,b] = gesture.points.values();
            gesture.distance = Math.hypot(a.x-b.x,a.y-b.y);
        }
    }, {capture:true, passive:true});
    listen(document, 'pointermove', event => {
        const point = touches.get(event.pointerId);
        if (!point || !gesture) return;
        point.currentX = event.clientX; point.currentY = event.clientY;
        if (Math.hypot(event.clientX-point.x,event.clientY-point.y) > 12) gesture.valid = false;
        if (gesture.points.size === 2) {
            const [a,b] = gesture.points.values();
            const distance = Math.hypot((a.currentX??a.x)-(b.currentX??b.x),(a.currentY??a.y)-(b.currentY??b.y));
            if (Math.abs(distance-gesture.distance) > 10) gesture.valid = false;
        }
    }, {capture:true, passive:true});
    function endTouch(event, cancelled) {
        if (!touches.has(event.pointerId)) return;
        const point = touches.get(event.pointerId);
        point.currentX = event.clientX; point.currentY = event.clientY;
        if (gesture && (cancelled || Math.hypot(event.clientX-point.x,event.clientY-point.y) > 12)) gesture.valid = false;
        if (gesture?.points.size === 2) {
            const [a,b] = gesture.points.values();
            const distance = Math.hypot((a.currentX??a.x)-(b.currentX??b.x),(a.currentY??a.y)-(b.currentY??b.y));
            if (Math.abs(distance-gesture.distance) > 10) gesture.valid = false;
        }
        touches.delete(event.pointerId);
        if (touches.size) return;
        const valid = gesture?.valid && gesture.points.size === 2 && performance.now()-gesture.start <= 360;
        clearGesture();
        if (valid && hidden) {
            // Let pointer-up reach the controller/stick so their captures clear.
            if (event.cancelable) event.preventDefault();
            restore();
        }
    }
    listen(document, 'pointerup', event => endTouch(event, false), {capture:true, passive:false});
    listen(document, 'pointercancel', event => endTouch(event, true), {capture:true, passive:true});
    listen(document, 'visibilitychange', () => { if (document.hidden) restore(); });
    listen(window, 'pagehide', restore);
    listen(window, 'blur', restore);
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(records => {
        if (!hidden && !pending) return;
        if (!available()) { restore(); return; }
        if (hidden && records.some(record => record.type === 'childList' &&
            Array.from(record.addedNodes).some(node => node.nodeType === 1))) gateControls();
    }) : null;
    observer?.observe(game, {subtree:true, childList:true, attributes:true, attributeFilter:['hidden','open','inert']});
    return {
        toggle, restore,
        isHidden:() => hidden,
        isPending:() => pending,
        dispose() {
            if (disposed) return;
            observer?.disconnect();
            restore();
            disposed = true;
            for (const [target,type,fn,options] of listeners) target.removeEventListener(type, fn, options);
            notice.remove();
        },
    };
}
