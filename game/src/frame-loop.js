// Schedule draws on a display refresh and sleep between them when possible.
export function createFrameLoop({render, isIdle, getLimit, getThermalLevel = () => 0, getIdleRefreshMs = () => 0}) {
    let active = false;
    let raf = 0;
    let timer = 0;
    let lastFrame = null;
    let nextFrame = 0;
    let awakeUntil = 0;
    let idleSince = null;
    let scheduledRate = 0;

    function cancel() {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
        raf = timer = 0;
    }

    function park() {
        cancel();
        lastFrame = idleSince = null;
        scheduledRate = 0;
    }

    function queue(now) {
        if (!active || timer || raf) return;
        const wait = nextFrame - now;
        if (wait > 18) {
            timer = setTimeout(() => {
                timer = 0;
                raf = requestAnimationFrame(tick);
            }, wait - 12);
        } else {
            raf = requestAnimationFrame(tick);
        }
    }

    function tick(now) {
        raf = 0;
        if (!active) return;
        const cap = getLimit();
        if (cap <= 0) {
            park();
            return;
        }
        if (now + .8 >= nextFrame) {
            const elapsed = lastFrame === null ? 0 : Math.max(0, (now - lastFrame) / 1000);
            lastFrame = now;
            render(now, Math.min(elapsed, .15));
            const idle = now >= awakeUntil && isIdle();
            idleSince = idle ? (idleSince ?? now) : null;
            const idleRefreshMs = idle ? getIdleRefreshMs() : 0;
            // Let the camera settle, then retain the last composed frame without a timer.
            if (idle && now - idleSince >= (getThermalLevel() > 0 ? 750 : 1400)) {
                const wait = idleRefreshMs > 0 ? Math.max(idleRefreshMs, 1000 / cap) : 0;
                if (wait > 0) {
                    // Lighting and particle effects use wall clocks. Don't apply
                    // a sleeping frame's elapsed time to the next player step.
                    lastFrame = null;
                    scheduledRate = 1000 / wait;
                    nextFrame = now + wait;
                    queue(performance.now());
                } else park();
                return;
            }
            // Keep an active fountain moving smoothly while the camera settles.
            scheduledRate = idle ? Math.min(cap, Math.max(8, idleRefreshMs > 0 ? 1000 / idleRefreshMs : 0)) : cap;
            const interval = 1000 / scheduledRate;
            nextFrame += interval * Math.max(1, Math.floor((now + .8 - nextFrame) / interval) + 1);
        }
        queue(performance.now());
    }

    function wake() {
        if (!active) return;
        const rate = getLimit();
        if (rate <= 0) {
            park();
            return;
        }
        const now = performance.now();
        const fromRest = lastFrame === null || (now >= awakeUntil && isIdle());
        awakeUntil = now + (getThermalLevel() > 0 ? 350 : 600);
        idleSince = null;
        if (fromRest || scheduledRate !== rate) {
            cancel();
            // Captured pointer moves and repeated key events must not exceed the active cap.
            nextFrame = Math.max(now, lastFrame === null ? now : lastFrame + 1000 / rate);
            scheduledRate = rate;
        }
        queue(now);
    }

    function setActive(value) {
        if (active === value) return;
        active = value;
        park();
        if (active) wake();
    }
    return {wake, setActive};
}
