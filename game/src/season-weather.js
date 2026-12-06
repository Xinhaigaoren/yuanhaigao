import * as THREE from 'three';
import {climatePreferences,resolveClimate} from './climate-state.js';
import {createWeatherTexture} from './weather-texture.js';

export const snowParticleCapacity=600;
export const rainParticleCapacity=600;
const weatherSpan=40,weatherHeight=24;
const animatedWeather=new Set(['snow','rain','thunderstorm']);
const plantNames=/\b(broadleaf|conifer|poplar)\s*\/\s*(\d+)$/;

function surfaceKind(name='') {
    const plant=name.match(plantNames);
    if(plant)return Number(plant[2])===0?0:plant[1]==='conifer'?2:1;
    // These are authored outdoor materials, not a generic "floor" match: the
    // Jinxi classroom/corridor floors must retain their original appearance.
    if(/[东西]足球场\s*·\s*条纹草坪/.test(name))return 5;
    if(/中心广场\s*\/\s*暖粉及浅黄相间砖|体育场\s*·\s*(褪色铁红跑道|压实砂土地)|跑道\s*·\s*褪色标线|[东西]足球场\s*·\s*(浅色球场标线|灰色混凝土)|篮球场\s*·\s*(磨损灰绿塑胶|暗珊瑚色标志区|米白色球场标线|低饱和砖红围铺)/.test(name))return 6;
    if(/场地\s*\/\s*(road|path|主路灰色铺面|小路暖灰铺面|建筑入口细石铺面)|中轴甬道\s*\/\s*(浅灰细砂石砖|深浅砖缝)|西北门\s*\/\s*(灰色错缝铺砖|磨损黄色边线)|道路\s*\/\s*旧白标线/.test(name))return 7;
    if(/地形\s*\/\s*台阶踏面|台阶细部\s*\/\s*(深灰防滑压边|暖灰防滑标识砖|标识砖触面)|台阶彩绘\s*\/|506 台阶彩绘\s*\//.test(name))return 8;
    if(/校园低草|场地\s*\/\s*green|地被/.test(name))return 5;
    if(/屋面|观测圆顶|雨棚|西北门\s*\/\s*白色混凝土/.test(name)&&!(/屋底|压缝|立缝/.test(name)))return 4;
    // Planted edges retain their older, lighter dusting of snow.
    if(/种植土|盆内土|花池土|篮球场.*砖红围铺|坡花坛.*石缘|雕塑种植台.*灰石/.test(name))return 3;
    return null;
}

// Must run before colour-family batching: the exporter uses shade 0 for trunks,
// and shade 1+ for foliage. The attribute survives that existing merge unchanged.
export function prepareSeasonAttributes(model) {
    if(model.userData?.yhgSeasonPrepared)return {...model.userData.yhgSeasonPrepared};
    const variants=new WeakMap();let meshes=0,vertices=0;
    model.traverse(mesh=>{
        if(!mesh.isMesh||!mesh.geometry?.attributes.position)return;
        const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
        const kinds=materials.map(material=>surfaceKind(material?.name));
        if(kinds.every(kind=>kind===null))return;
        const key=kinds.join('/');let geometry=mesh.geometry;
        let known=variants.get(geometry);
        if(!known){known=new Map();variants.set(geometry,known);}
        if(known.has(key)){mesh.geometry=known.get(key);return;}
        if(known.size)geometry=geometry.clone();
        const count=geometry.attributes.position.count,data=new Float32Array(count);
        if(materials.length===1)data.fill(kinds[0]??0);
        else for(const group of geometry.groups) {
            const kind=kinds[group.materialIndex]??0;
            const end=Math.min(group.start+group.count,geometry.index?.count??count);
            for(let i=group.start;i<end;i++)data[geometry.index?geometry.index.getX(i):i]=kind;
        }
        geometry.setAttribute('yhgSeasonKind',new THREE.BufferAttribute(data,1));
        known.set(key,geometry);mesh.geometry=geometry;meshes++;vertices+=count;
    });
    const result={meshes,vertices};
    model.userData.yhgSeasonPrepared=result;
    return {...result};
}

function intersectsCell(edges,cx,cz,hx,hz) {
    for(let i=0;i<12;i+=4) {
        const middle=edges[i]*cx+edges[i+1]*cz;
        const radius=Math.abs(edges[i])*hx+Math.abs(edges[i+1])*hz;
        if(middle+radius<edges[i+2]-1e-7||middle-radius>edges[i+3]+1e-7)return false;
    }
    return true;
}

// Conservative highest-surface raster. It uses the actual static triangles,
// including transparent canopy glass, not just the Jinxi indoor polygon.
// A cell records the maximum plane height over its intersecting triangle part.
export function buildSnowOcclusion(model,{cellSize=1,maxSize=1024}={}) {
    model.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(model);
    if(bounds.isEmpty())return {data:new Float32Array(1).fill(-10000),width:1,height:1,
        minX:0,minZ:0,maxX:1,maxZ:1,stepX:1,stepZ:1,triangles:0,rasterTriangles:0};
    const minX=bounds.min.x-.05,minZ=bounds.min.z-.05;
    const maxX=bounds.max.x+.05,maxZ=bounds.max.z+.05;
    const width=Math.max(1,Math.min(maxSize,Math.ceil((maxX-minX)/cellSize)));
    const height=Math.max(1,Math.min(maxSize,Math.ceil((maxZ-minZ)/cellSize)));
    const stepX=(maxX-minX)/width,stepZ=(maxZ-minZ)/height;
    const data=new Float32Array(width*height).fill(bounds.min.y-2);
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    const edges=new Float64Array(12);
    function writeEdge(p,q,i) {
        const nx=p.z-q.z,nz=q.x-p.x;
        const pa=nx*a.x+nz*a.z,pb=nx*b.x+nz*b.z,pc=nx*c.x+nz*c.z;
        edges[i]=nx;edges[i+1]=nz;edges[i+2]=Math.min(pa,pb,pc);edges[i+3]=Math.max(pa,pb,pc);
    }
    let triangles=0,rasterTriangles=0;
    model.traverse(mesh=>{
        if(!mesh.isMesh||mesh.isSkinnedMesh||!mesh.visible)return;
        const geometry=mesh.geometry,position=geometry?.attributes.position,index=geometry?.index;
        if(!position)return;
        const count=index?.count??position.count;
        for(let i=0;i+2<count;i+=3) {
            triangles++;
            a.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
            b.fromBufferAttribute(position,index?index.getX(i+1):i+1).applyMatrix4(mesh.matrixWorld);
            c.fromBufferAttribute(position,index?index.getX(i+2):i+2).applyMatrix4(mesh.matrixWorld);
            const area=(b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z);
            if(!Number.isFinite(area)||Math.abs(area)<1e-8)continue;
            rasterTriangles++;
            const x0=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-minX)/stepX));
            const x1=Math.min(width-1,Math.floor((Math.max(a.x,b.x,c.x)-minX)/stepX));
            const z0=Math.max(0,Math.floor((Math.min(a.z,b.z,c.z)-minZ)/stepZ));
            const z1=Math.min(height-1,Math.floor((Math.max(a.z,b.z,c.z)-minZ)/stepZ));
            writeEdge(a,b,0);writeEdge(b,c,4);writeEdge(c,a,8);
            const ax=((b.y-a.y)*(c.z-a.z)-(c.y-a.y)*(b.z-a.z))/area;
            const az=((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y))/area;
            const constant=a.y-ax*a.x-az*a.z,ceiling=Math.max(a.y,b.y,c.y);
            for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++) {
                const left=minX+x*stepX,front=minZ+z*stepZ;
                if(!intersectsCell(edges,left+stepX*.5,front+stepZ*.5,stepX*.5,stepZ*.5))continue;
                const plane=ax*(left+(ax>=0?stepX:0))+az*(front+(az>=0?stepZ:0))+constant;
                const y=Math.min(ceiling,plane),at=z*width+x;
                if(y>data[at])data[at]=y;
            }
        }
    });
    return {data,width,height,minX,minZ,maxX,maxZ,stepX,stepZ,triangles,rasterTriangles};
}

