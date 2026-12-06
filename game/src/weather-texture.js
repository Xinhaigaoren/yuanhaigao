import * as THREE from 'three';

// A seamless field shared by the sky and outdoor materials. R stores broad
// cloud banks, G wind-packed snow, and BA the slopes of that snow surface.
export function createWeatherTexture() {
    const size = 128, data = new Uint8Array(size * size * 4);
    const heights = new Float32Array(size * size);
    function lattice(x, y, cells, seed) {
        let h = Math.imul(x & (cells - 1), 374761393) ^ Math.imul(y & (cells - 1), 668265263) ^ seed;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }
    function field(u, v, cells, seed) {
        const x = Math.floor(u * cells), y = Math.floor(v * cells);
        const fx = u * cells - x, fy = v * cells - y;
        const tx = fx * fx * (3 - 2 * fx), ty = fy * fy * (3 - 2 * fy);
        const a = lattice(x,y,cells,seed), b = lattice(x+1,y,cells,seed);
        const c = lattice(x,y+1,cells,seed), d = lattice(x+1,y+1,cells,seed);
        return (a + (b-a)*tx) * (1-ty) + (c + (d-c)*tx) * ty;
    }
    const byte = value => Math.round(255 * Math.max(0, Math.min(1, value)));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = y * size + x, u = x / size, v = y / size;
        const low = field(u,v,4,19517), mid = field(u,v,8,93743);
        const fine = field(u,v,32,18207), grain = field(u,v,64,65483);
        const clouds = .56*low + .26*mid + .12*field(u,v,16,79631) + .06*fine;
        const ripple = Math.sin(2*Math.PI*(3*u+9*v+1.3*mid+.32*low));
        const height = .44*mid + .24*fine + .16*grain + .16*(.5+.5*ripple);
        heights[i] = height;
        data[i*4] = byte(clouds);
        data[i*4+1] = byte(height);
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = (y*size+x)*4, mask = size-1;
        data[i+2] = byte(.5 + 2.5*(heights[y*size+((x+1)&mask)]-heights[y*size+((x-1)&mask)]));
        data[i+3] = byte(.5 + 2.5*(heights[((y+1)&mask)*size+x]-heights[((y-1)&mask)*size+x]));
    }
    const texture = new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}
