import {crestPaths} from './crest-outline.js';
import {blessingPaths} from './blessing-outline.js';

// Four independent numeral strokes keep the year readable at every quality level.
// Coordinates are geometric paths, so the shape is identical on every device.
const numeralPaths = {
    2: [[0,.82],[.05,.94],[.16,1],[.34,1],[.46,.94],[.5,.82],
        [.48,.68],[.4,.56],[.07,.12],[0,0],[.5,0]],
    0: [[.08,0],[0,.13],[0,.86],[.08,1],[.42,1],[.5,.86],
        [.5,.13],[.42,0],[.08,0]],
    7: [[0,1],[.5,1],[.12,0]],
};
const yearPaths = [...'2027'].map((digit, index) =>
    numeralPaths[digit].map(([x,y]) => [x+index*.67-1.255,(y-.5)*.98])
);
const patterns = {year2027:yearPaths,crest:crestPaths,blessing:blessingPaths};
const pointCache = new Map();
const segmentCache = new Map();
let cachedPointCount = 0;

export function fireworkPatternPaths(shape) {
    return Object.hasOwn(patterns,shape) ? patterns[shape] : undefined;
}

export function sampleFireworkPattern(shape, count) {
    const paths = fireworkPatternPaths(shape);
    if (!paths) return null;
    count = Math.max(8, Math.min(2800, Math.floor(count)));
    const key = shape + ':' + count;
    if (pointCache.has(key)) return pointCache.get(key);
    let profile = segmentCache.get(shape);
    if (!profile) {
        profile = paths.map(path => {
            const segments = [];
            let length = 0;
            for (let i=1;i<path.length;i++) {
                const a=path[i-1], b=path[i], size=Math.hypot(b[0]-a[0],b[1]-a[1]);
                if (size === 0) continue;
                segments.push({a,b,start:length,length:size});
                length += size;
            }
            const first=path[0], last=path[path.length-1];
            return {segments,length,closed:first[0]===last[0]&&first[1]===last[1]};
        });
        segmentCache.set(shape, profile);
    }
    // Keep every component represented at ordinary detail, including the crest's
    // inner cut-outs. The remaining budget follows each path's visible length.
    const minimum=count>=profile.length*3?3:count>=profile.length?1:0;
    const total=profile.reduce((sum,path)=>sum+path.length,0);
    const spare=count-minimum*profile.length;
    const allocations=profile.map(path=>minimum+Math.floor(path.length/total*spare));
    const remainders=profile.map((path,index)=>({index,fraction:path.length/total*spare%1}))
        .sort((a,b)=>b.fraction-a.fraction||a.index-b.index);
    const left=count-allocations.reduce((sum,n)=>sum+n,0);
    for(let i=0;i<left;i++)allocations[remainders[i].index]++;
    const points=[];
    profile.forEach(({segments,length:total,closed},pathIndex)=>{
        const amount=allocations[pathIndex], start=points.length;
        let segment=0;
        for(let i=0;i<amount;i++) {
            const at=(i+.5)/amount*total;
            while(segment+1<segments.length&&at>segments[segment].start+segments[segment].length)segment++;
            const {a,b,start:from,length}=segments[segment], ratio=(at-from)/length;
            points.push({x:a[0]+(b[0]-a[0])*ratio,y:a[1]+(b[1]-a[1])*ratio,path:pathIndex});
        }
        for(let i=start;i<points.length;i++) {
            const next=i+1<points.length?points[i+1]:closed&&amount>1?points[start]:null;
            if(next){points[i].nextX=next.x;points[i].nextY=next.y;}
        }
    });
    // Full badge lettering needs more samples than a simple numeral. Bound the
    // cached points as well as the entry count so this detail does not steadily
    // increase memory during a long mixed show with varying particle budgets.
    while(pointCache.size && (pointCache.size>=64 || cachedPointCount+points.length>16000)) {
        const oldest=pointCache.keys().next().value;
        cachedPointCount-=pointCache.get(oldest).length;
        pointCache.delete(oldest);
    }
    pointCache.set(key,points);
    cachedPointCount+=points.length;
    return points;
}