export function snowCoverHeight(cover,x,z) {
    if(x<cover.minX||x>cover.maxX||z<cover.minZ||z>cover.maxZ)return -Infinity;
    const ix=Math.min(cover.width-1,Math.floor((x-cover.minX)/cover.stepX));
    const iz=Math.min(cover.height-1,Math.floor((z-cover.minZ)/cover.stepZ));
    return cover.data[iz*cover.width+ix];
}

// Snow that can be gathered is deliberately narrower than the set of surfaces
// that look snowy: swept roads and steps must never become a shortcut between
// tiers. Exact ground triangles keep the query out of roofs and indoor floors.
export function createSnowGround(model,cover) {
    const cellSize=9,stride=13,rows=[],cells=new Map();
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    const n=new THREE.Vector3(),normalMatrix=new THREE.Matrix3();
    let collectable=0;
    const key=(x,z)=>x+':'+z;
    model.updateMatrixWorld(true);
    model.traverse(mesh=>{
        const geometry=mesh.geometry,part=geometry?.attributes.yhgSeasonKind;
        if(!mesh.isMesh||mesh.isSkinnedMesh||!mesh.visible||!part||!part.array.some(k=>k>=5&&k<=8))return;
        const position=geometry.attributes.position,index=geometry.index,normal=geometry.attributes.normal;
        const count=index?.count??position.count;
        normalMatrix.getNormalMatrix(mesh.matrixWorld);
        for(let i=0;i+2<count;i+=3) {
            const ia=index?index.getX(i):i,ib=index?index.getX(i+1):i+1,ic=index?index.getX(i+2):i+2;
            const kind=part.getX(ia);
            if(kind<5||kind>8||part.getX(ib)!==kind||part.getX(ic)!==kind)continue;
            if(normal&&n.fromBufferAttribute(normal,ia).applyNormalMatrix(normalMatrix).y<.9)continue;
            a.fromBufferAttribute(position,ia).applyMatrix4(mesh.matrixWorld);
            b.fromBufferAttribute(position,ib).applyMatrix4(mesh.matrixWorld);
            c.fromBufferAttribute(position,ic).applyMatrix4(mesh.matrixWorld);
            const area=(b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z);
            if(!Number.isFinite(area)||Math.abs(area)<1e-8)continue;
            const sx=((b.y-a.y)*(c.z-a.z)-(c.y-a.y)*(b.z-a.z))/area;
            const sz=((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y))/area;
            if(Math.hypot(sx,sz)>.18)continue;
            const at=rows.length/stride;
            rows.push(a.x,a.z,b.x,b.z,c.x,c.z,1/area,sx,sz,a.y-sx*a.x-sz*a.z,kind,
                Math.min(a.y,b.y,c.y),Math.max(a.y,b.y,c.y));
            if(kind===5||kind===6)collectable++;
            const left=Math.floor(Math.min(a.x,b.x,c.x)/cellSize),right=Math.floor(Math.max(a.x,b.x,c.x)/cellSize);
            const front=Math.floor(Math.min(a.z,b.z,c.z)/cellSize),back=Math.floor(Math.max(a.z,b.z,c.z)/cellSize);
            for(let z=front;z<=back;z++)for(let x=left;x<=right;x++) {
                const cell=key(x,z);let list=cells.get(cell);
                if(!list){list=[];cells.set(cell,list);}list.push(at);
            }
        }
    });
    const triangles=new Float64Array(rows);
    return {
        query(x,z,y,target={}) {
            if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(y))return null;
            const list=cells.get(key(Math.floor(x/cellSize),Math.floor(z/cellSize)));
            if(!list)return null;
            let best=-Infinity,kind=0;
            for(let j=0;j<list.length;j++) {
                const t=list[j]*stride;
                if(triangles[t+11]>y+.2||triangles[t+12]<y-.2)continue;
                const u=((triangles[t+2]-x)*(triangles[t+5]-z)-(triangles[t+4]-x)*(triangles[t+3]-z))*triangles[t+6];
                const v=((triangles[t+4]-x)*(triangles[t+1]-z)-(triangles[t]-x)*(triangles[t+5]-z))*triangles[t+6];
                if(u< -1e-7||v< -1e-7||u+v>1.0000001)continue;
                const height=triangles[t+7]*x+triangles[t+8]*z+triangles[t+9];
                const nextKind=triangles[t+10];
                // At a shared edge, prefer the swept/stepped face to its buried
                // grass base rather than depending on GLB traversal order.
                if(Math.abs(height-y)<=.2&&(height>best+1e-6||Math.abs(height-best)<=1e-6&&nextKind>=7&&kind<7)) {
                    best=height;kind=nextKind;
                }
            }
            if(!Number.isFinite(best)||(kind!==5&&kind!==6)||snowCoverHeight(cover,x,z)>best+.2)return null;
            target.y=best;target.kind=kind;target.snowy=true;return target;
        },
        stats:()=>({triangles:triangles.length/stride,collectableTriangles:collectable,cells:cells.size}),
    };
}

