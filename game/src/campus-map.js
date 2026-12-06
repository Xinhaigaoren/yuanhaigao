const surfaceColors = {
    road: '#a5afa6', path: '#e4ddc9', plaza: '#ddc7b1', pitch_apron: '#c7c7ad',
    court_apron: '#d3b5a4', dirt: '#dfcbb0', planting: '#96b097',
    axis_sidewalk: '#e7e3cd', forecourt: '#e1d8c5',
};

const summerPalette = {
    background:'#d7e0d4', boundary:'#b9c9ac', boundaryStroke:'#93a892',
    defaultSurface:'#bfccb2', surfaces:surfaceColors, roadBorder:'#9d9d90',
    mainRoute:'#ded8c9', minorRoute:'#e9e5d6', track:'#c58e77', trackStroke:'#aa7967',
    sports:'#83a590', sportsStroke:'#edf1da', midline:'#e5ecd7',
    roof:'#82969b', buildingStroke:'#566e72', buildingText:'#173237', stairs:'#688066', snowEdge:null,
};
const seasonPalettes = {
    summer:summerPalette,
    spring:{...summerPalette, background:'#dce6d6', boundary:'#c1d6ad', boundaryStroke:'#96ad87',
        defaultSurface:'#c5d4b6', surfaces:{...surfaceColors, planting:'#a4c48c'}, sports:'#8db49a'},
    autumn:{...summerPalette, background:'#dedacd', boundary:'#c9c7a8', boundaryStroke:'#a5a184',
        defaultSurface:'#ccc8ad', surfaces:{...surfaceColors, planting:'#b9ae78', dirt:'#dbcaaf'},
        sports:'#95a38b', roof:'#879497'},
    winter:{...summerPalette, background:'#e3e9e7', boundary:'#d8e0d8', boundaryStroke:'#aabbb4',
        defaultSurface:'#dce3d8', surfaces:{...surfaceColors, road:'#a8b2ad', path:'#d8dcd2',
            plaza:'#e5edf0', pitch_apron:'#e2ebed', court_apron:'#e2ebed', dirt:'#e0e8e7',
            planting:'#e4e9df', axis_sidewalk:'#dce2df', forecourt:'#e4ecee'},
        mainRoute:'#c4cece', minorRoute:'#dce4e2', track:'#d8e2e5', trackStroke:'#a4b4b8',
        sports:'#dce7e8', sportsStroke:'#aabdc0', midline:'#9fafb3',
        roof:'#c6d0d1', buildingStroke:'#71858b', stairs:'#788b83', snowEdge:'#f2f5ed'},
};
const mapSeasons = new Set(Object.keys(seasonPalettes));

// A pure palette lookup keeps both map sizes on the same resolved season.
export function mapSeasonPalette(season = 'summer') {
    return seasonPalettes[mapSeasons.has(season) ? season : 'summer'];
}

function center(points) {
    const total = points.reduce(([x, y], point) => [x + point[0], y + point[1]], [0, 0]);
    return total.map(value => value / points.length);
}

function destinations(world, plan) {
    const jinxi = plan.buildings.find(building => building.id === 'south_long');
    return ['west_field', 'plaza', 'jinxi', 'courts', 'east_track'].flatMap(id => {
        const waypoint = world.waypoints.find(item => item.id === id);
        if (!waypoint) return [];
        if (id !== 'jinxi') return [waypoint];
        let yaw = waypoint.yaw ?? Math.PI;
        if (jinxi?.footprint.length) {
            const [px, py] = center(jinxi.footprint);
            const x = (px - plan.origin_px[0]) * plan.meters_per_pixel;
            const z = (py - plan.origin_px[1]) * plan.meters_per_pixel;
            yaw = Math.atan2(x - waypoint.x, waypoint.z - z);
        }
        return [{ ...waypoint, name: '金曦楼前', yaw }];
    });
}

function createProjection(bounds, plan, w, h, mini) {
    const { minX, maxX, minZ, maxZ } = bounds;
    const padX = mini ? 2 : 12, padY = mini ? 1.5 : 24;
    const scale = Math.min((w - 2 * padX) / (maxX - minX), (h - 2 * padY) / (maxZ - minZ));
    const left = (w - (maxX - minX) * scale) / 2;
    const top = (h - (maxZ - minZ) * scale) / 2;
    const world = (x, z) => [left + (x - minX) * scale, top + (z - minZ) * scale];
    const pixel = ([x, y]) => world((x - plan.origin_px[0]) * plan.meters_per_pixel, (y - plan.origin_px[1]) * plan.meters_per_pixel);
    return { scale, world, pixel };
}

