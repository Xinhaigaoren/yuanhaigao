import * as THREE from 'three';
import {mergeGeometries} from '../vendor/three/examples/jsm/utils/BufferGeometryUtils.js';
import {fireworkItems, fireworkConfig, isFireworkBox} from './firework-items.js';
import {fireworkPatternPaths, sampleFireworkPattern} from './firework-patterns.js';
import {createFireworkShow, writeFireworkStar} from './firework-motion.js';
import {isNoveltyShape, noveltyTrailBound, noveltyWork, drawNovelty,
    createNoveltyProp, writeNoveltyPose, crackerStart, writeCrackerSite} from './firework-novelties.js';

const burnSeconds = 6;
const maxHeld = 51;
const grip = new THREE.Vector3(.36,.45,-.11);
const tip = new THREE.Vector3(.585,1.065,-.185);
const up = new THREE.Vector3(0,1,0);
const boxSize = .51;

function coloured(geometry, color) {
    const tint = new THREE.Color(color);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors,3));
    return geometry;
}

function rod(a,b,radius,color) {
    const axis = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(radius,radius,axis.length(),8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()));
    const center = a.clone().lerp(b,.5);
    return coloured(g.translate(center.x,center.y,center.z),color);
}

function handGeometry() {
    const cuff = new THREE.SphereGeometry(1,10,8).scale(.091,.074,.078).translate(.298,.433,-.078);
    const mitten = new THREE.SphereGeometry(1,12,8).scale(.083,.072,.072).translate(grip.x,grip.y,grip.z);
    return mergeGeometries([coloured(cuff,'#334f85'),coloured(mitten,'#f7d09e')]);
}

function stickGeometry() {
    const bottom = grip.clone().lerp(tip,-.14), collar = grip.clone().lerp(tip,.20);
    return mergeGeometries([rod(bottom,collar,.018,'#ac4431'),rod(collar,tip,.0085,'#90949a'),
        rod(grip.clone().lerp(tip,.23),grip.clone().lerp(tip,.31),.012,'#eebf67')]);
}

function shapePath(c, shape) {
    c.beginPath();
    const pattern=fireworkPatternPaths(shape);
    if (pattern) {
        for (const path of pattern) {
            c.moveTo(path[0][0]*48,-path[0][1]*48);
            for(let i=1;i<path.length;i++)c.lineTo(path[i][0]*48,-path[i][1]*48);
        }
    } else if(shape==='medley') {
        for(const [x,y,r] of [[-28,12,25],[26,17,23],[0,-27,26]]) {
            for(let i=0;i<8;i++) {
                const a=i*Math.PI/4;
                c.moveTo(x+Math.cos(a)*r*.28,y+Math.sin(a)*r*.28);
                c.lineTo(x+Math.cos(a)*r,y+Math.sin(a)*r);
            }
        }
    } else if (shape==='pistil') {
        for(const r of [24,53])for(let i=0;i<12;i++) {
            const a=i*Math.PI/6;
            c.moveTo(Math.cos(a)*r*.62,Math.sin(a)*r*.62);
            c.lineTo(Math.cos(a)*r,Math.sin(a)*r);
        }
    } else if (shape==='brocade') {
        for(let i=0;i<9;i++) {
            const a=(i/8-1)*Math.PI, x=Math.cos(a)*53, y=Math.sin(a)*48;
            c.moveTo(0,-22);c.quadraticCurveTo(x,y-22,x*.86,y+39);
        }
    } else if (shape==='strobe') {
        for(const [x,y,r] of [[-30,-25,19],[30,-31,25],[0,27,29],[44,29,12]]) {
            c.moveTo(x-r,y);c.lineTo(x-r*.2,y-r*.2);c.lineTo(x,y-r);
            c.lineTo(x+r*.2,y-r*.2);c.lineTo(x+r,y);c.lineTo(x+r*.2,y+r*.2);
            c.lineTo(x,y+r);c.lineTo(x-r*.2,y+r*.2);c.closePath();
        }
    } else if (shape==='fish') {
        for(const [x,y,flip] of [[-15,-35,1],[19,1,-1],[-18,34,1]]) {
            c.moveTo(x-40,y+10);c.bezierCurveTo(x-18,y+10*flip,x-21,y-18*flip,x+9,y-10*flip);
            c.bezierCurveTo(x+25,y+10*flip,x+26,y-10*flip,x+46,y-4*flip);
        }
    } else if (shape === 'heart') {
        c.moveTo(0,46); c.bezierCurveTo(-89,-13,-51,-77,0,-36);
        c.bezierCurveTo(51,-77,89,-13,0,46);
    } else if (shape === 'star') {
        for (let i=0;i<10;i++) {
            const a=-Math.PI/2+i*Math.PI/5,r=i%2?27:61;
            if(i)c.lineTo(Math.cos(a)*r,Math.sin(a)*r);else c.moveTo(Math.cos(a)*r,Math.sin(a)*r);
        }
        c.closePath();
    } else {
        c.arc(0,0,53,0,Math.PI*2);
        if (shape === 'sphere') {
            c.moveTo(-53,0);c.ellipse(0,0,53,19,0,Math.PI,Math.PI*3);
            c.moveTo(0,-53);c.ellipse(0,0,19,53,0,-Math.PI/2,Math.PI*1.5);
        }
    }
    c.stroke();
}