function randomBits(n) {
    n=Math.imul(n^n>>>16,0x7feb352d);n=Math.imul(n^n>>>15,0x846ca68b);
    return (n^n>>>16)>>>0;
}
const particleSeeds=Array.from({length:snowParticleCapacity},(_,i)=>{
    const a=randomBits(i+0x32d37),b=randomBits(a),c=randomBits(b);
    return {x:(a&65535)/65536*weatherSpan,z:(a>>>16)/65536*weatherSpan,
        y:(b&65535)/65536*weatherHeight,speed:.9+(b>>>16)/65536*.7,
        drift:.22+(c&65535)/65536*.24,phase:(c>>>16)/65536*Math.PI*2,
        diameter:.022+.064*((a%179)/179)**1.6};
});
function mod(x,n){return ((x%n)+n)%n;}

// Analytic wall-clock motion has no integration/catch-up after a menu, pause or
// teleport. Wrapping is relative to the camera, but each star stays world-fixed
// between wraps, so rotating or walking does not drag the snow along with it.
export function snowParticleAt(index,now,camera,target={},windX=.34,windZ=.13) {
    const s=particleSeeds[index%snowParticleCapacity],t=now*.001;
    const sway=Math.sin(t*.53+s.phase)*.44+Math.sin(t*.18+s.phase)*.31;
    const left=camera.x-weatherSpan*.5,front=camera.z-weatherSpan*.5,bottom=camera.y-6;
    target.x=left+mod(s.x+(s.drift-.32+windX)*t+sway-left,weatherSpan);
    target.z=front+mod(s.z+windZ*t+Math.sin(t*.39+s.phase)*.36-front,weatherSpan);
    target.y=bottom+mod(s.y-s.speed*t-bottom,weatherHeight);
    target.diameter=s.diameter;
    target.phase=s.phase;
    return target;
}

const rainSeeds=Array.from({length:rainParticleCapacity},(_,i)=>{
    const a=randomBits(i+0x482bc),b=randomBits(a),c=randomBits(b);
    return {x:(a&65535)/65536*weatherSpan,z:(a>>>16)/65536*weatherSpan,
        y:(b&65535)/65536*weatherHeight,speed:11+(b>>>16)/65536*5,
        length:.23+(c&65535)/65536*.23};
});

