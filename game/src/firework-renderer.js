import * as THREE from 'three';
import {mergeGeometries} from '../vendor/three/examples/jsm/utils/BufferGeometryUtils.js';
import {fireworkItems, fireworkConfig, isFireworkBox} from './firework-items.js';
import {fireworkPatternPaths, sampleFireworkPattern} from './firework-patterns.js';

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
                const marks={small:1,medium:2,large:3,grand:4}[size]||2;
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
const spectrum=['#ff7e9b','#f2b5ff','#a99bff','#70d9ff','#82edc2','#ffe08f'].map(c=>new THREE.Color(c));
const silver=new THREE.Color('#edfbff'), gold=new THREE.Color('#ffc76b'), burstColour=new THREE.Color();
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
    const dots=new THREE.BufferGeometry(), trails=new THREE.BufferGeometry();
    function attr(g,name,width,count) {
        const a=new THREE.BufferAttribute(new Float32Array(count*width),width);
        a.setUsage(THREE.DynamicDrawUsage);g.setAttribute(name,a);return a;
    }
    const pos=attr(dots,'position',3,capacity), col=attr(dots,'color',3,capacity), radius=attr(dots,'diameter',1,capacity);
    const path=attr(trails,'position',3,capacity*2), tint=attr(trails,'color',3,capacity*2);
    const uniforms={pixels:{value:1}};
    const material=new THREE.ShaderMaterial({uniforms,vertexColors:true,transparent:true,depthWrite:false,
        toneMapped:false,blending:THREE.AdditiveBlending,
        vertexShader:`uniform float pixels; attribute float diameter; varying vec3 lightColor;
        void main(){vec4 view=modelViewMatrix*vec4(position,1.0);
          gl_Position=projectionMatrix*view; gl_PointSize=clamp(diameter*pixels/max(.05,-view.z),1.35,38.);
          lightColor=color;}`,
        fragmentShader:`varying vec3 lightColor;
        void main(){vec2 p=gl_PointCoord*2.-1.;float r=length(p);
          if(r>1.)discard;
          float core=1.-smoothstep(.12,.55,r);
          float ray=pow(max(0.,1.-min(abs(p.x),abs(p.y))*6.),3.)*(1.-smoothstep(.28,.99,r));
          gl_FragColor=vec4(lightColor,clamp(.20*(1.-r)*(1.-r)+core+.68*ray,0.,1.));
          #include <colorspace_fragment>
        }`});
    const glints=new THREE.Points(dots,material);glints.name='Firework glints';
    const lines=new THREE.LineSegments(trails,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,
        depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending}));
    lines.name='Firework streaks';
    for(const o of [glints,lines]){o.visible=false;o.frustumCulled=false;o.renderOrder=2;scene.add(o);}
    let heads=0,segments=0;
    return {
        reset(pixels){heads=segments=0;uniforms.pixels.value=pixels;},
        dot(x,y,z,size,color,power=1){
            if(heads>=capacity)return;
            pos.setXYZ(heads,x,y,z);col.setXYZ(heads,color.r*power,color.g*power,color.b*power);
            radius.setX(heads,size);heads++;
        },
        trail(x1,y1,z1,x2,y2,z2,color,power){
            if(segments>=capacity)return;
            const i=segments++*2;
            path.setXYZ(i,x1,y1,z1);path.setXYZ(i+1,x2,y2,z2);
            tint.setXYZ(i,color.r*.15*power,color.g*.15*power,color.b*.15*power);
            tint.setXYZ(i+1,color.r*power,color.g*power,color.b*power);
        },
        finish(){
            for(const [g,mesh,n] of [[dots,glints,heads],[trails,lines,segments*2]]){
                mesh.visible=n>0;g.setDrawRange(0,n);
                if(!n)continue;
                for(const a of Object.values(g.attributes)) {
                    a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true;
                }
            }
        },
        counts:()=>({particles:heads,trails:segments}),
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
    if(elapsed<burnSeconds-1.1)p.dot(box.x,base+.04,box.z,.25,palette[1]);
}