function boxShape(shape, size) {
    const canvas = document.createElement('canvas');
    canvas.width=512; canvas.height=256;
    const c=canvas.getContext('2d');
    for (let side=0;side<2;side++) {
        c.save(); c.translate(side*256,0);
        const red=c.createLinearGradient(0,0,235,250);
        red.addColorStop(0,'#c84539'); red.addColorStop(.48,'#aa2629'); red.addColorStop(1,'#7d1621');
        c.fillStyle=red; c.fillRect(0,0,256,256);
        c.strokeStyle='#efbd71'; c.lineWidth=5; c.strokeRect(9,9,238,238);
        c.lineWidth=2; c.strokeRect(16,16,224,224);
        if (side===0) {
            for (const y of [27,216]) {
                c.fillStyle='#75232a'; c.fillRect(19,y,218,12);
                c.strokeStyle='#d89851'; c.beginPath(); c.moveTo(19,y+6);c.lineTo(237,y+6);c.stroke();
            }
            c.save(); c.translate(128,127); c.rotate(Math.PI/4);
            c.fillStyle='#8a2227'; c.fillRect(-58,-58,116,116);
            c.strokeStyle='#f7ca83'; c.lineWidth=5; c.strokeRect(-58,-58,116,116); c.restore();
            c.fillStyle='#ffe4a6'; c.textAlign='center'; c.textBaseline='middle';
            if (shape==='fountain') {
                c.font='bold 72px "KaiTi","STKaiti","Noto Serif CJK SC",serif';c.fillText('春',128,130);
            } else {
                c.save();c.translate(128,127);c.strokeStyle='#ffe4a6';c.lineWidth=6;
                shapePath(c,shape);c.restore();
                const marks={small:1,medium:2,large:3,grand:4,long:5}[size]||2;
                for(let i=0;i<marks;i++) {
                    c.beginPath();c.arc(128+(i-(marks-1)*.5)*19,204,4,0,Math.PI*2);c.fill();
                }
            }
        } else {
            c.translate(128,128);
            for (let k=0;k<12;k++){
                c.rotate(Math.PI/6);c.fillStyle=k%2?'#eaa65c':'#f7cf82';
                c.beginPath();c.moveTo(-3,-31);c.lineTo(0,-82);c.lineTo(3,-31);c.closePath();c.fill();
            }
            c.fillStyle='#622530'; c.beginPath(); c.arc(0,0,24,0,Math.PI*2); c.fill();
            c.strokeStyle='#e6b875'; c.lineWidth=4; c.stroke();
        }
        c.restore();
    }
    const texture=new THREE.CanvasTexture(canvas);
    texture.colorSpace=THREE.SRGBColorSpace;
    const geometry=new THREE.BoxGeometry(boxSize,.44,boxSize).translate(0,.22,0);
    const uv=geometry.attributes.uv;
    for (let i=0;i<uv.count;i++){
        const face=Math.floor(i/4);
        // Inset each tile slightly so mip filtering does not borrow an adjacent red label.
        const tileOffset = (face === 2 || face === 3) ? .5 : 0;
        uv.setXY(i,tileOffset+.004+uv.getX(i)*.492, .008+uv.getY(i)*.984);
    }
    return {geometry, material:new THREE.MeshStandardMaterial({map:texture,roughness:.8,
        emissive:0xffffff,emissiveMap:texture,emissiveIntensity:.22})};
}

function makeBatch(scene,name,geometry,material,capacity) {
    const batch=new THREE.InstancedMesh(geometry,material,capacity);
    batch.name=name;batch.count=0;batch.visible=false;batch.frustumCulled=false;
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(batch);
    return batch;
}

const palette=['#fff5cf','#ffc36a','#ffa355','#70d9ff','#ff9fe1','#95efc4'].map(c=>new THREE.Color(c));
const burstPalette=['#ff492b','#65ff5a','#4e9bff','#ffc05b','#ba69ff','#eaf7ff','#ff67a9','#ff7825']
    .map(c=>new THREE.Color(c));
