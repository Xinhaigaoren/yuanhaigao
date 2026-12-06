import * as THREE from 'three';
import {campusSkyAt, campusSkyTime} from './campus-sky.js';
import brightStars from './bright-stars.json';
import {createWeatherTexture} from './weather-texture.js';

const cycleMs = 12 * 60 * 1000;
const startPhase = 16.5 / 24;
const modes = new Set(['real', 'day', 'night', 'cycle']);
const key = 'yhg.daylight';

// Real-time room timestamps advance even while a menu is open or the app is suspended.
export function nightAmount(mode, epoch, now) {
    if (mode === 'real') return 1 - THREE.MathUtils.smoothstep(campusSkyAt(now).sun.y, -.16, .08);
    if (mode !== 'cycle') return mode === 'night' ? 1 : 0;
    const phase = startPhase + (now - epoch) / cycleMs;
    const elevation = -Math.cos(phase * Math.PI * 2);
    return 1 - THREE.MathUtils.smoothstep(elevation, -.22, .45);
}

export function createDayClock() {
    let local = {mode:'real', epoch:Date.now()}, room = null, offset = 0;
    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (modes.has(saved?.mode) && Number.isFinite(saved.epoch)) local = saved;
    } catch { /* Use the session setting if storage is unavailable. */ }
    function darkness() {
        const clock = room || local;
        return nightAmount(clock.mode, clock.epoch, Date.now() + offset);
    }
    return {
        darkness,
        skyEpoch() { const clock = room || local; return campusSkyTime(clock.mode, clock.epoch, Date.now() + offset); },
        setLocalDayMode(mode) {
            if (!modes.has(mode) || room || local.mode === mode) return;
            local = {mode, epoch:Date.now()};
            try { localStorage.setItem(key, JSON.stringify(local)); } catch { /* Session only. */ }
        },
        setRoomDayMode(mode, epoch, serverOffsetMs = 0) {
            if (!modes.has(mode) || !Number.isFinite(epoch) || !Number.isFinite(serverOffsetMs)) return;
            room = {mode, epoch};
            offset = serverOffsetMs;
        },
        clearRoomDayMode() { room = null; offset = 0; },
        getDayMode: () => (room || local).mode,
        getDaylightState: () => ({...(room || local), night:darkness(), room:Boolean(room)}),
        getDayIdleRefreshMs() {
            const clock = room || local;
            if (clock.mode === 'real') return 3000;
            if (clock.mode !== 'cycle') return 0;
            const now = Date.now() + offset, night = nightAmount('cycle', clock.epoch, now);
            if (night > 0 && night < 1) return 1800;
            // Sleep through the flat part of noon/midnight; wake for the next twilight.
            const phase = THREE.MathUtils.euclideanModulo(startPhase + (now - clock.epoch) / cycleMs, 1);
            const transition = night === 1 ? Math.acos(.22) / (2 * Math.PI)
                : 1 - Math.acos(-.45) / (2 * Math.PI);
            return Math.max(1800, THREE.MathUtils.euclideanModulo(transition - phase, 1) * cycleMs + 100);
        },
    };
}

const outdoorLenses = /双臂灯平置玻璃|中轴路灯.*玻璃灯罩|灯头浅灰罩面/;
const glowGroups = [
    {match:outdoorLenses, color:0xffe4ae, strength:2.1},
    {match:/主席台.*吸顶灯/, color:0xffe2a0, strength:1.1},
    {match:/春节灯笼.*深红绢面/, color:0xe96437, strength:.34},
    {match:/窗玻璃 [14]$|润灰蓝窗玻璃|第二公寓拱窗浅蓝玻璃|门卫室.*玻璃|西北门.*绿色窗玻璃/, color:0xffca82, strength:.61},
    {match:/窗玻璃 2$|中灰蓝窗玻璃|第二公寓拱窗蓝灰玻璃/, color:0xe6bd90, strength:.28},
    {match:/金曦楼.*(内墙暖灰乳胶漆|隔墙米白|楼板浅灰)/, color:0xffcf93, strength:.22},
    {match:/金曦楼.*透明窗玻璃|CorridorWindow Glass/, color:0xe2cda2, strength:.09},
];