// Each drop is a short world-space line, not a blurred full-screen overlay.
// Wrapping and time are analytic so a parked frame never integrates old motion.
export function rainParticleAt(index,now,camera,windX=0,windZ=0,target={}) {
    const s=rainSeeds[index%rainParticleCapacity],t=now*.001;
    const left=camera.x-weatherSpan*.5,front=camera.z-weatherSpan*.5,bottom=camera.y-6;
    target.x=left+mod(s.x+windX*t-left,weatherSpan);
    target.z=front+mod(s.z+windZ*t-front,weatherSpan);
    target.y=bottom+mod(s.y-s.speed*t-bottom,weatherHeight);
    target.tailX=target.x-windX*s.length/s.speed;
    target.tailY=target.y+s.length;
    target.tailZ=target.z-windZ*s.length/s.speed;
    return target;
}

const weatherAtmospheres={
    clear:{active:false,sun:1,sky:1,fill:1,mix:0,fogMix:0,near:230,far:820,
        skyDay:'#b9ced6',skyNight:'#07131f',fogDay:'#bdcdd1',fogNight:'#10202c'},
    cloudy:{active:true,sun:.57,sky:.90,fill:1.05,mix:.64,fogMix:.36,near:180,far:700,
        skyDay:'#acb8bd',skyNight:'#111b29',fogDay:'#b6c1c5',fogNight:'#17232f'},
    rain:{active:true,sun:.30,sky:.82,fill:.96,mix:.82,fogMix:.70,near:100,far:430,
        skyDay:'#8e9fa8',skyNight:'#101b29',fogDay:'#a8bbc2',fogNight:'#182a38'},
    snow:{active:true,sun:.45,sky:.91,fill:1.02,mix:.76,fogMix:.55,near:130,far:560,
        skyDay:'#b4c1c8',skyNight:'#172433',fogDay:'#c2cfd4',fogNight:'#213344'},
    fog:{active:true,sun:.40,sky:.94,fill:1.04,mix:.72,fogMix:.95,near:18,far:155,
        skyDay:'#bac4c7',skyNight:'#24303b',fogDay:'#bac4c7',fogNight:'#24303b'},
    thunderstorm:{active:true,sun:.18,sky:.72,fill:.87,mix:.91,fogMix:.82,near:75,far:340,
        skyDay:'#778b97',skyNight:'#101a26',fogDay:'#93aab6',fogNight:'#182b3b'},
};
const liveFields=['provider','location','condition','code','tempC','cloudCover','precipitation','windSpeed','windDirection','observedAt','fetchedAt'];
function sameLive(a,b) {
    if(a===b)return true;
    if(!a||!b)return false;
    for(let i=0;i<liveFields.length;i++)if(a[liveFields[i]]!==b[liveFields[i]])return false;
    return true;
}

