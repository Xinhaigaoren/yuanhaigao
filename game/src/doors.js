import * as THREE from 'three';

const OPEN_ANGLE = Math.PI / 2;
const SWEEP_STEP = .055;
const HINGE_CLEARANCE = .013;
const FOOT_CLEARANCE = .018;
const HEAD_CLEARANCE = .021;
const LATCH_CLEARANCE = .021;
const END_EPSILON = 1e-4;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const smooth = value => value * value * (3 - 2 * value);

function unit(vector, label) {
    if (!Array.isArray(vector) || vector.length !== 2 || !vector.every(Number.isFinite)) {
        throw new Error(`门扇缺少有效方向：${label}`);
    }
    const length = Math.hypot(...vector);
    if (length < END_EPSILON) throw new Error(`门扇方向长度为零：${label}`);
    return vector.map(value => value / length);
}

function materialPalette() {
    const standard = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({color, roughness, metalness});
    const linear = (r, g, b) => new THREE.Color().setRGB(r, g, b);
    return {
        entranceFrame: standard('#655449', .43, .36),
        entranceGlass: new THREE.MeshStandardMaterial({
            color: '#7d9991', roughness: .25, metalness: .10, transparent: true,
            opacity: .58, depthWrite: false,
        }),
        sideEntranceFrame: standard(linear(.157, .146, .114), .56, .36),
        sideEntranceGlass: new THREE.MeshStandardMaterial({
            color: linear(.30, .43, .389), roughness: .27, metalness: .09,
            transparent: true, opacity: .58, depthWrite: false,
        }),
        sideEntranceHardware: standard(linear(.309, .33, .318), .32, .48),
        roomPanel: standard('#a39a84', .79),
        roomTrim: standard('#8a816e', .69),
        darkWoodPanel: standard('#653629', .78),
        darkWoodTrim: standard('#573027', .73),
        hardware: standard('#696e68', .42, .44),
    };
}

function leafParts(leaf, entrance, finish, sideEntrance) {
    const {length: w, height: h, thickness: d} = leaf;
    const box = (material, x, y, z, width, height, depth) => ({material, x, y, z, width, height, depth});
    const grip = entrance ? .052 : .04;
    const handle = entrance ? .26 : .105;
    const handleY = sideEntrance ? .98 : Math.min(1.00, h * .49);
    const handleX = w - (entrance ? .08 : .10);
    const hardware = sideEntrance ? 'sideEntranceHardware' : 'hardware';
    const parts = [-1, 1].map(side => box(hardware, handleX, handleY, side * (sideEntrance ? .047 : grip),
        entrance ? .027 : .096, entrance ? handle : .024, sideEntrance ? .024 : .021));
    if (entrance) {
        const stile = sideEntrance ? .058 : .060;
        const base = sideEntrance ? .133 : .132;
        const head = sideEntrance ? .067 : .070;
        const crossbar = sideEntrance ? .048 : .049;
        const frame = sideEntrance ? 'sideEntranceFrame' : 'entranceFrame';
        const glass = sideEntrance ? 'sideEntranceGlass' : 'entranceGlass';
        parts.push(
            box(frame, stile * .5, h * .5, 0, stile, h, d),
            box(frame, w - stile * .5, h * .5, 0, stile, h, d),
            box(frame, w * .5, base * .5, 0, w - 2*stile, base, d),
            box(frame, w * .5, h - head * .5, 0, w - 2*stile, head, d),
            box(frame, w * .5, h * .48, 0, w - 2*stile, crossbar, d),
            box(glass, w * .5, (h + base - head) * .5, 0,
                w - 2*stile, h - base - head, .013),
        );
    } else {
        const darkWood = finish === 'darkWood';
        const panel = darkWood ? 'darkWoodPanel' : 'roomPanel';
        const trim = darkWood ? 'darkWoodTrim' : 'roomTrim';
        parts.push(
            box(panel, w * .5, h * .5, 0, w, h, d),
            box(trim, w * .5, .069, 0, w, .075, d + .003),
            box(trim, w - .015, h * .5 + .028, 0, .030, h - .059, d + .003),
        );
    }
    return parts;
}

