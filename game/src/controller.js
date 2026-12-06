const WALK_SPEED = 4.15;
const RUN_SPEED = 7.65;
const PLAYER_RADIUS = 0.40;
const PLAYER_HEIGHT = 1.00;
const STEP_HEIGHT = 0.27;
const SNAP_DOWN = 0.30;
const JUMP_SPEED = 5.45;
const GRAVITY = 17.5;
const CAMERA_HEIGHT = 0.83;
const CAMERA_NEAR = 0.36;
const CAMERA_PADDING = 0.30;
const INDOOR_CAMERA_DISTANCE = 2.05;
const INDOOR_CAMERA_NEAR = 0.16;
const INDOOR_CAMERA_PADDING = 0.16;
const FLOOR_EPSILON = 0.015;
const CELL_SIZE = 9;
const DEFAULT_DISTANCE = 4.0;
const DEFAULT_PITCH = 0.30;
const EPSILON = 0.0001;

const DIRECTION_CODES = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight",
]);
const MOVEMENT_CODES = new Set([...DIRECTION_CODES, "ShiftLeft", "ShiftRight", "Space"]);
const FLIGHT_SPEED = 6.0;
const FLIGHT_FAST_SPEED = 12.0;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function vector(x = 0, y = 0, z = 0) {
  return {
    x, y, z,
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    },
    copy(other) {
      return this.set(other.x, other.y, other.z);
    },
  };
}

function shortestAngle(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function approach(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function polygonBounds(polygon) {
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const [x, z] of polygon) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minZ = Math.min(bounds.minZ, z);
    bounds.maxZ = Math.max(bounds.maxZ, z);
  }
  return bounds;
}

function inBounds(x, z, bounds, margin = 0) {
  return x >= bounds.minX - margin && x <= bounds.maxX + margin
    && z >= bounds.minZ - margin && z <= bounds.maxZ + margin;
}

function encloses(outer, inner) {
  return outer.minX <= inner.minX && outer.maxX >= inner.maxX
    && outer.minZ <= inner.minZ && outer.maxZ >= inner.maxZ;
}

function spatialIndex(items, margin = 0, moving) {
  const grid = new Map();
  const broad = [];
  const cell = coordinate => Math.floor(coordinate / CELL_SIZE);
  const key = (x, z) => x + ":" + z;
  for (const item of items) {
    const { minX, maxX, minZ, maxZ } = moving?.get(item.id)?.envelope ?? item.bounds;
    const x0 = cell(minX - margin), x1 = cell(maxX + margin);
    const z0 = cell(minZ - margin), z1 = cell(maxZ + margin);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 384) {
      broad.push(item);
      continue;
    }
    for (let x = x0; x <= x1; x += 1) {
      for (let z = z0; z <= z1; z += 1) {
        const index = key(x, z);
        if (!grid.has(index)) grid.set(index, []);
        grid.get(index).push(item);
      }
    }
  }
  // Physics substeps and adjoining camera samples often touch the same cells.
  let lastX0, lastZ0, lastX1, lastZ1, lastItems;
  return (x, z, toX = x, toZ = z) => {
    const x0 = cell(Math.min(x, toX)), x1 = cell(Math.max(x, toX));
    const z0 = cell(Math.min(z, toZ)), z1 = cell(Math.max(z, toZ));
    if (x0 === lastX0 && z0 === lastZ0 && x1 === lastX1 && z1 === lastZ1) return lastItems;
    lastX0 = x0; lastZ0 = z0; lastX1 = x1; lastZ1 = z1;
    if (x0 === x1 && z0 === z1) {
      const values = grid.get(key(x0, z0)) ?? [];
      lastItems = broad.length ? broad.concat(values) : values;
    } else {
      lastItems = new Set(broad);
      for (let col = x0; col <= x1; col += 1) {
        for (let row = z0; row <= z1; row += 1) {
          for (const item of grid.get(key(col, row)) ?? []) lastItems.add(item);
        }
      }
    }
    return lastItems;
  };
}

function obstacleFrom(item) {
  return {
    ...item,
    minY: item.minY ?? 0,
    maxY: item.maxY ?? 10,
    bounds: polygonBounds(item.polygon),
  };
}

function surfaceFrom(item) {
  const result = {
    ...item,
    bounds: polygonBounds(item.polygon),
    layered: item.floor != null || item.stacked === true || item.interior === true,
    holes: (item.holes ?? []).filter(polygon => polygon?.length >= 3)
      .map(polygon => ({ polygon, bounds: polygonBounds(polygon) })),
  };
  if (item.slope) {
    const { from, to, fromY, toY } = item.slope;
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    result.grade = {
      x: from[0], z: from[1], dx, dz, lengthSq: dx * dx + dz * dz,
      fromY, rise: toY - fromY,
    };
  }
  result.top = result.grade && result.grade.lengthSq > EPSILON
    ? Math.max(result.grade.fromY, result.grade.fromY + result.grade.rise) : result.y;
  return result;
}

function contains(x, z, polygon) {
  let inside = false;
  let [ax, az] = polygon[polygon.length - 1];
  for (const [bx, bz] of polygon) {
    if ((az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az)) {
      inside = !inside;
    }
    ax = bx;
    az = bz;
  }
  return inside;
}

function surfaceHeight(surface, x, z) {
  const grade = surface.grade;
  if (!grade || grade.lengthSq <= EPSILON) return surface.y;
  const t = clamp(((x - grade.x) * grade.dx + (z - grade.z) * grade.dz) / grade.lengthSq, 0, 1);
  return grade.fromY + grade.rise * t;
}

function regionFrom(item) {
  return { ...item, bounds: polygonBounds(item.polygon) };
}

function exteriorRegionY(region, y, margin = 0) {
  return y >= (region.minY ?? -Infinity) - margin && y < (region.maxY ?? Infinity) + margin;
}

function coordinates(point) {
  return Array.isArray(point) ? { x: point[0], y: point[1], z: point[2] } : point;
}

function nearestEdge(x, z, polygon) {
  let best = null;
  let distanceSq = Infinity;
  let [ax, az] = polygon[polygon.length - 1];
  for (const [bx, bz] of polygon) {
    const dx = bx - ax;
    const dz = bz - az;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq > EPSILON) {
      const t = clamp(((x - ax) * dx + (z - az) * dz) / lengthSq, 0, 1);
      const px = ax + t * dx;
      const pz = az + t * dz;
      const d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 < distanceSq) {
        distanceSq = d2;
        best = { x: px, z: pz, dx, dz, distanceSq };
      }
    }
    ax = bx;
    az = bz;
  }
  return best;
}

