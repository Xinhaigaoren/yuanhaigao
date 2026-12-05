import {createClassicFireworkShow,writeClassicFireworkStar} from './firework-classic.js';

const legacyShapes = new Set(['sphere','heart','star','year2027','crest','blessing','medley']);
const classicKinds = new Set(['peony','chrysanthemum','willow','palm','crossette']);
const profiles = {
    pistil: {life:2.8, drag:.58, gravity:3.0, speed:1.65, tail:.14},
    brocade: {life:4.35, drag:.63, gravity:2.1, speed:1.10, tail:.58},
    strobe: {life:3.35, drag:.90, gravity:2.4, speed:1.45, tail:.045},
    fish: {life:3.15, drag:.65, gravity:1.8, speed:.90, tail:.15},
};

function mixBits(value) {
    value = Math.imul(value ^ value >>> 16, 0x7feb352d);
    value = Math.imul(value ^ value >>> 15, 0x846ca68b);
    return (value ^ value >>> 16) >>> 0;
}

export function createFireworkShow(config, seed) {
    // Existing props keep every 2.5 descriptor and random draw unchanged. New
    // styles are explicit choices, rather than replacing the familiar show.
    if (legacyShapes.has(config.shape)) return createClassicFireworkShow(config,seed);
    const show=createClassicFireworkShow({...config,shape:'sphere'},seed);
    if (!Object.hasOwn(profiles,config.shape)) return show;
    let state=(seed^0x35e4c927)>>>0;
    const random=()=>{state=(state+0x9e3779b9)>>>0;return mixBits(state)/4294967296;};
    const profile=profiles[config.shape];
    for(let i=0;i<show.length;i++) {
        // The occasional supporting shot retains one of the five classic
        // flowers, with its original ballistic motion and restrained texture.
        if(i%4===3)continue;
        const shot=show[i],life=profile.life*(.94+random()*.10);
        Object.assign(shot,{kind:config.shape,life,drag:profile.drag,gravity:profile.gravity,
            speed:profile.speed,tail:profile.tail*(.92+random()*.16),
            secondary:false,turn:life*(.40+random()*.14),
            innerScale:.36+random()*.10,innerDelay:.08+random()*.07,
            strobeRate:2.8+random()*1.8,metal:random()<.125?'silver':'gold'});
        if(shot.kind==='brocade') {
            shot.colorA=shot.metal==='silver'?5:3;
            shot.colorB=shot.metal==='silver'?3:7;
            shot.twoTone=false;
        } else if(shot.kind==='pistil') {
            shot.colorB=[5,4,3,2,1,0,2,2][shot.colorA];
        }
    }
    // Keep the classic gap proportions for the new props as well; only fit the
    // longer new afterglows inside the unchanged authoritative expiry.
    const start=show[0].launch,marks=show.map(shot=>shot.launch-start),last=marks.at(-1);
    let span=Infinity;
    for(let i=1;i<show.length;i++) {
        span=Math.min(span,(config.duration*.001-.3-show[i].flight-show[i].life)/(marks[i]/last));
    }
    for(let i=0;i<show.length;i++) {
        show[i].launch=start+marks[i]/last*span;
        show[i].end=show[i].launch+show[i].flight+show[i].life;
    }
    return show;
}

function travel(time, drag) {
    return -Math.expm1(-drag * time) / drag;
}

function gravityFall(time, drag) {
    return (time - travel(time,drag)) / drag;
}

// Writes only the opt-in styles here. Classic stars use the unchanged 2.5 math.
export function writeFireworkStar(shot, index, count, age, patternPoint, right, target) {
    if (shot.theme || classicKinds.has(shot.kind)) {
        writeClassicFireworkStar(shot,index,count,age,patternPoint,right,target);
        return;
    }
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
        const swimming=Math.max(0,age-.13), change=.65+c*.9;
        const first=Math.min(swimming,change),second=Math.max(0,swimming-change);
        const sign=b<.5?-1:1, w1=sign*(.3+b*.9),w2=-sign*(.6+c*1.35);
        const h2=heading+w1*change+sign*(.08+a*.16);
        const speed=shot.radius*(.3+c*.22);
        const spread=shot.radius*(.22+c*.24)*(1-Math.exp(-age*5));
        const sideX=(Math.sin(heading+w1*first)-Math.sin(heading))/w1
            +(Math.sin(h2+w2*second)-Math.sin(h2))/w2;
        const sideZ=(Math.cos(heading)-Math.cos(heading+w1*first))/w1
            +(Math.cos(h2)-Math.cos(h2+w2*second))/w2;
        const sway=(Math.sin((1.6+a*1.8)*swimming+b*6.283)-Math.sin(b*6.283))
            *(1-Math.exp(-swimming*4))*shot.radius*.045;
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