const silver=new THREE.Color('#edfbff'), gold=new THREE.Color('#ffc76b');
const emberGold=new THREE.Color('#ff9c37');
const burstColour=new THREE.Color(), tailColour=new THREE.Color();
const starHead=new THREE.Vector3(), starPrevious=new THREE.Vector3(), starOlder=new THREE.Vector3();
function generateSeeds() {
    let state=73471;
    const rand=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
    return Array.from({length:256},()=>{
        const angle=rand()*Math.PI*2, vertical=rand()*2-1, span=Math.sqrt(1-vertical*vertical);
        return {dx:span*Math.cos(angle),dy:vertical,dz:span*Math.sin(angle),angle,phase:rand(),
            size:rand(),life:rand(),spread:rand(),tint:rand()};
    });
}
const seeds=generateSeeds();

// Two shared buffers cover every player and lit box. Transparent fragments are confined
// to small particles; opaque walls and the ground continue to cover sparks behind them.
function particles(scene) {
    const capacity=3200;
    const trailCapacity=12000;
    const dots=new THREE.BufferGeometry(), trails=new THREE.BufferGeometry();
    function attr(g,name,width,count) {
        const a=new THREE.BufferAttribute(new Float32Array(count*width),width);
        a.setUsage(THREE.DynamicDrawUsage);g.setAttribute(name,a);return a;
    }
    const pos=attr(dots,'position',3,capacity), col=attr(dots,'color',3,capacity), radius=attr(dots,'diameter',1,capacity);
    const path=attr(trails,'position',3,trailCapacity*2), tint=attr(trails,'color',3,trailCapacity*2);
    const uniforms={pixels:{value:1}};
    const material=new THREE.ShaderMaterial({uniforms,vertexColors:true,transparent:true,depthWrite:false,
        toneMapped:false,blending:THREE.AdditiveBlending,
        vertexShader:`uniform float pixels; attribute float diameter; varying vec3 lightColor;
        void main(){vec4 view=modelViewMatrix*vec4(position,1.0);
          gl_Position=projectionMatrix*view; gl_PointSize=clamp(diameter*pixels/max(.05,-view.z),2.2,38.);
          lightColor=color;}`,
        fragmentShader:`varying vec3 lightColor;
        void main(){vec2 p=gl_PointCoord*2.-1.;float r=length(p);
          if(r>1.)discard;
          float body=1.-smoothstep(.22,1.,r);
          float core=exp(-8.*r*r);
          float heat=max(lightColor.r,max(lightColor.g,lightColor.b));
          vec3 emission=mix(lightColor,vec3(heat),core*.58)*(1.+body*.4);
          float alpha=clamp(body*1.25+.28*(1.-r)*(1.-r),0.,1.);
          gl_FragColor=vec4(emission,alpha);
          #include <colorspace_fragment>
        }`});
    const glints=new THREE.Points(dots,material);glints.name='Firework glints';
    const lines=new THREE.LineSegments(trails,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,
        depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending}));
    lines.name='Firework streaks';
    for(const o of [glints,lines]){o.visible=false;o.frustumCulled=false;o.renderOrder=2;scene.add(o);}
    let heads=0,segments=0,paperHeads=0,papers;
    const paperMatrix=new THREE.Matrix4(),paperEuler=new THREE.Euler(),paperScale=new THREE.Vector3();
    return {
        reset(pixels){heads=segments=paperHeads=0;uniforms.pixels.value=pixels;},
        dot(x,y,z,size,color,power=1){
            if(heads+paperHeads>=capacity)return;
            pos.setXYZ(heads,x,y,z);col.setXYZ(heads,color.r*power,color.g*power,color.b*power);
            radius.setX(heads,size);heads++;
        },
        paper(x,y,z,size,angle,color,flat){
            if(heads+paperHeads>=capacity)return;
            if(!papers){
                papers=new THREE.InstancedMesh(new THREE.PlaneGeometry(.045,.065),
                    new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide,depthWrite:false}),capacity);
                papers.name='Firework paper';papers.count=0;papers.frustumCulled=false;papers.renderOrder=2;
                papers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(papers);
            }
            paperEuler.set(flat?-Math.PI/2:Math.sin(angle)*.7,flat?0:angle*.5,angle);
            paperMatrix.makeRotationFromEuler(paperEuler).scale(paperScale.set(size,size,size)).setPosition(x,y,z);
            papers.setMatrixAt(paperHeads,paperMatrix);papers.setColorAt(paperHeads,color);paperHeads++;
        },
        trail(x1,y1,z1,x2,y2,z2,color,power){
            if(segments>=trailCapacity)return;
            const i=segments++*2;
            path.setXYZ(i,x1,y1,z1);path.setXYZ(i+1,x2,y2,z2);
            tint.setXYZ(i,color.r*.45*power,color.g*.45*power,color.b*.45*power);
            tint.setXYZ(i+1,color.r*power*1.8,color.g*power*1.8,color.b*power*1.8);
        },
        finish(){
            for(const [g,mesh,n] of [[dots,glints,heads],[trails,lines,segments*2]]){
                mesh.visible=n>0;g.setDrawRange(0,n);
                if(!n)continue;
                for(const a of Object.values(g.attributes)) {
                    a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true;
                }
            }
            if(papers){
                papers.count=paperHeads;papers.visible=paperHeads>0;
                if(paperHeads){
                    papers.instanceMatrix.clearUpdateRanges();papers.instanceMatrix.addUpdateRange(0,paperHeads*16);
                    papers.instanceMatrix.needsUpdate=true;
                    papers.instanceColor.clearUpdateRanges();papers.instanceColor.addUpdateRange(0,paperHeads*3);
                    papers.instanceColor.needsUpdate=true;
                }
            }
        },
        counts:()=>({particles:heads+paperHeads,trails:segments,papers:paperHeads}),
    };
}

