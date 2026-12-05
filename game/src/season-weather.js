import * as THREE from 'three';
import {climatePreferences,resolveClimate} from './climate-state.js';

export const snowParticleCapacity=600;
const weatherSpan=40,weatherHeight=24;
const plantNames=/\b(broadleaf|conifer|poplar)\s*\/\s*(\d+)$/;

function surfaceKind(name='') {
    const plant=name.match(plantNames);
    if(plant)return Number(plant[2])===0?0:plant[1]==='conifer'?2:1;
    if(/校园低草|场地\s*\/\s*green|地被/.test(name))return 5;
    if(/屋面|观测圆顶|雨棚|西北门\s*\/\s*白色混凝土/.test(name)&&!(/屋底|压缝|立缝/.test(name)))return 4;
    // Keep the authored roads, stair treads, court markings and playing surfaces
    // legible. These are the existing planted edges and court-apron materials.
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

function randomBits(n) {
    n=Math.imul(n^n>>>16,0x7feb352d);n=Math.imul(n^n>>>15,0x846ca68b);
    return (n^n>>>16)>>>0;
}
const particleSeeds=Array.from({length:snowParticleCapacity},(_,i)=>{
    const a=randomBits(i+0x32d37),b=randomBits(a),c=randomBits(b);
    return {x:(a&65535)/65536*weatherSpan,z:(a>>>16)/65536*weatherSpan,
        y:(b&65535)/65536*weatherHeight,speed:.9+(b>>>16)/65536*.7,
        drift:.22+(c&65535)/65536*.24,phase:(c>>>16)/65536*Math.PI*2,
        diameter:.035+(a%17)/17*.04};
});
function mod(x,n){return ((x%n)+n)%n;}

// Analytic wall-clock motion has no integration/catch-up after a menu, pause or
// teleport. Wrapping is relative to the camera, but each star stays world-fixed
// between wraps, so rotating or walking does not drag the snow along with it.
export function snowParticleAt(index,now,camera,target={}) {
    const s=particleSeeds[index%snowParticleCapacity],t=now*.001;
    const sway=Math.sin(t*.53+s.phase)*.42;
    const left=camera.x-weatherSpan*.5,front=camera.z-weatherSpan*.5,bottom=camera.y-6;
    target.x=left+mod(s.x+s.drift*t+sway-left,weatherSpan);
    target.z=front+mod(s.z+.13*t+Math.sin(t*.39+s.phase)*.32-front,weatherSpan);
    target.y=bottom+mod(s.y-s.speed*t-bottom,weatherHeight);
    target.diameter=s.diameter;
    return target;
}

function makeNoise() {
    const data=new Uint8Array(64*64);
    for(let i=0;i<data.length;i++)data[i]=70+randomBits(i+779)%186;
    const map=new THREE.DataTexture(data,64,64,THREE.RedFormat);
    map.wrapS=map.wrapT=THREE.RepeatWrapping;map.minFilter=map.magFilter=THREE.LinearFilter;
    map.needsUpdate=true;return map;
}

function seasonMaterials(model) {
    const records=[],seen=new Set(),noise=makeNoise();
    const uniforms={yhgSeason:{value:1},yhgSeasonNoise:{value:noise},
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
                    '#include <common>\nvarying float yhgSeasonPart; varying vec3 yhgSeasonWorld; varying float yhgSeasonUp; uniform float yhgSeason; uniform sampler2D yhgSeasonNoise; uniform vec3 yhgLeafTint; uniform float yhgLeafMix; uniform vec3 yhgConiferTint; uniform float yhgConiferMix;')
                    .replace('#include <color_fragment>',`#include <color_fragment>
                    if (yhgSeasonPart > 0.5) {
                        float lightness = dot(diffuseColor.rgb, vec3(0.2126,0.7152,0.0722));
                        bool broadleaf = yhgSeasonPart < 1.5;
                        bool conifer = yhgSeasonPart > 1.5 && yhgSeasonPart < 2.5;
                        bool grass = yhgSeasonPart > 4.5;
                        if (broadleaf || conifer || grass) {
                            vec3 tint = conifer ? yhgConiferTint : yhgLeafTint;
                            float amount = conifer ? yhgConiferMix : yhgLeafMix * (grass ? 0.48 : 1.0);
                            diffuseColor.rgb = mix(diffuseColor.rgb, tint * clamp(lightness / 0.17,0.35,1.65),amount);
                        }
                        if (yhgSeason > 2.5) {
                            float upward = smoothstep(0.55,0.92,yhgSeasonUp);
                            float patch = texture2D(yhgSeasonNoise,yhgSeasonWorld.xz * 0.037).r;
                            float cover = broadleaf ? 0.20 : conifer ? 0.32 : yhgSeasonPart > 3.5 && yhgSeasonPart < 4.5 ? 0.88 : 0.63;
                            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.80,0.85,0.88),upward * cover * (0.65+0.35*patch));
                        }
                    }`);
            };
            material.customProgramCacheKey=function(){return key.call(this)+'|yhg-season-1|'+compile.toString();};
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
        apply(season) {
            const p=palettes[season]??palettes.summer;
            uniforms.yhgSeason.value=['spring','summer','autumn','winter'].indexOf(season);
            uniforms.yhgLeafTint.value.set(p.leaf);uniforms.yhgLeafMix.value=p.mix;
            uniforms.yhgConiferTint.value.set(p.conifer);uniforms.yhgConiferMix.value=p.evergreen;
        },
        dispose(){for(const r of records){r.material.onBeforeCompile=r.compile;r.material.customProgramCacheKey=r.key;r.material.needsUpdate=true;}noise.dispose();},
    };
}

