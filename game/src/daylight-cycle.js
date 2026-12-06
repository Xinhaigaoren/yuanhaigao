import * as THREE from 'three';

const cycleMs = 12 * 60 * 1000;
const startPhase = 16.5 / 24;
const modes = new Set(['day', 'night', 'cycle']);
const key = 'yhg.daylight';

// Real-time room timestamps advance even while a menu is open or the app is suspended.
export function nightAmount(mode, epoch, now) {
    if (mode !== 'cycle') return mode === 'night' ? 1 : 0;
    const phase = startPhase + (now - epoch) / cycleMs;
    const elevation = -Math.cos(phase * Math.PI * 2);
    return 1 - THREE.MathUtils.smoothstep(elevation, -.22, .45);
}

export function createDayClock() {
    let local = {mode:'day', epoch:Date.now()}, room = null, offset = 0;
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

function createSky(scene) {
    // Each occupied sky cell stores one sub-cell position and brightness. Computing
    // the small circular disc at display resolution keeps stars crisp across DPRs.
    const width = 320, height = 160, cells = new Uint8Array(width*height*4);
    let seed = 169;
    function random() { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; }
    for (let i = 0; i < 540; i++) {
        const x = Math.floor(random()*width), y = 82+Math.floor(random()*75);
        const at = (y*width+x)*4;
        cells[at] = 40+Math.round(172*random());
        cells[at+1] = 40+Math.round(172*random());
        cells[at+2] = 38+Math.round(209*random()**2);
        cells[at+3] = 255;
    }
    const stars = new THREE.DataTexture(cells, width, height);
    stars.wrapS = THREE.RepeatWrapping;
    stars.needsUpdate = true;
    const material = new THREE.ShaderMaterial({
        side:THREE.BackSide, depthWrite:false, toneMapped:false,
        uniforms: {night:{value:0}, stars:{value:stars}, day:{value:scene.background.clone()},
            weatherCover:{value:0}, weatherSky:{value:scene.background.clone()}},
        vertexShader:`varying vec3 ray; varying vec2 starsUv;
            void main() {
                ray = position; starsUv = uv;
                vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
                gl_Position = p.xyww;
            }`,
        fragmentShader:`uniform float night; uniform sampler2D stars; uniform vec3 day;
            uniform float weatherCover; uniform vec3 weatherSky;
            varying vec3 ray; varying vec2 starsUv;
            void main() {
                vec3 dir = normalize(ray);
                float y = max(0., dir.y);
                vec3 deep = mix(vec3(.045,.076,.126),vec3(.004,.010,.035), smoothstep(0.,.67,y));
                vec2 cell = starsUv * vec2(320.,160.);
                vec3 star = texture2D(stars, (floor(cell)+.5)/vec2(320.,160.)).rgb;
                vec2 delta = (fract(cell)-star.rg) * vec2(max(.28,sqrt(max(0.,1.-y*y))),1.);
                float radius = .027+.030*star.b;
                float aa = clamp(max(fwidth(cell.x),fwidth(cell.y))*.65,.015,.16);
                float point = 1.-smoothstep(max(0.,radius-aa),radius+aa,length(delta));
                deep += vec3(.62,.74,.91)*point*star.b*smoothstep(.04,.25,y);
                float moonDistance = length(dir-normalize(vec3(.27,.39,.88)));
                deep += vec3(.66,.71,.78)*(1.-smoothstep(.009,.011,moonDistance));
                deep += vec3(.06,.076,.11)*(1.-smoothstep(.008,.082,moonDistance));
                float dusk = 4.*night*(1.-night);
                vec3 sky = mix(day,deep,night) + vec3(.22,.06,.012)*dusk*(1.-smoothstep(0.,.44,y));
                if (weatherCover > 0.) sky = mix(sky,weatherSky,weatherCover);
                gl_FragColor = vec4(sky,1.);
                #include <colorspace_fragment>
            }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1,32,16), material);
    dome.frustumCulled = false;
    dome.renderOrder = 900;
    dome.name = 'CampusNightSky';
    dome.visible = false;
    scene.add(dome);
    return dome;
}

export function createCampusNight(scene, model, sky, sun, fill) {
    const dome = createSky(scene), lamps = [], seen = new Set(), inks = [];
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
    const apply = night => {
        if (night === previous) return;
        previous = night;
        const dusk = 4*night*(1-night);
        dome.visible = night > .0001;
        dome.material.uniforms.night.value = night;
        sky.color.lerpColors(daySky, nightSky, night);
        sky.groundColor.lerpColors(dayGround, nightGround, night);
        sun.color.lerpColors(daySun, moon, night).lerp(duskSun, dusk*.65);
        fill.color.lerpColors(dayFill, nightFill, night);
        scene.fog.color.lerpColors(dayFog, nightFog, night).lerp(duskFog,dusk*.44);
        for (const ink of inks) ink.material.emissive.lerpColors(ink.day, ink.night, night);
        groundLight.value = night;
    };
    apply.setWeather = (cover, color) => {
        dome.material.uniforms.weatherCover.value = THREE.MathUtils.clamp(cover || 0, 0, 1);
        if (color) dome.material.uniforms.weatherSky.value.copy(color);
    };
    return apply;
}
