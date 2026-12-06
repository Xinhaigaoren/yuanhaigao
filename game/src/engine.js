import * as THREE from 'three';
import { chooseBufferSize, measureCanvas } from './render-size.js';
import { cacheStaticMatrices } from './static-matrices.js';
import { createUniform } from './uniform.js';
import { createDayClock, createCampusNight } from './daylight-cycle.js';
import { createNameplate } from './profile.js';
import { createRemotePlayers } from './remote-players.js';
import { createFireworkRenderer } from './firework-renderer.js';
import { createFireworkAudio } from './firework-audio.js';
import { prepareSeasonAttributes, createCampusSeasons } from './season-weather.js';
import { createWeatherTexture } from './weather-texture.js';
import { isFireworkBox } from './firework-items.js';
import { createProfilePreview } from './profile-preview.js';
import { batchCampusColours, createCampusRendering } from './campus-rendering.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const renderQuality = new Map([
    ['clear',    { maxRatio: Infinity, pixelBudget: 5200000, anisotropy: 16 }],
    // Balance GPU work in physical pixels; Android's display-size preference changes CSS density.
    ['balanced', { maxRatio: Infinity, pixelBudget: 1600000, anisotropy: 8 }],
    ['power',    { maxRatio: 1, pixelBudget: 900000, anisotropy: 2 }],
]);
const qualityKey = 'yhg.renderQuality';

function circleShadow() {
    const source = document.createElement('canvas');
    source.width = source.height = 96;
    const ctx = source.getContext('2d');
    const grad = ctx.createRadialGradient(48, 48, 3, 48, 48, 47);
    grad.addColorStop(0, 'rgba(24,31,26,.53)');
    grad.addColorStop(.58, 'rgba(24,31,26,.22)');
    grad.addColorStop(1, 'rgba(24,31,26,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 96, 96);
    const texture = new THREE.CanvasTexture(source);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    const obj = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.12), material);
    obj.rotation.x = -Math.PI / 2;
    return obj;
}

function buildingDaylight(scene, model, player, shadowSize) {
    const sun = new THREE.DirectionalLight('#fff0d4', 0);
    const offset = new THREE.Vector3(-21, 29, 32);
    const shadow = sun.shadow;
    sun.position.copy(offset);
    sun.castShadow = true;
    shadow.mapSize.set(shadowSize, shadowSize);
    shadow.camera.left = shadow.camera.bottom = -16;
    shadow.camera.right = shadow.camera.top = 16;
    shadow.camera.near = 1;
    shadow.camera.far = 84;
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = .024;
    shadow.bias = -.00008;
    shadow.radius = 2;
    shadow.autoUpdate = false;
    scene.add(sun, sun.target);

    for (const name of ['JinxiInterior', 'JinxiFacade', 'JinxiRoof']) {
        model.getObjectByName(name)?.traverse(obj => {
            if (!obj.isMesh) return;
            obj.castShadow = true;
            obj.receiveShadow = true;
        });
    }
    for (const name of ['JinxiGlazing', 'JinxiCorridorGlazing']) {
        const group = model.getObjectByName(name);
        if (!group) continue;
        group.traverse(obj => {
            if (obj.isMesh && obj.material.transparent) obj.material.forceSinglePass = true;
        });
    }
    player.traverse(obj => { if (obj.isMesh) obj.receiveShadow = true; });

    const previous = new THREE.Vector3(Infinity, Infinity, Infinity);
    return (position, amount, shadowsEnabled) => {
        sun.castShadow = shadowsEnabled;
        sun.intensity = 2.48 * amount;
        sun.visible = amount > .006;
        if (!sun.visible || !shadowsEnabled) return;
        const x = Math.round(position.x * 2) * .5;
        const y = Math.round(position.y * 2) * .5 + 1.25;
        const z = Math.round(position.z * 2) * .5;
        if (previous.x === x && previous.y === y && previous.z === z) return;
        previous.set(x, y, z);
        sun.target.position.copy(previous);
        sun.position.copy(previous).add(offset);
        shadow.needsUpdate = true;
    };
}