function sparkle(p,center,time,seed,count) {
    const {x,y,z}=center;
    p.dot(x,y,z,.100,palette[0],1.15);
    for(let i=0;i<count;i++) {
        const q=seeds[(i+seed)%seeds.length];
        const phase=(time/(.20+q.life*.4)+q.phase)%1;
        const pulse=Math.sin(Math.PI*phase)**2;
        if(pulse<.14)continue;
        const distance=.025+q.spread*.155;
        const a=x+q.dx*distance,b=y+q.dy*distance,c=z+q.dz*distance;
        const color=q.tint<.45?palette[0]:palette[1];
        p.dot(a,b,c,.019+q.size*.029,color,pulse);
        if(i%3===0) p.trail(x+q.dx*distance*.38,y+q.dy*distance*.38,z+q.dz*distance*.38,a,b,c,color,.83*pulse);
    }
}

function fountain(p,box,elapsed,seed,count) {
    const base=box.y+.44;
    for(let i=0;i<count;i++){
        const q=seeds[(i+seed)%seeds.length], life=.64+q.life*.78;
        // Set the first launch and the last fading embers from the shared ignition
        // timestamp so entering halfway through the show cannot replay its beginning.
        const t=(elapsed+q.phase*life)%life;
        const birth=elapsed-t;
        if(birth<0 || birth>burnSeconds-1.1) continue;
        const angle=q.angle+.14*Math.sin(birth*4.1);
        const spread=.20+q.spread*1.26;
        const dx=Math.cos(angle)*spread,dz=Math.sin(angle)*spread;
        const vy=3.5+q.size*3.8;
        const yAt=s=>base+vy*s-3.95*s*s;
        const y=yAt(t);
        if(y<base)continue;
        const x=box.x+dx*t,z=box.z+dz*t,last=Math.max(0,t-(.038+.04*q.spread));
        const power=Math.min(1,(life-t)*4,Math.max(0,(burnSeconds-elapsed)*2.5));
        const tint=q.tint<.48?1: q.tint<.62?0:3+Math.min(2,Math.floor(((q.tint-.62)/.38)*3));
        const color=palette[tint];
        p.trail(box.x+dx*last,yAt(last),box.z+dz*last,x,y,z,color,.9*power);
        p.dot(x,y,z,.046+q.spread*.045,color,power);
    }
    if(elapsed<burnSeconds-1.1&&box.pilotLimit!==0)p.dot(box.x,base+.04,box.z,.25,palette[1]);
}

function trailSegments(shot, distance) {
    if(shot.theme==='crest')return 0;
    if(shot.theme==='blessing')return 1;
    if(shot.kind==='strobe')return 0;
    if(distance>120*120)return 1;
    if(shot.kind==='brocade')return 6;
    if(shot.kind==='horsetail')return 6;
    if(shot.kind==='willow')return 6;
    if(shot.kind==='fish')return 3;
    if(shot.kind==='palm')return 5;
    if(shot.kind==='peony')return 2;
    if(shot.kind==='fallingleaf')return 2;
    return 3;
}

function starWeight(shot) {
    if(shot.theme==='crest')return 16;
    if(shot.theme==='blessing')return 8;
    if(shot.theme==='year2027')return 2;
    return 1;
}