function drawPlan(ctx, plan, project, w, h, mini, season) {
    const palette = mapSeasonPalette(season);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    function path(points, close) {
        ctx.beginPath();
        points.forEach((point, i) => {
            const [x, y] = project.pixel(point);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        if (close) ctx.closePath();
    }
    function area(points, fill, stroke) {
        if (!points?.length) return;
        path(points, true);
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = mini ? .5 : 1;
            ctx.stroke();
        }
    }
    function line(points, color, width) {
        path(points, false);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
    }
    area(plan.boundary, palette.boundary, palette.boundaryStroke);
    for (const surface of plan.surfaces) {
        const snowyEdge = palette.snowEdge && ['plaza','pitch_apron','court_apron','forecourt'].includes(surface.kind);
        area(surface.polygon, palette.surfaces[surface.kind] || palette.defaultSurface, snowyEdge ? palette.snowEdge : null);
    }
    for (const route of plan.routes || []) {
        if (!route.points?.length) continue;
        const main = route.kind === 'main';
        const width = Math.max(mini ? .6 : 1.2, route.width_m * project.scale);
        if (!mini && main) line(route.points, palette.roadBorder, width + 1.2);
        line(route.points, main ? palette.mainRoute : palette.minorRoute, width);
    }
    const sport = plan.sports || {};
    area(sport.track?.outer, palette.track, palette.trackStroke);
    for (const quad of [sport.west_pitch, sport.east_pitch, ...(sport.basketball || []), ...(sport.practice || [])]) {
        if (quad?.length !== 4) continue;
        area(quad, palette.sports, mini ? null : palette.sportsStroke);
        if (!mini) {
            const midA = center([quad[0], quad[3]]);
            const midB = center([quad[1], quad[2]]);
            // The halfway line crosses the longer pair of sidelines.
            const edgeA = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]);
            const edgeB = Math.hypot(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]);
            const midline = edgeA < edgeB ? [midA, midB] : [center([quad[0], quad[1]]), center([quad[2], quad[3]])];
            line(midline, palette.midline, .85);
        }
    }
    for (const building of plan.buildings) {
        area(building.footprint, palette.roof, palette.buildingStroke);
        if (!mini && w >= 440 && ['north_hall', 'south_long'].includes(building.id)) {
            const [x, y] = project.pixel(center(building.footprint));
            ctx.font = '600 10px "Microsoft YaHei",sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = palette.buildingText;
            ctx.fillText(building.name, x, y);
        }
    }
    if (!mini) {
        ctx.fillStyle = palette.stairs;
        for (const point of plan.stair_markers || []) {
            const [x, y] = project.pixel(point);
            for (let i = -1; i <= 1; i++) ctx.fillRect(x - 2, y + i * 1.5, 4, 1);
        }
    }
}

