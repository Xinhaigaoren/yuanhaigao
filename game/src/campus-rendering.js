import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/examples/jsm/utils/BufferGeometryUtils.js';

// The exporter splits leaf shades into many
// separate primitives. Within a local colour family they use the same shader;
// a linear vertex colour supplies the original diffuse factor for each triangle.
export function batchCampusColours(campus) {
    const identity = new THREE.Matrix4();
    const signatures = new Map();
    const parents = [];
    campus.traverse(parent => {
        if (parent.name.startsWith('CampusSunPlants_')) parents.push(parent);
    });
    for (const parent of parents) {
        const families = new Map();
        for (const mesh of parent.children) {
            const m = mesh.material, g = mesh.geometry;
            if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences ||
                !mesh.visible || !mesh.matrix.equals(identity) || !m?.isMeshStandardMaterial || m.transparent ||
                m.vertexColors || !g?.index || g.groups.length || g.attributes.color) continue;
            const family = m.name.match(/^(.*?)\s+\d+$/)?.[1];
            if (!family) continue;
            if (!signatures.has(m)) {
                const spec = m.toJSON();
                for (const key of ['uuid', 'name', 'color', 'metadata']) delete spec[key];
                signatures.set(m, JSON.stringify(spec));
            }
            const key = [family, signatures.get(m), mesh.renderOrder, mesh.castShadow, mesh.receiveShadow,
                mesh.layers.mask, Object.keys(g.attributes).sort().join('/')].join('|');
            if (!families.has(key)) families.set(key, []);
            families.get(key).push(mesh);
        }
        for (const members of families.values()) {
            if (members.length < 2) continue;
            members.sort((a, b) => a.material.id - b.material.id);
            const b = new THREE.Box3();
            for (const mesh of members) {
                const g = mesh.geometry;
                if (!g.boundingBox) g.computeBoundingBox();
                b.union(g.boundingBox);
            }
            // Keep independent culling for primitives spread over the entire campus.
            if (b.max.x - b.min.x > 65 || b.max.z - b.min.z > 65) continue;
            const inputs = members.map(mesh => {
                const original = mesh.geometry, input = new THREE.BufferGeometry();
                input.setIndex(original.index);
                // Retain the pre-batch seasonal part mask as well as position /
                // normals: shade 0 trunks must not inherit a merged leaf tint.
                for (const [name, attribute] of Object.entries(original.attributes)) input.setAttribute(name, attribute);
                const color = mesh.material.color;
                const data = new Float32Array(3 * original.attributes.position.count);
                for (let i = 0; i < data.length; i += 3) { data[i] = color.r; data[i+1] = color.g; data[i+2] = color.b; }
                input.setAttribute('color', new THREE.BufferAttribute(data, 3));
                return input;
            });
            const combined = mergeGeometries(inputs);
            if (!combined) continue;
            combined.boundingBox = b;
            combined.computeBoundingSphere();
            const first = members[0], material = first.material.clone();
            material.color.setRGB(1, 1, 1);
            material.vertexColors = true;
            first.geometry = combined;
            first.material = material;
            for (const mesh of members.slice(1)) parent.remove(mesh);
        }
    }
}

// The distant view can draw the panes of a single flat facade and material together.
// Curved panes, broad recessed groups and all nearby panes keep their original alpha sorting.
function batchDistantWindows(campus) {
    const groups = new Map();
    const box = new THREE.Box3();
    const inverse = campus.matrixWorld.clone().invert();
    const relative = new THREE.Matrix4();
    const normal = new THREE.Vector3(), vertex = new THREE.Vector3();
    for (const name of ['JinxiGlazing', 'JinxiCorridorGlazing']) {
        const glazing = campus.getObjectByName(name);
        if (!glazing) continue;
        box.expandByObject(glazing);
        glazing.traverse(mesh => {
            if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences?.length) return;
            if (!mesh.visible || !mesh.material?.transparent || mesh.castShadow) return;
            const geometry = mesh.geometry, p = geometry.attributes.position, n = geometry.attributes.normal;
            if (!p || !n || !geometry.index || geometry.groups.length) return;
            relative.multiplyMatrices(inverse, mesh.matrixWorld);
            const local = geometry.clone().applyMatrix4(relative);
            const positions = local.attributes.position, normals = local.attributes.normal;
            normal.fromBufferAttribute(normals, 0).normalize();
            const depth = normal.dot(vertex.fromBufferAttribute(positions, 0));
            for (let i = 0; i < positions.count; i++) {
                if (Math.abs(normal.dot(vertex.fromBufferAttribute(positions, i)) - depth) > .035 ||
                    normal.dot(vertex.fromBufferAttribute(normals, i)) < .999) return;
            }
            const key = [mesh.material.uuid, Math.round(normal.x*1000), Math.round(normal.y*1000),
                Math.round(normal.z*1000), Math.round(depth*10)].join('/');
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push({mesh, local});
        });
    }
    const originals = [];
    const merged = new THREE.Group();
    merged.name = 'JinxiDistantFlatWindows';
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        const geometry = mergeGeometries(group.map(entry => entry.local));
        if (!geometry) continue;
        const mesh = new THREE.Mesh(geometry, group[0].mesh.material);
        mesh.receiveShadow = group[0].mesh.receiveShadow;
        geometry.computeBoundingSphere();
        merged.add(mesh);
        for (const entry of group) originals.push(entry.mesh);
    }
    if (!originals.length) return () => {};
    campus.add(merged);
    merged.visible = false;
    return (camera, indoor) => {
        const distance = box.distanceToPoint(camera.position);
        const far = !indoor && distance > (merged.visible ? 52 : 65);
        if (far === merged.visible) return;
        merged.visible = far;
        for (const mesh of originals) mesh.visible = !far;
    };
}

