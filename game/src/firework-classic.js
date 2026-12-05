// Stable 2.5 choreography and star motion. Preserve random consumption and arithmetic.
const flowers = ['peony', 'chrysanthemum', 'willow', 'palm', 'crossette'];
const profiles = {
    peony: {life:2.15, drag:.75, gravity:3.4, speed:1.9, tail:.07},
    chrysanthemum: {life:2.9, drag:.48, gravity:3.2, speed:1.65, tail:.23},
    willow: {life:3.75, drag:.64, gravity:3.0, speed:1.45, tail:.48},
    palm: {life:3.3, drag:.48, gravity:3.65, speed:1.55, tail:.38},
    crossette: {life:2.8, drag:.6, gravity:3.0, speed:1.5, tail:.12},
    theme: {life:3.25, drag:.6, gravity:2.8, speed:.7, tail:.12},
};

function mixBits(value) {
    value = Math.imul(value ^ value >>> 16, 0x7feb352d);
    value = Math.imul(value ^ value >>> 15, 0x846ca68b);
    return (value ^ value >>> 16) >>> 0;
}

export function createClassicFireworkShow(config, seed) {
    let state = (seed ^ 0xa3619b17) >>> 0;
    function random() {
        state = (state + 0x9e3779b9) >>> 0;
        return mixBits(state) / 4294967296;
    }
    const count = config.shots;
    const medley = config.shape === 'medley';
    const themed = config.shape !== 'sphere';
    const themeCount = medley ? Math.max(9,Math.round(count*.16)) :
        themed ? Math.max(2, Math.ceil(count / 3)) : 0;
    const themeSlots = new Set(themed ? [0, count - 1] : []);
    const interior = Array.from({length:count - 2}, (_,i) => i + 1);
    while (themeSlots.size < themeCount) {
        themeSlots.add(interior.splice(Math.floor(random() * interior.length), 1)[0]);
    }
    const order = [...flowers];
    for (let i=order.length-1;i>0;i--) {
        const j = Math.floor(random() * (i+1));
        [order[i],order[j]] = [order[j],order[i]];
    }
    let previousColor = -1;
    let themeNumber = 0;
    const medleyThemes = ['year2027','blessing','crest','heart','star'];
    if(medley)for(let i=medleyThemes.length-1;i>0;i--) {
        const j=Math.floor(random()*(i+1));
        [medleyThemes[i],medleyThemes[j]]=[medleyThemes[j],medleyThemes[i]];
    }
    const shots = Array.from({length:count}, (_,i) => {
        const theme = themeSlots.has(i) ? medley ? medleyThemes[themeNumber++%medleyThemes.length] : config.shape : null;
        let kind = theme ? 'theme' : order[i % order.length];
        if(medley && !theme && i>count*.15 && i<count*.35 && random()<.6) {
            kind = random()<.5 ? 'willow' : 'palm';
        }
        const profile = profiles[kind];
        let colorA = Math.floor(random() * 8);
        if (colorA === previousColor) colorA = (colorA + 3) % 8;
        if (kind === 'willow' || kind === 'palm') colorA = 3;
        const colorB = (colorA + 1 + Math.floor(random() * 7)) % 8;
        previousColor = colorA;
        const life = profile.life * (.88 + random() * .22);
        return {
            seed:Math.floor(random() * 4294967296),
            kind, theme, colorA, colorB, twoTone:random() < .36,
            turn:life * (.36 + random() * .23),
            flight:.82 + random() * .85,
            height:config.height * (.82 + random() * .34),
            dx:(random()-.5) * config.radius * (medley ? 1.75 : 1.15),
            dz:(random()-.5) * config.radius * .7,
            radius:config.radius * (.88 + random() * .25),
            life, drag:profile.drag, gravity:profile.gravity,
            speed:profile.speed, tail:profile.tail * (.8 + random() * .4),
            secondary:kind === 'crossette' || (!theme && random() < .18),
            splitAge:.68 + random() * .35,
            windX:(random()-.5) * .75, windZ:(random()-.5) * .55,
        };
    });
    const marks = [0];
    const chapterBreaks = medley ? [Math.round(count*.15),Math.round(count*.35),
        Math.round(count*.58),Math.round(count*.79)] : [];
    for (let i=1;i<count;i++) {
        let gap;
        if(chapterBreaks.includes(i))gap=2.0+random()*1.0;
        else if (i > count * (medley ? .86 : .78)) gap = .10 + random() * .22;
        else if (i === Math.floor(count * .47)) gap = 1.8 + random() * .8;
        else if (i > 1 && random() < .3) gap = .13 + random() * .23;
        else gap = .65 + random() * .65;
        if(['crest','blessing'].includes(shots[i].theme))gap=Math.max(gap,1.25+random()*.4);
        marks.push(marks[i-1] + gap);
    }
    const total = config.duration * .001;
    let span = Infinity;
    for (let i=1;i<count;i++) {
        const share = marks[i] / marks[count-1];
        span = Math.min(span, (total - .3 - shots[i].flight - shots[i].life) / share);
    }
    for (let i=0;i<count;i++) {
        shots[i].launch = .12 + marks[i] / marks[count-1] * span;
        shots[i].end = shots[i].launch + shots[i].flight + shots[i].life;
    }
    return shots;
}