function createMapCanvas(canvas, bounds, plan, mini, onLayout, getSeason) {
    const ctx = canvas.getContext('2d');
    const background = document.createElement('canvas');
    let projection, width = 0, height = 0, pixelRatio = 0;
    let lastX, lastZ, lastYaw;
    let arrowX = 0, arrowY = 0, arrowRadius = 0;
    let renderedSeason;
    const size = mini ? 4.5 : 9;
    const stroke = mini ? 1.8 : 3;
    return (position, yaw, force = false) => {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        const resized = w !== width || h !== height || dpr !== pixelRatio;
        const season = getSeason();
        const paletteChanged = season !== renderedSeason;
        if (resized || paletteChanged) {
            width = w;
            height = h;
            pixelRatio = dpr;
            if (resized) {
                canvas.width = background.width = Math.round(w * dpr);
                canvas.height = background.height = Math.round(h * dpr);
                projection = createProjection(bounds, plan, w, h, mini);
                onLayout?.(projection);
            }
            const bg = background.getContext('2d');
            bg.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawPlan(bg, plan, projection, w, h, mini, season);
            renderedSeason = season;
        } else if (!force && position.x === lastX && position.z === lastZ && yaw === lastYaw) return;
        lastX = position.x;
        lastZ = position.z;
        lastYaw = yaw;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // Fractional CSS scaling can leave a partially covered border pixel.
        // Preserve its original source-over compositing on every repaint.
        if (resized || paletteChanged || force || canvas.width > w * dpr || canvas.height > h * dpr) {
            ctx.drawImage(background, 0, 0);
        } else {
            // Only the previous arrow disturbed the cached map. Copy whole device pixels.
            const left = Math.max(0, arrowX - arrowRadius), top = Math.max(0, arrowY - arrowRadius);
            const dw = Math.min(canvas.width, arrowX + arrowRadius + 1) - left;
            const dh = Math.min(canvas.height, arrowY + arrowRadius + 1) - top;
            if (dw > 0 && dh > 0) ctx.drawImage(background, left, top, dw, dh, left, top, dw, dh);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const [x, y] = projection.world(position.x, position.z);
        arrowX = Math.floor(x * dpr);
        arrowY = Math.floor(y * dpr);
        arrowRadius = Math.ceil((1.1 * size + stroke / 2) * dpr) + 2;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(yaw);
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.lineTo(.72 * size, .78 * size);
        ctx.lineTo(0, .48 * size);
        ctx.lineTo(-.72 * size, .78 * size);
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#fff8df';
        ctx.lineWidth = stroke;
        ctx.stroke();
        ctx.fillStyle = '#b24d18';
        ctx.fill();
        ctx.restore();
    };
}

export function createCampusMap({ world, plan, controller, onRequestOpen, onRequestClose, onTeleport }) {
    const get = id => document.getElementById(id);
    const open = get('campus-map-open'), close = get('campus-map-close');
    const overlay = get('campus-map-overlay'), message = get('campus-map-message');
    const mini = get('campus-mini-canvas'), full = get('campus-atlas-canvas');
    const place = get('place'), location = get('campus-map-location');
    const list = get('campus-map-list'), pins = get('campus-map-pins');
    const points = destinations(world, plan);
    const events = new AbortController();
    let currentFloor = null;
    let currentSeason = 'summer';

    const pinButtons = points.map((point, index) => {
        const number = String(index + 1);
        const pin = document.createElement('button');
        const label = document.createElement('span');
        label.textContent = number;
        pin.append(label);
        const row = document.createElement('button');
        const badge = document.createElement('b');
        badge.textContent = number;
        badge.setAttribute('aria-hidden', 'true');
        const destination = document.createElement('span');
        destination.textContent = point.name;
        const activity = {courts:'篮筐前可练习投篮', jinxi:'二层 204 教室可写板书'}[point.id];
        if (activity) {
            const description = document.createElement('small');
            description.textContent = activity;
            destination.append(description);
        }
        row.append(badge, destination);
        pin.className = 'campus-atlas-pin';
        row.className = 'campus-atlas-destination';
        for (const button of [pin, row]) {
            button.type = 'button';
            button.dataset.waypoint = point.id;
            button.setAttribute('aria-label', '传送到' + point.name + (activity ? '，' + activity : ''));
            button.addEventListener('click', () => {
                if (overlay.hidden) return;
                if (!controller.teleportTo(point)) {
                    message.textContent = '这里暂时无法落脚，请选择其他地点。';
                    message.hidden = false;
                    return;
                }
                draw(null);
                onTeleport?.(point);
                onRequestClose();
            }, { signal: events.signal });
        }
        pin.title = point.name;
        pins.append(pin);
        list.append(row);
        return pin;
    });
    const drawMini = createMapCanvas(mini, world.bounds, plan, true, null, () => currentSeason);
    const drawFull = createMapCanvas(full, world.bounds, plan, false, projection => {
        points.forEach((point, index) => {
            const [x, y] = projection.world(point.x, point.z);
            pinButtons[index].style.left = x + 'px';
            pinButtons[index].style.top = y + 'px';
        });
    }, () => currentSeason);
    function draw(floor, forceFull = false) {
        if (arguments.length) currentFloor = floor ?? null;
        const { position, yaw } = controller;
        drawMini(position, yaw);
        if (!overlay.hidden) drawFull(position, yaw, forceFull);
        let name = currentFloor?.name;
        if (!name) {
            let nearest = 90;
            for (const marker of world.waypoints) {
                const distance = Math.hypot(position.x - marker.x, position.z - marker.z);
                if (distance < nearest) { nearest = distance; name = marker.name; }
            }
        }
        name ||= '校园';
        if (place.textContent !== name) place.textContent = name;
        if (location.textContent !== name) location.textContent = name;
    }
    open.addEventListener('click', onRequestOpen, { signal: events.signal });
    close.addEventListener('click', onRequestClose, { signal: events.signal });
    const observer = new ResizeObserver(() => draw());
    observer.observe(mini);
    observer.observe(full);
    return {
        draw,
        getSeason: () => currentSeason,
        setSeason(value) {
            const selected = typeof value === 'string' ? value : value?.resolvedSeason || value?.season;
            const next = mapSeasons.has(selected) ? selected : 'summer';
            if (next === currentSeason) return false;
            currentSeason = next;
            draw();
            return true;
        },
        setOpen(value) {
            overlay.hidden = !value;
            open.setAttribute('aria-expanded', String(value));
            message.hidden = true;
            if (value) {
                draw(currentFloor, true);
                close.focus({ preventScroll: true });
            }
        },
        destroy() {
            observer.disconnect();
            events.abort();
            pins.replaceChildren();
            list.replaceChildren();
        },
    };
}