function prepareDoor(config, seen) {
    const {id, name, center, width, height, leaves = 1, style} = config;
    if (!id || seen.has(id) || !Array.isArray(center) || center.length !== 3 || !center.every(Number.isFinite)
        || !Number.isFinite(width) || width < .38 || !Number.isFinite(height) || height < 1.5
        || ![1, 2].includes(leaves)) {
        throw new Error(`门洞几何数据无效：${id ?? name ?? '未知门洞'}`);
    }
    seen.add(id);
    const tangent = unit(config.tangent, id);
    const rawNormal = unit(config.normal, id);
    const perpendicular = [-tangent[1], tangent[0]];
    const sign = rawNormal[0]*perpendicular[0] + rawNormal[1]*perpendicular[1] >= 0 ? 1 : -1;
    const swing = config.swing === -1 ? -sign : sign;
    const normal = perpendicular.map(value => value * swing);
    const entrance = style === 'entrance';
    const wing = width / leaves;
    const sides = leaves === 2 ? [1, -1] : [config.hinge === 'positive' ? -1 : 1];
    const objects = sides.map((side, index) => {
        const offset = side * (-width * .5 + HINGE_CLEARANCE);
        const leaf = {
            id: `door-leaf:${id}:${index + 1}`,
            x: center[0] + tangent[0] * offset,
            z: center[2] + tangent[1] * offset,
            y: center[1] + FOOT_CLEARANCE,
            tangent: tangent.map(value => value * side),
            length: wing - HINGE_CLEARANCE - LATCH_CLEARANCE,
            height: height - FOOT_CLEARANCE - HEAD_CLEARANCE,
            thickness: entrance ? .060 : .052,
        };
        leaf.parts = leafParts(leaf, entrance, config.finish, entrance && config.sideDoor === true);
        return leaf;
    });
    const reach = entrance ? 2.25 : 1.85;
    return {
        id, name: name ?? id, center, tangent, normal, width, height, entrance,
        leaves: objects, leafIds: objects.map(leaf => leaf.id), reach, radius: width * .5 + reach + .10,
        duration: entrance ? .72 : .54,
        openness: 0, targetOpen: false, blocked: false, waitToClose: false,
    };
}

function direction(door, leaf, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = leaf.tangent[0]*c + door.normal[0]*s;
    const z = leaf.tangent[1]*c + door.normal[1]*s;
    return {x, z, nx: -z, nz: x};
}

function collider(leaf, axis, padding = 0) {
    const t = leaf.thickness * .5 + padding;
    const at = (u, v) => [leaf.x + u*axis.x + v*axis.nx, leaf.z + u*axis.z + v*axis.nz];
    return {
        id: leaf.id, minY: leaf.y, maxY: leaf.y + leaf.height,
        polygon: [at(0,-t), at(leaf.length,-t), at(leaf.length,t), at(0,t)],
        player: true, camera: true,
    };
}

function buildInstances(scene, doors) {
    const holder = new THREE.Group();
    holder.name = '金曦楼 · 可开合门扇';
    scene.add(holder);
    const palette = materialPalette();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const batches = {};
    const groups = new Map();
    const corner = new THREE.Vector3();
    for (const leaf of doors.flatMap(door => door.leaves)) {
        for (const part of leaf.parts) {
            if (!groups.has(part.material)) groups.set(part.material, {count: 0, bounds: new THREE.Box3()});
            const group = groups.get(part.material);
            part.index = group.count++;
            // A swinging box stays within this vertical cylinder about its hinge at every angle.
            const radius = Math.hypot(Math.abs(part.x) + part.width * .5, Math.abs(part.z) + part.depth * .5);
            const y = leaf.y + part.y;
            group.bounds.expandByPoint(corner.set(leaf.x - radius, y - part.height * .5, leaf.z - radius));
            group.bounds.expandByPoint(corner.set(leaf.x + radius, y + part.height * .5, leaf.z + radius));
        }
    }
    for (const [key, material] of Object.entries(palette)) {
        const group = groups.get(key);
        if (!group) {
            material.dispose();
            continue;
        }
        const mesh = new THREE.InstancedMesh(geometry, material, group.count);
        mesh.name = `门扇实例 · ${key}`;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceMatrix.onUpload(function () { this.clearUpdateRanges(); });
        // Transparent glass retains the original bounding centre used for alpha sorting.
        mesh.frustumCulled = !material.transparent;
        if (mesh.frustumCulled) mesh.boundingSphere = group.bounds.expandByScalar(.001).getBoundingSphere(new THREE.Sphere());
        holder.add(mesh);
        batches[key] = mesh;
    }
    return batches;
}