function aerial(p,box,elapsed,seed,count,right) {
    const shape=box.shape;
    const base=box.y+.46;
    const {shots,height:apex,radius:scale,size,duration}=box.config;
    const interval=(duration*.001-4.68)/(shots-1);
    const first=Math.max(0,Math.ceil((elapsed-.18-4.3)/interval));
    const lastShot=Math.min(shots-1,Math.floor((elapsed-.18)/interval));
    for (let shot=first;shot<=lastShot;shot++) {
        const t=elapsed-(.18+shot*interval);
        if(t<0 || t>4.3)continue;
        const q=seeds[(seed+shot*43)%seeds.length];
        const flight=1.4, height=apex+(q.size-.5)*2;
        const driftX=q.dx*scale*.2, driftZ=q.dz*scale*.2;
        const cx=box.x+driftX, cy=base+height, cz=box.z+driftZ;
        const color=shape==='heart'?palette[4]:shape==='star'||shape==='year2027'?palette[1]:
            shape==='ring'?palette[3]:palette[(seed+shot)%3+3];
        const style=(seed+shot)%3;
        if(t<flight) {
            const progress=t/flight;
            const rise=progress*(1.25-.25*progress);
            const x=box.x+driftX*progress, y=base+height*rise, z=box.z+driftZ*progress;
            p.dot(x,y,z,.24,palette[0],1.5);
            for(let j=0;j<16;j++) {
                const back=Math.max(0,progress-j*.012);
                const power=(1-j/16)*.9;
                const tone=j%4===0?silver:palette[1];
                p.dot(box.x+driftX*back,base+height*back*(1.25-.25*back),
                    box.z+driftZ*back,.055+power*.045,tone,power);
            }
            continue;
        }
        const age=t-flight;
        if(age>2.9)continue;
        const spread=scale*(1-Math.exp(-age*2.4));
        const last=Math.max(0,age-(style===0?.13:.075)), prior=scale*(1-Math.exp(-last*2.4));
        const fade=Math.min(1,Math.max(0,(2.9-age)/1.15));
        const fall=-.55*age*age, oldFall=-.55*last*last;
        if(age<.13)p.dot(cx,cy,cz,.55,palette[0],1.6*(1-age/.13));
        const pattern=sampleFireworkPattern(shape,count);
        const layers=pattern?1:size==='grand'?3:size==='large'?2:1;
        const outline=layers>1?Math.ceil(count*.72):count;
        for(let i=0;i<count;i++) {
            const s=seeds[(i+seed+shot*37)%seeds.length];
            const layer=i<outline?0:1+(i-outline)%(layers-1);
            const members=layer?count-outline:outline;
            const angle=(layer?i-outline:i)/members*Math.PI*2;
            const layerRadius=layer===2?.36:layer===1?.65:1;
            let dx,dy,dz;
            if(pattern) {
                dx=right.x*pattern[i].x;dz=right.z*pattern[i].x;dy=pattern[i].y;
            } else if(shape==='sphere') {
                dy=1-2*((layer?i-outline:i)+.5)/members;
                const span=Math.sqrt(1-dy*dy), a=i*2.399963229728653;
                dx=Math.cos(a)*span;dz=Math.sin(a)*span;
            } else {
                let horizontal,vertical;
                if(shape==='heart') {
                    horizontal=16*Math.sin(angle)**3/18;
                    vertical=(13*Math.cos(angle)-5*Math.cos(2*angle)-2*Math.cos(3*angle)-Math.cos(4*angle))/18;
                } else if(shape==='star') {
                    const edge=angle/(Math.PI*2)*10, vertex=Math.floor(edge), f=edge-vertex;
                    const a=Math.PI/2+vertex*Math.PI/5,b=a+Math.PI/5;
                    const r=vertex%2?.43:1, next=vertex%2?1:.43;
                    horizontal=Math.cos(a)*r*(1-f)+Math.cos(b)*next*f;
                    vertical=Math.sin(a)*r*(1-f)+Math.sin(b)*next*f;
                } else {
                    horizontal=Math.cos(angle);vertical=Math.sin(angle);
                }
                // The outline stays upright and readable from either side of the campus.
                dx=right.x*horizontal;dz=right.z*horizontal;
                dy=vertical;
            }
            const flicker=style===1?.74+.26*Math.sin(age*43+s.phase*Math.PI*2):
                .84+.16*Math.sin(age*25+s.phase*Math.PI*2);
            const power=fade*flicker;
            const band=((i/count+shot*.137+seed*.003)%1)*spectrum.length;
            const colourIndex=Math.floor(band);
            burstColour.copy(spectrum[colourIndex]).lerp(spectrum[(colourIndex+1)%spectrum.length],band-colourIndex);
            if(style!==2)burstColour.lerp(layer?palette[(seed+shot+layer)%palette.length]:color,.68);
            if(style===0)burstColour.lerp(gold,Math.min(.9,age*.42));
            if(style===1 && i%4===0)burstColour.lerp(silver,.82);
            const drizzleAge=Math.max(0,age-1.35), lastDrizzle=Math.max(0,last-1.35);
            const drop=drizzleAge*drizzleAge*(.25+s.life*.65);
            const previousDrop=lastDrizzle*lastDrizzle*(.25+s.life*.65);
            const x=cx+dx*spread*layerRadius,y=cy+dy*spread*layerRadius+fall-drop,z=cz+dz*spread*layerRadius;
            const diameter=(pattern ? .17 : .145)+s.size*.07;
            p.dot(x,y,z,diameter,burstColour,power*1.2);
            const next=pattern?.[i];
            if(pattern && age>.35 && next.nextX!==undefined) {
                p.trail(x,y,z,cx+right.x*next.nextX*spread,cy+next.nextY*spread+fall-drop,
                    cz+right.z*next.nextX*spread,burstColour,power*.42);
            } else {
                p.trail(cx+dx*prior*layerRadius,cy+dy*prior*layerRadius+oldFall-previousDrop,
                    cz+dz*prior*layerRadius,x,y,z,burstColour,power*.92);
            }
            if(style===0 && age>.8 && i%5===0) {
                p.dot(x+s.dx*.025,y-.12-s.spread*.28,z+s.dz*.025,.045+s.size*.025,gold,power*.55);
            }
        }
    }
}