export function createCampusSeasons({scene,model,camera,renderer}) {
    const cover=buildSnowOcclusion(model),materials=seasonMaterials(model);
    const positions=new Float32Array(snowParticleCapacity*3),diameters=new Float32Array(snowParticleCapacity),opacity=new Float32Array(snowParticleCapacity);
    const geometry=new THREE.BufferGeometry();
    const position=new THREE.BufferAttribute(positions,3),diameter=new THREE.BufferAttribute(diameters,1),alpha=new THREE.BufferAttribute(opacity,1);
    const attributes=[position,diameter,alpha];
    for(const attribute of attributes)attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position',position);geometry.setAttribute('diameter',diameter);geometry.setAttribute('snowAlpha',alpha);geometry.setDrawRange(0,0);
    const uniforms={pixels:{value:1},tint:{value:new THREE.Color('#e2ebf0')}};
    const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
        vertexShader:`uniform float pixels; attribute float diameter; attribute float snowAlpha; varying float alpha;
            void main(){vec4 p=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*p;
                gl_PointSize=clamp(diameter*pixels/max(0.1,-p.z),1.3,4.8); alpha=snowAlpha;}`,
        fragmentShader:`uniform vec3 tint; varying float alpha;
            void main(){float r=length(gl_PointCoord*2.0-1.0);if(r>1.0||alpha<0.005)discard;
                gl_FragColor=vec4(tint,alpha*(1.0-smoothstep(0.20,1.0,r)));
                #include <colorspace_fragment>
            }`,
    });
    const snow=new THREE.Points(geometry,material);snow.name='CampusSeasonSnow';snow.frustumCulled=false;snow.visible=false;scene.add(snow);
    let preference=climatePreferences(null),offset=0,state,revision=0,applied='',budget=snowParticleCapacity,darkness=0,disposed=false,viewportHeight=720;
    let stateDirty=true,lastEpoch=-Infinity;
    let hiddenRoofCount=0,lastRendered=0;
    const point={},viewport=new THREE.Vector2(),dayTint=new THREE.Color('#e2ebf0'),nightTint=new THREE.Color('#6d819a');
    function sharedEpoch(now=Date.now()) {
        let epoch=now+offset;
        if(!Number.isFinite(epoch)||Math.abs(epoch+28800000)>8.64e15)epoch=Date.now();
        return epoch;
    }
    function resolve(now=Date.now()) {
        const epoch=sharedEpoch(now);
        if(stateDirty||!state||epoch<lastEpoch||state.nextChangeAt>0&&epoch>=state.nextChangeAt) {
            const next=resolveClimate(preference,epoch);
            if(!state||next.season!==state.season||next.weather!==state.weather||next.resolvedSeason!==state.resolvedSeason||next.resolvedWeather!==state.resolvedWeather)revision++;
            state={...next,revision};stateDirty=false;
        } else state.nextChangeMs=state.nextChangeAt>0?Math.max(1,state.nextChangeAt-epoch):0;
        lastEpoch=epoch;
        return state;
    }
    return {
        setClimate(value,serverOffset=0) {
            const next=climatePreferences(value),nextOffset=Number.isFinite(serverOffset)?serverOffset:0;
            if(next.season!==preference.season||next.weather!==preference.weather||nextOffset!==offset)stateDirty=true;
            preference=next;offset=nextOffset;resolve();
        },
        getState:now=>({...resolve(now)}),
        setDarkness(value){darkness=Number.isFinite(value)?THREE.MathUtils.clamp(value,0,1):0;},
        setViewportHeight(value){if(Number.isFinite(value)&&value>0)viewportHeight=value;},
        setParticleBudget(value=snowParticleCapacity){budget=Number.isFinite(value)?Math.max(0,Math.min(snowParticleCapacity,Math.floor(value))):0;},
        update(now=Date.now(),cameraPosition=camera.position) {
            if(disposed)return;
            const current=resolve(now);
            if(applied!==current.resolvedSeason){materials.apply(current.resolvedSeason);applied=current.resolvedSeason;}
            hiddenRoofCount=0;let count=0;
            if(current.resolvedWeather==='snow'&&budget>0) {
                const localTime=lastEpoch;
                for(let i=0;i<snowParticleCapacity&&count<budget;i++) {
                    snowParticleAt(i,localTime,cameraPosition,point);
                    if(point.y<=snowCoverHeight(cover,point.x,point.z)+.035){hiddenRoofCount++;continue;}
                    const dx=point.x-cameraPosition.x,dy=point.y-cameraPosition.y,dz=point.z-cameraPosition.z;
                    const distance=Math.hypot(dx,dz),fade=1-THREE.MathUtils.smoothstep(distance,14,20);
                    if(fade<=.005)continue;
                    positions[count*3]=dx;positions[count*3+1]=dy;positions[count*3+2]=dz;
                    diameters[count]=point.diameter;opacity[count]=fade*.72;count++;
                }
            }
            snow.position.copy(cameraPosition);snow.updateMatrixWorld(true);
            geometry.setDrawRange(0,count);snow.visible=count>0;
            const height=renderer?.getDrawingBufferSize?renderer.getDrawingBufferSize(viewport).y:viewportHeight;
            uniforms.pixels.value=(camera.projectionMatrix.elements[5]*.5)*height;
            uniforms.tint.value.lerpColors(dayTint,nightTint,darkness);
            // Fixed 600-entry buffers are only about 12 KB in total. Uploading
            // them whole avoids allocating per-frame update-range objects.
            if(count)for(let i=0;i<attributes.length;i++)attributes[i].needsUpdate=true;
            lastRendered=count;
        },
        refreshMs(){const s=resolve();return s.resolvedWeather==='snow'?16:Math.min(3600000,s.nextChangeMs);},
        stats:()=>({particles:lastRendered,capacity:snowParticleCapacity,budget,hiddenRoofCount,materials:materials.count,
            coverWidth:cover.width,coverHeight:cover.height,coverTriangles:cover.triangles,coverRasterTriangles:cover.rasterTriangles}),
        getOcclusion:()=>cover,
        dispose(){if(disposed)return;disposed=true;scene.remove(snow);geometry.dispose();material.dispose();materials.dispose();},
    };
}
