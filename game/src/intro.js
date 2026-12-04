const root = document.documentElement;

// Count foreground time only. Two painted frames keep each mark visible even on fast launches.
function holdMark(ms) {
    return new Promise(resolve => {
        let elapsed = 0, previous = null, frames = 0;
        function frame(now) {
            if (root.dataset.intro === 'error') { resolve(); return; }
            if (document.hidden || window.yhgAppActive === false) {
                previous = null;
            } else {
                if (previous !== null) elapsed += Math.min(now - previous, 100);
                previous = now;
                frames++;
            }
            if (frames >= 2 && elapsed >= ms) resolve();
            else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    });
}

export function beginIntro() {
    const gameMarkPainted = holdMark(950).then(() => {
        if (root.dataset.intro === 'error') return;
        root.dataset.intro = 'game';
        return holdMark(0);
    });
    return {gameMarkPainted, finished: gameMarkPainted.then(() => holdMark(900))};
}