function positionParts(batches, scratch, leaf, axis) {
    for (const part of leaf.parts) {
        const x = leaf.x + axis.x*part.x + axis.nx*part.z;
        const z = leaf.z + axis.z*part.x + axis.nz*part.z;
        scratch.set(
            axis.x*part.width, 0, axis.nx*part.depth, x,
            0, part.height, 0, leaf.y + part.y,
            axis.z*part.width, 0, axis.nz*part.depth, z,
            0, 0, 0, 1,
        );
        const batch = batches[part.material];
        batch.setMatrixAt(part.index, scratch);
        const matrices = batch.instanceMatrix;
        const start = part.index * matrices.itemSize;
        // Keep one dirty interval even if a batch is offscreen through several updates.
        const pending = matrices.updateRanges[0];
        if (pending) {
            const end = Math.max(pending.start + pending.count, start + matrices.itemSize);
            pending.start = Math.min(pending.start, start);
            pending.count = end - pending.start;
        } else {
            matrices.addUpdateRange(start, matrices.itemSize);
        }
        matrices.needsUpdate = true;
    }
}

/** Render and simulate doors from the final GLB doorway geometry in world metres. */
export function createDoorSystem({scene, controller, doors = []}) {
    const seen = new Set();
    const records = doors.map(config => prepareDoor(config, seen));
    // Doorway centres and interaction ranges stay fixed as their leaves swing.
    const interactionBounds = new THREE.Box3();
    const corner = new THREE.Vector3();
    for (const door of records) {
        const [x, y, z] = door.center;
        interactionBounds.expandByPoint(corner.set(x - door.radius, y - .80, z - door.radius));
        interactionBounds.expandByPoint(corner.set(x + door.radius, y + .80, z + door.radius));
    }
    interactionBounds.expandByScalar(.01);
    const batches = buildInstances(scene, records);
    const scratch = new THREE.Matrix4();
    const colliders = new Map();
    const envelopes = new Map();
    for (const door of records) {
        for (const leaf of door.leaves) {
            const radius = Math.hypot(leaf.length, leaf.thickness * .5) + .001;
            envelopes.set(leaf.id, {
                minX: leaf.x - radius, maxX: leaf.x + radius,
                minZ: leaf.z - radius, maxZ: leaf.z + radius,
            });
        }
    }
    const moved = [];
    let updatePolygon;
    const active = new Set();
    const occupied = new Set();
    let soloTargets = null;

    function publish() {
        if (typeof updatePolygon !== 'function' || !moved.every(shape => updatePolygon(shape.id, shape.polygon))) {
            updatePolygon = controller.setDynamicObstacles([...colliders.values()], envelopes);
        }
        moved.length = 0;
    }

    function render(door) {
        const angle = OPEN_ANGLE * smooth(door.openness);
        for (const leaf of door.leaves) {
            const axis = direction(door, leaf, angle);
            positionParts(batches, scratch, leaf, axis);
            const shape = collider(leaf, axis);
            colliders.set(leaf.id, shape);
            moved.push(shape);
        }
    }

    function clearSweep(door, from, target) {
        const {x, y, z} = controller.position;
        const [cx, cy, cz] = door.center;
        if (Math.abs(y-cy) > door.height + .10 || Math.hypot(x-cx, z-cz) > door.width + .85) return true;
        const first = smooth(from) * OPEN_ANGLE;
        const last = smooth(target) * OPEN_ANGLE;
        const reach = door.leaves[0].length;
        const count = Math.max(1, Math.ceil(Math.abs(last-first)*reach / SWEEP_STEP));
        for (let i = 1; i <= count; i++) {
            const angle = first + (last - first)*i/count;
            for (const leaf of door.leaves) {
                const shape = collider(leaf, direction(door, leaf, angle), .014);
                if (controller.overlapsPlayer(shape)) return false;
            }
        }
        return true;
    }

    // Keep the original order for equally close doors. A swing changes the leaf
    // polygons, while the doorway's centre and interaction radius stay fixed.
    let lastCellX, lastCellY, lastCellZ, nearby = [];
    function nearbyDoors(position) {
        const x = Math.floor(position.x / 6), y = Math.floor(position.y / 3), z = Math.floor(position.z / 6);
        if (x !== lastCellX || y !== lastCellY || z !== lastCellZ) {
            lastCellX = x; lastCellY = y; lastCellZ = z;
            nearby = records.filter(door => {
                const [cx, cy, cz] = door.center;
                const radius = door.radius + .01;
                return cx + radius >= x * 6 && cx - radius <= (x + 1) * 6 &&
                    cz + radius >= z * 6 && cz - radius <= (z + 1) * 6 &&
                    cy + .81 >= y * 3 && cy - .81 <= (y + 1) * 3;
            });
        }
        return nearby;
    }
    function select(id) {
        const p = controller.position;
        if (!interactionBounds.containsPoint(p)) return null;
        const forwardX = Math.sin(controller.yaw || 0);
        const forwardZ = -Math.cos(controller.yaw || 0);
        const eye = {x: p.x, y: p.y + .64, z: p.z};
        let nearest = null;
        let best = Infinity;
        for (const door of nearbyDoors(p)) {
            if (id !== undefined && id !== door.id) continue;
            const [x,y,z] = door.center;
            const feet = p.y - y;
            if (Math.abs(feet) > (door.entrance ? .80 : .53)) continue;
            const dx = x - p.x;
            const dz = z - p.z;
            if (Math.abs(dx) > door.radius || Math.abs(dz) > door.radius) continue;
            const along = dx*door.tangent[0] + dz*door.tangent[1];
            const across = dx*door.normal[0] + dz*door.normal[1];
            const half = door.width * .5;
            if (Math.abs(along) > half + (door.entrance ? .86 : .60)) continue;
            const walk = Math.hypot(Math.max(0, Math.abs(along)-half*.74), across);
            if (walk > door.reach) continue;
            const distance = Math.hypot(dx,dz);
            const aim = distance > .08 ? (dx*forwardX + dz*forwardZ) / distance : 0;
            const score = walk + .19*Math.abs(along) + .35*Math.abs(feet) - .14*aim;
            if (score >= best) continue;
            const offset = -clamp(along, -half*.59, half*.59);
            const target = {x: x+door.tangent[0]*offset, y: y+Math.min(1.25,door.height*.64),
                z: z+door.tangent[1]*offset};
            if (controller.hasLineOfSight && !controller.hasLineOfSight(eye, target, door.leafIds)) {
                continue;
            }
            nearest = door;
            best = score;
        }
        return nearest;
    }

    function status(door) {
        const busy = active.has(door);
        const state = {
            id: door.id, name: door.name, openness: door.openness,
            targetOpen: door.targetOpen, open: door.openness >= 1 - END_EPSILON, busy,
            blocked: door.blocked,
        };
        state.action = door.blocked ? '先让开门口' : door.targetOpen ? '关门' : '开门';
        return state;
    }

    for (const door of records) render(door);
    publish();
    return {
        isAnimating: () => active.size > 0,
        candidate() {
            const door = select();
            return door ? status(door) : null;
        },
        interact(id, requestChange) {
            const door = select(id);
            if (!door) return false;
            const opening = !door.targetOpen;
            if (!opening && !clearSweep(door, door.openness, 0)) {
                door.blocked = true;
                door.waitToClose = true;
                occupied.add(door);
                return false;
            }
            if (requestChange) {
                requestChange({kind:'door', id:door.id, open:opening});
                return true;
            }
            door.targetOpen = opening;
            door.blocked = false;
            door.waitToClose = false;
            occupied.delete(door);
            active.add(door);
            return true;
        },
        setRoomDoors(openDoors) {
            if (!openDoors && !soloTargets) return false;
            if (!soloTargets) soloTargets = new Set(records.filter(door => door.targetOpen).map(door => door.id));
            let changed = false;
            for (const door of records) {
                const open = openDoors ? Object.hasOwn(openDoors, door.id) && openDoors[door.id] === true : soloTargets.has(door.id);
                if (door.targetOpen === open) continue;
                changed = true;
                occupied.delete(door);
                door.targetOpen = open;
                door.blocked = door.waitToClose = false;
                active.add(door);
            }
            if (!openDoors) soloTargets = null;
            return changed;
        },
        update(dt) {
            if (dt <= 0) return;
            for (const door of occupied) {
                if (clearSweep(door, door.openness, 0)) {
                    door.waitToClose = false;
                    door.blocked = false;
                    occupied.delete(door);
                }
            }
            let changed = false;
            for (const door of active) {
                const target = Number(door.targetOpen);
                if (door.openness === target) {
                    active.delete(door);
                    continue;
                }
                const offset = Math.sign(target-door.openness) * Math.min(dt,.075) / door.duration;
                const next = clamp(door.openness+offset, 0, 1);
                if (!clearSweep(door, door.openness, next)) {
                    door.blocked = true;
                    if (!door.targetOpen && !soloTargets) {
                        door.targetOpen = true;
                        door.waitToClose = false;
                    }
                    continue;
                }
                if (!door.waitToClose) door.blocked = false;
                door.openness = Math.abs(target-next) < END_EPSILON ? target : next;
                render(door);
                changed = true;
                if (door.openness === target) active.delete(door);
            }
            if (changed) publish();
        },
        reset() {
            active.clear();
            occupied.clear();
            for (const door of records) {
                const clear = clearSweep(door, 0, 0);
                door.targetOpen = !clear;
                door.openness = Number(!clear);
                door.blocked = false;
                door.waitToClose = false;
                render(door);
            }
            publish();
        },
        states() {
            return records.map(status);
        },
    };
}