function seasonMaterials(model,cover,noise) {
    const records=[],seen=new Set();
    // The same conservative cover used by falling flakes is uploaded once.
    // This prevents a snowy courtyard material from whitening a sheltered patch.
    const coverTexture=new THREE.DataTexture(cover.data,cover.width,cover.height,THREE.RedFormat,THREE.FloatType);
    coverTexture.minFilter=coverTexture.magFilter=THREE.NearestFilter;
    coverTexture.generateMipmaps=false;coverTexture.needsUpdate=true;
    const uniforms={yhgSeason:{value:1},yhgSeasonNoise:{value:noise},yhgWetness:{value:0},yhgRainTime:{value:0},
        yhgSnowCover:{value:coverTexture},
        yhgSnowBounds:{value:new THREE.Vector4(cover.minX,cover.minZ,cover.maxX-cover.minX,cover.maxZ-cover.minZ)},
        yhgLeafTint:{value:new THREE.Color()},yhgLeafMix:{value:0},
        yhgConiferTint:{value:new THREE.Color()},yhgConiferMix:{value:0}};
    model.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const part=mesh.geometry?.attributes.yhgSeasonKind;
        if(!part||!part.array.some(value=>value>0))return;
        for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]) {
            if(!material?.isMeshStandardMaterial||seen.has(material))continue;
            seen.add(material);
            const compile=material.onBeforeCompile,key=material.customProgramCacheKey;
            records.push({material,compile,key});
            material.onBeforeCompile=function(shader,renderer) {
                compile.call(this,shader,renderer);
                Object.assign(shader.uniforms,uniforms);
                shader.vertexShader=shader.vertexShader.replace('#include <common>',
                    '#include <common>\nattribute float yhgSeasonKind; varying float yhgSeasonPart; varying vec3 yhgSeasonWorld; varying float yhgSeasonUp;')
                    .replace('#include <defaultnormal_vertex>',
                        '#include <defaultnormal_vertex>\nyhgSeasonUp = inverseTransformDirection(transformedNormal, viewMatrix).y;')
                    .replace('#include <project_vertex>',
                        '#include <project_vertex>\nyhgSeasonPart = yhgSeasonKind; yhgSeasonWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
                shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
                    '#include <common>\nvarying float yhgSeasonPart; varying vec3 yhgSeasonWorld; varying float yhgSeasonUp; uniform float yhgSeason; uniform float yhgWetness; uniform float yhgRainTime; uniform sampler2D yhgSeasonNoise; uniform sampler2D yhgSnowCover; uniform vec4 yhgSnowBounds; uniform vec3 yhgLeafTint; uniform float yhgLeafMix; uniform vec3 yhgConiferTint; uniform float yhgConiferMix;')
                    .replace('#include <color_fragment>',`#include <color_fragment>
                    float yhgSnowLayer = 0.0, yhgWater = 0.0;
                    vec2 yhgRelief = vec2(0.0);
                    if (yhgSeasonPart > 0.5) {
                        float lightness = dot(diffuseColor.rgb, vec3(0.2126,0.7152,0.0722));
                        bool broadleaf = yhgSeasonPart < 1.5;
                        bool conifer = yhgSeasonPart > 1.5 && yhgSeasonPart < 2.5;
                        bool grass = yhgSeasonPart > 4.5 && yhgSeasonPart < 5.5;
                        if (broadleaf || conifer || grass) {
                            vec3 tint = conifer ? yhgConiferTint : yhgLeafTint;
                            float amount = conifer ? yhgConiferMix : yhgLeafMix * (grass ? 0.48 : 1.0);
                            diffuseColor.rgb = mix(diffuseColor.rgb, tint * clamp(lightness / 0.17,0.35,1.65),amount);
                        }
                        if ((yhgSeason > 2.5 || yhgWetness > 0.0) && yhgSeasonUp > 0.55) {
                            float upward = smoothstep(0.55,0.92,yhgSeasonUp);
                            bool yard = yhgSeasonPart > 5.5 && yhgSeasonPart < 6.5;
                            bool road = yhgSeasonPart > 6.5 && yhgSeasonPart < 7.5;
                            bool stair = yhgSeasonPart > 7.5;
                            bool ground = grass || yard || road || stair;
                            float exposure = 1.0;
                            if (ground) {
                                vec2 uv = (yhgSeasonWorld.xz-yhgSnowBounds.xy)/yhgSnowBounds.zw;
                                float ceiling = texture2D(yhgSnowCover,clamp(uv,vec2(0.0),vec2(1.0))).r;
                                exposure = step(ceiling,yhgSeasonWorld.y+0.20);
                            }
                            vec2 site = yhgSeasonWorld.xz;
                            float bank = texture2D(yhgSeasonNoise,site*0.024).r;
                            vec4 detail = texture2D(yhgSeasonNoise,site*0.19+vec2(0.31,0.73));
                            float drift = smoothstep(0.27,0.72,bank*0.78+detail.g*0.22);
                            if (yhgSeason > 2.5) {
                                float depth = grass ? mix(0.47,0.94,drift) : yard ? mix(0.17,0.81,drift) :
                                    road ? mix(0.025,0.41,drift) : stair ? mix(0.045,0.46,drift) :
                                    broadleaf ? 0.21 : conifer ? 0.34 : mix(0.48,0.88,drift);
                                yhgSnowLayer = upward * exposure * depth;
                                vec3 snowColor = mix(vec3(0.59,0.69,0.78),vec3(0.94,0.96,0.95),
                                    clamp(0.62*drift+0.82*detail.g-0.20,0.0,1.0));
                                diffuseColor.rgb = mix(diffuseColor.rgb,snowColor,yhgSnowLayer);
                                yhgRelief = (detail.ba-0.5)*0.54*yhgSnowLayer;
                            }
                            if (yhgWetness > 0.0 && ground) {
                                float retention = grass ? 0.32 : mix(0.42,1.0,1.0-drift);
                                yhgWater = yhgWetness*upward*exposure*retention*(1.0-yhgSnowLayer);
                                diffuseColor.rgb *= mix(vec3(1.0),vec3(0.49,0.58,0.64),yhgWater);
                                if (yhgWater > 0.40 && dot(site-cameraPosition.xz,site-cameraPosition.xz) < 324.0) {
                                    vec2 grid = site*2.3;
                                    vec2 seed = texture2D(yhgSeasonNoise,(floor(grid)+0.5)/128.0).ba;
                                    vec2 radial = fract(grid)-mix(vec2(0.28),vec2(0.72),seed);
                                    float age = fract(yhgRainTime*0.75+seed.x*9.7);
                                    float radius = length(radial);
                                    float ring = 1.0-smoothstep(0.0,0.045,abs(radius-age*0.25));
                                    yhgRelief += radial/max(radius,0.02)*ring*(1.0-age)*0.14*yhgWater;
                                }
                            }
                        }
                    }`)
                    .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
                    roughnessFactor = mix(mix(roughnessFactor,0.88,yhgSnowLayer),0.16,yhgWater);`)
                    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
                    if (yhgSnowLayer+yhgWater > 0.0) normal = normalize(normal + mat3(viewMatrix)*vec3(-yhgRelief.x,0.0,-yhgRelief.y));`);
            };
            material.customProgramCacheKey=function(){return key.call(this)+'|yhg-season-3|'+compile.toString();};
            material.needsUpdate=true;
        }
    });
    const palettes={
        spring:{leaf:'#7a9f55',mix:.55,conifer:'#497452',evergreen:.13},
        summer:{leaf:'#7a9f55',mix:0,conifer:'#497452',evergreen:0},
        autumn:{leaf:'#bd9446',mix:.83,conifer:'#527147',evergreen:.08},
        winter:{leaf:'#757760',mix:.67,conifer:'#526c60',evergreen:.26},
    };
    return {
        count:records.length,
        setTime(epoch){uniforms.yhgRainTime.value=mod(epoch,16000)*.001;},
        apply(season,weather) {
            const p=palettes[season]??palettes.summer;
            uniforms.yhgSeason.value=['spring','summer','autumn','winter'].indexOf(season);
            uniforms.yhgLeafTint.value.set(p.leaf);uniforms.yhgLeafMix.value=p.mix;
            uniforms.yhgConiferTint.value.set(p.conifer);uniforms.yhgConiferMix.value=p.evergreen;
            uniforms.yhgWetness.value=weather==='thunderstorm'?1:weather==='rain'?.84:0;
        },
        dispose(){for(const r of records){r.material.onBeforeCompile=r.compile;r.material.customProgramCacheKey=r.key;r.material.needsUpdate=true;}coverTexture.dispose();},
    };
}

