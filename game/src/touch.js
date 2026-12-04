// The canvas already owns camera dragging. Only the visible HUD controls capture a pointer here.
export function setupTouchControls({mobile}) {
    const stick = document.getElementById('joystick');
    const thumb = document.getElementById('joystick-thumb');
    const run = document.getElementById('touch-run');
    const jump = document.getElementById('touch-jump');
    const door = document.getElementById('door-prompt');
    const canvas = document.getElementById('scene');
    const coarsePointer = window.matchMedia('(pointer: coarse), (any-pointer: coarse)');
    let stickPointer = null;
    let tapJump = false;
    let suspended = false;

    function syncTouchLayout() {
        const useTouch = coarsePointer.matches || navigator.maxTouchPoints > 0 ||
            navigator.userAgent.includes('YuanHaiGaoApp/');
        document.documentElement.dataset.touch = String(useTouch);
    }
    syncTouchLayout();
    coarsePointer.addEventListener('change', syncTouchLayout);

    canvas.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
        const rect = canvas.getBoundingClientRect();
        if (event.clientX < rect.left + rect.width / 2) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);

    function resetStick() {
        const id = stickPointer;
        stickPointer = null;
        mobile.moveX = mobile.moveY = 0;
        thumb.style.transform = '';
        if (id !== null && stick.hasPointerCapture(id)) stick.releasePointerCapture(id);
    }

    function moveStick(event) {
        if (event.pointerId !== stickPointer) return;
        const box = stick.getBoundingClientRect();
        const travel = Math.max(1, (box.width - thumb.offsetWidth) / 2);
        const x = (event.clientX - box.left - box.width / 2) / travel;
        const y = (event.clientY - box.top - box.height / 2) / travel;
        const length = Math.hypot(x, y);
        const limit = Math.max(1, length);
        const gain = length > 0.10 ? (Math.min(length, 1) - 0.10) / (0.90 * length) : 0;
        mobile.moveX = x * gain;
        mobile.moveY = -y * gain;
        thumb.style.transform = `translate(${x / limit * travel}px, ${y / limit * travel}px)`;
    }

    stick.addEventListener('pointerdown', event => {
        if (suspended || stickPointer !== null || event.button !== 0) return;
        event.preventDefault();
        stickPointer = event.pointerId;
        stick.setPointerCapture(stickPointer);
        moveStick(event);
    });
    stick.addEventListener('pointermove', moveStick);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        stick.addEventListener(type, event => {
            if (event.pointerId === stickPointer) resetStick();
        });
    }

    // WebViews can omit the native click for the second finger while the stick is held.
    // Turn each completed touch tap into one click, including on the shared desktop door button.
    function supportMultipleFingers(button) {
        let pointer = null;
        let lastTouch = -Infinity;
        function release() {
            const id = pointer;
            pointer = null;
            delete button.dataset.held;
            if (id !== null && button.hasPointerCapture(id)) button.releasePointerCapture(id);
        }
        button.addEventListener('pointerdown', event => {
            if (event.pointerType === 'mouse' || suspended || pointer !== null || button.disabled) return;
            event.preventDefault();
            pointer = event.pointerId;
            lastTouch = performance.now();
            button.dataset.held = '';
            button.setPointerCapture(pointer);
        });
        button.addEventListener('pointerup', event => {
            if (event.pointerId !== pointer) return;
            event.preventDefault();
            const box = button.getBoundingClientRect();
            lastTouch = performance.now();
            release();
            if (!suspended && !button.hidden && !button.disabled &&
                event.clientX >= box.left && event.clientX <= box.right &&
                event.clientY >= box.top && event.clientY <= box.bottom) button.click();
        });
        for (const type of ['pointercancel', 'lostpointercapture']) {
            button.addEventListener(type, event => {
                if (event.pointerId === pointer) release();
            });
        }
        button.addEventListener('click', event => {
            const nativeTouch = event.pointerType === 'touch' || event.pointerType === 'pen' ||
                event.sourceCapabilities?.firesTouchEvents ||
                (!event.pointerType && performance.now() - lastTouch < 750);
            if (suspended || (event.detail > 0 && nativeTouch)) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);
        return release;
    }

    const releaseButtons = [run, jump, door].map(supportMultipleFingers);
    run.setAttribute('aria-pressed', String(mobile.run));
    run.addEventListener('click', () => {
        mobile.run = !mobile.run;
        run.setAttribute('aria-pressed', String(mobile.run));
    });
    jump.addEventListener('click', () => { tapJump = true; });

    function clear() {
        resetStick();
        for (const release of releaseButtons) release();
        tapJump = false;
        mobile.jump = false;
    }
    window.addEventListener('blur', clear);
    window.addEventListener('pagehide', clear);
    window.addEventListener('resize', clear);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });

    return {
        clear,
        bindButton(button) { releaseButtons.push(supportMultipleFingers(button)); },
        suspend(value) {
            suspended = value;
            clear();
        },
        read() {
            // Keep a quick tap until a simulation frame consumes it, even at low frame rates.
            mobile.jump = !mobile.jump && tapJump;
            if (mobile.jump) tapJump = false;
            return mobile;
        }
    };
}