function seedFor(id){
    const text=String(id);let h=0;
    for(let i=0;i<text.length;i++)h=(h*31+text.charCodeAt(i))>>>0;
    return h%seeds.length;
}

export function createFireworkRenderer(scene,camera) {
    let hand,stick,fx,clockOffset=0,boxes=[],activeMs=0,heads=0,liveBoxes=0,aerialBoxes=0;
    const boxBatches=new Map();
    let pixels=1,now=0;
    const point=new THREE.Vector3(), transform=new THREE.Matrix4();
    const carriedBox=new THREE.Matrix4().makeRotationY(-.22).scale(new THREE.Vector3(.75,.75,.75)).setPosition(.49,.27,-.15);
    const frustum=new THREE.Frustum(), projector=new THREE.Matrix4(), bounds=new THREE.Sphere();
    const right=new THREE.Vector3();
    const nearby=[];
    function brownMaterial(){return new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8});}
    function carton(shape='fountain',size='medium'){
        const key=shape==='fountain'?shape:shape+'_'+size;
        if(!boxBatches.has(key)){
            const {geometry,material}=boxShape(shape,size);
            boxBatches.set(key,makeBatch(scene,'Festival boxes '+key,geometry,material,256));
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
            boxes=(Array.isArray(list)?list:[]).filter(b=>b && [b.x,b.y,b.z].every(Number.isFinite))
                .map(b=>{
                    const config=fireworkConfig(b);
                    return {...b,shape:config.shape,size:config.size,config,
                        duration:config.duration*.001,seed:seedFor(b.id),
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
                const high=b.shape!=='fountain';
                const d=b.pos.distanceToSquared(camera.position);
                const reach=high?280:115;
                if(d>reach*reach)continue;
                bounds.center.copy(b.pos);
                bounds.center.y+=age>=0?(high?b.config.height*.58:1.8):.22;
                bounds.radius=age>=0?(high?b.config.height*.6+b.config.radius+4:2.8):.45;
                if(!frustum.intersectsSphere(bounds))continue;
                put(carton(b.shape,b.size),transform.makeTranslation(b.x,b.y,b.z));
                const effectReach=high?260:90;
                if(age>=0 && d<effectReach*effectReach){b.distance=d;nearby.push(b);}
            }
            nearby.sort((a,b)=>a.distance-b.distance);
            for(const [i,b] of nearby.entries()){
                const elapsed=Math.max(0,(now-b.litAt)*.001);
                if(b.shape==='fountain') {
                    const count=i<5?(b.distance<24*24?120:70):i<12?36:10;
                    fountain(effect(),b,elapsed,b.seed,count);
                } else {
                    let detail=i<4?b.config.richness:i<12?Math.min(80,b.config.richness):40;
                    if(b.shape==='crest')detail=Math.min(480,Math.round(detail*2.2));
                    const remaining=Math.max(0,3000-(fx?.counts().particles||0));
                    const count=Math.max(8,Math.min(detail,Math.floor(remaining/((nearby.length-i)*4))));
                    aerial(effect(),b,elapsed,b.seed,count,right);
                    aerialBoxes++;
                }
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
            lit:liveBoxes,aerial:aerialBoxes,particles:heads}),
    };
}