function overlap(x, z, radius, obstacle) {
  if (!inBounds(x, z, obstacle.bounds, radius)) return null;
  const inside = contains(x, z, obstacle.polygon);
  const edge = nearestEdge(x, z, obstacle.polygon);
  if (!edge || (!inside && edge.distanceSq >= radius * radius)) return null;
  return { edge, inside };
}

function circlePush(x, z, collider, fallbackX, fallbackZ) {
  const overlapInfo = overlap(x, z, PLAYER_RADIUS, collider);
  if (!overlapInfo) return null;
  const { edge, inside } = overlapInfo;
  const distance = Math.sqrt(edge.distanceSq);
  if (distance > EPSILON) {
    const sign = inside ? -1 : 1;
    const amount = (PLAYER_RADIUS + (inside ? distance : -distance) + .001) * sign / distance;
    return { x: (x - edge.x) * amount, z: (z - edge.z) * amount };
  }
  const length = Math.hypot(edge.dx, edge.dz);
  const nx = -edge.dz / length;
  const nz = edge.dx / length;
  const side = (fallbackX - x) * nx + (fallbackZ - z) * nz;
  const sign = Math.abs(side) > EPSILON ? Math.sign(side)
    : (contains(x + nx * .04, z + nz * .04, collider.polygon) ? -1 : 1);
  return { x: nx * sign * (PLAYER_RADIUS + .001), z: nz * sign * (PLAYER_RADIUS + .001) };
}

function verticalHit(feet, obstacle) {
  return obstacle.maxY > feet + .025 && obstacle.minY < feet + PLAYER_HEIGHT - .02;
}

function rayObstacle(x, y, z, dx, dy, dz, obstacle, maxT, padY = .10) {
  let low = 0;
  let high = maxT;
  // Clip the ray to the obstacle's vertical interval before testing its 2D outline.
  const minY = obstacle.minY - padY;
  const maxY = obstacle.maxY + padY;
  if (Math.abs(dy) < EPSILON) {
    if (y < minY || y > maxY) return maxT;
  } else {
    const minT = (minY - y) / dy;
    const maxHeightT = (maxY - y) / dy;
    low = Math.max(low, Math.min(minT, maxHeightT));
    high = Math.min(high, Math.max(minT, maxHeightT));
    if (low > high) return maxT;
  }
  const x0 = x + dx * low;
  const z0 = z + dz * low;
  const x1 = x + dx * high;
  const z1 = z + dz * high;
  const bounds = obstacle.bounds;
  if (Math.max(x0, x1) < bounds.minX || Math.min(x0, x1) > bounds.maxX
      || Math.max(z0, z1) < bounds.minZ || Math.min(z0, z1) > bounds.maxZ) return maxT;
  if (contains(x0, z0, obstacle.polygon)) return low;

  let hit = maxT;
  let [ax, az] = obstacle.polygon[obstacle.polygon.length - 1];
  for (const [bx, bz] of obstacle.polygon) {
    const ex = bx - ax;
    const ez = bz - az;
    const determinant = dx * ez - dz * ex;
    if (Math.abs(determinant) > EPSILON) {
      const px = ax - x;
      const pz = az - z;
      const t = (px * ez - pz * ex) / determinant;
      const u = (px * dz - pz * dx) / determinant;
      if (t >= low && t <= high && t < hit && u >= 0 && u <= 1) hit = t;
    }
    ax = bx;
    az = bz;
  }
  return hit;
}

function isTextEntry(target) {
  return target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? "");
}

