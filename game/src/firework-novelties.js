import * as THREE from 'three';
import {mergeGeometries} from '../vendor/three/examples/jsm/utils/BufferGeometryUtils.js';

const shapes=new Set(['rocket','jellyfish','groundspinner','wheel','candle','crackers']);
export const isNoveltyShape=shape=>shapes.has(shape);
export const noveltyTrailBound=4;
const white=new THREE.Color('#eef9ff'),gold=new THREE.Color('#ffc56a'),ember=new THREE.Color('#ff993c');
const redPaper=new THREE.Color('#a52325');
const colours=['#ff6842','#82ee72','#78bdff','#ffd177','#e9a1f2'].map(c=>new THREE.Color(c));
const seedCache=new Map(),pos={},oldPos={},pose={};
export const crackerStart=index=>.12+index*.12;
export function writeCrackerSite(index,out){out.x=(index%12-5.5)*.045;out.z=(Math.floor(index/12)-1)*.065;return out;}
function bits(x){x=Math.imul(x^x>>>16,0x7feb352d);x=Math.imul(x^x>>>15,0x846ca68b);return(x^x>>>16)>>>0;}
function samples(seed){
    if(seedCache.has(seed))return seedCache.get(seed);
    const result=Array.from({length:128},(_,i)=>{
        const a=bits(seed+Math.imul(i+1,0x9e3779b9)),b=bits(a+0x35a1f7d3);
        return {a:(a&65535)/65535,b:(a>>>16)/65535,c:(b&65535)/65535,d:(b>>>16)/65535};
    });
    if(seedCache.size>=64)seedCache.delete(seedCache.keys().next().value);
    seedCache.set(seed,result);return result;
}

function rocketPosition(age,seed,out){
    const t=Math.max(0,age-.16),progress=Math.min(1,t/1.2),a=(seed%1024)*.00613;
    out.x=Math.cos(a)*.32*progress;out.y=.15+22*(1-(1-progress)**1.35);out.z=Math.sin(a)*.32*progress;
    return out;
}
function jellyPosition(age,seed,out){
    const t=Math.max(0,age-.7),a=(seed%4096)*.001534;
    const lift=t<=4.5?12*(1-Math.exp(-t/1.45)):12*(1-Math.exp(-4.5/1.45))-2.9*(t-4.5)**2;
    out.x=.35*Math.sin(t*1.1+a)*(1-Math.exp(-t*2));
    out.z=.28*Math.cos(t*.9+a)*(1-Math.exp(-t*2));out.y=.13+Math.max(0,lift);
    return out;
}

// The returned pose is only for the visible paper/card prop. Sparks use the
// same trajectory helpers, so a spinner cannot leave its fire behind it.
export function writeNoveltyPose(shape,age,seed,out){
    out.x=out.y=out.z=out.rx=out.ry=out.rz=0;out.visible=true;
    if(shape==='rocket'){
        rocketPosition(age,seed,out);out.visible=age<1.42;out.rz=-.015;
    }else if(shape==='jellyfish'){
        jellyPosition(age,seed,out);out.ry=age*(8+Math.min(4,age*3));out.visible=age<7.8;
    }else if(shape==='groundspinner'){out.ry=age*15;out.y=.065;}
    else if(shape==='wheel'){out.y=1.05;out.rz=-age*9;}
    return out;
}