function starDetail(shot,box) {
    if(shot.theme==='crest')return 2400;
    if(shot.theme==='blessing')return 1400;
    const density=shot.kind==='strobe'?1.05:shot.kind==='brocade'?1.08:
        shot.kind==='fish'?.78:shot.kind==='fallingleaf'?.78:1;
    return Math.round(box.config.richness*density);
}

function aerial(p,box,elapsed,seed,baseCount,right) {
    const show=box.show||createFireworkShow(box.config,seed);
    const base=box.y+.46;
    let rocketIndex=0,flashIndex=0;
    for(const shot of show) {
        const time=elapsed-shot.launch;
        if(time<0||time>shot.flight+shot.life)continue;
        const cx=box.x+shot.dx, cy=base+shot.height, cz=box.z+shot.dz;
        if(time<shot.flight) {
            if(rocketIndex++>=(box.rocketLimit??Infinity))continue;
            const progress=time/shot.flight;
            const rise=1-Math.pow(1-progress,1.6);
            const bend=progress*(.85+.15*progress);
            p.dot(box.x+shot.dx*bend,base+shot.height*rise,box.z+shot.dz*bend,.23,silver,1.6);
            const rocketDots=box.rocketDots??12;
            for(let j=1;j<=rocketDots;j++) {
                const fraction=j/rocketDots;
                const back=Math.max(0,progress-fraction*12*(.009+shot.tail*.018));
                const power=(1-fraction*.92)*(.72+.25*Math.sin(j*2.3+shot.seed));
                const arc=back*(.85+.15*back);
                p.dot(box.x+shot.dx*arc,base+shot.height*(1-Math.pow(1-back,1.6)),
                    box.z+shot.dz*arc,.045+power*.045,j<4?silver:gold,power);
            }
            continue;
        }
        const age=time-shot.flight;
        if(age<.085&&flashIndex++<(box.flashLimit??Infinity))p.dot(cx,cy,cz,.8*(1-age/.085)+.13,silver,1.75);
        const scale=box.detailScale??1;
        const count=Math.max(0,Math.floor(Math.min(starDetail(shot,box)*scale,baseCount*starWeight(shot)*scale)));
        const pattern=shot.theme&&count>0?sampleFireworkPattern(shot.theme,count):null;
        const segments=trailSegments(shot,box.distance||0);
        for(let i=0;i<count;i++) {
            const q=seeds[(i+shot.seed)%seeds.length];
            const life=shot.life*((shot.theme ? .9 : .67)+q.life*(shot.theme ? .1 : .33));
            if(age>life)continue;
            if(shot.kind==='crossette'&&age<shot.splitAge&&i%4!==0)continue;
            const inner=shot.kind==='pistil'&&i<Math.ceil(count*.28);
            if(inner&&age<(shot.innerDelay??.1))continue;
            const fishPearl=shot.kind==='fish'&&i%7===0;
            // Strobe stars have a real dark interval, independently phased and
            // slightly detuned. Raising the RGB alone must not leave a white dot.
            let scintillation=1;
            if(shot.kind==='strobe') {
                const phase=(age*(shot.strobeRate??3.6)*(.86+q.life*.28)+q.phase)%1;
                const pulse=Math.max(0,1-Math.abs(phase-.26)/.26);
                if(pulse<.03)continue;
                scintillation=(.80+q.tint*.22)*pulse*pulse*(3-2*pulse);
            } else if(shot.kind==='fish'&&!fishPearl) {
                const phase=(age*(3.2+q.life*2.3)+q.phase)%1;
                if(phase<.13)continue;
                scintillation=.65+.35*Math.sin(age*31+q.phase*30)**2;
            } else if(shot.kind==='brocade') {
                const glint=Math.max(0,Math.sin(age*(14+q.life*18)+q.phase*29));
                scintillation=.42+.46*glint**4;
            } else if(shot.kind==='fallingleaf') {
                scintillation=.55+.40*Math.sin(age*(3+q.life*2)+q.phase*13)**2;
            }
            writeFireworkStar(shot,i,count,age,pattern?.[i],right,starHead);
            let colour=shot.colorA;
            if(inner||shot.kind!=='pistil'&&shot.twoTone&&i%4===0)colour=shot.colorB;
            burstColour.copy(burstPalette[colour]);
            const turn=Math.max(0,Math.min(1,(age-shot.turn)/.42));
            burstColour.lerp(burstPalette[inner?shot.colorA:shot.colorB],turn);
            if(shot.kind==='brocade') {
                const cool=Math.max(0,Math.min(1,(age/life-.24)/.76));
                burstColour.copy(shot.metal==='silver'?silver:gold)
                    .lerp(emberGold,cool*(shot.metal==='silver'?.60:.82));
            } else if(shot.kind==='fish') {
                if(fishPearl)burstColour.copy(burstPalette[[0,1,7][Math.floor(i/7)%3]]);
                else burstColour.copy(silver).lerp(gold,Math.min(.42,age/life*.42));
            }
            const fade=Math.min(1,Math.max(0,(life-age)/(.45+q.life*.55)));
            const twinkle=shot.kind==='willow'? .7+.3*Math.sin(age*34+q.phase*20)**2:
                .88+.12*Math.sin(age*21+q.phase*20);
            const power=fade*twinkle*scintillation;
            const primarySplit=shot.kind==='crossette'&&age<shot.splitAge;
            const thick=shot.kind==='palm'||primarySplit;
            const diameter=shot.theme==='crest'?.07+q.size*.03:
                shot.theme==='blessing'?.10+q.size*.045:
                shot.kind==='fish'?(fishPearl?.16+q.size*.07:.11+q.size*.055):
                shot.kind==='strobe'?.13+q.size*.07:
                shot.kind==='fallingleaf'?.11+q.size*.05:
                (thick ? .23 : .13)+q.size*(thick ? .10 : .075);
            p.dot(cx+starHead.x,cy+starHead.y,cz+starHead.z,diameter,burstColour,power*1.35);
            starPrevious.copy(starHead);
            const tail=shot.tail*(.65+q.spread*.7);
            const starSegments=fishPearl?1:inner?Math.min(1,segments):segments;
            for(let segment=1;segment<=starSegments;segment++) {
                const before=Math.max(0,age-tail*segment/starSegments);
                writeFireworkStar(shot,i,count,before,pattern?.[i],right,starOlder);
                const taper=(1-(segment-.5)/(starSegments+1))**1.6;
                const cooling=shot.kind==='fish'?.24:.75;
                tailColour.copy(burstColour).lerp(emberGold,.15+segment/starSegments*cooling);
                const fishGap=shot.kind==='fish'&&!fishPearl&&((before*8.3+q.phase)%1)>.79;
                if(!fishGap)p.trail(cx+starOlder.x,cy+starOlder.y,cz+starOlder.z,
                    cx+starPrevious.x,cy+starPrevious.y,cz+starPrevious.z,tailColour,power*taper);
                starPrevious.copy(starOlder);
            }
        }
    }
}

