import * as THREE from 'three';

export const snowballCapacity = 50;
export const snowballMinRadius = .18;
export const snowballMaxRadius = .85;
const gatherPerMetre = .004, moveInterval = 160, heartbeatInterval = 800;
const playerRadius = .40, contactGap = .08, surfaceTolerance = .055;

export function grownSnowballRadius(radius, distance) {
    if (!Number.isFinite(radius) || !Number.isFinite(distance)) return snowballMinRadius;
    return Math.min(snowballMaxRadius, Math.cbrt(Math.max(snowballMinRadius ** 3, radius ** 3) + Math.max(0, distance) * gatherPerMetre));
}

function contains(polygon, x, z) {
    let result = false, [ax, az] = polygon[polygon.length - 1];
    for (const [bx, bz] of polygon) {
        if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) result = !result;
        ax = bx; az = bz;
    }
    return result;
}

function edgeDistanceSq(polygon, x, z) {
    let closest = Infinity, [ax, az] = polygon[polygon.length - 1];
    for (const [bx, bz] of polygon) {
        const dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz;
        const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length)) : 0;
        closest = Math.min(closest, (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2);
        ax = bx; az = bz;
    }
    return closest;
}

function bounds(polygon) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of polygon) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    return {minX, maxX, minZ, maxZ};
}

function circleHits(obstacle, x, y, z, radius) {
    if (!obstacle?.polygon || obstacle.enabled === false || (obstacle.maxY ?? 10) <= y + .025 || (obstacle.minY ?? 0) >= y + radius * 2) return false;
    const b = obstacle.bounds;
    if (b && (x < b.minX - radius || x > b.maxX + radius || z < b.minZ - radius || z > b.maxZ + radius)) return false;
    return contains(obstacle.polygon, x, z) || edgeDistanceSq(obstacle.polygon, x, z) < radius * radius;
}

// The real snow-ground query rejects covered, indoor and elevated surfaces. This
// extra circle/sweep layer keeps a growing ball away from fences and tier edges.
export function createSnowballPlacement({world, controller, getSnowGround, getBalls = () => []}) {
    const grid = new Map(), broad = [], cellSize = 9;
    const statics = (world.obstacles ?? []).filter(o => o.player !== false && !o.cameraOnly && o.polygon?.length >= 3)
        .map(o => ({...o, bounds:bounds(o.polygon)}));
    for (const o of statics) {
        const x0 = Math.floor(o.bounds.minX / cellSize), x1 = Math.floor(o.bounds.maxX / cellSize);
        const z0 = Math.floor(o.bounds.minZ / cellSize), z1 = Math.floor(o.bounds.maxZ / cellSize);
        if ((x1 - x0 + 1) * (z1 - z0 + 1) > 384) { broad.push(o); continue; }
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
            const key = x + ':' + z;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(o);
        }
    }
    const limits = Array.isArray(world.bounds) ? bounds(world.bounds) : world.bounds;
    let cacheKey = '', nearby = [];
    const samples = Array.from({length:8}, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
    const groundTarget = {};
    function at(x, z, y, radius = snowballMinRadius, ignoredId = '') {
        if (![x, z, y, radius].every(Number.isFinite) || radius < snowballMinRadius || radius > snowballMaxRadius + .00001) return null;
        const clearance = Math.max(.28, radius + .025);
        if (limits && (x < limits.minX + clearance || x > limits.maxX - clearance || z < limits.minZ + clearance || z > limits.maxZ - clearance)) return null;
        if (Array.isArray(world.bounds) && (!contains(world.bounds, x, z) || edgeDistanceSq(world.bounds, x, z) < clearance * clearance)) return null;
        const middle = getSnowGround(x, z, y, groundTarget);
        if (!middle?.snowy || Math.abs(middle.y - y) > .20) return null;
        const groundY = middle.y;
        for (const [dx, dz] of samples) {
            const ground = getSnowGround(x + dx * clearance, z + dz * clearance, groundY, groundTarget);
            if (!ground?.snowy || Math.abs(ground.y - groundY) > surfaceTolerance) return null;
        }
        return clear(x, groundY, z, radius, ignoredId) ? {x, y:groundY, z} : null;
    }
    function clear(x, groundY, z, radius, ignoredId = '') {
        const clearance = Math.max(.28, radius + .025);
        const x0 = Math.floor((x - clearance) / cellSize), x1 = Math.floor((x + clearance) / cellSize);
        const z0 = Math.floor((z - clearance) / cellSize), z1 = Math.floor((z + clearance) / cellSize);
        const key = x0 + ':' + x1 + ':' + z0 + ':' + z1;
        if (key !== cacheKey) {
            const entries = new Set(broad);
            for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) for (const o of grid.get(cx + ':' + cz) ?? []) entries.add(o);
            nearby = [...entries]; cacheKey = key;
        }
        for (const o of nearby) {
            if (controller.disabledObstacles?.has(o.id) || controller.dynamicIds?.has(o.id)) continue;
            if (circleHits(o, x, groundY, z, clearance)) return false;
        }
        for (const o of controller.dynamicPlayerObstacles ?? []) if (circleHits(o, x, groundY, z, clearance)) return false;
        for (const o of controller.fireworkObstacles?.values?.() ?? []) if (circleHits(o, x, groundY, z, clearance)) return false;
        for (const other of getBalls()) if (other.id !== ignoredId && Math.abs(other.y - groundY) < radius * 2 + other.radius * 2 &&
            Math.hypot(other.x - x, other.z - z) < radius + other.radius + .035) return false;
        return true;
    }
    function sweep(from, to, radius, ignoredId = '') {
        const distance = Math.hypot(to.x - from.x, to.z - from.z);
        if (!Number.isFinite(distance) || distance > 1.8 || Math.abs(to.y - from.y) > surfaceTolerance) return null;
        const steps = Math.max(1, Math.ceil(distance / .10));
        let point = null;
        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            point = at(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, from.y, radius, ignoredId);
            if (!point || Math.abs(point.y - from.y) > surfaceTolerance) return null;
        }
        return point;
    }
    return {at, sweep, clear};
}