// A fixed detail allowance includes every luminous head AND opaque paper bit.
// Each slot emits at most one head and four trail segments. The counting pass
// calls this exact function, rather than estimating a special effect's cost.
export function drawNovelty(p,box,elapsed,seed,detail){
    const count=Math.max(0,Math.floor(detail));
    if(!count||elapsed<0||elapsed>=box.config.duration*.001)return;
    const q=samples(seed),bx=box.x,by=box.y,bz=box.z,shape=box.shape;
    const dot=(x,y,z,size,colour,power=1)=>p.dot(bx+x,by+y,bz+z,size,colour,power);
    const trail=(a,b,c,x,y,z,colour,power)=>p.trail(bx+a,by+b,bz+c,bx+x,by+y,bz+z,colour,power);
    if(shape==='rocket'){
        if(elapsed<.16){dot(0,.12,0,.075,gold,.5);return;}
        if(elapsed<1.36){
            rocketPosition(elapsed,seed,pos);dot(pos.x,pos.y,pos.z,.18,white,1.25);
            for(let i=1;i<count;i++){
                const s=q[i%128],back=(i/(count-1))*.22,t=Math.max(.16,elapsed-back);
                rocketPosition(t,seed,oldPos);
                const power=(1-i/count)*(.5+s.a*.35),curl=.025*Math.sin(i*1.8+elapsed*17);
                dot(oldPos.x+curl,oldPos.y,oldPos.z-curl,.035+s.b*.025,gold,power);
            }return;
        }
        const age=elapsed-1.36;if(age>1.55)return;
        rocketPosition(1.36,seed,pos);
        for(let i=0;i<count;i++){
            const s=q[i%128],a=s.a*Math.PI*2,dy=s.b*2-1,span=Math.sqrt(Math.max(0,1-dy*dy));
            if(i===0&&age<.065){dot(pos.x,pos.y,pos.z,.35*(1-age/.065)+.08,white,1.4);continue;}
            const speed=.8+s.c*1.4,t=age,fade=Math.max(0,1-t/(.75+s.d*.8));
            if(!fade)continue;
            const reach=speed*t/(1+t*.6),x=pos.x+Math.cos(a)*span*reach,y=pos.y+dy*reach-1.9*t*t,z=pos.z+Math.sin(a)*span*reach;
            dot(x,y,z,.04+s.c*.03,i%5===0?white:gold,fade);
            const before=Math.max(0,t-.055),r=speed*before/(1+before*.6);
            trail(pos.x+Math.cos(a)*span*r,pos.y+dy*r-1.9*before*before,pos.z+Math.sin(a)*span*r,x,y,z,ember,fade*.65);
        }return;
    }
    if(shape==='jellyfish'){
        jellyPosition(elapsed,seed,pos);
        if(elapsed<5.35)dot(pos.x,pos.y+.03,pos.z,.13,colours[Math.floor(elapsed/2)%colours.length],.85);
        for(let i=1;i<count;i++){
            const s=q[i%128],life=.48+s.a*.45,t=(elapsed+s.b*life)%life,birth=elapsed-t;
            if(birth<0||birth>5.2)continue;
            jellyPosition(birth,seed,oldPos);
            const a=birth*(8+Math.min(4,birth*3))+(i%6)*Math.PI/3;
            const speed=.32+s.c*.45,dx=Math.cos(a)*speed,dz=Math.sin(a)*speed;
            const x=oldPos.x+dx*t,y=oldPos.y-.35*t-2.8*t*t,z=oldPos.z+dz*t;
            if(y<.03)continue;
            const fade=(1-t/life)*(.65+.35*Math.sin(t*28+s.d*12)**2),colour=i%8===0?colours[(i%6)%5]:gold;
            dot(x,y,z,.04+s.c*.025,colour,fade);
            let px=x,py=y,pz=z;
            for(let j=1;j<=3;j++){
                const at=Math.max(0,t-(.20+s.c*.10)*j/3);
                const ox=oldPos.x+dx*at,oy=oldPos.y-.35*at-2.8*at*at,oz=oldPos.z+dz*at;
                trail(ox,oy,oz,px,py,pz,colour,fade*(1-j*.2)*.8);px=ox;py=oy;pz=oz;
            }
        }return;
    }
    if(shape==='groundspinner'||shape==='wheel'){
        const wheel=shape==='wheel',end=wheel?10.9:7.2;
        for(let i=0;i<count;i++){
            const s=q[i%128],life=.25+s.a*(wheel?.38:.29),t=(elapsed+s.b*life)%life,birth=elapsed-t;
            if(birth<0||birth>end)continue;
            const a=birth*(wheel?9:15)+(i%2)*Math.PI;
            const speed=1.35+s.c*(wheel?1.6:1.8),fade=Math.max(0,1-t/life);
            const colour=colours[Math.floor(birth/(wheel?2.3:1.8))%colours.length];
            let x,y,z;
            if(wheel){x=.32*Math.cos(a)-Math.sin(a)*speed*t;y=1.05+.32*Math.sin(a)+Math.cos(a)*speed*t-3.2*t*t;z=(s.d-.5)*.22*t;}
            else{x=Math.cos(a)*(.12+speed*t);y=.065+(.5+s.d*.6)*t-4.4*t*t;z=Math.sin(a)*(.12+speed*t);}
            if(y<.025)continue;
            dot(x,y,z,.035+s.c*.025,colour,fade*.9);
            const last=Math.max(0,t-.06),px=wheel?.32*Math.cos(a)-Math.sin(a)*speed*last:Math.cos(a)*(.12+speed*last);
            const py=wheel?1.05+.32*Math.sin(a)+Math.cos(a)*speed*last-3.2*last*last:.065+(.5+s.d*.6)*last-4.4*last*last;
            const pz=wheel?(s.d-.5)*.22*last:Math.sin(a)*(.12+speed*last);
            trail(px,py,pz,x,y,z,gold,fade*.8);
        }return;
    }
    if(shape==='candle'){
        const active=[];
        for(let i=0;i<8;i++){const t=elapsed-(.3+i*1.55);if(t>=0&&t<2.45)active.push({index:i,t});}
        let allocated=0;
        for(let event=0;event<active.length;event++){
            const {index,t}=active[event],n=Math.floor(count/active.length)+(event<count%active.length?1:0),s=q[index];
            for(let j=0;j<n;j++){
                const back=j===0?0:(j/n)*.28,at=t-back;if(at<0)continue;
                const x=(s.a-.5)*.6*at,y=.42+15*at-4*at*at,z=(s.b-.5)*.6*at;
                if(y<.2)continue;
                const fade=Math.min(1,Math.max(0,(2.45-t)*2.6))*(1-j/(n+.1));
                dot(x,y,z,j===0?.16:.035+s.c*.025,colours[index%5],fade*(j===0?1.1:.75));allocated++;
            }
        }return;
    }
    if(shape==='crackers'){
        const papers=elapsed>.2?Math.floor(count*.55):0,sparks=count-papers;
        const active=[];
        for(let i=0;i<36;i++){const t=elapsed-crackerStart(i);if(t>=0&&t<.32)active.push({index:i,t});}
        for(let event=0;event<active.length;event++){
            const {index,t}=active[event],n=Math.floor(sparks/active.length)+(event<sparks%active.length?1:0);
            writeCrackerSite(index,pos);const cx=pos.x,cz=pos.z;
            for(let j=0;j<n;j++){
                const s=q[(index*7+j)%128],a=s.a*Math.PI*2,speed=.6+s.b*1.3,fade=Math.max(0,1-t/.32);
                if(j===0&&t<.06){dot(cx,.07,cz,.12*(1-t/.06)+.035,white,.9);continue;}
                const x=cx+Math.cos(a)*speed*t,y=.04+(s.c+.25)*t-3*t*t,z=cz+Math.sin(a)*speed*t;
                if(y<.025)continue;dot(x,y,z,.025+s.d*.025,j%4===0?white:gold,fade*.8);
            }
        }
        for(let i=0;i<papers;i++){
            const s=q[(i+37)%128],index=Math.floor(s.a*35.999),t=elapsed-crackerStart(index);
            if(t<.04)continue;
            writeCrackerSite(index,pos);
            const a=s.b*Math.PI*2,travel=Math.min(1.25,t),x=pos.x+Math.cos(a)*travel*(.2+s.c*.55);
            const z=pos.z+Math.sin(a)*travel*(.2+s.d*.55);
            const y=Math.max(.018,.04+(.6+s.c*.6)*t-.75*t*t),scale=Math.min(1,Math.max(.1,(8-elapsed)*2));
            if(p.paper)p.paper(bx+x,by+y,bz+z,(.7+s.b*.6)*scale,a+t*5,redPaper,y<=.019);
            else dot(x,y,z,.04*scale,redPaper,.45);
        }
    }
}

