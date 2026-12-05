const flowers = ['peony', 'chrysanthemum', 'willow', 'palm', 'crossette',
    'pistil', 'brocade', 'strobe', 'fish', 'horsetail', 'fallingleaf'];
const patterns = new Set(['heart','star','year2027','crest','blessing']);
const dedicated = new Set(['pistil','brocade','strobe','fish']);
const profiles = {
    peony: {life:2.15, drag:.75, gravity:3.4, speed:1.9, tail:.07},
    chrysanthemum: {life:2.9, drag:.48, gravity:3.2, speed:1.65, tail:.23},
    willow: {life:3.75, drag:.64, gravity:3.0, speed:1.45, tail:.48},
    palm: {life:3.3, drag:.48, gravity:3.65, speed:1.55, tail:.38},
    crossette: {life:2.8, drag:.6, gravity:3.0, speed:1.5, tail:.12},
    pistil: {life:2.8, drag:.58, gravity:3.0, speed:1.65, tail:.14},
    brocade: {life:5.3, drag:.63, gravity:2.1, speed:1.10, tail:.95},
    strobe: {life:3.7, drag:.90, gravity:2.4, speed:1.55, tail:.045},
    fish: {life:3.25, drag:.65, gravity:1.8, speed:.90, tail:.19},
    horsetail: {life:4.2, drag:.72, gravity:3.0, speed:.86, tail:.68},
    fallingleaf: {life:5.1, drag:1.40, gravity:1.05, speed:.70, tail:.10},
    theme: {life:3.25, drag:.6, gravity:2.8, speed:.7, tail:.12},
};

function mixBits(value) {
    value = Math.imul(value ^ value >>> 16, 0x7feb352d);
    value = Math.imul(value ^ value >>> 15, 0x846ca68b);
    return (value ^ value >>> 16) >>> 0;
}