// Blender's material batches often span an entire field or several buildings. Index
// runs preserve its original object order. Trim whole offscreen runs at either end
// without copying indices on movement or increasing the number of draw calls.
function trimOffscreenIndices(campus, multiDraw) {
    const records = [];
    const usage = new Map();
    campus.traverse(mesh => {
        if (mesh.isMesh) usage.set(mesh.geometry, 1 + (usage.get(mesh.geometry) || 0));
    });
    const stride = 3 * 192;
    const runsPerBlock = 4;
    const vertex = new THREE.Vector3();
    const shadowFrustum = new THREE.Frustum(), shadowProjection = new THREE.Matrix4();
    const previousShadow = new THREE.Matrix4();
    function setRange(record, frustum, allowSegments = false) {
        const {geometry, runs, count} = record;
        let lo = 0, hi = runs.length - 1;
        while (lo <= hi && !frustum.intersectsBox(runs[lo])) lo++;
        while (hi >= lo && !frustum.intersectsBox(runs[hi])) hi--;
        const start = lo * stride;
        const end = Math.min((hi + 1) * stride, count);
        geometry.setDrawRange(start, Math.max(0, end - start));
        geometry.campusDrawSegments = null;
        const ranges = record.segments;
        if (!allowSegments || !ranges || hi - lo < runsPerBlock * 3) return;
        // The enclosing drawRange also works on drivers without multi-draw. Omit only
        // entire, conservatively offscreen blocks. The surviving triangles keep their order.
        let cursor = start, length = 0;
        const bytes = geometry.index.array.BYTES_PER_ELEMENT;
        for (let i = Math.ceil((lo + 1) / runsPerBlock); (i + 1) * runsPerBlock <= hi; i++) {
            if (frustum.intersectsBox(record.blocks[i])) continue;
            const before = i * runsPerBlock * stride;
            if (before > cursor) {
                ranges.byteOffsets[length] = cursor * bytes;
                ranges.counts[length++] = before - cursor;
            }
            cursor = before + runsPerBlock * stride;
        }
        if (!length) return;
        ranges.byteOffsets[length] = cursor * bytes;
        ranges.counts[length++] = end - cursor;
        ranges.length = length;
        geometry.campusDrawSegments = ranges;
    }
    for (const name of ['CampusBuildings', 'CampusDetails', 'CampusVegetation', 'JinxiFacade', 'JinxiInterior', 'JinxiRoof']) {
        campus.getObjectByName(name)?.traverse(mesh => {
            if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.morphTargetInfluences?.length) return;
            if (mesh.material?.transparent) return;
            const g = mesh.geometry, pos = g.attributes.position, index = g.index;
            if (!index || index.count < stride * 3 || usage.get(g) !== 1 || g.groups.length ||
                g.drawRange.start !== 0 || Number.isFinite(g.drawRange.count)) return;
            const runs = [];
            for (let first = 0; first < index.count; first += stride) {
                const b = new THREE.Box3(), end = Math.min(first + stride, index.count);
                for (let i = first; i < end; i++) b.expandByPoint(vertex.fromBufferAttribute(pos, index.getX(i)));
                b.applyMatrix4(mesh.matrixWorld).expandByScalar(.025);
                runs.push(b);
            }
            const record = {geometry:g, runs, count:index.count};
            if (multiDraw && runs.length >= runsPerBlock * 3) {
                const blocks = [];
                for (let i = 0; i < runs.length; i++) {
                    if (i % runsPerBlock === 0) blocks.push(runs[i].clone());
                    else blocks[blocks.length - 1].union(runs[i]);
                }
                record.blocks = blocks;
                record.segments = {byteOffsets:new Int32Array(blocks.length + 1),
                    counts:new Int32Array(blocks.length + 1), length:0};
            }
            records.push(record);
            // A shadow can enter the view from an offscreen caster. Trim for the
            // light's own frustum during that pass, then restore the camera's range.
            if (mesh.castShadow) {
                let start = 0, count = index.count, cameraSegments = null;
                mesh.onBeforeShadow = (renderer, object, camera, lightCamera) => {
                    start = g.drawRange.start;
                    count = g.drawRange.count;
                    cameraSegments = g.campusDrawSegments;
                    shadowProjection.multiplyMatrices(lightCamera.projectionMatrix, lightCamera.matrixWorldInverse);
                    if (!shadowProjection.equals(previousShadow)) {
                        previousShadow.copy(shadowProjection);
                        shadowFrustum.setFromProjectionMatrix(shadowProjection);
                    }
                    setRange(record, shadowFrustum);
                };
                mesh.onAfterShadow = () => {
                    g.setDrawRange(start, count);
                    g.campusDrawSegments = cameraSegments;
                };
            }
        });
    }
    const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), previous = new THREE.Matrix4();
    return camera => {
        camera.updateMatrixWorld();
        matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        if (matrix.equals(previous)) return;
        previous.copy(matrix);
        frustum.setFromProjectionMatrix(matrix);
        for (const record of records) setRange(record, frustum, true);
    };
}

export function createCampusRendering(campus, multiDraw) {
    const updateWindows = batchDistantWindows(campus);
    const trim = trimOffscreenIndices(campus, multiDraw);
    return (camera, indoor) => {
        updateWindows(camera, indoor);
        trim(camera);
    };
}