export function noveltyWork(box,elapsed,seed,detail){
    const out={heads:0,trails:0,papers:0};
    drawNovelty({dot(){out.heads++;},trail(){out.trails++;},paper(){out.heads++;out.papers++;}},box,elapsed,seed,detail);
    return out;
}

function painted(g,colour){
    const c=new THREE.Color(colour),a=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<a.length;i+=3)c.toArray(a,i);g.setAttribute('color',new THREE.BufferAttribute(a,3));return g;
}
const propMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.82,metalness:.06});
function segment(a,b,r,colour){
    const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b),axis=to.clone().sub(from);
    const g=new THREE.CylinderGeometry(r,r,axis.length(),7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()));
    return painted(g.translate(...from.lerp(to,.5).toArray()),colour);
}
function box(x,y,z,sx,sy,sz,c){return painted(new THREE.BoxGeometry(sx,sy,sz).translate(x,y,z),c);}
function cylinder(x,y,z,r,h,c){return painted(new THREE.CylinderGeometry(r,r,h,10).translate(x,y,z),c);}
function crackerPiece(x=0,z=0){return [
    painted(new THREE.CylinderGeometry(.019,.019,.062,6).rotateX(Math.PI/2).translate(x,.024,z),'#bd3030'),
    box(x,.027,z+.025,.035,.013,.008,'#dfb65c'),
];}
function parts(shape){
    const base=[],moving=[];
    if(shape==='rocket'){
        base.push(box(0,.04,0,.28,.08,.28,'#644c39'));
        moving.push(box(.026,.24,0,.012,.53,.012,'#a58a58'),cylinder(0,.45,0,.052,.22,'#b02f30'),
            painted(new THREE.ConeGeometry(.055,.09,10).translate(0,.605,0),'#e7b968'),cylinder(0,.39,0,.053,.022,'#eac169'));
    }else if(shape==='jellyfish'){
        base.push(box(0,.012,0,.32,.024,.3,'#8c342b'));
        moving.push(cylinder(0,0,0,.12,.07,'#c63d46'),box(0,0,0,.36,.017,.065,'#c8a45a'),box(0,.012,0,.065,.017,.36,'#d4667c'));
    }else if(shape==='groundspinner'){
        base.push(box(0,.012,0,.20,.024,.20,'#6c513c'));
        moving.push(cylinder(0,0,0,.105,.09,'#b82f32'),box(0,0,0,.29,.025,.07,'#d9b465'),cylinder(0,.055,0,.027,.025,'#e9d29b'));
    }else if(shape==='wheel'){
        base.push(segment([-.30,.015,0],[0,1.05,0],.025,'#765b40'),segment([.30,.015,0],[0,1.05,0],.025,'#765b40'),
            segment([0,.015,-.24],[0,1.05,0],.025,'#765b40'));
        const ring=painted(new THREE.TorusGeometry(.27,.014,5,20),'#cba75a');moving.push(ring);
        for(let i=0;i<4;i++){const a=i*Math.PI/2;moving.push(segment([0,0,0],[Math.cos(a)*.28,Math.sin(a)*.28,0],.018,'#b73732'));
            const tube=painted(new THREE.CylinderGeometry(.026,.026,.13,7).rotateZ(a).translate(Math.cos(a)*.25,Math.sin(a)*.25,0),'#bd3332');moving.push(tube);}
    }else if(shape==='candle'){
        base.push(cylinder(0,.27,0,.055,.52,'#a62b35'),cylinder(0,.53,0,.057,.018,'#d6ad61'),box(0,.015,0,.18,.03,.18,'#66523e'));
    }else if(shape==='crackers'){
        for(let i=0;i<36;i++){
            writeCrackerSite(i,pose);
            base.push(painted(new THREE.CylinderGeometry(.007,.007,.047,5).rotateX(Math.PI/2).translate(pose.x,.009,pose.z),'#44342d'));
            moving.push(...crackerPiece(pose.x,pose.z));
        }
        for(const z of [-.065,0,.065])base.push(segment([-.27,.012,z],[.27,.012,z],.003,'#513c2c'));
    }
    return {base,moving};
}

export function createNoveltyProp(shape,part='whole'){
    if(shape==='crackers'&&part==='piece'){
        const selected=crackerPiece(),geometry=mergeGeometries(selected);for(const g of selected)g.dispose();
        return {geometry,material:propMaterial};
    }
    const pieces=parts(shape);
    let selected=part==='base'?pieces.base:part==='moving'?pieces.moving:[];
    if(part==='whole'){
        selected=[...pieces.base];writeNoveltyPose(shape,0,0,pose);
        const matrix=new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pose.rx,pose.ry,pose.rz)).setPosition(pose.x,pose.y,pose.z);
        selected.push(...pieces.moving.map(g=>g.applyMatrix4(matrix)));
    }
    if(!selected.length)selected=[painted(new THREE.BoxGeometry(.001,.001,.001),'#705943')];
    const geometry=mergeGeometries(selected);for(const g of selected)g.dispose();
    // Dispose unused primitive buffers created for the other part as well.
    for(const g of [...pieces.base,...pieces.moving])if(!selected.includes(g))g.dispose();
    return {geometry,material:propMaterial};
}
