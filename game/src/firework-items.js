export const fireworkSizes = {
    small: {name:'小', shots:4, duration:10000, height:18, radius:3.5, richness:70},
    medium: {name:'中', shots:8, duration:18000, height:23, radius:5, richness:110},
    large: {name:'大', shots:16, duration:30000, height:28, radius:7, richness:150},
    grand: {name:'特大', shots:28, duration:45000, height:34, radius:9, richness:190},
};
export const aerialShapes = ['sphere', 'heart', 'star', 'year2027', 'crest', 'blessing', 'pistil', 'brocade', 'strobe', 'fish'];
const shapeNames = {sphere:'球形礼花', heart:'爱心礼花', star:'星形礼花',
    year2027:'2027礼花', crest:'校徽礼花', blessing:'祝福礼花',
    pistil:'双层礼花', brocade:'锦冠礼花', strobe:'闪星礼花', fish:'游星礼花'};
export const fireworkItems = {firework_box:{name:'烟花箱', shape:'fountain', duration:6000}};
for (const shape of aerialShapes) {
    for (const [size, spec] of Object.entries(fireworkSizes)) {
        const id = 'aerial_' + shape + (size === 'medium' ? '' : '_' + size);
        fireworkItems[id] = {...spec, name:shapeNames[shape] + '（' + spec.name + '型）', shape, size};
    }
}
// A complete mixed show is one prop, with its own fixed, authoritative specification.
fireworkItems.aerial_medley_long = {name:'混合礼花（超长型）', shape:'medley', size:'long',
    shots:120, duration:180000, height:38, radius:10, richness:190};
export const isFireworkBox = item => Object.hasOwn(fireworkItems, item);
// Compatibility is separate from /give: retired rings are never issued again.
export function canonicalFireworkItem(item) {
    return /^aerial_ring(?:_(?:small|large|grand))?$/.test(item) ? item.replace('aerial_ring','aerial_sphere') : item;
}
export function fireworkConfig(box) {
    if (box?.shape === 'medley') return fireworkItems.aerial_medley_long;
    const shape = box?.shape === 'ring' ? 'sphere' : box?.shape;
    if (!aerialShapes.includes(shape)) return fireworkItems.firework_box;
    const size = Object.hasOwn(fireworkSizes, box.size) ? box.size : 'medium';
    return {...fireworkSizes[size], shape, size};
}
export const fireworkDuration = box => fireworkConfig(box).duration;
export function fireworkSize(word) {
    const aliases = {小:'small', 小型:'small', 中:'medium', 中型:'medium', 大:'large', 大型:'large',
        特大:'grand', 特大型:'grand', small:'small', medium:'medium', large:'large', grand:'grand'};
    return Object.hasOwn(aliases, word) ? aliases[word] : undefined;
}
export function fireworkItem(alias, sizeWord) {
    const word = String(alias || '').toLowerCase();
    if (word === 'sparkler' || word === '烟花棒') return sizeWord === undefined ? 'sparkler' : undefined;
    if (word === 'firework_box' || word === '烟花箱') return sizeWord === undefined ? 'firework_box' : undefined;
    let item = Object.keys(fireworkItems).find(id => id === word || fireworkItems[id].name === word);
    if (!item) {
        const aliases = {礼花:'sphere', 升空烟花:'sphere', '2027':'year2027', '2027烟花':'year2027',
            校徽烟花:'crest', 海高校徽:'crest', 前程似锦:'blessing', 祝福烟花:'blessing',
            花心礼花:'pistil', 双色双层:'pistil', 双色双层礼花:'pistil', 双层烟花:'pistil',
            金丝礼花:'brocade', 锦冠烟花:'brocade', 闪星烟花:'strobe', 游鱼礼花:'fish', 游星烟花:'fish'};
        const shape = Object.hasOwn(aliases, word) ? aliases[word] :
            aerialShapes.find(value => shapeNames[value] === word);
        if (shape) item = 'aerial_' + shape;
        else if (['混合礼花','超长礼花','混合烟花','超长混合礼花','medley'].includes(word)) item = 'aerial_medley_long';
    }
    if (!item || sizeWord === undefined) return item;
    if (item === 'aerial_medley_long') return ['超长','超长型','long'].includes(sizeWord) ? item : undefined;
    const size = fireworkSize(sizeWord);
    if (!size) return undefined;
    return 'aerial_' + fireworkItems[item].shape + (size === 'medium' ? '' : '_' + size);
}
