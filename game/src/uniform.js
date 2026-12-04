import {Source} from 'three';

// Left-chest print sampled from the project's mmexport1755150464239_015228.mp4.
// Fifty registered frames around 1.5 s resolve the outer mark, not its lettering.
const crestAlpha = [
    [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    [0,0,0,0,28,9,11,30,55,38,9,0,0,0,0,0],
    [0,0,0,126,136,52,87,115,174,131,77,27,0,0,0,0],
    [0,0,103,200,162,153,170,211,242,211,179,118,56,5,0,0],
    [0,18,122,178,224,231,222,226,225,221,226,196,130,49,0,0],
    [0,25,76,173,249,252,183,150,161,185,214,225,183,98,11,0],
    [0,7,59,192,255,222,135,92,90,123,181,229,213,159,56,0],
    [0,0,79,208,255,211,106,56,54,91,139,219,237,197,83,0],
    [0,0,85,208,255,216,100,42,53,64,132,230,245,207,91,0],
    [0,0,61,189,255,248,152,82,64,77,152,242,238,176,66,0],
    [0,0,23,131,239,255,224,139,132,143,209,248,206,130,33,0],
    [0,0,0,66,188,240,229,187,184,204,226,193,145,78,4,0],
    [0,0,0,7,85,152,169,163,161,181,155,123,76,11,0,0],
    [0,0,0,7,25,47,78,89,92,93,75,64,11,0,0,0],
    [0,0,0,0,23,54,82,96,112,92,49,12,0,0,0,0],
    [0,0,0,0,0,0,6,44,42,5,0,0,0,0,0,0],
];

const badgeInks = {
    blue: [29, 70, 157],
    green: [22, 117, 74],
    red: [180, 47, 56],
};

export function createUniform(student) {
    const mesh = student.getObjectByName('Student');
    const original = mesh.material.map;
    const fabric = original.image;
    const canvas = document.createElement('canvas');
    canvas.width = fabric.width;
    canvas.height = fabric.height;
    const context = canvas.getContext('2d');
    context.drawImage(fabric, 0, 0);

    const map = original.clone();
    map.source = new Source(canvas);
    mesh.material = mesh.material.clone();
    mesh.material.map = map;
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = crestAlpha.length;
    const inkContext = stamp.getContext('2d');
    const pixels = inkContext.createImageData(stamp.width, stamp.height);

    // Local −Z is forward, so the wearer's left is −X (decreasing U).
    // The ink sits entirely within the original ivory chest panel.
    const x = Math.round(canvas.width * 436 / 1024);
    const y = Math.round(canvas.height * 253 / 512);
    const width = Math.round(canvas.width * 27 / 1024);
    const height = Math.round(canvas.height * 22 / 512);
    let current;
    function setBadgeColor(color) {
        if (!Object.hasOwn(badgeInks, color)) color = 'blue';
        if (current === color) return;
        current = color;
        const ink = badgeInks[color];
        for (let row = 0; row < stamp.height; row++) {
            for (let col = 0; col < stamp.width; col++) {
                const index = (row * stamp.width + col) * 4;
                pixels.data[index] = ink[0];
                pixels.data[index + 1] = ink[1];
                pixels.data[index + 2] = ink[2];
                pixels.data[index + 3] = crestAlpha[row][stamp.width - 1 - col];
            }
        }
        inkContext.putImageData(pixels, 0, 0);
        context.drawImage(fabric, x, y, width, height, x, y, width, height);
        context.drawImage(stamp, x, y, width, height);
        map.needsUpdate = true;
    }
    setBadgeColor('blue');
    return setBadgeColor;
}