export function createCampusSeasons({scene,model,camera,renderer,weatherTexture}) {
    const texture=weatherTexture??createWeatherTexture();
    const cover=buildSnowOcclusion(model),materials=seasonMaterials(model,cover,texture),ground=createSnowGround(model,cover);
    const positions=new Float32Array(snowParticleCapacity*3),diameters=new Float32Array(snowParticleCapacity),opacity=new Float32Array(snowParticleCapacity);
    const geometry=new THREE.BufferGeometry();
    const position=new THREE.BufferAttribute(positions,3),diameter=new THREE.BufferAttribute(diameters,1),alpha=new THREE.BufferAttribute(opacity,1);
    const phases=new Float32Array(snowParticleCapacity);
    const phase=new THREE.BufferAttribute(phases,1),attributes=[position,diameter,alpha,phase];
    for(const attribute of attributes)attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position',position);geometry.setAttribute('diameter',diameter);geometry.setAttribute('snowAlpha',alpha);geometry.setAttribute('flakePhase',phase);geometry.setDrawRange(0,0);
    const uniforms={pixels:{value:1},flutter:{value:0},tint:{value:new THREE.Color('#e2ebf0')}};
    const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
        vertexShader:`uniform float pixels; uniform float flutter; attribute float diameter; attribute float snowAlpha; attribute float flakePhase;
            varying float alpha; varying vec3 shape;
            void main(){vec4 p=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*p;
                float angle=flakePhase+flutter+0.35*sin(flutter+flakePhase*3.0);
                shape=vec3(cos(angle),sin(angle),0.62+0.32*abs(cos(flutter+flakePhase)));
                gl_PointSize=clamp(diameter*pixels/max(0.1,-p.z),1.35,10.5);
                alpha=snowAlpha*mix(0.68,1.0,shape.z)*smoothstep(0.16,0.85,-p.z);}`,
        fragmentShader:`uniform vec3 tint; varying float alpha; varying vec3 shape;
            void main(){vec2 uv=gl_PointCoord*2.0-1.0;
                vec2 local=vec2(dot(uv,shape.xy),dot(uv,vec2(-shape.y,shape.x))/shape.z);
                float r=max(abs(local.y),abs(local.x)*0.87+abs(local.y)*0.5);
                float coverage=1.0-smoothstep(0.32,1.0,r);
                if(coverage*alpha<0.005)discard;
                gl_FragColor=vec4(tint*(0.93+0.10*coverage),alpha*coverage);
                #include <colorspace_fragment>
            }`,
    });
    const snow=new THREE.Points(geometry,material);snow.name='CampusSeasonSnow';snow.frustumCulled=false;snow.visible=false;scene.add(snow);
    const rainPositions=new Float32Array(rainParticleCapacity*6),rainAlpha=new Float32Array(rainParticleCapacity*2);
    const rainGeometry=new THREE.BufferGeometry(),rainPosition=new THREE.BufferAttribute(rainPositions,3),rainOpacity=new THREE.BufferAttribute(rainAlpha,1);
    rainPosition.setUsage(THREE.DynamicDrawUsage);rainOpacity.setUsage(THREE.DynamicDrawUsage);
    rainGeometry.setAttribute('position',rainPosition);rainGeometry.setAttribute('dropAlpha',rainOpacity);rainGeometry.setDrawRange(0,0);
    const rainUniforms={tint:{value:new THREE.Color('#b0c7d5')}};
    const rainMaterial=new THREE.ShaderMaterial({uniforms:rainUniforms,transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
        vertexShader:`attribute float dropAlpha; varying float alpha;
            void main(){alpha=dropAlpha;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader:`uniform vec3 tint; varying float alpha;
            void main(){if(alpha<0.005)discard;gl_FragColor=vec4(tint,alpha);
                #include <colorspace_fragment>
            }`,
    });
    const rain=new THREE.LineSegments(rainGeometry,rainMaterial);rain.name='CampusLiveRain';rain.frustumCulled=false;rain.visible=false;scene.add(rain);
    let preference=climatePreferences(null),offset=0,state,revision=0,appliedSeason='',appliedWeather='',budget=snowParticleCapacity,darkness=0,disposed=false,viewportHeight=720;
    let stateDirty=true,lastEpoch=-Infinity;
    let hiddenRoofCount=0,lastRendered=0,lastSnow=0,lastRain=0,atmosphereCondition='',atmosphereCloud=-1;
    const point={},viewport=new THREE.Vector2(),dayTint=new THREE.Color('#e2ebf0'),nightTint=new THREE.Color('#6d819a');
    const rainDayTint=new THREE.Color('#b0c7d5'),rainNightTint=new THREE.Color('#68849a');
    const atmosphere={active:false,condition:'clear',skyMix:0,fogMix:0,sunFactor:1,skyFactor:1,fillFactor:1,
        fogNear:230,fogFar:820,skyColor:new THREE.Color(),fogColor:new THREE.Color()};
    const skyDay=new THREE.Color(),skyNight=new THREE.Color(),fogDay=new THREE.Color(),fogNight=new THREE.Color();
    function sharedEpoch(now=Date.now()) {
        let epoch=now+offset;
        if(!Number.isFinite(epoch)||Math.abs(epoch+28800000)>8.64e15)epoch=Date.now();
        return epoch;
    }
    function resolve(now=Date.now()) {
        const epoch=sharedEpoch(now);
        if(stateDirty||!state||epoch<lastEpoch||state.nextChangeAt>0&&epoch>=state.nextChangeAt) {
            const next=resolveClimate(preference,epoch);
            if(!state||next.season!==state.season||next.weather!==state.weather||next.resolvedSeason!==state.resolvedSeason||next.resolvedWeather!==state.resolvedWeather||
                next.liveStatus!==state.liveStatus||!sameLive(next.live,state.live))revision++;
            state={...next,revision};stateDirty=false;
        } else state.nextChangeMs=state.nextChangeAt>0?Math.max(1,state.nextChangeAt-epoch):0;
        lastEpoch=epoch;
        return state;
    }
    function getAtmosphere() {
        const current=resolve(),condition=current.resolvedWeather;
        const cloud=current.usingLive?current.live.cloudCover:0;
        if(condition!==atmosphereCondition||cloud!==atmosphereCloud) {
            const p=weatherAtmospheres[condition]??weatherAtmospheres.clear;
            atmosphere.active=p.active;atmosphere.condition=condition;
            atmosphere.skyMix=p.mix;atmosphere.fogMix=p.fogMix;
            atmosphere.sunFactor=p.sun;atmosphere.skyFactor=p.sky;atmosphere.fillFactor=p.fill;
            if(condition==='cloudy') {
                const coverage=THREE.MathUtils.clamp(cloud/100,0,1);
                atmosphere.skyMix=.24+.44*coverage;atmosphere.fogMix=.18+.20*coverage;
                atmosphere.sunFactor=.90-.36*coverage;
            }
            atmosphere.fogNear=p.near;atmosphere.fogFar=p.far;
            skyDay.set(p.skyDay);skyNight.set(p.skyNight);fogDay.set(p.fogDay);fogNight.set(p.fogNight);
            atmosphereCondition=condition;atmosphereCloud=cloud;
        }
        atmosphere.skyColor.lerpColors(skyDay,skyNight,darkness);
        atmosphere.fogColor.lerpColors(fogDay,fogNight,darkness);
        atmosphere.epoch=lastEpoch;
        atmosphere.windSpeed=current.usingLive ? current.live.windSpeed : condition==='snow' ? 4.5 : 3;
        atmosphere.windDirection=current.usingLive ? current.live.windDirection : 245;
        return atmosphere;
    }
    return {
        setClimate(value,serverOffset=0) {
            const nextOffset=Number.isFinite(serverOffset)?serverOffset:0,next=climatePreferences(value,Date.now()+nextOffset);
            if(next.season!==preference.season||next.weather!==preference.weather||nextOffset!==offset||!sameLive(next.live,preference.live))stateDirty=true;
            preference=next;offset=nextOffset;resolve();
        },
        getState:now=>({...resolve(now)}),
        getAtmosphere,
        getSnowGround:(x,z,y,target)=>resolve().resolvedSeason==='winter'?ground.query(x,z,y,target):null,
        setDarkness(value){darkness=Number.isFinite(value)?THREE.MathUtils.clamp(value,0,1):0;},
        setViewportHeight(value){if(Number.isFinite(value)&&value>0)viewportHeight=value;},
        setParticleBudget(value=snowParticleCapacity){budget=Number.isFinite(value)?Math.max(0,Math.min(snowParticleCapacity,Math.floor(value))):0;},
        update(now=Date.now(),cameraPosition=camera.position) {
            if(disposed)return;
            const current=resolve(now);
            if(appliedSeason!==current.resolvedSeason||appliedWeather!==current.resolvedWeather){
                appliedSeason=current.resolvedSeason;appliedWeather=current.resolvedWeather;
                materials.apply(appliedSeason,appliedWeather);
            }
            materials.setTime(lastEpoch);
            hiddenRoofCount=0;let count=0,rainCount=0;
            if(current.resolvedWeather==='snow'&&budget>0) {
                const localTime=lastEpoch;
                const wind=current.usingLive?Math.min(22,current.live.windSpeed)*.11:.42;
                const direction=current.usingLive?current.live.windDirection*Math.PI/180:-1.95;
                const windX=-Math.sin(direction)*wind,windZ=-Math.cos(direction)*wind;
                uniforms.flutter.value=mod(localTime,10000)*Math.PI/5000;
                for(let i=0;i<snowParticleCapacity&&count<budget;i++) {
                    snowParticleAt(i,localTime,cameraPosition,point,windX,windZ);
                    if(point.y<=snowCoverHeight(cover,point.x,point.z)+.035){hiddenRoofCount++;continue;}
                    const dx=point.x-cameraPosition.x,dy=point.y-cameraPosition.y,dz=point.z-cameraPosition.z;
                    const distance=Math.hypot(dx,dz),fade=1-THREE.MathUtils.smoothstep(distance,14,20);
                    if(fade<=.005)continue;
                    positions[count*3]=dx;positions[count*3+1]=dy;positions[count*3+2]=dz;
                    diameters[count]=point.diameter;phases[count]=point.phase;
                    opacity[count]=fade*(.59+.24*point.diameter/.086);count++;
                }
            } else if(current.usingLive&&(current.resolvedWeather==='rain'||current.resolvedWeather==='thunderstorm')&&budget>0) {
                const live=current.live,wind=Math.min(18,Math.max(0,live.windSpeed))*.12;
                const direction=live.windDirection*Math.PI/180,windX=-Math.sin(direction)*wind,windZ=-Math.cos(direction)*wind;
                const desired=current.resolvedWeather==='thunderstorm'?rainParticleCapacity:
                    Math.min(rainParticleCapacity,240+Math.round(Math.min(4,live.precipitation)*90));
                const limit=Math.min(budget,desired);
                for(let i=0;i<rainParticleCapacity&&rainCount<limit;i++) {
                    rainParticleAt(i,lastEpoch,cameraPosition,windX,windZ,point);
                    // A wind-slanted tail can cross a roof-cell edge even when
                    // its lower end is exposed. The line spans under one cell
                    // in X/Z, so the four box corners cover every touched cell.
                    const ceiling=Math.max(snowCoverHeight(cover,point.x,point.z),
                        snowCoverHeight(cover,point.tailX,point.tailZ),
                        snowCoverHeight(cover,point.x,point.tailZ),snowCoverHeight(cover,point.tailX,point.z));
                    if(point.y<=ceiling+.04){hiddenRoofCount++;continue;}
                    const dx=point.x-cameraPosition.x,dy=point.y-cameraPosition.y,dz=point.z-cameraPosition.z;
                    const fade=1-THREE.MathUtils.smoothstep(Math.hypot(dx,dz),14,20);
                    if(fade<=.005)continue;
                    const at=rainCount*6,alpha=rainCount*2;
                    rainPositions[at]=dx;rainPositions[at+1]=dy;rainPositions[at+2]=dz;
                    rainPositions[at+3]=point.tailX-cameraPosition.x;rainPositions[at+4]=point.tailY-cameraPosition.y;rainPositions[at+5]=point.tailZ-cameraPosition.z;
                    rainAlpha[alpha]=fade*(.25+.16*(i%7)/6);rainAlpha[alpha+1]=fade*.035;rainCount++;
                }
            }
            snow.position.copy(cameraPosition);snow.updateMatrixWorld(true);
            geometry.setDrawRange(0,count);snow.visible=count>0;
            rain.position.copy(cameraPosition);rain.updateMatrixWorld(true);
            rainGeometry.setDrawRange(0,rainCount*2);rain.visible=rainCount>0;
            const height=renderer?.getDrawingBufferSize?renderer.getDrawingBufferSize(viewport).y:viewportHeight;
            uniforms.pixels.value=(camera.projectionMatrix.elements[5]*.5)*height;
            uniforms.tint.value.lerpColors(dayTint,nightTint,darkness);
            rainUniforms.tint.value.lerpColors(rainDayTint,rainNightTint,darkness);
            // Whole fixed-size buffers avoid per-frame update range allocations.
            if(count)for(let i=0;i<attributes.length;i++)attributes[i].needsUpdate=true;
            if(rainCount){rainPosition.needsUpdate=true;rainOpacity.needsUpdate=true;}
            lastSnow=count;lastRain=rainCount;lastRendered=count+rainCount;
        },
        refreshMs(){const s=resolve();return animatedWeather.has(s.resolvedWeather)?16:
            s.resolvedWeather==='cloudy'?Math.min(2400,s.nextChangeMs||2400):Math.min(3600000,s.nextChangeMs);},
        stats:()=>({particles:lastRendered,capacity:snowParticleCapacity,budget,hiddenRoofCount,materials:materials.count,
            snowParticles:lastSnow,rainParticles:lastRain,rainCapacity:rainParticleCapacity,
            coverWidth:cover.width,coverHeight:cover.height,coverTriangles:cover.triangles,coverRasterTriangles:cover.rasterTriangles,
            snowGround:ground.stats()}),
        getOcclusion:()=>cover,
        dispose(){if(disposed)return;disposed=true;scene.remove(snow);scene.remove(rain);geometry.dispose();material.dispose();rainGeometry.dispose();rainMaterial.dispose();materials.dispose();if(!weatherTexture)texture.dispose();},
    };
}