// Collect the actual lamp-head vertices, including batches containing more than one fixture.
function lampPositions(mesh, lamps) {
    const points = mesh.geometry.attributes.position, vertex = new THREE.Vector3(), clusters = [];
    for (let i=0; i<points.count; i++) {
        vertex.fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld);
        let cluster = clusters.find(c => c.anchor.distanceToSquared(vertex) < 2.25);
        if (!cluster) {
            cluster = {anchor:vertex.clone(), sum:new THREE.Vector3(), count:0};
            clusters.push(cluster);
        }
        cluster.sum.add(vertex); cluster.count++;
    }
    for (const cluster of clusters) lamps.push(cluster.sum.multiplyScalar(1 / cluster.count));
}

// Bake the fixed lamps into one small ground-illumination texture. Sampling it on the
// authored paving keeps the light flush with kerbs and stairs, even on different tiers.
function illuminateGround(model, lamps) {
    const strength = {value:0};
    if (!lamps.length) return strength;
    const bounds = new THREE.Box3().setFromPoints(lamps).expandByScalar(13);
    const width = bounds.max.x - bounds.min.x, depth = bounds.max.z - bounds.min.z;
    const pixels = new Uint8Array(256*256);
    for (const lamp of lamps) {
        const radius = 8.5 + Math.max(0, lamp.y - 9) * .6;
        const cx = (lamp.x - bounds.min.x) * 256 / width;
        const cz = (lamp.z - bounds.min.z) * 256 / depth;
        const rx = radius * 256 / width, rz = radius * 256 / depth;
        for (let z = Math.max(0, Math.floor(cz-rz)); z <= Math.min(255, Math.ceil(cz+rz)); z++) {
            for (let x = Math.max(0, Math.floor(cx-rx)); x <= Math.min(255, Math.ceil(cx+rx)); x++) {
                const r2 = ((x+.5-cx)/rx)**2 + ((z+.5-cz)/rz)**2;
                if (r2 >= 1) continue;
                const falloff = (1 - r2)**3;
                pixels[z*256+x] = Math.min(255, pixels[z*256+x] + Math.round(237*falloff));
            }
        }
    }
    const map = new THREE.DataTexture(pixels, 256, 256, THREE.RedFormat);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const region = new THREE.Vector4(bounds.min.x, bounds.min.z, 1/width, 1/depth);
    const materials = new Set();
    for (const n of ['CampusTerrain', 'CampusPlazaPaving', 'NorthGatePavingTiles']) {
        model.getObjectByName(n)?.traverse(obj => {
            if (obj.isMesh && obj.material.isMeshStandardMaterial) materials.add(obj.material);
        });
    }
    for (const mat of materials) {
        mat.onBeforeCompile = shader => {
            shader.uniforms.yhgGroundMap = {value:map};
            shader.uniforms.yhgGroundRegion = {value:region};
            shader.uniforms.yhgNight = strength;
            shader.vertexShader = shader.vertexShader.replace('#include <common>',
                '#include <common>\nvarying vec2 yhgGroundXZ;')
                .replace('#include <project_vertex>', '#include <project_vertex>\nyhgGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
            shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
                '#include <common>\nvarying vec2 yhgGroundXZ; uniform sampler2D yhgGroundMap; uniform vec4 yhgGroundRegion; uniform float yhgNight;')
                .replace('#include <opaque_fragment>', `if (yhgNight > 0.0) {
                    vec2 uv = (yhgGroundXZ - yhgGroundRegion.xy) * yhgGroundRegion.zw;
                    outgoingLight += diffuseColor.rgb * vec3(0.99,0.68,0.34) * yhgNight * texture2D(yhgGroundMap, uv).r;
                }
                #include <opaque_fragment>`);
        };
    }
    return strength;
}