export class PlayerController {
  constructor({ camera, domElement, world, getMobileInput }) {
    this.camera = camera;
    this.domElement = domElement;
    this.document = domElement.ownerDocument;
    this.window = this.document.defaultView;
    this.getMobileInput = getMobileInput ?? (() => null);
    this.lookSensitivity = 1;
    this.bounds = Array.isArray(world.bounds) ? polygonBounds(world.bounds)
      : (world.bounds ?? { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity });
    this.spawn = { ...world.spawn };
    this.playerObstacles = [];
    this.cameraObstacles = [];
    for (const source of world.obstacles ?? []) {
      if (!source.polygon || source.polygon.length < 3) continue;
      const obstacle = obstacleFrom(source);
      if (source.player !== false && source.cameraOnly !== true) this.playerObstacles.push(obstacle);
      if (source.camera !== false && source.playerOnly !== true) this.cameraObstacles.push(obstacle);
    }
    this.supportObstacles = this.playerObstacles.filter(item =>
      item.supportTop ?? item.id?.startsWith("level_planter_")
    );
    this.disabledObstacles = new Set();
    this.dynamicIds = new Set();
    this.dynamicPlayerObstacles = [];
    this.dynamicCameraObstacles = [];
    this.dynamicPlayerIndex = spatialIndex([]);
    this.fireworkObstacles = new Map();
    this.fireworkIndex = null;
    this.dynamicCameraIndex = spatialIndex([]);
    this.indexedPlayerObstacles = this.playerObstacles;
    this.playerIndex = spatialIndex(this.playerObstacles, PLAYER_RADIUS + .01);
    this.cameraIndex = spatialIndex(this.cameraObstacles);
    this.supportIndex = spatialIndex(this.supportObstacles);
    this.surfaces = (world.surfaces ?? [])
      .filter(surface => surface.polygon?.length >= 3)
      .map(surfaceFrom);
    this.surfaceIndex = spatialIndex(this.surfaces);
    this.outdoorIndex = spatialIndex(this.surfaces.filter(surface => !surface.layered));
    this.groundFallback = Number.isFinite(world.metadata?.groundY) ? world.metadata.groundY : 0;
    const regions = Array.isArray(world.indoor) ? world.indoor : [world.indoor];
    this.rooms = (world.interior ?? []).filter(room => room?.polygon?.length >= 3).map(regionFrom);
    this.indoorRegions = [
      ...regions.filter(region => region?.polygon?.length >= 3).map(regionFrom),
      ...this.rooms.filter(room => room.extendsIndoor === true),
    ];
    this.position = vector();
    this.cameraTarget = vector();
    this.keys = new Set();
    this.listeners = [];
    this.enabled = true;
    this.gameMode = "normal";
    this.lastSafePosition = null;
    this.spectatorReturn = null;
    this.safeReturnPending = false;
    this.safeReturnNextCheck = 0;
    this.safeReturnLastClock = 0;
    this.safeReturnWorld = "";
    this.safeReturnFireworks = null;
    this.safeReturnWaypoints = (world.waypoints ?? []).filter(point => Number.isFinite(point.x) && Number.isFinite(point.z));
    this.flightMinY = this.groundFallback + .1;
    this.flightMaxY = this.surfaces.reduce((height, surface) => Number.isFinite(surface.top)
      ? Math.min(480, Math.max(height, surface.top + 80)) : height, 120);

    this._listen(this.window, "keydown", event => {
      if (!this.enabled || isTextEntry(event.target) || event.metaKey || event.ctrlKey || event.altKey
          || !(MOVEMENT_CODES.has(event.code) || (this.gameMode === "spectator" && event.code === "KeyC"))) return;
      // Returning from a menu restores its button for keyboard navigation.
      // Once the player starts walking, the next Space belongs to gameplay.
      if (/^(BUTTON|A)$/.test(event.target?.tagName ?? "")) {
        if (event.code === "Space") return;
        if (DIRECTION_CODES.has(event.code)) this.domElement.focus({preventScroll: true});
      }
      if (event.code === "Space" && this.gameMode !== "spectator" && !this.keys.has("Space")) this.jumpBuffer = .15;
      this.keys.add(event.code);
      event.preventDefault();
    });
    this._listen(this.window, "keyup", event => this.keys.delete(event.code));
    this._listen(this.window, "blur", () => this.clearInput());
    this._listen(this.document, "visibilitychange", () => {
      if (this.document.hidden) this.clearInput();
    });
    this._listen(domElement, "pointerdown", event => this._beginDrag(event));
    this._listen(domElement, "pointermove", event => this._moveDrag(event));
    this._listen(domElement, "pointerup", event => this._endDrag(event.pointerId));
    this._listen(domElement, "pointercancel", event => this._endDrag(event.pointerId));
    this._listen(domElement, "lostpointercapture", event => this._endDrag(event.pointerId));
    this._listen(domElement, "contextmenu", event => {
      if (this.enabled) event.preventDefault();
    });
    this._listen(domElement, "wheel", event => {
      if (!this.enabled) return;
      const unit = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? 500 : 1);
      this.setDistance(this.distance * Math.exp(event.deltaY * unit * .0011));
      event.preventDefault();
    }, { passive: false });
    this._listen(this.document, "mousemove", event => {
      if (this.pointerLocked) this.look(event.movementX, event.movementY);
    });
    this._listen(this.document, "pointerlockchange", () => this._endDrag());
    this.reset();
  }

  get pointerLocked() {
    return this.document.pointerLockElement === this.domElement;
  }

  get groundY() {
    const { x, y, z } = this.position;
    const ground = this._floorAt(x, z, y + FLOOR_EPSILON);
    return this.supportedHeight ?? Math.min(y, ground);
  }

  get floor() {
    const { x, y, z } = this.position;
    return this._surfaceAt(x, z, y + FLOOR_EPSILON).surface?.floor ?? null;
  }

  get room() {
    const { x, y, z } = this.position;
    if (!this.indoor) return null;
    return this.rooms.find(room => inBounds(x, z, room.bounds) && exteriorRegionY(room, y, .10)
      && contains(x, z, room.polygon)) ?? null;
  }

  get playerRadius() {
    return PLAYER_RADIUS;
  }

  get indoor() {
    return this.insideBuilding;
  }

  outdoorPlacementAt(x, z) {
    if (!this.grounded || this.indoor || !inBounds(x, z, this.bounds, -.32)) return null;
    if (this.indoorRegions.some(region => inBounds(x, z, region.bounds) && contains(x, z, region.polygon))) return null;
    const ground = this._surfaceAt(x, z, Infinity, true);
    if (!ground.surface || ground.surface.id === 'surrounding_ground' || ground.surface.grade ||
        Math.abs(ground.y - this.position.y) > .48 || !this._openPosition(x, z)) return null;
    // All four feet must rest on the same tier, even at the edge of a staircase.
    for (const dx of [-.28, .28]) for (const dz of [-.28, .28]) {
      const corner = this._surfaceAt(x + dx, z + dz, Infinity, true);
      if (!corner.surface || Math.abs(corner.y - ground.y) > .09) return null;
    }
    const from = {x:this.position.x, y:this.position.y + .53, z:this.position.z};
    return this.hasLineOfSight(from, {x, y:ground.y + .28, z}) ? {x, y:ground.y, z} : null;
  }

  setObstacleEnabled(id, enabled) {
    this.cameraClearance = null;
    if (enabled) this.disabledObstacles.delete(id);
    else this.disabledObstacles.add(id);
  }

  setDoorOpen(id, isOpen) {
    this.setObstacleEnabled(id, !isOpen);
  }

  setPlacedFireworks(boxes) {
    const previous = this.fireworkObstacles;
    const matches = (p, b) => p && p.x === b.x && p.minY === b.y && p.z === b.z;
    if (boxes.length === previous.size && boxes.every(b => matches(previous.get(b.id), b))) return;
    const next = new Map();
    for (const b of boxes) {
      let obstacle = previous.get(b.id);
      if (!matches(obstacle, b)) {
        const {x, y, z} = b, r = .255;
        obstacle = obstacleFrom({x, z, minY:y, maxY:y+.44,
          polygon:[[x-r,z-r],[x+r,z-r],[x+r,z+r],[x-r,z+r]]});
        // A remote player can set down a box while our avatar is already in its footprint.
        obstacle.waitForExit = this._occupiesFirework(obstacle);
      }
      next.set(b.id, obstacle);
    }
    this.fireworkObstacles = next;
    this.fireworkIndex = next.size ? spatialIndex(next.values(), PLAYER_RADIUS + .01) : null;
  }

  _occupiesFirework(obstacle) {
    return verticalHit(this.position.y, obstacle)
      && Boolean(overlap(this.position.x, this.position.z, PLAYER_RADIUS, obstacle));
  }

  setDynamicObstacles(records, motionEnvelopes) {
    this.cameraClearance = null;
    this.dynamicIds.clear();
    this.dynamicPlayerObstacles.length = 0;
    this.dynamicCameraObstacles.length = 0;
    const moving = motionEnvelopes && new Map();
    for (const item of records ?? []) {
      if (item.id != null) this.dynamicIds.add(item.id);
      if (item.enabled === false || !item.polygon || item.polygon.length < 3) continue;
      const obstacle = obstacleFrom(item);
      const envelope = motionEnvelopes?.get(item.id);
      if (envelope) moving.set(item.id, !moving.has(item.id) && encloses(envelope, obstacle.bounds)
        ? { obstacle, envelope } : null);
      if (item.player !== false && item.cameraOnly !== true) this.dynamicPlayerObstacles.push(obstacle);
      if (item.camera !== false && item.playerOnly !== true) this.dynamicCameraObstacles.push(obstacle);
    }
    this.dynamicPlayerIndex = spatialIndex(this.dynamicPlayerObstacles, PLAYER_RADIUS + .01, moving);
    const cameraIndex = spatialIndex(this.dynamicCameraObstacles, 0, moving);
    this.dynamicCameraIndex = cameraIndex;
    if (!moving) return;
    // Door leaves have fixed hinge positions. The grid covers their full sweep;
    // collision and visibility tests always use their exact current polygon.
    return (id, polygon) => {
      const entry = moving.get(id);
      if (!entry || this.dynamicCameraIndex !== cameraIndex || !polygon || polygon.length < 3) return false;
      const bounds = polygonBounds(polygon);
      if (!encloses(entry.envelope, bounds)) return false;
      entry.obstacle.bounds = bounds;
      entry.obstacle.polygon = polygon;
      this.cameraClearance = null;
      return true;
    };
  }

  overlapsPlayer(item) {
    if (!item?.polygon || item.polygon.length < 3) return false;
    const obstacle = obstacleFrom(item);
    const { x, y, z } = this.position;
    return verticalHit(y, obstacle) && Boolean(overlap(x, z, PLAYER_RADIUS, obstacle));
  }

  hasLineOfSight(from, to, ignoredIds = []) {
    const a = coordinates(from), b = coordinates(to);
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const ignored = new Set(ignoredIds);
    for (const obstacle of this._cameraCandidates(a.x, a.z, b.x, b.z)) {
      if (ignored.has(obstacle.id)) continue;
      if (rayObstacle(a.x, a.y, a.z, dx, dy, dz, obstacle, 1, 0) < .998) return false;
    }
    return true;
  }

  *_playerCandidates(x, z, pushedPosition) {
    const statics = this.playerObstacles === this.indexedPlayerObstacles
      ? this.playerIndex(x, z) : this.playerObstacles;
    for (const item of statics) {
      if (item.enabled !== false && !this.disabledObstacles.has(item.id) && !this.dynamicIds.has(item.id)) yield item;
    }
    if (this.fireworkIndex) {
      for (const item of this.fireworkIndex(pushedPosition?.x ?? x, pushedPosition?.z ?? z)) {
        if (item.waitForExit) {
          if (this._occupiesFirework(item)) continue;
          item.waitForExit = false;
        }
        yield item;
      }
    }
    const nearby = this.dynamicPlayerIndex(pushedPosition?.x ?? x, pushedPosition?.z ?? z);
    if (!nearby.length) return;
    // During a slide, a push from one leaf can reach the next. Preserve the full
    // original collision order on those passes where a dynamic obstacle is nearby.
    for (const item of pushedPosition ? this.dynamicPlayerObstacles : nearby) {
      if (pushedPosition && !inBounds(pushedPosition.x, pushedPosition.z, item.bounds, PLAYER_RADIUS)) continue;
      if (!this.disabledObstacles.has(item.id)) yield item;
    }
  }

  *_cameraCandidates(x, z, toX, toZ) {
    for (const item of this.cameraIndex(x, z, toX, toZ)) {
      if (item.enabled !== false && !this.disabledObstacles.has(item.id) && !this.dynamicIds.has(item.id)) yield item;
    }
    for (const item of this.dynamicCameraIndex(x, z, toX, toZ)) {
      if (!this.disabledObstacles.has(item.id)) yield item;
    }
  }

  hasOpenCameraSpace(radius) {
    if (this.renderDistance < 2.5 || this.renderDistance < this.distance - .08) return false;
    const { x, y, z } = this.camera.position;
    const last = this.cameraClearance;
    const travel = .25;
    if (last && last.radius === radius && Math.abs(x-last.x) <= travel &&
        Math.abs(y-last.y) <= travel && Math.abs(z-last.z) <= travel) return last.clear;
    // Pad the whole tested cube by the travel allowed before the next query.
    const r = radius + travel;
    const highestGround = Math.max(this._floorAt(x, z, y+r),
      this._floorAt(x-r, z-r, y+r), this._floorAt(x+r, z-r, y+r),
      this._floorAt(x-r, z+r, y+r), this._floorAt(x+r, z+r, y+r));
    let clear = y-r > highestGround;
    if (clear) {
      for (const obstacle of this._cameraCandidates(x-r, z-r, x+r, z+r)) {
        const b = obstacle.bounds;
        if (y+r >= obstacle.minY && y-r <= obstacle.maxY && x+r >= b.minX &&
            x-r <= b.maxX && z+r >= b.minZ && z-r <= b.maxZ) {
          clear = false;
          break;
        }
      }
    }
    this.cameraClearance = { x, y, z, radius, clear };
    return clear;
  }

  get isDragging() {
    return this.dragPointer !== undefined;
  }

  _listen(target, type, listener, options) {
    target?.addEventListener(type, listener, options);
    this.listeners.push([target, type, listener, options]);
  }

  _beginDrag(event) {
    if (!this.enabled || this.pointerLocked || this.isDragging
        || (event.button !== 0 && event.button !== 2)) return;
    this.dragPointer = event.pointerId;
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
    this.domElement.setPointerCapture?.(event.pointerId);
    this.domElement.focus?.({ preventScroll: true });
  }

  _moveDrag(event) {
    if (event.pointerId !== this.dragPointer || this.pointerLocked) return;
    this.look(event.clientX - this.pointerX, event.clientY - this.pointerY);
    this.pointerX = event.clientX;
    this.pointerY = event.clientY;
  }

  _endDrag(pointer = this.dragPointer) {
    if (this.dragPointer === undefined || this.dragPointer !== pointer) return;
    this.dragPointer = undefined;
    if (this.domElement.hasPointerCapture?.(pointer)) this.domElement.releasePointerCapture(pointer);
  }

  async requestPointerLock() {
    if (this.pointerLocked) return true;
    if (!this.domElement.requestPointerLock) return false;
    try {
      await this.domElement.requestPointerLock();
      this.domElement.focus?.({ preventScroll: true });
      return true;
    } catch {
      return false;
    }
  }

  exitPointerLock() {
    if (this.pointerLocked) this.document.exitPointerLock?.();
  }

  clearInput() {
    this.keys.clear();
    this._endDrag();
    this.jumpBuffer = 0;
    this.mobileJumpHeld = false;
  }

  look(dx, dy) {
    if (!this.enabled) return;
    const scale = this.lookSensitivity;
    this.cameraYaw += (dx || 0) * .0035 * scale;
    this.pitch = clamp(this.pitch + (dy || 0) * .0030 * scale, -1.05, 1.10);
  }

  setDistance(distance) {
    this.distance = clamp(distance, 2.5, 13.0);
  }

  setSpawn(spawn) {
    this.spawn = { ...spawn };
    this.reset();
  }

  reset() {
    if (this.safeReturnPending) {
      const destination = this._findSafeReturn(this.spawn);
      if (!destination) return false;
      this.spectatorReturn = null;
      this._placeAt(destination);
      return true;
    }
    this._placeAt(this.spawn);
    if (this.gameMode === "spectator") this.spectatorReturn = this._findSafeReturn(this.spawn);
  }

  setGameMode(value) {
    if (!["normal", "infinite", "spectator"].includes(value)) return false;
    if (value === this.gameMode) return !this.safeReturnPending;
    const wasSpectator = this.gameMode === "spectator";
    if (value === "spectator") {
      this.spectatorReturn = this._findSafeReturn(this.lastSafePosition ?? this.spawn);
      this.gameMode = value;
      this.safeReturnPending = false;
      this.clearInput();
      this.vx = this.vy = this.vz = this.speed = 0;
      this.running = this.grounded = false;
      this.supportedHeight = null;
      this.position.y = clamp(this.position.y, this.flightMinY, this.flightMaxY);
      this.state = "air";
      this._updateCamera(0, true);
    } else {
      this.gameMode = value;
      if (wasSpectator) {
        const destination = this._findSafeReturn(this.spectatorReturn ?? this.spawn);
        if (!destination) {
          // Match the authoritative mode immediately, but never resume flight
          // or insert the player inside a completely sealed test world.
          this.safeReturnPending = true;
          this.safeReturnLastClock = performance.now();
          this.safeReturnNextCheck = this.safeReturnLastClock + 1000;
          this.safeReturnWorld = this._returnWorldSignature();
          this.safeReturnFireworks = this.fireworkObstacles;
          this.clearInput();
          this.vx = this.vy = this.vz = this.speed = 0;
          this.running = this.grounded = false;
          this.state = "idle";
          return false;
        }
        this.spectatorReturn = null;
        this.safeReturnPending = false;
        this._placeAt(destination);
      } else this.clearInput();
    }
    return true;
  }

  _rememberSafePosition() {
    if (this.gameMode === "spectator" || !this.grounded) return;
    const saved = this.lastSafePosition ?? (this.lastSafePosition = {});
    saved.x = this.position.x; saved.y = this.position.y; saved.z = this.position.z;
    saved.yaw = this.cameraYaw; saved.pitch = this.pitch; saved.distance = this.distance;
  }

  _returnWorldSignature() {
    return Array.from(this.disabledObstacles).join("|") + ";" + this.dynamicPlayerObstacles.map(obstacle =>
      obstacle.id + ":" + obstacle.minY + ":" + obstacle.maxY + ":" + obstacle.polygon.flat().join(",")).join(";");
  }

  _findSafeReturn(preferred, broad = true) {
    // Recheck the remembered place: another player may have closed a door or
    // placed a firework while the observer was flying. Search nearby before
    // falling back to the normal spawn, never to the current airborne point.
    const clearAt = (x, z, base, outdoors = false) => {
      if (!inBounds(x, z, this.bounds, -PLAYER_RADIUS)) return null;
      const {surface, y} = this._surfaceAt(x, z, outdoors ? Infinity : (base.y ?? this.groundFallback) + STEP_HEIGHT, outdoors);
      if (!surface || !Number.isFinite(y) || (!outdoors && Math.abs(y - (base.y ?? y)) > SNAP_DOWN + .01)) return null;
      if (outdoors && this.indoorRegions.some(region => inBounds(x, z, region.bounds) &&
          exteriorRegionY(region, y) && contains(x, z, region.polygon))) return null;
      const hit = obstacle => obstacle.enabled !== false && verticalHit(y, obstacle) && overlap(x, z, PLAYER_RADIUS, obstacle);
      const statics = this.playerObstacles === this.indexedPlayerObstacles ? this.playerIndex(x, z) : this.playerObstacles;
      for (const obstacle of statics) {
        if (!this.disabledObstacles.has(obstacle.id) && !this.dynamicIds.has(obstacle.id) && hit(obstacle)) return null;
      }
      for (const obstacle of this.dynamicPlayerIndex(x, z)) {
        if (!this.disabledObstacles.has(obstacle.id) && hit(obstacle)) return null;
      }
      // waitForExit only helps an ordinary character walk out of a newly
      // placed box. It must never make that box a legal teleport destination.
      for (const obstacle of this.fireworkObstacles.values()) if (hit(obstacle)) return null;
      return {...base, x, y, z};
    };
    for (const base of [preferred, this.spawn]) {
      for (let ring = 0; ring <= 4; ring++) {
        const count = ring ? 8 : 1;
        for (let i = 0; i < count; i++) {
          const angle = i * Math.PI / 4;
          const x = base.x + Math.cos(angle) * ring * .9;
          const z = base.z + Math.sin(angle) * ring * .9;
          const point = clearAt(x, z, base);
          if (point) return point;
        }
      }
    }
    // These wider searches run only on a mode transition, not during walking.
    for (const waypoint of this.safeReturnWaypoints) {
      const point = clearAt(waypoint.x, waypoint.z, preferred, true);
      if (point) return point;
    }
    if (!broad) return null;
    for (const surface of this.surfaces) {
      if (surface.layered || surface.grade) continue;
      let x = 0, z = 0;
      for (const vertex of surface.polygon) { x += vertex[0]; z += vertex[1]; }
      x /= surface.polygon.length; z /= surface.polygon.length;
      let point = clearAt(x, z, preferred, true);
      if (point) return point;
      for (const vertex of surface.polygon) {
        point = clearAt(vertex[0] * .97 + x * .03, vertex[1] * .97 + z * .03, preferred, true);
        if (point) return point;
      }
    }
    // A deterministic half-metre sweep also finds clear pockets when a broad
    // dynamic closure covers both the saved place and every normal waypoint.
    if (![this.bounds.minX, this.bounds.maxX, this.bounds.minZ, this.bounds.maxZ].every(Number.isFinite)) return null;
    for (let z = this.bounds.minZ + PLAYER_RADIUS + .01; z <= this.bounds.maxZ - PLAYER_RADIUS; z += .5) {
      for (let x = this.bounds.minX + PLAYER_RADIUS + .01; x <= this.bounds.maxX - PLAYER_RADIUS; x += .5) {
        const point = clearAt(x, z, preferred, true);
        if (point) return point;
      }
    }
    return null;
  }

  teleportTo(destination) {
    const { x, z, yaw } = destination;
    if (![x, z, yaw].every(Number.isFinite) || !inBounds(x, z, this.bounds, -PLAYER_RADIUS)) return false;
    const { surface, y } = this._surfaceAt(x, z, Infinity, true);
    if (!surface || !Number.isFinite(y)) return false;
    for (const obstacle of this._playerCandidates(x, z)) {
      if (verticalHit(y, obstacle) && overlap(x, z, PLAYER_RADIUS, obstacle)) return false;
    }
    if (this.safeReturnPending || this.gameMode === "spectator") {
      for (const obstacle of this.fireworkObstacles.values()) {
        if (verticalHit(y, obstacle) && overlap(x, z, PLAYER_RADIUS, obstacle)) return false;
      }
    }
    this._placeAt({ x, y, z, yaw });
    if (this.gameMode === "spectator") this.spectatorReturn = this._findSafeReturn({x, y, z, yaw});
    return true;
  }

  _placeAt(destination) {
    this.safeReturnPending = false;
    this.clearInput();
    const x = destination.x ?? 0;
    const z = destination.z ?? 0;
    const spawnY = destination.y ?? this._outsideFloorAt(x, z);
    const floor = this._floorAt(x, z, spawnY + STEP_HEIGHT);
    this.position.set(x, Math.max(floor, destination.y ?? floor), z);
    this.insideBuilding = false;
    this._refreshIndoor();
    this.yaw = destination.yaw ?? 0;
    this.cameraYaw = this.yaw;
    this.orbitYaw = this.yaw;
    this.pitch = destination.pitch ?? DEFAULT_PITCH;
    this.orbitPitch = this.pitch;
    this.distance = destination.distance ?? DEFAULT_DISTANCE;
    this.renderDistance = this.distance;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.speed = 0;
    this.running = false;
    this.supportedHeight = null;
    this.grounded = this.position.y <= floor + .02;
    this.coyoteTime = this.grounded ? .10 : 0;
    this.state = this.grounded ? "idle" : "air";
    if (this.gameMode === "spectator") { this.grounded = false; this.state = "idle"; }
    this.cameraTarget.set(x, this.position.y + CAMERA_HEIGHT, z);
    this._rememberSafePosition();
    this._updateCamera(0, true);
  }

  _surfaceAt(x, z, ceiling = Infinity, outdoorOnly = false) {
    let best = null;
    let height = -Infinity;
    for (const surface of this.surfaceIndex(x, z)) {
      if ((outdoorOnly && surface.layered) || !inBounds(x, z, surface.bounds)) continue;
      const y = surfaceHeight(surface, x, z);
      if (!Number.isFinite(y) || (surface.layered && y > ceiling + EPSILON)) continue;
      if (y < height - EPSILON || (Math.abs(y - height) <= EPSILON && !surface.layered && best?.layered)) continue;
      if (!contains(x, z, surface.polygon) ||
          surface.holes.some(hole => inBounds(x, z, hole.bounds) && contains(x, z, hole.polygon))) continue;
      height = y;
      best = surface;
    }
    return { y: best ? height : this.groundFallback, surface: best };
  }

  _floorAt(x, z, ceiling = Infinity) {
    return this._surfaceAt(x, z, ceiling).y;
  }

  _outsideFloorAt(x, z) {
    return this._surfaceAt(x, z, Infinity, true).y;
  }

  _refreshIndoor() {
    const { x, y, z } = this.position;
    const margin = this.insideBuilding ? .24 : 0;
    this.insideBuilding = this.indoorRegions.some(region => {
      if (!inBounds(x, z, region.bounds, margin) || !exteriorRegionY(region, y, margin)) return false;
      if (contains(x, z, region.polygon)) return true;
      if (!margin) return false;
      return (nearestEdge(x, z, region.polygon)?.distanceSq ?? Infinity) <= margin * margin;
    });
  }

  _nearbyFeet(x, z, floor = this._floorAt(x, z, this.position.y + STEP_HEIGHT)) {
    const y = this.position.y;
    if (this.grounded && this.supportedHeight !== null) {
      const support = this._landingFloor(x, z, y, floor);
      if (support >= this.supportedHeight - .002) return support;
    }
    if (this.grounded && Math.abs(floor - y) <= STEP_HEIGHT + EPSILON) return floor;
    return y;
  }

  _openPosition(x, z) {
    const y = this.position.y;
    const step = this.grounded ? STEP_HEIGHT : .018;
    const floor = this._floorAt(x, z, y + step);
    if (floor > y + step + EPSILON) return false;
    const feet = this._nearbyFeet(x, z, floor);
    for (const obstacle of this._playerCandidates(x, z)) {
      if (!verticalHit(feet, obstacle)) continue;
      if (obstacle.ceilingOnly) {
        if (contains(x, z, obstacle.polygon)) return false;
      } else if (overlap(x, z, PLAYER_RADIUS - .002, obstacle)) return false;
    }
    return true;
  }

  _moveOnGround(dx, dz) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const oldX = this.position.x;
    const oldZ = this.position.z;
    const targetX = clamp(oldX + dx, minX + PLAYER_RADIUS, maxX - PLAYER_RADIUS);
    const targetZ = clamp(oldZ + dz, minZ + PLAYER_RADIUS, maxZ - PLAYER_RADIUS);
    const point = {x: targetX, z: targetZ};
    for (let pass = 0; pass < 3; pass += 1) {
      const feet = this._nearbyFeet(point.x, point.z);
      let corrected = false;
      for (const obstacle of this._playerCandidates(point.x, point.z, point)) {
        if (obstacle.ceilingOnly || !verticalHit(feet, obstacle)) continue;
        const push = circlePush(point.x, point.z, obstacle, oldX, oldZ);
        if (!push) continue;
        point.x = clamp(point.x + push.x, minX + PLAYER_RADIUS, maxX - PLAYER_RADIUS);
        point.z = clamp(point.z + push.z, minZ + PLAYER_RADIUS, maxZ - PLAYER_RADIUS);
        corrected = true;
      }
      if (!corrected) break;
    }
    const {x, z} = point;
    if (this._openPosition(x, z)) {
      this.position.x = x;
      this.position.z = z;
      return;
    }
    // An abrupt rise blocks forward motion while retaining the open lateral component.
    const axes = Math.abs(dx) > Math.abs(dz)
      ? [[targetX, oldZ], [oldX, targetZ]] : [[oldX, targetZ], [targetX, oldZ]];
    for (const [axisX, axisZ] of axes) {
      if (this._openPosition(axisX, axisZ)) {
        this.position.x = axisX;
        this.position.z = axisZ;
        return;
      }
    }
  }

  _ceilingAt(oldFeet, newFeet) {
    let highestAllowed = newFeet;
    const headBelow = oldFeet + PLAYER_HEIGHT - .015;
    const headAbove = newFeet + PLAYER_HEIGHT;
    const { x, z } = this.position;
    for (const obstacle of this._playerCandidates(x, z)) {
      if (obstacle.minY >= headBelow && obstacle.minY < headAbove
          && overlap(x, z, PLAYER_RADIUS, obstacle)) {
        highestAllowed = Math.min(highestAllowed, Math.max(oldFeet, obstacle.minY - PLAYER_HEIGHT));
      }
    }
    return highestAllowed;
  }

  _landingFloor(x, z, feet, ground) {
    let height = ground;
    for (const obstacle of this.supportIndex(x, z)) {
      if (this.disabledObstacles.has(obstacle.id) || this.dynamicIds.has(obstacle.id) || obstacle.enabled === false) continue;
      if (obstacle.maxY <= height || obstacle.maxY > feet + .002
          || !inBounds(x, z, obstacle.bounds)) continue;
      if (contains(x, z, obstacle.polygon)) height = obstacle.maxY;
    }
    if (this.fireworkIndex) {
      for (const box of this.fireworkIndex(x, z)) {
        if (!box.waitForExit && box.maxY > height && box.maxY <= feet + .002 && inBounds(x, z, box.bounds)) {
          height = box.maxY;
        }
      }
    }
    return height;
  }

  _step(dt, desiredX, desiredZ) {
    this.coyoteTime = this.grounded ? .10 : Math.max(0, this.coyoteTime - dt);
    if (this.jumpBuffer > 0 && this.coyoteTime > 0) {
      this.vy = JUMP_SPEED;
      this.grounded = false;
      this.jumpBuffer = 0;
      this.coyoteTime = 0;
    }
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    const acceleration = this.grounded ? 13.5 : 4.5;
    this.vx = approach(this.vx, desiredX, acceleration, dt);
    this.vz = approach(this.vz, desiredZ, acceleration, dt);
    if (Math.hypot(this.vx, this.vz) > .0001) this._moveOnGround(this.vx * dt, this.vz * dt);

    const { x, y, z } = this.position;
    const ground = this._floorAt(x, z, y + (this.grounded ? STEP_HEIGHT : FLOOR_EPSILON));
    // A jump can clear a planter lip, but walking still meets its side wall.
    const floor = this.vy - GRAVITY * dt <= 0 ? this._landingFloor(x, z, y, ground) : ground;
    if (this.grounded && floor >= this.position.y - SNAP_DOWN) {
      this.position.y = floor;
      this.supportedHeight = floor > ground + .002 ? floor : null;
      this.vy = 0;
      return;
    }
    this.grounded = false;
    this.supportedHeight = null;
    this.vy -= GRAVITY * dt;
    let nextY = this.position.y + this.vy * dt;
    if (this.vy > 0) {
      const cap = this._ceilingAt(this.position.y, nextY);
      if (cap < nextY) {
        nextY = cap;
        this.vy = 0;
      }
    }
    if (this.vy <= 0 && nextY <= floor) {
      this.position.y = floor;
      this.vy = 0;
      this.grounded = true;
      this.supportedHeight = floor > ground + .002 ? floor : null;
      return;
    }
    this.position.y = nextY;
  }

  _terrainCameraLimit(pivot, dx, dy, dz, distance, near) {
    // The original twelve ground samples can only shorten this ray if an outdoor
    // surface reaches it. Use a conservative upper bound over every traversed cell.
    const lowY = Math.min(pivot.y, pivot.y + dy);
    let highest = this.groundFallback;
    for (const surface of this.outdoorIndex(pivot.x, pivot.z, pivot.x + dx, pivot.z + dz)) {
      if (surface.top > highest) highest = surface.top;
    }
    if (lowY >= highest + .20) return distance;
    for (let i = 1; i <= 12; i += 1) {
      const t = i / 12;
      const x = pivot.x + dx * t;
      const z = pivot.z + dz * t;
      if (pivot.y + dy * t < this._outsideFloorAt(x, z) + .20) {
        return Math.max(near, distance * (i - 1) / 12);
      }
    }
    return distance;
  }

  _updateCamera(dt, immediate = false) {
    if (this.gameMode === "spectator") { this._updateSpectatorCamera(dt, immediate); return; }
    this._refreshIndoor();
    const indoor = this.insideBuilding;
    const turn = immediate ? 1 : 1 - Math.exp(-23 * dt);
    this.orbitYaw += shortestAngle(this.orbitYaw, this.cameraYaw) * turn;
    const pitch = indoor ? clamp(this.pitch, -.14, .57) : this.pitch;
    this.orbitPitch += (pitch - this.orbitPitch) * turn;
    const { x, y, z } = this.position;
    const horizontal = Math.cos(this.orbitPitch);
    const ux = -Math.sin(this.orbitYaw) * horizontal;
    const uy = Math.sin(this.orbitPitch);
    const uz = Math.cos(this.orbitYaw) * horizontal;
    const distance = indoor ? Math.min(this.distance, INDOOR_CAMERA_DISTANCE) : this.distance;
    // Looking up raises the target so the orbit can keep its third-person distance above the ground.
    const lookHeight = indoor ? CAMERA_HEIGHT : Math.max(CAMERA_HEIGHT, .35 - uy * distance);
    const pivot = this.cameraTarget;
    pivot.set(
      immediate ? x : approach(pivot.x, x, 17, dt),
      immediate ? y + lookHeight : approach(pivot.y, y + lookHeight, 13, dt),
      immediate ? z : approach(pivot.z, z, 17, dt),
    );
    const near = indoor ? INDOOR_CAMERA_NEAR : CAMERA_NEAR;
    const padding = indoor ? INDOOR_CAMERA_PADDING : CAMERA_PADDING;
    const dx = ux * distance, dy = uy * distance, dz = uz * distance;
    let hit = 1;
    for (const obstacle of this._cameraCandidates(pivot.x, pivot.z, pivot.x + dx, pivot.z + dz)) {
      hit = rayObstacle(pivot.x, pivot.y, pivot.z, dx, dy, dz, obstacle, hit);
    }
    const obstacleLimit = hit < 1 ? Math.max(near, hit * distance - padding) : distance;
    const limit = Math.min(obstacleLimit, this._terrainCameraLimit(pivot, dx, dy, dz, distance, near));
    this.renderDistance = immediate || limit < this.renderDistance ? limit
      : approach(this.renderDistance, limit, 7, dt);
    this.camera.position.set(
      pivot.x + ux * this.renderDistance,
      pivot.y + uy * this.renderDistance,
      pivot.z + uz * this.renderDistance,
    );
    this.camera.lookAt(pivot.x, pivot.y, pivot.z);
  }

  update(delta) {
    const dt = clamp(delta || 0, 0, .075);
    if (this.safeReturnPending) {
      this.clearInput();
      const clock = performance.now();
      if (clock >= this.safeReturnNextCheck || clock < this.safeReturnLastClock) {
        this.safeReturnNextCheck = clock + 1000;
        const signature = this._returnWorldSignature();
        const broad = signature !== this.safeReturnWorld || this.safeReturnFireworks !== this.fireworkObstacles;
        this.safeReturnWorld = signature; this.safeReturnFireworks = this.fireworkObstacles;
        const destination = this._findSafeReturn(this.spectatorReturn ?? this.spawn, broad);
        if (destination) { this.spectatorReturn = null; this._placeAt(destination); }
      }
      this.safeReturnLastClock = clock;
      if (dt > 0) this._updateCamera(dt);
      return;
    }
    if (dt <= 0) return;
    if (this.gameMode === "spectator") { this._updateSpectator(dt); return; }
    const mobile = this.enabled ? this.getMobileInput() : null;
    const held = (...codes) => this.enabled && codes.some(code => this.keys.has(code));
    const right = Number(held("KeyD", "ArrowRight")) - Number(held("KeyA", "ArrowLeft"));
    const forward = Number(held("KeyW", "ArrowUp")) - Number(held("KeyS", "ArrowDown"));
    const inputX = right + (Number(mobile?.moveX) || 0);
    const inputY = forward + (Number(mobile?.moveY) || 0);
    const magnitude = Math.max(1, Math.hypot(inputX, inputY));
    this.running = held("ShiftLeft", "ShiftRight") || Boolean(mobile?.run);
    if (mobile?.jump && !this.mobileJumpHeld) this.jumpBuffer = .15;
    this.mobileJumpHeld = Boolean(mobile?.jump);
    const speed = this.running ? RUN_SPEED : WALK_SPEED;
    const sine = Math.sin(this.orbitYaw);
    const cosine = Math.cos(this.orbitYaw);
    const desiredX = (cosine * inputX + sine * inputY) * speed / magnitude;
    const desiredZ = (sine * inputX - cosine * inputY) * speed / magnitude;
    const x = this.position.x;
    const z = this.position.z;
    const steps = Math.ceil(dt * 90);
    for (let step = 0; step < steps; step += 1) this._step(dt / steps, desiredX, desiredZ);
    const dx = this.position.x - x;
    const dz = this.position.z - z;
    this.speed = Math.hypot(dx, dz) / dt;
    if (this.speed > .11) {
      this.yaw += shortestAngle(this.yaw, Math.atan2(dx, -dz)) * (1 - Math.exp(-16 * dt));
    }
    this.state = this.grounded ? (this.speed > .11 ? (this.running ? "run" : "walk") : "idle") : "air";
    this._updateCamera(dt);
    this._rememberSafePosition();
  }

  _updateSpectatorCamera(dt, immediate = false) {
    this._refreshIndoor();
    const turn = immediate ? 1 : 1 - Math.exp(-23 * dt);
    this.orbitYaw += shortestAngle(this.orbitYaw, this.cameraYaw) * turn;
    this.orbitPitch += (this.pitch - this.orbitPitch) * turn;
    const {x, y, z} = this.position;
    const eye = y + CAMERA_HEIGHT, horizontal = Math.cos(this.orbitPitch);
    this.cameraTarget.set(x, eye, z);
    this.renderDistance = 0;
    this.camera.position.set(x, eye, z);
    this.camera.lookAt(x + Math.sin(this.orbitYaw) * horizontal,
      eye - Math.sin(this.orbitPitch), z - Math.cos(this.orbitYaw) * horizontal);
  }

  _updateSpectator(dt) {
    const mobile = this.enabled ? this.getMobileInput() : null;
    const held = (...codes) => this.enabled && codes.some(code => this.keys.has(code));
    const inputX = Number(held("KeyD", "ArrowRight")) - Number(held("KeyA", "ArrowLeft")) + (Number(mobile?.moveX) || 0);
    const inputY = Number(held("KeyW", "ArrowUp")) - Number(held("KeyS", "ArrowDown")) + (Number(mobile?.moveY) || 0);
    const vertical = Number(held("Space") || mobile?.jump === true) - Number(held("KeyC") || mobile?.descend === true);
    const magnitude = Math.max(1, Math.hypot(inputX, inputY, vertical));
    this.running = held("ShiftLeft", "ShiftRight") || Boolean(mobile?.run);
    const speed = (this.running ? FLIGHT_FAST_SPEED : FLIGHT_SPEED) / magnitude;
    const sine = Math.sin(this.orbitYaw), cosine = Math.cos(this.orbitYaw);
    const x = this.position.x, y = this.position.y, z = this.position.z;
    this.position.set(
      clamp(x + (cosine * inputX + sine * inputY) * speed * dt, this.bounds.minX + .1, this.bounds.maxX - .1),
      clamp(y + vertical * speed * dt, this.flightMinY, this.flightMaxY),
      clamp(z + (sine * inputX - cosine * inputY) * speed * dt, this.bounds.minZ + .1, this.bounds.maxZ - .1));
    this.speed = Math.hypot(this.position.x - x, this.position.y - y, this.position.z - z) / dt;
    this.vx = this.vy = this.vz = 0;
    this.grounded = false; this.supportedHeight = null;
    this.jumpBuffer = this.coyoteTime = 0; this.mobileJumpHeld = false;
    this.state = this.speed > .05 ? "air" : "idle"; this.yaw = this.orbitYaw;
    this._updateSpectatorCamera(dt);
  }

  dispose() {
    this.exitPointerLock();
    this.clearInput();
    for (const [target, type, callback, options] of this.listeners) {
      target?.removeEventListener(type, callback, options);
    }
    this.listeners.length = 0;
  }
}