export function createFireworkShow(config, seed) {
    let state = (seed ^ 0xa3619b17) >>> 0;
    function random() {
        state = (state + 0x9e3779b9) >>> 0;
        return mixBits(state) / 4294967296;
    }
    const count = config.shots;
    const medley = config.shape === 'medley';
    const themed = medley || patterns.has(config.shape);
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
        let kind = theme ? 'theme' : dedicated.has(config.shape) && i%4!==3 ?
            config.shape : order[i % order.length];
        const profile = profiles[kind];
        let colorA = Math.floor(random() * 8);
        if (colorA === previousColor) colorA = (colorA + 3) % 8;
        if (kind === 'willow' || kind === 'palm') colorA = 3;
        let colorB = (colorA + 1 + Math.floor(random() * 7)) % 8;
        const metal = random()<.27 ? 'silver' : 'gold';
        if (kind === 'brocade') {
            colorA = metal === 'silver' ? 5 : 3;
            colorB = metal === 'silver' ? 3 : 7;
        }
        if (kind === 'pistil') colorB=[5,4,3,2,1,0,2,2][colorA];
        previousColor = colorA;
        const life = profile.life * (.88 + random() * .22);
        return {
            seed:Math.floor(random() * 4294967296),
            kind, theme, colorA, colorB, twoTone:kind!=='brocade' && random() < .36,
            turn:life * (.36 + random() * .23),
            flight:.82 + random() * .85,
            height:config.height * (.82 + random() * .34),
            dx:(random()-.5) * config.radius * (medley ? 1.75 : 1.15),
            dz:(random()-.5) * config.radius * .7,
            radius:config.radius * (.88 + random() * .25),
            life, drag:profile.drag, gravity:profile.gravity,
            speed:profile.speed, tail:profile.tail * (.8 + random() * .4),
            secondary:kind === 'crossette' || (['peony','chrysanthemum','palm'].includes(kind) && random() < .18),
            splitAge:.68 + random() * .35,
            windX:(random()-.5) * .75, windZ:(random()-.5) * .55,
            innerScale:.36+random()*.10, innerDelay:.07+random()*.07,
            strobeRate:4+random()*3, metal,
            volley:'single', salvo:0, lane:0,
        };
    });
    // A volley reuses existing shots. Equal flight times and tightly spaced
    // marks make its three/five angled launches read as a fan, rather than
    // several unrelated shells appearing next to each other.
    const groups=[];
    if(medley || count>=28) {
        const used=new Set();
        const targets=medley?[.12,.31,.52,.73,.91]:[.31,.82];
        for(const target of targets) {
            const candidates=[];
            for(let i=1;i<count-3;i++) {
                if([0,1,2].every(j=>!shots[i+j].theme&&!used.has(i+j)))candidates.push(i);
            }
            candidates.sort((a,b)=>Math.abs(a-count*target)-Math.abs(b-count*target));
            if(!candidates.length)continue;
            const start=candidates[0];
            const roomFor=n=>start+n<count && Array.from({length:n-3},(_,j)=>j+3)
                .every(j=>!shots[start+j].theme&&!used.has(start+j));
            const width=medley&&roomFor(7)?7:medley&&roomFor(5)?5:3;
            const volley=groups.length%2===0?'fan':'sweep';
            const flight=1.18+random()*.24, height=config.height*(.87+random()*.17);
            const axis=(random()-.5)*.8, sideways=config.radius*(1.55+random()*.35);
            const rootX=(random()-.5)*config.radius*.28,rootZ=(random()-.5)*config.radius*.25;
            const kind=dedicated.has(config.shape)?config.shape:shots[start].kind;
            const profile=profiles[kind], colour=shots[start].colorA, second=shots[start].colorB;
            for(let j=0;j<width;j++) {
                const shot=shots[start+j],lane=j/(width-1)*2-1;
                used.add(start+j);
                Object.assign(shot,{kind,theme:null,volley,salvo:groups.length+1,lane,
                    flight:flight+(volley==='fan'?Math.abs(lane)*.02:0),
                    dx:rootX+Math.cos(axis)*sideways*lane,
                    dz:rootZ+Math.sin(axis)*sideways*lane,
                    height:height*(1-Math.abs(lane)*.09),
                    life:profile.life*(.91+random()*.16),drag:profile.drag,
                    gravity:profile.gravity,speed:profile.speed,tail:profile.tail*(.9+random()*.2),
                    colorA:colour,colorB:second,
                    secondary:kind==='crossette'});
                if(kind==='brocade') {
                    shot.colorA=shot.metal==='silver'?5:3;
                    shot.colorB=shot.metal==='silver'?3:7;
                    shot.twoTone=false;
                }
            }
            groups.push({start,width,volley});
        }
    }
    const marks = [0];
    const chapterBreaks = medley ? [Math.round(count*.15),Math.round(count*.35),
        Math.round(count*.58),Math.round(count*.79)] : [];
    for (let i=1;i<count;i++) {
        let gap;
        if(shots[i].salvo && shots[i].salvo===shots[i-1].salvo)
            gap=shots[i].volley==='fan'?.018+random()*.012:.115+random()*.06;
        else if(chapterBreaks.includes(i))gap=2.0+random()*1.0;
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
export function writeFireworkStar(shot, index, count, age, patternPoint, right, target) {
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
    if(shot.kind==='fish') {
        // A few larger pearls travel almost ballistically. The remaining stars
        // swim on different arcs and change heading at different times, leaving
        // irregular gaps instead of a synchronized sine-wave cage.
        const heading=a*Math.PI*2, pitch=(b-.45)*1.25;
        if(index%7===0) {
            const reach=shot.radius*1.3*(.65+c*.5)*travel(age,.85);
            target.x=Math.cos(heading)*reach*Math.cos(pitch)+shot.windX*age;
            target.y=Math.sin(pitch)*reach-shot.gravity*gravityFall(age,.7);
            target.z=Math.sin(heading)*reach*Math.cos(pitch)+shot.windZ*age;
            return;
        }
        const swimming=Math.max(0,age-.13), change=.40+c*.83;
        const first=Math.min(swimming,change),second=Math.max(0,swimming-change);
        const sign=b<.5?-1:1, w1=sign*(.45+b*1.6),w2=-sign*(1.4+c*3.1);
        const h2=heading+w1*change+sign*(.3+a*.6);
        const speed=shot.radius*(.40+c*.40);
        const spread=shot.radius*(.22+c*.24)*(1-Math.exp(-age*5));
        const sideX=(Math.sin(heading+w1*first)-Math.sin(heading))/w1
            +(Math.sin(h2+w2*second)-Math.sin(h2))/w2;
        const sideZ=(Math.cos(heading)-Math.cos(heading+w1*first))/w1
            +(Math.cos(h2)-Math.cos(h2+w2*second))/w2;
        const sway=(Math.sin((2.2+a*3)*swimming+b*6.283)-Math.sin(b*6.283))
            *(1-Math.exp(-swimming*4))*shot.radius*.12;
        target.x=Math.cos(heading)*spread+speed*sideX+shot.windX*age;
        target.y=Math.sin(pitch)*spread+sway-shot.gravity*gravityFall(age,shot.drag);
        target.z=Math.sin(heading)*spread+speed*sideZ+shot.windZ*age;
        return;
    }
    if(shot.kind==='fallingleaf') {
        const ray=a*Math.PI*2, spread=shot.radius*(.25+b*.46)*(1-Math.exp(-age*2.7));
        const flutter=(Math.sin(age*(2.0+b*2.1)+c*6.283)-Math.sin(c*6.283))
            *shot.radius*.11*(1-Math.exp(-age*3));
        const wind=age*age/(1+age)*(.35+b*.45);
        target.x=Math.cos(ray)*spread+Math.cos(ray+1.57)*flutter+shot.windX*wind;
        target.y=(c-.4)*shot.radius*.3*(1-Math.exp(-age*3))
            -shot.gravity*age*.65-flutter*.24;
        target.z=Math.sin(ray)*spread+Math.sin(ray+1.57)*flutter+shot.windZ*wind;
        return;
    }
    const crossette = shot.kind === 'crossette';
    const innerCount=Math.ceil(count*.28),inner=shot.kind==='pistil'&&index<innerCount;
    const group = crossette ? Math.floor(index/4) : shot.kind==='pistil'&&!inner ? index-innerCount : index;
    const groups = crossette ? Math.ceil(count/4) : shot.kind==='pistil' ? inner?innerCount:count-innerCount : count;
    let dy = 1-2*(group+.5)/groups;
    const angle = group*2.399963229728653 + (shot.seed%1024)*.01;
    let span = Math.sqrt(Math.max(0,1-dy*dy));
    let dx = Math.cos(angle)*span, dz = Math.sin(angle)*span;
    if (shot.kind === 'willow') dy = .05 + (dy+1)*.44;
    if (shot.kind === 'brocade') dy = .08+(dy+1)*.39;
    if (shot.kind === 'horsetail') {
        dx*=.55;dz*=.55;dy=-.24-b*.62;
    }
    if (shot.kind === 'palm') {
        const branch = index%7, ray = branch/7*Math.PI*2 + (shot.seed%1024)*.01;
        const spread = .48 + (branch%3)*.13;
        dx = Math.cos(ray)*spread; dz = Math.sin(ray)*spread;
        dy = .65 + .25*Math.sin(branch*2.3);
    }
    const length = Math.hypot(dx,dy,dz);
    dx /= length; dy /= length; dz /= length;
    const starAge=inner?Math.max(0,age-shot.innerDelay):age;
    const speed = shot.radius * shot.speed * (.65 + a*.53)*(inner?shot.innerScale:1);
    const distance = speed*travel(starAge,shot.drag);
    target.x = dx*distance + shot.windX*age;
    target.y = dy*distance - shot.gravity*gravityFall(starAge,shot.drag);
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
