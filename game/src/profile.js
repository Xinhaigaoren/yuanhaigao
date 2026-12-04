import * as THREE from 'three';

const defaultName = '海高同学';
const colors = new Set(['red', 'green', 'blue']);
const storageKey = 'yhg.playerProfile';
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', {granularity: 'grapheme'}) : null;

function limitName(text) {
    if (!segmenter) {
        const clusters = text.match(/(?:\p{Regional_Indicator}{2}|[\s\S])[\p{M}\p{Emoji_Modifier}]*(?:\u200d[\s\S][\p{M}\p{Emoji_Modifier}]*)*/gu);
        return clusters?.slice(0, 12).join('') || '';
    }
    let count = 0;
    for (const {index} of segmenter.segment(text)) {
        if (count++ === 12) return text.slice(0, index);
    }
    return text;
}

export function normalizeProfile(value) {
    // Bound pasted/stored input, retain joined emoji and remove invisible directional overrides.
    const text = typeof value?.nickname === 'string' ? value.nickname.slice(0, 512) : '';
    const name = limitName(text.normalize('NFC')
        .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
        .replace(/[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\ud800-\udfff]/gu, '')
        .trim().replace(/\s+/gu, ' ')).trimEnd();
    return {nickname: /[^\p{Z}\p{C}\p{M}]/u.test(name) ? name : defaultName,
        color: colors.has(value?.color) ? value.color : 'blue'};
}

export function createPlayerProfile({onChange}) {
    const input = document.getElementById('settings-nickname');
    const panel = document.getElementById('settings-panel');
    const choices = Array.from(panel.querySelectorAll('input[name="badge-color"]'));
    let profile = normalizeProfile(null);
    try {
        profile = normalizeProfile(JSON.parse(localStorage.getItem(storageKey)));
    } catch { /* A fresh profile also works with unavailable storage. */ }
    input.value = profile.nickname;
    for (const choice of choices) choice.checked = choice.value === profile.color;

    function apply(nickname, color) {
        const next = normalizeProfile({nickname, color});
        if (next.nickname !== profile.nickname || next.color !== profile.color) {
            profile = next;
            try { localStorage.setItem(storageKey, JSON.stringify(profile)); } catch { /* Session only. */ }
            onChange?.({...profile});
        }
    }
    let composing = false;
    function enforceLimit() {
        if (composing) return;
        const limited = limitName(input.value);
        if (limited !== input.value) input.value = limited;
    }
    function commit() {
        if (composing) return;
        apply(input.value, profile.color);
        input.value = profile.nickname;
    }
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => {
        composing = false;
        enforceLimit();
        if (document.activeElement !== input) commit();
    });
    input.addEventListener('input', event => { if (!event.isComposing) enforceLimit(); });
    input.addEventListener('keydown', event => {
        if (event.isComposing || composing || event.keyCode === 229) {
            event.stopPropagation();
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            input.blur();
        }
    });
    input.addEventListener('change', commit);
    input.addEventListener('blur', commit);
    panel.addEventListener('close', commit);
    document.addEventListener('visibilitychange', () => { if (document.hidden) commit(); });
    window.addEventListener('pagehide', commit);
    for (const choice of choices) choice.addEventListener('change', () => {
        if (choice.checked) apply(profile.nickname, choice.value);
    });
    return {value: () => ({...profile})};
}

// One billboard per player. Opaque scene depth hides it behind campus walls, while
// parenting it to the character also hides it when the camera is against the shell.
export function createNameplate(nickname) {
    const material = new THREE.SpriteMaterial({sizeAttenuation: false, depthTest: true,
        depthWrite: false, transparent: true, toneMapped: false, fog: false});
    const object = new THREE.Sprite(material);
    object.name = 'PlayerNameplate';
    object.position.y = 1.05;
    object.center.set(.5, 0);
    object.frustumCulled = false;
    const height = 23;
    let width = 1, scale = .0025;
    function setViewport(cssHeight, camera) {
        if (cssHeight > 0) scale = 2 / (cssHeight * camera.projectionMatrix.elements[5]);
        object.scale.set(width * scale, height * scale, 1);
    }
    function setName(value) {
        const name = normalizeProfile({nickname: value}).nickname;
        if (object.userData.nickname === name) return;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const font = '600 14px system-ui, "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
        ctx.font = font;
        width = Math.ceil(ctx.measureText(name).width) + 18;
        canvas.width = width * 3;
        canvas.height = height * 3;
        ctx.scale(3, 3);
        ctx.fillStyle = 'rgba(22, 43, 36, .86)';
        ctx.strokeStyle = 'rgba(232, 241, 217, .64)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const radius = (height - 1) / 2;
        ctx.arc(width - radius - .5, height / 2, radius, -Math.PI / 2, Math.PI / 2);
        ctx.arc(radius + .5, height / 2, radius, Math.PI / 2, 1.5 * Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.font = font;
        ctx.fillStyle = '#fcfbee';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(name, width / 2, height / 2 + .5);
        const old = material.map;
        material.map = new THREE.CanvasTexture(canvas);
        material.map.colorSpace = THREE.SRGBColorSpace;
        material.map.generateMipmaps = false;
        material.map.minFilter = THREE.LinearFilter;
        if (!old) material.needsUpdate = true;
        old?.dispose();
        object.userData.nickname = name;
        object.scale.set(width * scale, height * scale, 1);
    }
    setName(nickname);
    return {object, setName, setViewport};
}