function seedFor(id){
    const text=String(id);let h=0;
    for(let i=0;i<text.length;i++)h=(h*31+text.charCodeAt(i))>>>0;
    return h;
}

export function createFireworkRenderer(scene,camera) {
    let hand,stick,fx,clockOffset=0,boxes=[],activeMs=0,heads=0,liveBoxes=0,aerialBoxes=0;
    const boxBatches=new Map();
    let pixels=1,now=0;
    const point=new THREE.Vector3(), transform=new THREE.Matrix4();
    const carriedBox=new THREE.Matrix4().makeRotationY(-.22).scale(new THREE.Vector3(.75,.75,.75)).setPosition(.49,.27,-.15);
    const frustum=new THREE.Frustum(), projector=new THREE.Matrix4(), bounds=new THREE.Sphere();
    const right=new THREE.Vector3();
    const noveltyPose={},noveltyEuler=new THREE.Euler();
    const nearby=[];
    function brownMaterial(){return new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8});}
    function carton(shape='fountain',size='medium',part='whole'){
        const key=(shape==='fountain'?shape:shape+'_'+size)+(part==='whole'?'':'_'+part);
        if(!boxBatches.has(key)){
            const {geometry,material}=isNoveltyShape(shape)?createNoveltyProp(shape,part):boxShape(shape,size);
            const capacity=shape==='crackers'&&part==='piece'?1536:256;
            boxBatches.set(key,makeBatch(scene,'Festival boxes '+key,geometry,material,capacity));
        }
        return boxBatches.get(key);
    }
    function put(batch,matrix){if(batch.count<batch.instanceMatrix.count)batch.setMatrixAt(batch.count++,matrix);}
    function effect(){
        if(!fx){fx=particles(scene);fx.reset(pixels);}
        return fx;
    }
    return {
        setBoxes(list,offset=0) {
            clockOffset=Number.isFinite(offset)?offset:0;
            const previous=new Map(boxes.map(box=>[box.id,box]));
            boxes=(Array.isArray(list)?list:[]).filter(b=>b && [b.x,b.y,b.z].every(Number.isFinite))
                .map(b=>{
                    const config=fireworkConfig(b);
                    const seed=seedFor(b.id), old=previous.get(b.id);
                    const novelty=isNoveltyShape(config.shape);
                    const show=config.shape==='fountain'||novelty?[]:
                        old?.shape===config.shape&&old?.size===config.size?old.show:createFireworkShow(config,seed);
                    const ceiling=novelty?config.height+config.radius*2+1:
                        show.reduce((height,shot)=>Math.max(height,shot.height+shot.radius*2.5),0);
                    return {...b,shape:config.shape,size:config.size,config,
                        duration:config.duration*.001,seed,show,ceiling,novelty,
                        pos:new THREE.Vector3(b.x,b.y,b.z),distance:0};
                });
        },
        begin(height){
            now=Date.now()+clockOffset;pixels=height*.5*camera.projectionMatrix.elements[5];activeMs=heads=liveBoxes=aerialBoxes=0;
            for(const b of [hand,stick])if(b)b.count=0;
            for(const b of boxBatches.values())b.count=0;
            fx?.reset(pixels);
        },
        held(kind,matrix,id) {
            if(kind!=='sparkler'&&!isFireworkBox(kind))return;
            point.setFromMatrixPosition(matrix);
            const distance=point.distanceToSquared(camera.position);
            if(distance>65*65)return;
            hand??=makeBatch(scene,'Festival mittens',handGeometry(),brownMaterial(),maxHeld);
            put(hand,matrix);
            if(isFireworkBox(kind)){
                const item=fireworkItems[kind];
                put(carton(item.shape,item.size),transform.multiplyMatrices(matrix,carriedBox));return;
            }
            stick??=makeBatch(scene,'Handheld sparklers',stickGeometry(),brownMaterial(),maxHeld);
            put(stick,matrix);
            if(distance>40*40)return;
            point.copy(tip).applyMatrix4(matrix);
            const seed=seedFor(id);
            sparkle(effect(),point,(now%3600000)*.001,seed,distance<14*14?26:10);
            activeMs=80;
        },
        finish() {
            if (!hand && !boxBatches.size && !boxes.length) return;
            nearby.length=0;
            if(boxes.length) {
                camera.updateMatrixWorld();
                frustum.setFromProjectionMatrix(projector.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
                right.setFromMatrixColumn(camera.matrixWorld,0);right.y=0;right.normalize();
            }
            for(const b of boxes){
                const age=b.litAt>0?Math.max(0,(now-b.litAt)*.001):-1;
                if(age>=b.duration)continue;
                const high=b.shape!=='fountain'&&(!b.novelty||b.config.height>3);
                const d=b.pos.distanceToSquared(camera.position);
                const reach=high?280:115;
                if(d>reach*reach)continue;
                bounds.center.copy(b.pos);
                bounds.center.y+=age>=0?(high||b.novelty?b.ceiling*.5:1.8):b.novelty?.7:.22;
                bounds.radius=age>=0?(high||b.novelty?b.ceiling*.5+b.config.radius*1.5:2.8):b.novelty?1.0:.45;
                if(!frustum.intersectsSphere(bounds))continue;
                if(b.novelty&&age>=0){
                    put(carton(b.shape,b.size,'base'),transform.makeTranslation(b.x,b.y,b.z));
                    if(b.shape==='crackers'){
                        const pieces=carton(b.shape,b.size,'piece');
                        for(let i=0;i<36;i++){
                            if(age>=crackerStart(i))continue;
                            writeCrackerSite(i,noveltyPose);
                            put(pieces,transform.makeTranslation(b.x+noveltyPose.x,b.y,b.z+noveltyPose.z));
                        }
                    }
                    if(['rocket','jellyfish','groundspinner','wheel'].includes(b.shape)){
                        writeNoveltyPose(b.shape,age,b.seed,noveltyPose);
                        if(noveltyPose.visible){
                            noveltyEuler.set(noveltyPose.rx,noveltyPose.ry,noveltyPose.rz);
                            transform.makeRotationFromEuler(noveltyEuler).setPosition(b.x+noveltyPose.x,b.y+noveltyPose.y,b.z+noveltyPose.z);
                            put(carton(b.shape,b.size,'moving'),transform);
                        }
                    }
                }else put(carton(b.shape,b.size),transform.makeTranslation(b.x,b.y,b.z));
                const effectReach=high?260:90;
                if(age>=0 && d<effectReach*effectReach){b.distance=d;nearby.push(b);}
            }
            nearby.sort((a,b)=>a.distance-b.distance);
            let starWork=0,tailWork=0,rocketWork=0;
            for(const [index,b] of nearby.entries()) {
                b.starWork=b.tailWork=b.rockets=b.flashes=b.pilots=0;
                b.detailScale=index<4?1:index<12?.45:.22;
                if(b.distance>120*120)b.detailScale=Math.min(b.detailScale,.35);
                b.baseDetail=b.config.richness;
                const elapsed=Math.max(0,(now-b.litAt)*.001);
                if(b.shape==='fountain') {
                    b.starWork=b.tailWork=1;
                    b.baseDetail=index<5?(b.distance<24*24?120:70):index<12?36:10;
                    b.pilots=elapsed<burnSeconds-1.1?1:0;
                }else if(b.novelty){
                    b.starWork=1;b.tailWork=noveltyTrailBound;
                    b.baseDetail=Math.max(1,Math.floor(b.config.richness*b.detailScale));
                }
                for(const shot of b.show) {
                    const time=elapsed-shot.launch;
                    if(time<0||time>shot.flight+shot.life)continue;
                    if(time<shot.flight)b.rockets++;
                    else {
                        if(time-shot.flight<.085)b.flashes++;
                        const weight=starWeight(shot)*b.detailScale;
                        b.starWork+=weight;b.tailWork+=weight*trailSegments(shot,b.distance);
                        b.baseDetail=Math.max(b.baseDetail,Math.ceil(starDetail(shot,b)/starWeight(shot)));
                    }
                }
                starWork+=b.starWork;tailWork+=b.tailWork;rocketWork+=b.rockets;
            }
            const available=Math.max(0,3200-(fx?.counts().particles||0));
            // Reserve every non-star head explicitly. A synchronized fan can have
            // far more flash heads than the old fixed one-hundred-point margin.
            let fixedBudget=available;
            for(const b of nearby) {
                b.flashLimit=Math.min(b.flashes,fixedBudget);fixedBudget-=b.flashLimit;
                b.pilotLimit=Math.min(b.pilots,fixedBudget);fixedBudget-=b.pilotLimit;
            }
            let rocketQuota=Math.min(rocketWork,Math.floor(fixedBudget*.4));
            const visibleRockets=rocketQuota;
            const rocketDots=visibleRockets?Math.min(12,Math.max(0,
                Math.floor(fixedBudget*.4/visibleRockets)-1)):0;
            for(const b of nearby) {
                b.rocketLimit=Math.min(b.rockets,rocketQuota);rocketQuota-=b.rocketLimit;
                b.fixedHeads=b.flashLimit+b.pilotLimit+b.rocketLimit*(1+rocketDots);
            }
            let reservedHeads=nearby.reduce((sum,b)=>sum+b.fixedHeads,0);
            for(const b of nearby){
                const elapsed=Math.max(0,(now-b.litAt)*.001);
                const usage=fx?.counts()||{particles:0,trails:0};
                const heads=Math.floor(Math.max(0,3200-usage.particles-reservedHeads)/Math.max(1,starWork));
                const tails=Math.floor(Math.max(0,12000-usage.trails)/Math.max(1,tailWork));
                const count=Math.max(0,Math.min(b.baseDetail,heads,tails));
                if(b.shape==='fountain') {
                    fountain(effect(),b,elapsed,b.seed,count);
                }else if(b.novelty){
                    // The exact plan is bounded by the conservative per-slot
                    // work above, including opaque paper bits. Never borrow
                    // slots reserved for another visible prop's fixed heads.
                    const work=noveltyWork(b,elapsed,b.seed,count);
                    if(work.heads>count||work.trails>count*noveltyTrailBound)
                        throw new Error('Novelty effect exceeded its declared particle work');
                    drawNovelty(effect(),b,elapsed,b.seed,count);
                    if(b.config.height>3)aerialBoxes++;
                } else {
                    b.rocketDots=rocketDots;
                    aerial(effect(),b,elapsed,b.seed,count,right);
                    aerialBoxes++;
                }
                starWork-=b.starWork;tailWork-=b.tailWork;reservedHeads-=b.fixedHeads;
                liveBoxes++;
            }
            if(liveBoxes)activeMs=aerialBoxes?33:55;
            for(const b of [hand,stick,...boxBatches.values()]){
                if(!b)continue;
                b.visible=b.count>0;
                if(b.visible){b.instanceMatrix.clearUpdateRanges();b.instanceMatrix.addUpdateRange(0,b.count*16);b.instanceMatrix.needsUpdate=true;}
            }
            fx?.finish();
            heads=fx?.counts().particles||0;
        },
        refreshMs:()=>activeMs,
        stats:()=>({held:hand?.count||0,sticks:stick?.count||0,
            boxes:[...boxBatches.values()].reduce((sum,b)=>sum+b.count,0),
            lit:liveBoxes,aerial:aerialBoxes,particles:heads,trails:fx?.counts().trails||0}),
    };
}
