// The Android launcher supplies its View size in pixels. The standalone browser
// uses the compositor's device-pixel box when available. CSS layout may be fractional.
export function measureCanvas(canvas, compositorBox, nativeViewport, deviceRatio) {
    const {width: cssWidth, height: cssHeight} = canvas.getBoundingClientRect();
    if (cssWidth <= 0 || cssHeight <= 0) return null;
    const expectedWidth = Math.max(1, Math.round(cssWidth * deviceRatio));
    const expectedHeight = Math.max(1, Math.round(cssHeight * deviceRatio));
    let targetWidth = expectedWidth, targetHeight = expectedHeight, source = 'viewport';

    if (nativeViewport?.length === 2 && Math.abs(cssWidth - window.innerWidth) <= 1
        && Math.abs(cssHeight - window.innerHeight) <= 1) {
        const [w, h] = nativeViewport;
        // A rotation may briefly deliver the new View layout before the old CSS layout changes.
        if (Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0
            && Math.abs(w * cssHeight / (h * cssWidth) - 1) < .015) {
            return {cssWidth, cssHeight, targetWidth: w, targetHeight: h, source: 'android-view'};
        }
    }
    if (compositorBox) {
        const {inlineSize, blockSize} = compositorBox;
        // Some device emulators expose the host's old pixel box during a density change.
        const rounding = Math.ceil(deviceRatio) + 1;
        if (inlineSize > 0 && blockSize > 0 && Math.abs(expectedWidth - inlineSize) <= rounding
            && Math.abs(expectedHeight - blockSize) <= rounding) {
            targetWidth = Math.round(inlineSize);
            targetHeight = Math.round(blockSize);
            source = 'compositor';
        }
    }
    return {cssWidth, cssHeight, targetWidth, targetHeight, source};
}

export function chooseBufferSize(surface, profile, maxWidth, maxHeight) {
    const {cssWidth, cssHeight, targetWidth, targetHeight} = surface;
    const scale = Math.min(1, profile.maxRatio * cssWidth / targetWidth,
        profile.maxRatio * cssHeight / targetHeight,
        Math.sqrt(profile.pixelBudget / (targetWidth * targetHeight)),
        maxWidth / targetWidth, maxHeight / targetHeight);
    return {width: Math.max(1, Math.floor(targetWidth * scale)),
        height: Math.max(1, Math.floor(targetHeight * scale))};
}
