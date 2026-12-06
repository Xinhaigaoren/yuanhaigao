import * as THREE from 'three';
import {createNameplate} from './profile.js';
import {createUniform} from './uniform.js';

const capacity = 50;
const labelDistance = 24;
const labelLimit = 14;

// The egg GLB weights every shell vertex to the Shell joint. Its authored skin
// transform is therefore also the exact rigid transform of the complete mesh.
// Sample it once so a crowd can use the original clips in three instanced draws.
function sampleShellClips(shell, clips) {
    const root = shell.skeleton.bones[0].clone(true);
    const jointIndex = shell.skeleton.bones.findIndex(bone => bone.name === 'Shell');
    const joint = root.getObjectByName('Shell');
    const mixer = new THREE.AnimationMixer(root);
    const restInverse = shell.bindMatrix.clone().invert();
    const poses = {};
    for (const clip of clips) {
        const action = mixer.clipAction(clip);
        action.reset().play();
        const frames = [];
        const count = Math.max(1, Math.ceil(clip.duration * 60));
        for (let i = 0; i < count; i++) {
            mixer.setTime(i * clip.duration / count);
            root.updateMatrixWorld(true);
            frames.push(new THREE.Matrix4().copy(restInverse)
                .multiply(joint.matrixWorld).multiply(shell.skeleton.boneInverses[jointIndex])
                .multiply(shell.bindMatrix));
        }
        poses[clip.name.toLowerCase()] = {frames, duration:clip.duration};
        action.stop();
    }
    mixer.uncacheRoot(root);
    return poses;
}

function advance(actor, now) {
    const t = Math.min(1, Math.max(0, (now - actor.started) / actor.duration));
    actor.position.lerpVectors(actor.from, actor.to, t);
    actor.yaw = actor.fromYaw + actor.turn * t;
}