function createSky(scene, weatherTexture) {
    // Each occupied sky cell stores one sub-cell position and brightness. Computing
    // the small circular disc at display resolution keeps stars crisp across DPRs.
    const width = 320, height = 160, cells = new Uint8Array(width*height*4);
    // J2000 catalogue coordinates stay fixed in this texture. Rotate the view into
    // that frame as Earth turns; each crowded cell keeps its brightest member.
    for (const [ra, dec, magnitude] of brightStars) {
        const x = ra / 360 * width, y = (dec + 90) / 180 * height;
        const at = 4 * (Math.floor(y) * width + Math.floor(x));
        const brightness = Math.round(255 * Math.min(1, .82 * 10 ** (-.15 * magnitude)));
        if (cells[at+2] >= brightness) continue;
        cells[at] = Math.round(255 * (x % 1));
        cells[at+1] = Math.round(255 * (y % 1));
        cells[at+2] = brightness;
        cells[at+3] = 255;
    }
    const stars = new THREE.DataTexture(cells, width, height);
    stars.wrapS = THREE.RepeatWrapping;
    stars.needsUpdate = true;
    const material = new THREE.ShaderMaterial({
        side:THREE.BackSide, depthWrite:false, toneMapped:false,
        uniforms: {night:{value:0}, stars:{value:stars}, day:{value:scene.background.clone()},
            weatherCover:{value:0}, weatherSky:{value:scene.background.clone()}, horizon:{value:scene.fog.color.clone()},
            skyToEquator:{value:new THREE.Matrix3()}, moonDir:{value:new THREE.Vector3()}, sunDir:{value:new THREE.Vector3()}, moonRadius:{value:.0045},
            cloudField:{value:weatherTexture}, cloudOffset:{value:new THREE.Vector2()}},
        vertexShader:`varying vec3 ray;
            void main() {
                ray = position;
                vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
                gl_Position = p.xyww;
            }`,
        fragmentShader:`uniform float night; uniform sampler2D stars; uniform vec3 day;
            uniform float weatherCover; uniform vec3 weatherSky; uniform vec3 horizon;
            uniform sampler2D cloudField; uniform vec2 cloudOffset;
            uniform mat3 skyToEquator; uniform vec3 moonDir, sunDir; uniform float moonRadius;
            varying vec3 ray;
            void main() {
                vec3 dir = normalize(ray);
                float y = max(0., dir.y);
                vec3 deep = mix(vec3(.045,.076,.126),vec3(.004,.010,.035), smoothstep(0.,.67,y));
                if (night > 0.001 && dir.y > 0.) {
                vec3 eq = skyToEquator * vec3(-dir.z, -dir.x, dir.y);
                vec2 starsUv = vec2(fract(atan(eq.y,eq.x)/6.2831853+1.),asin(clamp(eq.z,-1.,1.))/3.14159265+.5);
                vec2 cell = starsUv * vec2(320.,160.);
                vec3 star = texture2D(stars, (floor(cell)+.5)/vec2(320.,160.)).rgb;
                vec2 delta = (fract(cell)-star.rg) * vec2(max(.09,length(eq.xy)),1.);
                float radius = .027+.030*star.b;
                float aa = clamp(length(fwidth(dir)) * 30.,.016,.15);
                float point = 1.-smoothstep(max(0.,radius-aa),radius+aa,length(delta));
                // The horizon haze below already attenuates stars near the ground.
                deep += vec3(.62,.74,.91)*point*star.b;
                }
                float dusk = 4.*night*(1.-night);
                float towardSun = max(0.,dot(dir,sunDir));
                vec3 blue = mix(day,day*vec3(0.43,0.66,0.96),smoothstep(0.,0.85,y));
                blue += vec3(0.36,0.28,0.16)*pow(towardSun,22.);
                blue += vec3(0.75,0.68,0.50)*smoothstep(0.99983,0.99997,towardSun);
                vec3 sky = mix(blue,deep,night);
                if (dir.y > 0. && dot(dir,moonDir) > .9995) {
                    vec3 tangent = (dir - moonDir * dot(dir,moonDir)) / moonRadius;
                    float r2 = dot(tangent,tangent);
                    float edge = clamp(length(fwidth(dir))/moonRadius,.02,.55);
                    float disk = 1.-smoothstep(1.-edge,1.+edge,sqrt(r2));
                    vec3 normal = normalize(tangent - moonDir*sqrt(max(0.,1.-r2)));
                    float lit = smoothstep(-.04,.22,dot(normal,sunDir));
                    sky = mix(sky, vec3(.83,.84,.80), disk * lit * mix(.46,.98,night));
                }
                sky = mix(sky,weatherSky,weatherCover*0.46);
                vec2 plane = dir.xz/(0.23+y)*0.58;
                vec2 uv = plane+cloudOffset;
                float bank = texture2D(cloudField,uv).r;
                float eddy = texture2D(cloudField,plane*2.7-cloudOffset+vec2(0.41,0.18)).r;
                float density = 0.74*bank+0.26*eddy;
                float threshold = mix(0.64,0.24,weatherCover);
                float cloud = smoothstep(threshold-0.035,threshold+0.19,density)*smoothstep(-0.01,0.17,y);
                float litEdge = clamp(0.52+3.6*(bank-texture2D(cloudField,uv+vec2(.022,-.028)).r),0.,1.);
                vec3 fairCloud = mix(vec3(.70,.77,.86),vec3(1.02,1.01,.96),litEdge);
                vec3 dimCloud = weatherSky*mix(0.61,1.23,litEdge);
                vec3 cloudColor = mix(fairCloud,dimCloud,weatherCover);
                cloudColor = mix(cloudColor,mix(vec3(.022,.033,.057),weatherSky*0.83,weatherCover)*(0.66+0.58*litEdge),night);
                sky = mix(sky,cloudColor,cloud*mix(0.86,0.98,weatherCover));
                sky += vec3(.22,.065,.018)*dusk*(1.-smoothstep(0.,.46,y))*(1.-0.65*weatherCover);
                sky = mix(horizon,sky,smoothstep(-0.02,0.24,y));
                gl_FragColor = vec4(sky,1.);
                #include <colorspace_fragment>
            }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1,32,16), material);
    dome.frustumCulled = false;
    dome.renderOrder = 900;
    dome.name = 'CampusNightSky';
    scene.add(dome);
    return dome;
}

export function createCampusNight(scene, model, sky, sun, fill, weatherTexture = createWeatherTexture()) {
    const dome = createSky(scene,weatherTexture), lamps = [], seen = new Set(), inks = [];
    const dayFog = scene.fog.color.clone(), nightFog = new THREE.Color('#526884');
    const daySky = sky.color.clone(), nightSky = new THREE.Color('#97b8e4');
    const dayGround = sky.groundColor.clone(), nightGround = new THREE.Color('#766f81');
    const daySun = sun.color.clone(), moon = new THREE.Color('#aec8ee');
    const dayFill = fill.color.clone(), nightFill = new THREE.Color('#a4bbdf');
    const duskFog = new THREE.Color('#d9b699'), duskSun = new THREE.Color('#ffba81');
    model.traverse(obj => {
        const material = obj.material;
        if (!obj.isMesh || !material?.emissive) return;
        if (outdoorLenses.test(material.name)) lampPositions(obj, lamps);
        if (seen.has(material)) return;
        seen.add(material);
        const group = glowGroups.find(item => item.match.test(material.name));
        if (group) inks.push({material, day:material.emissive.clone(),
            night:new THREE.Color(group.color).multiplyScalar(group.strength)});
    });
    const groundLight = illuminateGround(model, lamps);
    let previous = -1;
    let skyBucket = null;
    const apply = (night, epoch = Date.now()) => {
        const state = campusSkyAt(epoch);
        if (skyBucket !== state.bucket) {
            skyBucket = state.bucket;
            const u = dome.material.uniforms;
            u.skyToEquator.value.fromArray(state.horizonToEquator);
            u.moonDir.value.copy(state.moon); u.sunDir.value.copy(state.sun);
            u.moonRadius.value = state.moonRadius;
        }
        if (night === previous) return;
        previous = night;
        const dusk = 4*night*(1-night);
        dome.material.uniforms.night.value = night;
        sky.color.lerpColors(daySky, nightSky, night);
        sky.groundColor.lerpColors(dayGround, nightGround, night);
        sun.color.lerpColors(daySun, moon, night).lerp(duskSun, dusk*.65);
        fill.color.lerpColors(dayFill, nightFill, night);
        scene.fog.color.lerpColors(dayFog, nightFog, night).lerp(duskFog,dusk*.44);
        for (const ink of inks) ink.material.emissive.lerpColors(ink.day, ink.night, night);
        groundLight.value = night;
    };
    let cloudTime = null, driftX = .14, driftZ = .36;
    apply.setWeather = (cover, color, epoch=Date.now(), speed=3, bearing=245) => {
        const u = dome.material.uniforms;
        u.weatherCover.value = THREE.MathUtils.clamp(cover || 0, 0, 1);
        if (color) u.weatherSky.value.copy(color);
        u.horizon.value.copy(scene.fog.color);
        // UVs move opposite the visible cloud, and meteorological wind is named for its origin.
        const bearingRad = bearing * Math.PI / 180;
        const dt = cloudTime === null ? (epoch % 14400000)/1000 : Math.max(0, (epoch-cloudTime)/1000);
        cloudTime = epoch;
        const travel = dt * Math.max(.35, speed) / 1350;
        driftX = (driftX + Math.sin(bearingRad)*travel) % 1;
        driftZ = (driftZ - Math.cos(bearingRad)*travel) % 1;
        u.cloudOffset.value.set(driftX,driftZ);
    };
    return apply;
}