function travel(time, drag) {
    return -Math.expm1(-drag * time) / drag;
}

function gravityFall(time, drag) {
    return (time - travel(time,drag)) / drag;
}

// Writes relative-to-burst XYZ into a reused object. No live particle state or
// frame integration is needed, so late joiners see the same firework progress.
export function writeClassicFireworkStar(shot, index, count, age, patternPoint, right, target) {
    const noiseIndex = shot.kind === 'crossette' ? Math.floor(index/4) : index;
    const bits = mixBits((shot.seed + Math.imul(noiseIndex+1,0x9e3779b9)) >>> 0);
    const a = (bits & 1023) / 1023;
    const b = (bits >>> 10 & 1023) / 1023;
    const c = (bits >>> 20) / 4095;
    if (shot.theme) {
        const angle = index / count * Math.PI * 2;
        let x, y;
        if (patternPoint) {
            x = patternPoint.x; y = patternPoint.y;
        } else if (shot.theme === 'heart') {
            x = 16 * Math.sin(angle) ** 3 / 18;
            y = (13*Math.cos(angle)-5*Math.cos(2*angle)-2*Math.cos(3*angle)-Math.cos(4*angle)) / 18;
        } else if (shot.theme === 'star') {
            const edge = index / count * 10, vertex = Math.floor(edge), f = edge - vertex;
            const first = Math.PI/2 + vertex*Math.PI/5, next = first + Math.PI/5;
            const r = vertex%2 ? .43 : 1, s = vertex%2 ? 1 : .43;
            x = Math.cos(first)*r*(1-f) + Math.cos(next)*s*f;
            y = Math.sin(first)*r*(1-f) + Math.sin(next)*s*f;
        } else {
            x = Math.cos(angle); y = Math.sin(angle);
        }
        const form = 1-Math.exp(-age*10);
        const breakup = Math.max(0,age-1.1);
        const drift = travel(breakup,shot.drag);
        target.x = right.x*x*shot.radius*form + (a-.5)*shot.radius*.8*drift + shot.windX*age;
        target.y = y*shot.radius*form - age*.19 + (b-.45)*shot.radius*.65*drift
            - shot.gravity*gravityFall(breakup,shot.drag);
        target.z = right.z*x*shot.radius*form + (c-.5)*shot.radius*.8*drift + shot.windZ*age;
        return;
    }
    const crossette = shot.kind === 'crossette';
    const group = crossette ? Math.floor(index/4) : index;
    const groups = crossette ? Math.ceil(count/4) : count;
    let dy = 1-2*(group+.5)/groups;
    const angle = group*2.399963229728653 + (shot.seed%1024)*.01;
    let span = Math.sqrt(Math.max(0,1-dy*dy));
    let dx = Math.cos(angle)*span, dz = Math.sin(angle)*span;
    if (shot.kind === 'willow') dy = .05 + (dy+1)*.44;
    if (shot.kind === 'palm') {
        const branch = index%7, ray = branch/7*Math.PI*2 + (shot.seed%1024)*.01;
        const spread = .48 + (branch%3)*.13;
        dx = Math.cos(ray)*spread; dz = Math.sin(ray)*spread;
        dy = .65 + .25*Math.sin(branch*2.3);
    }
    const length = Math.hypot(dx,dy,dz);
    dx /= length; dy /= length; dz /= length;
    const speed = shot.radius * shot.speed * (.65 + a*.53);
    const distance = speed*travel(age,shot.drag);
    target.x = dx*distance + shot.windX*age;
    target.y = dy*distance - shot.gravity*gravityFall(age,shot.drag);
    target.z = dz*distance + shot.windZ*age;
    if (shot.secondary && age > shot.splitAge && (crossette || index%5===0)) {
        const t = age-shot.splitAge;
        const atSplit = speed*travel(shot.splitAge,shot.drag);
        const speedAtSplit = speed*Math.exp(-shot.drag*shot.splitAge);
        const branch = crossette ? index%4 : index%3;
        const ray = branch*Math.PI*.5 + (group%7)*.31;
        const spread = shot.radius*(crossette ? .72 : .43);
        target.x = dx*(atSplit+speedAtSplit*travel(t,.8)) + Math.cos(ray)*spread*travel(t,.8) + shot.windX*age;
        target.y = dy*(atSplit+speedAtSplit*travel(t,.8)) + Math.sin(ray)*spread*.65*travel(t,.8)
            - shot.gravity*gravityFall(age,shot.drag);
        target.z = dz*(atSplit+speedAtSplit*travel(t,.8)) + (b-.5)*spread*.8*travel(t,.8) + shot.windZ*age;
    }
}