export function createRemotePlayers(scene, camera, shell, sourceMaterial, clips) {
    const actors = new Map(), batches = new Map();
    const group = new THREE.Group();
    group.name = 'CampusRoomPlayers';
    const clipMatrix = new THREE.Matrix4(), projection = new THREE.Matrix4();
    const frustum = new THREE.Frustum(), bounds = new THREE.Sphere(new THREE.Vector3(), 1.2);
    const next = new THREE.Vector3();
    const near = [], selected = new Set(), occupied = [], slots = [];
    const viewPosition = new THREE.Vector3();
    let measure;
    let poses, cssHeight = 0, visible = 0, labels = 0, moving = false, labelsVisible = true;
    function view() {
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    function inView(pos) {
        bounds.center.set(pos.x, pos.y + .55, pos.z);
        return bounds.center.distanceToSquared(camera.position) < 180 * 180 && frustum.intersectsSphere(bounds);
    }
    function batchFor(color) {
        if (!batches.has(color)) {
            const sample = new THREE.Mesh(shell.geometry, sourceMaterial);
            sample.name = 'Student';
            createUniform(sample)(color);
            const mesh = new THREE.InstancedMesh(shell.geometry, sample.material, capacity);
            mesh.name = 'RoomUniform-' + color;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            mesh.receiveShadow = true;
            mesh.count = 0;
            group.add(mesh);
            batches.set(color, mesh);
        }
        return batches.get(color);
    }
    function disposeLabel(slot) {
        const sprite = slot.label.object;
        sprite.removeFromParent();
        sprite.material.map.dispose();
        sprite.material.dispose();
    }
    function clear() {
        for (const slot of slots) disposeLabel(slot);
        slots.length = near.length = occupied.length = 0;
        selected.clear();
        actors.clear();
        for (const mesh of batches.values()) {
            mesh.removeFromParent();
            mesh.dispose();
            mesh.material.map.dispose();
            mesh.material.dispose();
        }
        batches.clear();
        group.removeFromParent();
        visible = labels = 0;
        moving = false;
    }
    function sync(players, selfId) {
        const now = performance.now();
        const seen = new Set();
        let changed = false;
        view();
        for (const peer of players) {
            if (seen.size >= capacity) break;
            if (peer.id == null || peer.id === selfId || peer.mode === 'spectator' || !Number.isFinite(peer.x) ||
                !Number.isFinite(peer.y) || !Number.isFinite(peer.z) || !Number.isFinite(peer.yaw)) continue;
            const color = peer.color === 'red' || peer.color === 'green' ? peer.color : 'blue';
            const state = peer.state || peer.movement || 'idle';
            const held = peer.held || 'none';
            next.set(peer.x, peer.y, peer.z);
            let actor = actors.get(peer.id);
            seen.add(peer.id);
            if (!actor) {
                actor = {position:next.clone(), from:next.clone(), to:next.clone(), yaw:peer.yaw,
                    fromYaw:peer.yaw, turn:0, targetYaw:peer.yaw, started:now, duration:1,
                    motionAt:now, phase:Math.random()*2, visible:false};
                actors.set(peer.id, actor);
            } else if (!actor.to.equals(next) || actor.targetYaw !== peer.yaw) {
                advance(actor, now);
                const gap = now - actor.started;
                const snap = actor.position.distanceToSquared(next) > 8*8 || gap > 750;
                actor.from.copy(snap ? next : actor.position);
                actor.fromYaw = snap ? peer.yaw : actor.yaw;
                actor.targetYaw = peer.yaw;
                actor.turn = Math.atan2(Math.sin(peer.yaw - actor.fromYaw), Math.cos(peer.yaw - actor.fromYaw));
                actor.to.copy(next);
                actor.started = actor.motionAt = now;
                actor.duration = snap ? 1 : THREE.MathUtils.clamp(gap, 70, 220);
                changed ||= actor.visible || inView(next);
            }
            if (actor.state !== state || actor.nickname !== peer.nickname || actor.color !== color || actor.held !== held) {
                if (actor.state !== state) actor.motionAt = now;
                if (actor.nickname !== peer.nickname) actor.width = null;
                actor.state = state;
                actor.nickname = peer.nickname;
                actor.color = color;
                actor.held = held;
                actor.id = peer.id;
                changed ||= actor.visible || inView(next);
            }
        }
        for (const [id, actor] of actors) {
            if (seen.has(id)) continue;
            changed ||= actor.visible;
            const index = slots.findIndex(slot => slot.actor === actor);
            if (index >= 0) disposeLabel(slots.splice(index, 1)[0]);
            actors.delete(id);
        }
        if (!actors.size && group.parent) clear();
        return changed;
    }
    function labelAnchor(position) {
        viewPosition.copy(position);
        viewPosition.y += 1.05;
        viewPosition.project(camera);
        const width = cssHeight * camera.aspect;
        return {x:(viewPosition.x+1)*width/2, y:(1-viewPosition.y)*cssHeight/2};
    }
    function layoutLabels(localPosition, localLabel) {
        selected.clear();
        occupied.length = 0;
        if (!labelsVisible) {
            for (const slot of slots) slot.label.object.visible = false;
            labels = 0;
            return;
        }
        if (localPosition && localLabel) {
            const anchor = labelAnchor(localPosition);
            occupied.push({...anchor, width:localLabel.material.map.image.width / 3});
        }
        near.sort((a,b) => a.distanceSq-b.distanceSq);
        for (const actor of near) {
            if (selected.size === labelLimit) break;
            const anchor = labelAnchor(actor.position);
            if (actor.width == null) {
                measure ||= document.createElement('canvas').getContext('2d');
                measure.font = '600 14px system-ui, "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
                actor.width = Math.ceil(measure.measureText(actor.nickname || '海高同学').width) + 18;
            }
            // Show complete names. Two additional lines make players at a shared
            // spawn legible; players farther away yield when a crowd still overlaps.
            for (let line = 0; line < 3; line++) {
                const y = anchor.y - 25*line;
                if (y < 23) break;
                if (occupied.some(r => Math.abs(r.y-y)<24 && Math.abs(r.x-anchor.x)<(r.width+actor.width)/2+3)) continue;
                actor.labelLine = line;
                occupied.push({x:anchor.x,y,width:actor.width});
                selected.add(actor);
                break;
            }
        }
        for (const slot of slots) slot.label.object.visible = false;
        for (const actor of selected) {
            let slot = slots.find(s => s.actor === actor);
            if (!slot) {
                slot = slots.find(s => !selected.has(s.actor));
                if (!slot) {
                    slot = {label:createNameplate(actor.nickname)};
                    slot.label.setViewport(cssHeight,camera);
                    slots.push(slot);
                    group.add(slot.label.object);
                }
                slot.actor = actor;
            }
            if (slot.nickname !== actor.nickname) {
                slot.label.setName(actor.nickname);
                slot.nickname = actor.nickname;
            }
            const sprite = slot.label.object;
            sprite.position.copy(actor.position);
            sprite.position.y += 1.05;
            sprite.center.y = -25*actor.labelLine/23;
            sprite.visible = true;
        }
        labels = selected.size;
    }
    function update(localPosition, localLabel, renderHeld) {
        if (!actors.size) return;
        if (!group.parent) scene.add(group);
        const now = performance.now();
        view();
        for (const mesh of batches.values()) mesh.count = 0;
        visible = labels = 0;
        near.length = 0;
        moving = false;
        for (const actor of actors.values()) {
            advance(actor, now);
            actor.visible = inView(actor.position);
            if (!actor.visible) continue;
            visible++;
            const active = actor.state !== 'idle' && now - actor.motionAt < 650;
            moving ||= active || now < actor.started + actor.duration;
            poses ||= sampleShellClips(shell, clips);
            const pose = active ? (actor.state === 'air' ? poses.walk : poses[actor.state]) || poses.idle : poses.idle;
            const elapsed = now * (actor.state === 'air' ? .00032 : .001) + actor.phase;
            const sample = Math.floor((elapsed % pose.duration) * pose.frames.length / pose.duration);
            clipMatrix.makeRotationY(-actor.yaw).setPosition(actor.position).multiply(pose.frames[sample]);
            const mesh = batchFor(actor.color);
            mesh.setMatrixAt(mesh.count++, clipMatrix);
            if (actor.held !== 'none') renderHeld?.(actor.held, clipMatrix, actor.id);
            actor.distanceSq = actor.position.distanceToSquared(camera.position);
            if (actor.distanceSq <= labelDistance * labelDistance) near.push(actor);
        }
        layoutLabels(localPosition, localLabel);
        for (const mesh of batches.values()) {
            mesh.visible = mesh.count > 0;
            if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
        }
    }
    return {sync, update, clear, isMoving:() => moving,
        setLabelsVisible(value) {
            labelsVisible = Boolean(value);
            if (!labelsVisible) { for (const slot of slots) slot.label.object.visible = false; labels = 0; }
        },
        setViewport(height) {
            cssHeight = height;
            for (const slot of slots) slot.label.setViewport(height, camera);
        },
        stats:() => ({count:actors.size, visible, labels,
            batches:Array.from(batches.values()).filter(mesh => mesh.visible).length})};
}