function makeGeometry() {
    const geometry = new THREE.IcosahedronGeometry(1, 2), p = geometry.attributes.position;
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const grain = .985 + .012 * Math.sin(x * 29 + y * 17) * Math.cos(z * 31 - x * 7);
        p.setXYZ(i, x * grain, y * grain, z * grain);
        const shade = .94 + .035 * Math.sin(x * 43 + y * 37 + z * 23);
        colors[i * 3] = shade * .96; colors[i * 3 + 1] = shade * .985; colors[i * 3 + 2] = shade;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals(); return geometry;
}

function cleanBall(ball) {
    if (!ball || typeof ball.id !== 'string' || !ball.id || ball.id.length > 96 ||
        ![ball.x, ball.y, ball.z, ball.radius].every(Number.isFinite) || ball.radius < snowballMinRadius - .00001 || ball.radius > snowballMaxRadius + .00001) return null;
    return {id:ball.id, owner:String(ball.owner ?? ''), holder:String(ball.holder ?? ''), x:ball.x, y:ball.y, z:ball.z, radius:Math.max(snowballMinRadius, Math.min(snowballMaxRadius, ball.radius))};
}

export function createSnowballs({scene, controller, world, getClimate, getSnowGround, getHeldItem = () => 'none',
    getSession = () => ({connected:false}), sendAction = async () => false, onChange = () => {}, wake = () => {}, now = Date.now}) {
    const geometry = makeGeometry(), material = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.98, metalness:0});
    const mesh = new THREE.InstancedMesh(geometry, material, snowballCapacity);
    mesh.name = 'CampusSnowballs'; mesh.count = 0; mesh.frustumCulled = false; mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(mesh);
    const solo = new Map(), shared = new Map(), visuals = new Map();
    let online = false, self = 'solo', supported = true, active = false, disposed = false, wanted = false;
    let activeId = '', prediction = null, revision = -1, generation = 0, actionBusy = false, moveBusy = false, drawDirty = true;
    let lastSend = -Infinity, lastRelease = -Infinity, moveDirty = false, animating = false, releaseEndpoint = null;
    const lastPlayer = {x:controller.position.x, y:controller.position.y, z:controller.position.z};
    const records = () => online ? shared : solo;
    const placement = createSnowballPlacement({world, controller, getSnowGround, getBalls:() => records().values()});
    const transform = new THREE.Object3D(), axis = new THREE.Vector3(), rotation = new THREE.Quaternion();
    const winter = () => getClimate()?.resolvedSeason === 'winter';
    function copyPlayer() { const p = controller.position; lastPlayer.x = p.x; lastPlayer.y = p.y; lastPlayer.z = p.z; }
    function notify() { drawDirty = true; wake(); onChange(); }
    function session() {
        const value = getSession() || {}, nextOnline = value.connected === true;
        const nextSelf = nextOnline ? String(value.id ?? '') : 'solo';
        if (nextOnline !== online || nextSelf !== self) {
            generation++; online = nextOnline; self = nextSelf; activeId = ''; prediction = null; wanted = false;
            actionBusy = moveBusy = false; revision = -1; releaseEndpoint = null; shared.clear(); visuals.clear(); copyPlayer(); drawDirty = true;
        }
        supported = !online || value.supported === true;
        return value;
    }
    function eligible() {
        return active && controller.enabled !== false && controller.grounded === true && !controller.indoor &&
            !controller.running && controller.state !== 'air' && getHeldItem() === 'none' && supported && winter();
    }
    function ownHeld() { for (const b of shared.values()) if (b.holder === self) return b; return null; }
    function releaseOrphan() {
        if (!online || wanted || actionBusy || moveBusy || now() - lastRelease < 600) return;
        const orphan = ownHeld();
        if (!orphan) return;
        lastRelease = now(); actionBusy = true; const at = generation;
        const endpoint = releaseEndpoint?.id === orphan.id ? releaseEndpoint : {};
        releaseEndpoint = null;
        Promise.resolve(sendAction({kind:'release', ...endpoint, id:orphan.id})).catch(() => false).finally(() => {
            if (generation === at) { actionBusy = false; notify(); }
        });
    }
    function stop(send = true) {
        const was = activeId || wanted;
        if (send && online && prediction) releaseEndpoint = {id:prediction.id, x:prediction.x, y:prediction.y, z:prediction.z, radius:prediction.radius};
        if (!online && activeId && solo.has(activeId)) solo.get(activeId).holder = '';
        activeId = ''; prediction = null; wanted = false; copyPlayer();
        if (send) releaseOrphan();
        if (was) notify();
    }
    function startBall(ball) {
        activeId = ball.id; prediction = {...ball}; wanted = true; moveDirty = false; copyPlayer(); lastSend = now(); notify();
    }
    function request(change) {
        if (actionBusy) return false;
        actionBusy = true; const at = generation;
        Promise.resolve(sendAction(change)).then(ok => {
            if (at !== generation) return;
            if (!ok) stop(false);
        }).catch(() => { if (at === generation) stop(false); }).finally(() => {
            if (at !== generation) return;
            actionBusy = false; releaseOrphan(); notify();
        });
        notify(); return true;
    }
    function nearBall() {
        const p = controller.position;
        let best = null, distance = Infinity;
        for (const b of records().values()) {
            if (b.holder && b.holder !== self || Math.abs(b.y - p.y) > .18) continue;
            const d = Math.hypot(b.x - p.x, b.z - p.z);
            if (d > 1.4 + b.radius || d >= distance) continue;
            if (!controller.hasLineOfSight?.({x:p.x, y:p.y + .55, z:p.z}, {x:b.x, y:b.y + b.radius, z:b.z})) continue;
            if (!placement.at(b.x, b.z, b.y, b.radius, b.id)) continue;
            distance = d; best = b;
        }
        return best;
    }
    function spawnPoint() {
        const p = controller.position, distance = playerRadius + snowballMinRadius + contactGap + .04;
        const x = p.x + Math.sin(controller.yaw || 0) * distance, z = p.z - Math.cos(controller.yaw || 0) * distance;
        const old = [...records().values()].find(b => b.owner === self);
        if (old?.holder && old.holder !== self) return null;
        const point = placement.at(x, z, p.y, snowballMinRadius, old?.id);
        if (!point || !controller.hasLineOfSight?.({x:p.x, y:p.y + .55, z:p.z}, {x, y:point.y + .20, z})) return null;
        return point;
    }
    function candidate() {
        if (disposed) return null;
        session();
        if (activeId) return {id:activeId, kind:'snowball-release', action:'放下雪球', name:'直径 ' + (prediction.radius * 2).toFixed(1) + ' 米'};
        if (!eligible() || actionBusy) return null;
        const nearby = nearBall();
        if (nearby) return {id:nearby.id, kind:'snowball', action:'继续滚雪球', name:'直径 ' + (nearby.radius * 2).toFixed(1) + ' 米'};
        return spawnPoint() ? {id:'snowball-create', kind:'snowball', action:'滚个雪球', name:'积雪地面'} : null;
    }
    function interact(id) {
        const target = candidate();
        if (!target || target.id !== id) return false;
        if (target.kind === 'snowball-release') { stop(); return true; }
        if (id !== 'snowball-create') {
            const b = records().get(id); if (!b) return false;
            wanted = true;
            if (online) return request({kind:'claim', id});
            b.holder = self; startBall(b); return true;
        }
        const point = spawnPoint(); if (!point) return false;
        wanted = true;
        if (online) return request({kind:'create', ...point});
        solo.clear();
        const b = {id:'solo-snowball', owner:self, holder:self, ...point, radius:snowballMinRadius};
        solo.set(b.id, b); startBall(b); return true;
    }
    function sendMove() {
        if (!online || !activeId || moveBusy || actionBusy) return;
        const elapsed = now() - lastSend;
        if (elapsed < (moveDirty ? moveInterval : heartbeatInterval)) return;
        const b = prediction, change = {kind:'move', id:b.id, x:b.x, y:b.y, z:b.z, radius:b.radius};
        moveBusy = true; moveDirty = false; lastSend = now(); const at = generation;
        Promise.resolve(sendAction(change)).then(ok => { if (at === generation && !ok) stop(); })
            .catch(() => { if (at === generation) stop(); }).finally(() => {
                if (at === generation) { moveBusy = false; releaseOrphan(); }
            });
    }
    function rollback() {
        controller.position.x = lastPlayer.x; controller.position.y = lastPlayer.y; controller.position.z = lastPlayer.z;
        controller.vx = controller.vz = 0; controller.speed = 0; controller.state = 'idle';
        controller._updateCamera?.(0, true);
    }
    function roll() {
        if (!activeId) return;
        if (!eligible()) { stop(); return; }
        const p = controller.position, playerMove = Math.hypot(p.x - lastPlayer.x, p.z - lastPlayer.z);
        if (playerMove > .9 || Math.abs(p.y - lastPlayer.y) > .14) { stop(); return; }
        const b = prediction, dx = b.x - p.x, dz = b.z - p.z, distance = Math.hypot(dx, dz);
        if (distance > playerRadius + b.radius + 1.05 || distance < .03) { stop(); return; }
        const push = playerRadius + b.radius + contactGap - distance;
        if (playerMove > .0001 && push > .0001) {
            const x = b.x + dx / distance * push, z = b.z + dz / distance * push;
            const radius = grownSnowballRadius(b.radius, push);
            const safe = placement.sweep(b, {x, y:b.y, z}, radius, b.id);
            if (!safe) rollback();
            else {
                b.x = safe.x; b.y = safe.y; b.z = safe.z; b.radius = radius;
                if (!online) Object.assign(solo.get(b.id), b);
                moveDirty = true; drawDirty = true;
            }
        }
        copyPlayer(); sendMove();
    }
    function draw(dt) {
        const showing = supported && winter();
        mesh.visible = showing; animating = false;
        if (!showing) return;
        let count = 0, dirty = drawDirty;
        const smoothing = 1 - Math.exp(-Math.max(0, Math.min(.075, dt)) * 18);
        for (const source of records().values()) {
            if (count >= snowballCapacity) break;
            const b = source.id === activeId && prediction ? prediction : source;
            let v = visuals.get(b.id);
            if (!v) { v = {x:b.x, y:b.y, z:b.z, radius:b.radius, q:new THREE.Quaternion()}; visuals.set(b.id, v); dirty = true; }
            const oldX = v.x, oldZ = v.z;
            if (source.id === activeId || Math.hypot(v.x - b.x, v.z - b.z) > 2 || Math.abs(v.y - b.y) > .2) {
                v.x = b.x; v.y = b.y; v.z = b.z; v.radius = b.radius;
            } else {
                const dx = b.x - v.x, dz = b.z - v.z;
                if (Math.abs(dx) + Math.abs(dz) + Math.abs(b.radius - v.radius) > .002) {
                    if (v.targetX !== b.x || v.targetY !== b.y || v.targetZ !== b.z || v.targetRadius !== b.radius) {
                        // Validate a new authoritative segment once. All of its
                        // interpolation points share this static snow/roof path.
                        v.pathSafe = Boolean(placement.sweep(v, b, Math.max(v.radius, b.radius), b.id));
                        v.targetX = b.x; v.targetY = b.y; v.targetZ = b.z; v.targetRadius = b.radius;
                    }
                    const x = v.x + dx * smoothing, z = v.z + dz * smoothing;
                    if (v.pathSafe && placement.clear(x, v.y, z, Math.max(v.radius, b.radius), b.id)) {
                        v.x = x; v.z = z; v.y += (b.y - v.y) * smoothing; v.radius += (b.radius - v.radius) * smoothing;
                        animating = true;
                    } else if (placement.clear(b.x, b.y, b.z, b.radius, b.id)) {
                        // A corner-cutting chord snaps to the safe authoritative
                        // endpoint instead of visibly crossing a fence or wall.
                        v.x = b.x; v.y = b.y; v.z = b.z; v.radius = b.radius;
                    }
                } else { v.x = b.x; v.y = b.y; v.z = b.z; v.radius = b.radius; }
            }
            const dx = v.x - oldX, dz = v.z - oldZ, travel = Math.hypot(dx, dz);
            if (travel > .00001) { axis.set(dz / travel, 0, -dx / travel); rotation.setFromAxisAngle(axis, travel / v.radius); v.q.premultiply(rotation); }
            if (travel > .00001 || source.id === activeId || animating) dirty = true;
            transform.position.set(v.x, v.y + v.radius + .018, v.z); transform.quaternion.copy(v.q); transform.scale.setScalar(v.radius); transform.updateMatrix();
            mesh.setMatrixAt(count++, transform.matrix);
        }
        if (mesh.count !== count) dirty = true;
        mesh.count = count;
        if (dirty) mesh.instanceMatrix.needsUpdate = true;
        drawDirty = false;
    }
    function setRoomState(state) {
        if (disposed) return;
        session();
        if (!state) {
            generation++; actionBusy = moveBusy = false; shared.clear(); revision = -1; stop(false);
            visuals.clear(); drawDirty = true; notify(); return;
        }
        if (!online || !Number.isSafeInteger(state.revision) || state.revision < revision || !Array.isArray(state.balls)) return;
        revision = state.revision;
        const next = new Map();
        for (const item of state.balls.slice(0, snowballCapacity)) { const ball = cleanBall(item); if (ball) next.set(ball.id, ball); }
        shared.clear(); for (const [id, ball] of next) shared.set(id, ball);
        for (const id of visuals.keys()) if (!shared.has(id)) visuals.delete(id);
        const held = ownHeld();
        if (wanted && held && active && eligible()) {
            if (activeId !== held.id) startBall(held);
            else if (Math.hypot(prediction.x - held.x, prediction.z - held.z) > 1.2 || Math.abs(prediction.radius - held.radius) > .15) startBall(held);
        } else if (activeId && (!held || held.id !== activeId)) stop(false);
        releaseOrphan(); notify();
    }
    return {
        candidate, interact, setRoomState,
        update(dt = 0) { if (disposed) return; session(); if (!winter()) stop(); roll(); releaseOrphan(); draw(dt); },
        setActive(value) { active = Boolean(value); if (!active) stop(); },
        reset() { stop(); visuals.clear(); drawDirty = true; },
        isAnimating:() => animating || Boolean(activeId && controller.speed > .05),
        refreshMs:() => activeId ? 400 : 0,
        states:() => [...records().values()].map(b => b.id === activeId && prediction ? {...prediction} : {...b}),
        status:() => ({online, supported, count:records().size, rolling:Boolean(activeId), pending:actionBusy,
            active:prediction ? {...prediction} : null, capacity:snowballCapacity, maxRadius:snowballMaxRadius}),
        dispose() { if (disposed) return; stop(); disposed = true; generation++; scene.remove(mesh); geometry.dispose(); material.dispose(); solo.clear(); shared.clear(); visuals.clear(); },
    };
}
