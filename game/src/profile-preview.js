import * as THREE from 'three';

// Render a still of the actual shirt material when the player opens the settings.
// The portrait shares the game's context and never changes its on-screen buffer.
export function createProfilePreview(renderer, student) {
    const portraits = new Map();
    const size = 288;
    function paint(canvas, color) {
        if (!canvas) return false;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        if (!portraits.has(color)) {
            if (renderer.getContext().isContextLost()) return false;
            const scene = new THREE.Scene();
            scene.background = new THREE.Color('#314942');
            // The preview uses the rest pose of the single egg shell, without its live rig.
            const shell = student.getObjectByName('Student');
            if (!shell?.isMesh) return false;
            scene.add(new THREE.Mesh(shell.geometry, shell.material));
            const sky = new THREE.HemisphereLight('#fffaf1', '#c6d1dd', 1.85);
            const key = new THREE.DirectionalLight('#fff4df', 2.05);
            key.position.set(-2, 3, -4);
            scene.add(sky, key);
            const camera = new THREE.OrthographicCamera(-.51, .51, .51, -.51, .1, 8);
            camera.position.set(-.12, .48, -2.2);
            camera.lookAt(0, .45, 0);
            const target = new THREE.WebGLRenderTarget(size, size, {colorSpace:THREE.SRGBColorSpace});
            const previous = renderer.getRenderTarget();
            const pixels = new Uint8Array(size * size * 4);
            try {
                renderer.setRenderTarget(target);
                renderer.render(scene, camera);
                renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
            } finally {
                renderer.setRenderTarget(previous);
                target.dispose();
            }
            const frame = ctx.createImageData(size, size);
            for (let y = 0; y < size; y++) {
                const from = (size - 1 - y) * size * 4;
                frame.data.set(pixels.subarray(from, from + size * 4), y * size * 4);
            }
            portraits.set(color, frame);
        }
        if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
        ctx.putImageData(portraits.get(color), 0, 0);
        return true;
    }
    return paint;
}