function jinxiDetailVisibility(model) {
    const facade = model.getObjectByName('JinxiFacade');
    if (!facade) return () => {};
    const footprint = new THREE.Box3().setFromObject(facade);
    const details = [];
    function collect(name, selected) {
        const group = model.getObjectByName(name);
        if (!group) return;
        footprint.expandByObject(group);
        group.traverse(mesh => {
            if (mesh.isMesh && mesh.visible && selected.test(mesh.material?.name || '')) details.push(mesh);
        });
    }
    // Keep curtains, glass, openings, frames, walls, floors and the stair flights at every distance.
    collect('JinxiClassroomFurnishings', /204 教室 \/ #|帘头暖灰铜环|线槽浅接缝|米白明线槽|灯白电气面板/);
    collect('JinxiInterior', /金曦楼栏杆/);
    collect('JinxiFacade', /暗灰密封胶条|面砖横缝/);
    let visible = true;
    return (camera, player, indoor) => {
        const distance = Math.min(footprint.distanceToPoint(camera.position), footprint.distanceToPoint(player));
        const next = indoor || distance <= (visible ? 125 : 100);
        if (visible === next) return;
        visible = next;
        for (const mesh of details) mesh.visible = visible;
    };
}

function courtyardDaylight(scene, model, sun) {
    const batches = [];
    const casterName = /^CampusSun(?:Plants|Fixtures)_/;
    model.traverse(group => {
        if (!casterName.test(group.name) || casterName.test(group.parent?.name || '')) return;
        const members = [];
        group.traverse(mesh => {
            if (mesh.isMesh && !mesh.material?.transparent) members.push(mesh);
        });
        if (members.length) batches.push({members, bounds: new THREE.Box3().setFromObject(group)});
    });
    if (!batches.length) return {count:0, update() {}};

    for (const name of ['CampusTerrain', 'CampusPlazaPaving', 'NorthGatePavingTiles']) {
        model.getObjectByName(name)?.traverse(mesh => { if (mesh.isMesh) mesh.receiveShadow = true; });
    }
    const daylight = sun.position.clone().normalize().multiplyScalar(76);
    const shadow = sun.shadow;
    sun.castShadow = true;
    scene.add(sun.target);
    shadow.mapSize.set(1024, 1024);
    shadow.camera.left = shadow.camera.bottom = -25;
    shadow.camera.right = shadow.camera.top = 25;
    shadow.camera.near = .5;
    shadow.camera.far = 128;
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = .028;
    shadow.bias = -.00011;
    shadow.radius = 2;
    shadow.autoUpdate = false;

    const previous = new THREE.Vector3(Infinity, Infinity, Infinity);
    function touches(item, x, z, radius) {
        const {min, max} = item.bounds;
        return x >= min.x - radius && x <= max.x + radius && z >= min.z - radius && z <= max.z + radius;
    }
    return {count:batches.length, update(position, indoor) {
        if (indoor) return;
        const x = Math.round(position.x / 6) * 6;
        const y = Math.round(position.y / 2) * 2;
        const z = Math.round(position.z / 6) * 6;
        if (previous.x === x && previous.y === y && previous.z === z) return;
        previous.set(x, y, z);
        if (!batches.some(item => touches(item, x, z, 29))) return;
        for (const item of batches) {
            const near = touches(item, x, z, 44);
            for (const mesh of item.members) mesh.castShadow = near;
        }
        sun.target.position.copy(previous);
        sun.position.copy(previous).add(daylight);
        shadow.needsUpdate = true;
    }};
}

export async function createEngine(canvas, loadCampusBuffer, loadStudentBuffer, setStatus = () => {}, environment = {}) {
    const touchDisplay = window.matchMedia('(pointer: coarse)').matches;
    const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false, powerPreference: 'high-performance'});
    renderer.debug.shaderErrorsOnly = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Keep contrast in sunlit window frames in the existing material pass.
    renderer.toneMapping = THREE.CineonToneMapping;
    renderer.toneMappingExposure = .86;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    scene.matrixAutoUpdate = false;
    scene.background = new THREE.Color('#b9ced6');
    // Keep the long courtyard sightlines legible with aerial perspective beyond the main buildings.
    scene.fog = new THREE.Fog('#bdcdd1', 230, 820);
    const sky = new THREE.HemisphereLight('#dceafa', '#9f9a82', 2.23);
    scene.add(sky);
    const sun = new THREE.DirectionalLight('#fff1d5', 2.8);
    sun.position.set(194, 325, -259);
    scene.add(sun);
    const fill = new THREE.DirectionalLight('#c9e4f5', .44);
    fill.position.set(-180, 100, 280);
    scene.add(fill);
    const interiorLight = new THREE.PointLight('#fff3de', 0, 9.5, 1.65);
    scene.add(interiorLight);

    const camera = new THREE.PerspectiveCamera(54, 1, .06, 1450);
    const loader = new GLTFLoader();
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(3100, 3100), new THREE.MeshLambertMaterial({
        color: '#b9b6a6', depthFunc: THREE.LessDepth,
    }));
    // Campus surfaces can reject the background with their existing depth, including ties.
    backdrop.renderOrder = 1;
    backdrop.position.y = -.161;
    backdrop.rotation.x = -Math.PI / 2;
    scene.add(backdrop);

    setStatus('正在载入校园模型…');
    const campusBuffer = await loadCampusBuffer();
    const campus = await loader.parseAsync(campusBuffer, '');
    const maxAnisotropy = Math.max(1, renderer.capabilities.getMaxAnisotropy());
    const campusTextures = new Set();
    campus.scene.traverse(mesh => {
        if (mesh.material?.map) campusTextures.add(mesh.material.map);
        if (mesh.material?.normalMap) campusTextures.add(mesh.material.normalMap);
    });
    prepareSeasonAttributes(campus.scene);
    if (campus.animations.length === 0) batchCampusColours(campus.scene);
    scene.add(campus.scene);
    // Bounds and render batches below need the authored world transforms.
    if (campus.animations.length === 0) {
        campus.scene.updateMatrixWorld(true);
    }
    const dayClock = createDayClock();
    const weatherTexture = createWeatherTexture();
    const applyNight = createCampusNight(scene, campus.scene, sky, sun, fill, weatherTexture);
    const seasons = createCampusSeasons({scene, model:campus.scene, camera, renderer, weatherTexture,
        world:environment.world || {}, plan:environment.plan || {}});
    const weatherBaseSky = scene.background.clone(), weatherBaseFog = scene.fog.color.clone();
    let weatherApplied = false;
    setStatus('正在为蓝白校服角色加载动作…');
    const studentBuffer = await loadStudentBuffer();
    const student = await loader.parseAsync(studentBuffer, '');
    const shell = student.scene.getObjectByName('Student');
    const remotePlayers = createRemotePlayers(scene, camera, shell, shell.material, student.animations);
    const fireworks = createFireworkRenderer(scene,camera);
    const fireworkAudio = createFireworkAudio({target:document});
    fireworkAudio.setActive(false);
    const gripBone = shell.skeleton.bones.findIndex(bone => bone.name === 'Shell');
    const gripTransform = new THREE.Matrix4();
    let heldItem = 'none', sceneUIHidden = false;
    const setBadgeColor = createUniform(student.scene);
    const paintPortrait = createProfilePreview(renderer, student.scene);
    const nameplate = createNameplate('');
    const player = new THREE.Group();
    player.name = '元海高 · 蓝白校服角色';
    player.add(student.scene);
    scene.add(player);
    const updateDaylight = buildingDaylight(scene, campus.scene, player, touchDisplay ? 1024 : 1536);
    player.add(nameplate.object);
    const courtyard = courtyardDaylight(scene, campus.scene, sun);
    const updateJinxiDetails = jinxiDetailVisibility(campus.scene);

    const mixer = new THREE.AnimationMixer(student.scene);
    const actions = {};
    for (const clip of student.animations) {
        const key = clip.name.toLowerCase();
        if (['idle', 'walk', 'run'].includes(key)) actions[key] = mixer.clipAction(clip);
    }
    if (!actions.idle || !actions.walk || !actions.run) throw new Error('缺少校服角色的待机、行走或奔跑动作。');
    let current = actions.idle;
    current.play();
    const shadow = circleShadow();
    scene.add(shadow);
    const stats = {campusMeshes: 0, studentClips: student.animations.map(clip => clip.name),
                   outdoorShadowGroups: courtyard.count, renderResolution: null, effectiveQuality: null};
    let quality = 'clear';
    try {
        const saved = window.localStorage.getItem(qualityKey);
        if (renderQuality.has(saved)) quality = saved;
    } catch { /* The game also works with browser storage disabled. */ }
    const gl = renderer.getContext();
    const maxDimension = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const [maxViewportWidth, maxViewportHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    let compositorBox = null;
    function resize(force = false) {
        stats.effectiveQuality = quality;
        renderer.shadowMap.enabled = quality !== 'power';
        sun.castShadow = renderer.shadowMap.enabled && courtyard.count > 0;
        const deviceRatio = window.devicePixelRatio || 1;
        const surface = measureCanvas(canvas, compositorBox, window.yhgViewport, deviceRatio);
        if (!surface || gl.isContextLost()) return;
        const profile = renderQuality.get(quality);
        const maxWidth = Math.min(maxDimension, maxViewportWidth);
        const maxHeight = Math.min(maxDimension, maxViewportHeight);
        const {width, height} = chooseBufferSize(surface, profile, maxWidth, maxHeight);
        const last = stats.renderResolution;
        if (force !== true && last?.quality === quality && last.cssWidth === surface.cssWidth
            && last.cssHeight === surface.cssHeight && last.targetWidth === surface.targetWidth
            && last.targetHeight === surface.targetHeight && last.source === surface.source
            && last.devicePixelRatio === deviceRatio) return;
        const filter = Math.min(profile.anisotropy, maxAnisotropy);
        for (const texture of campusTextures) {
            if (texture.anisotropy !== filter) {
                texture.anisotropy = filter;
                texture.needsUpdate = true;
            }
        }
        // Pass both physical dimensions explicitly: Three floors each side independently
        // when deriving a backing store from CSS dimensions and a scalar pixel ratio.
        if (force === true || canvas.width !== width || canvas.height !== height) {
            renderer.setDrawingBufferSize(width, height, 1);
        }
        camera.aspect = surface.targetWidth / surface.targetHeight;
        camera.updateProjectionMatrix();
        nameplate.setViewport(surface.cssHeight, camera);
        remotePlayers.setViewport(surface.cssHeight);
        stats.renderResolution = {...surface, quality, shadows: renderer.shadowMap.enabled,
            pixelRatio: gl.drawingBufferWidth / surface.cssWidth, anisotropy: filter,
            devicePixelRatio: deviceRatio, width: gl.drawingBufferWidth, height: gl.drawingBufferHeight};
    }
    function surfaceChanged() {
        const before = stats.renderResolution;
        resize();
        if (stats.renderResolution !== before) canvas.dispatchEvent(new Event('campusresolutionchange'));
    }
    function setQuality(value) {
        if (!renderQuality.has(value)) return quality;
        quality = value;
        try { window.localStorage.setItem(qualityKey, value); } catch { /* Use this session's choice. */ }
        resize();
        return quality;
    }
    // Android display scaling and desktop monitor changes can change DPR without changing the CSS viewport.
    function watchPixelDensity() {
        const density = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        density.addEventListener('change', () => {
            compositorBox = null;
            surfaceChanged();
            watchPixelDensity();
        }, {once: true});
    }
    watchPixelDensity();
    window.addEventListener('resize', surfaceChanged);
    window.addEventListener('yhg-viewportchange', surfaceChanged);
    window.addEventListener('pageshow', surfaceChanged);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) surfaceChanged(); });
    canvas.addEventListener('webglcontextrestored', () => resize(true));
    if (window.ResizeObserver) {
        const observer = new ResizeObserver(([entry]) => {
            compositorBox = entry.devicePixelContentBoxSize?.[0] || null;
            surfaceChanged();
        });
        try { observer.observe(canvas, {box: 'device-pixel-content-box'}); }
        catch { observer.observe(canvas); }
    }
    resize();
    campus.scene.traverse(obj => { if (obj.isMesh) stats.campusMeshes++; });
    const updateCampus = campus.animations.length ? () => {} :
        createCampusRendering(campus.scene, renderer.extensions.has('WEBGL_multi_draw'));
    let interiorMix = 0;
    let interiorProjection = false;
    if (campus.animations.length === 0) cacheStaticMatrices(campus.scene);

    return {
        scene,
        camera,
        stats,
        setHeldItem(item) { heldItem = item === 'sparkler' || isFireworkBox(item) ? item : 'none'; },
        getHeldItem:() => heldItem,
        setSceneUIHidden(hidden) {
            sceneUIHidden = Boolean(hidden);
            nameplate.object.visible = !sceneUIHidden;
            remotePlayers.setLabelsVisible(!sceneUIHidden);
        },
        setFireworkBoxes(list, offset = 0) {
            fireworks.setBoxes(list, offset);
            fireworkAudio.setBoxes(list, offset);
        },
        getFireworkRefreshMs:fireworks.refreshMs,
        getFireworkStats:fireworks.stats,
        setFireworkVolume:volume => fireworkAudio.setVolume(volume),
        setEffectsActive:active => fireworkAudio.setActive(active),
        getFireworkAudioStats:() => fireworkAudio.stats?.() || null,
        setClimate:(preference, offset = 0) => seasons.setClimate(preference, offset),
        getClimateState:() => seasons.getState(),
        getWeatherRefreshMs:() => seasons.refreshMs(),
        getSnowStats:() => seasons.stats(),
        getSnowGround:(x, z, y, target) => seasons.getSnowGround(x, z, y, target),
        getQuality: () => quality,
        setLocalDayMode:dayClock.setLocalDayMode, setRoomDayMode:dayClock.setRoomDayMode,
        clearRoomDayMode:dayClock.clearRoomDayMode, getDayMode:dayClock.getDayMode,
        getDaylightState:dayClock.getDaylightState, getDayIdleRefreshMs:() => interiorProjection ? dayClock.getDayIdleRefreshMs() : 160,
        setQuality,
        setProfile({nickname, color}) {
            nameplate.setName(nickname);
            setBadgeColor(color);
        },
        paintPortrait,
        characterPosition: player.position,
        syncRemotePlayers: remotePlayers.sync,
        clearRemotePlayers: remotePlayers.clear,
        remotePlayersMoving: remotePlayers.isMoving,
        getRemotePlayerStats: remotePlayers.stats,
        frame(controller, dt, playing) {
            // Some WebViews report a different display density before sending a media-query change.
            if (stats.renderResolution?.devicePixelRatio !== (window.devicePixelRatio || 1)) resize();
            const pos = controller.position;
            player.position.set(pos.x, pos.y, pos.z);
            player.rotation.y = -controller.yaw - (playing ? 0 : Math.PI * .85);

            const indoor = Boolean(controller.indoor);
            updateJinxiDetails(camera, pos, indoor);
            // The smoothed camera target can trail a running player near a wall.
            const shellDistance = Math.hypot(camera.position.x - pos.x,
                camera.position.y - (pos.y + .48), camera.position.z - pos.z);
            const noAvatar = controller.gameMode === 'spectator' || controller.safeReturnPending;
            player.visible = !noAvatar && shellDistance > (player.visible ? .65 : .77);
            shadow.visible = !noAvatar;
            nameplate.object.visible = !sceneUIHidden;
            if (interiorProjection !== indoor) {
                interiorProjection = indoor;
                camera.near = indoor ? .035 : .06;
                camera.far = indoor ? 480 : 1450;
                camera.updateProjectionMatrix();
            }
            interiorMix += (Number(indoor) - interiorMix) * (1 - Math.exp(-5.4 * dt));
            const night = dayClock.darkness();
            // The night hook caches its last darkness value. Restore its base
            // before composing weather so a stationary cloudy view cannot tint
            // itself repeatedly or retain that tint after returning to clear.
            if (weatherApplied) {
                scene.background.copy(weatherBaseSky);
                scene.fog.color.copy(weatherBaseFog);
            }
            applyNight(night, dayClock.skyEpoch());
            weatherBaseSky.copy(scene.background);
            weatherBaseFog.copy(scene.fog.color);
            sky.intensity = (2.23 - .77 * interiorMix) * (1 - .68 * night);
            sun.intensity = (2.8 - 2.63 * interiorMix) * (1 - .84 * night);
            fill.intensity = (.44 - .19 * interiorMix) * (1 - .40 * night);
            seasons.setDarkness(night);
            const atmosphere = seasons.getAtmosphere();
            weatherApplied = atmosphere.active;
            if (weatherApplied) {
                scene.background.lerp(atmosphere.skyColor, atmosphere.skyMix);
                scene.fog.color.lerp(atmosphere.fogColor, atmosphere.fogMix);
                sky.intensity *= atmosphere.skyFactor;
                sun.intensity *= atmosphere.sunFactor;
                fill.intensity *= atmosphere.fillFactor;
            }
            scene.fog.near = atmosphere.fogNear;
            scene.fog.far = atmosphere.fogFar;
            applyNight.setWeather(weatherApplied ? atmosphere.skyMix : 0, atmosphere.skyColor, atmosphere.epoch, atmosphere.windSpeed, atmosphere.windDirection);
            interiorLight.visible = interiorMix > .006;
            if (interiorLight.visible) {
                interiorLight.intensity = (2.7 + 5.2 * night) * interiorMix;
                interiorLight.position.set(pos.x, pos.y + 1.96, pos.z);
            }
            updateDaylight(pos, interiorMix * (1 - .55*night), renderer.shadowMap.enabled);
            if (renderer.shadowMap.enabled) courtyard.update(pos, indoor);
            const state = playing ? controller.state : 'idle';
            let next = actions[state];
            if (state === 'air') next = controller.speed > 3.5 ? actions.run : actions.walk;
            next ||= actions.idle;
            if (current !== next) {
                next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play();
                current.crossFadeTo(next, .17, false);
                current = next;
            }
            if (state === 'air') current.timeScale = .32;
            else if (state === 'walk') current.timeScale = Math.max(.69, Math.min(1.4, controller.speed / 2.4));
            else if (state === 'run') current.timeScale = Math.max(.84, Math.min(1.32, controller.speed / 5.45));
            else current.timeScale = 1;
            mixer.update(dt);
            shadow.position.set(pos.x, (controller.groundY ?? pos.y) + .018, pos.z);
            shadow.material.opacity = state === 'air' ? .55 : .9;
            updateCampus(camera, indoor);
            fireworks.begin(canvas.height);
            if (heldItem !== 'none' && player.visible) {
                // All shell vertices use this one joint. A mitten on the same pose stays
                // against the jacket while the egg bobs, leans into a run, or jumps.
                const bone = shell.skeleton.bones[gripBone];
                bone.updateWorldMatrix(true,false);
                gripTransform.copy(bone.matrixWorld).multiply(shell.skeleton.boneInverses[gripBone]).multiply(shell.bindMatrix);
                fireworks.held(heldItem,gripTransform,'local');
            }
            remotePlayers.update(player.visible && !sceneUIHidden ? player.position : null,
                sceneUIHidden ? null : nameplate.object, fireworks.held);
            fireworks.finish();
            // Snow uses the remaining point budget; the established firework
            // detail and the player's drawing resolution remain independent.
            seasons.setParticleBudget(Math.max(0, Math.min(600, 3200 - fireworks.stats().particles)));
            seasons.update(Date.now());
            fireworkAudio.update(camera.position);
            renderer.render(scene, camera);
        },
    };
}
