// Count intervals between draws, including missed frames. Simulation time may be clamped.
export function createFramePacing() {
    let preference = 'auto';
    let thermalCap = 60;
    let canProbe = true;
    let autoTarget = 30;
    let retryAt = 0;
    let healthyMs = 0;
    let unstableMs = 0;
    let windowStart = null;
    let previous = null;
    let lastActive = null;
    let intervals = 0;
    let late = 0;
    let measured = null;

    function resetWindow(now = null) {
        windowStart = previous = now;
        intervals = late = 0;
    }

    function pause() {
        resetWindow();
        lastActive = null;
        healthyMs = unstableMs = 0;
        autoTarget = 30;
    }

    function changed() {
        pause();
        measured = null;
        retryAt = 0;
    }

    function limit(choice, heat = 0, powerSaving = false) {
        const manual = Number(choice);
        const next = manual === 24 || manual === 30 || manual === 60 ? manual : 'auto';
        // Keep measuring throughput as the phone warms. Severe throttling is a
        // separate ceiling, and critical status parks the renderer entirely.
        const cap = heat >= 4 ? 0 : heat === 3 ? 30 : 60;
        const probe = next === 'auto' && !powerSaving && heat < 3;
        if (next !== preference || cap !== thermalCap || probe !== canProbe) {
            changed();
            preference = next;
            thermalCap = cap;
            canProbe = probe;
        }
        return Math.min(thermalCap, preference === 'auto' ? autoTarget : preference);
    }

    function sample(now, active) {
        if (!active) {
            // Interrupt the measurement window; a brief stop at a door or
            // junction should keep the frame rate already sustained in motion.
            resetWindow();
            healthyMs = unstableMs = 0;
            return;
        }
        if (previous === null && lastActive !== null && now - lastActive >= 30000) pause();
        lastActive = now;
        if (previous === null || now < previous) {
            resetWindow(now);
            return;
        }
        if (now === previous) return;
        const interval = now - previous;
        previous = now;
        intervals++;
        if (interval > (autoTarget === 60 ? 25.5 : 44.5)) late++;
        const elapsed = now - windowStart;
        if (elapsed + 0.01 < 1000) return;

        const fps = intervals * 1000 / elapsed;
        measured = Math.round(fps);
        if (canProbe && autoTarget === 30) {
            const healthy = fps >= 28 && late / intervals <= 0.1 && now >= retryAt;
            healthyMs = healthy ? healthyMs + elapsed : 0;
            if (healthyMs + 0.01 >= 4000) {
                autoTarget = 60;
                healthyMs = 0;
            }
        } else if (canProbe) {
            const unstable = fps < 53 || late / intervals > 0.15;
            unstableMs = unstable ? unstableMs + elapsed : 0;
            if (fps < 43 || unstableMs + 0.01 >= 2000) {
                autoTarget = 30;
                unstableMs = 0;
                retryAt = now + 30000;
            }
        }
        resetWindow(now);
    }

    return {limit, sample, pause, changed, fps: () => measured};
}
