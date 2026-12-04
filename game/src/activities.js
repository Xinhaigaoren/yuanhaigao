import * as THREE from 'three';

// The exported court hoops are 2.96 m in front of their post, 3 m above its base.
function readHoops(world) {
    const courts = new Map();
    for (const post of world.obstacles) {
        const match = /^basketball_post_(\d+)_(-?1)$/.exec(post.id);
        if (!match) continue;
        const center = post.polygon.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);
        const point = {x:center[0] / post.polygon.length, z:center[1] / post.polygon.length, y:post.minY};
        if (!courts.has(match[1])) courts.set(match[1], []);
        courts.get(match[1])[match[2] === '-1' ? 0 : 1] = point;
    }
    const hoops = [];
    for (const [court, ends] of courts) {
        if (!ends[0] || !ends[1]) continue;
        for (const [i, post] of ends.entries()) {
            const other = ends[1-i], span = Math.hypot(other.x-post.x, other.z-post.z);
            if (!span) continue;
            const dx = (other.x-post.x) / span, dz = (other.z-post.z) / span;
            hoops.push({id:'basket-' + court + '-' + i, name: court + ' 号篮球场',
                x:post.x + dx*2.96, y:post.y + 3, z:post.z + dz*2.96, dx, dz});
        }
    }
    return hoops;
}

function shootingDistance(hoop, position) {
    const x = position.x - hoop.x, z = position.z - hoop.z;
    if (Math.abs(position.y + 3 - hoop.y) > 1.35 || x*hoop.dx + z*hoop.dz < .8) return Infinity;
    const distance = x*x + z*z;
    return distance >= 2.25 && distance <= 90.25 ? distance : Infinity;
}

function makeBall() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ink = canvas.getContext('2d');
    ink.fillStyle = '#ce632b';
    ink.fillRect(0, 0, 256, 128);
    ink.strokeStyle = '#452c24';
    ink.lineWidth = 2;
    ink.beginPath();
    for (const x of [0, 64, 128, 192, 256]) { ink.moveTo(x, 0); ink.lineTo(x, 128); }
    for (const sign of [-1, 1]) {
        for (let x = 0; x <= 256; x += 2) {
            const y = 64 + sign * (14 + 29 * Math.cos(x * Math.PI / 128));
            if (!x) ink.moveTo(x, y);
            else ink.lineTo(x, y);
        }
    }
    ink.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 12),
        new THREE.MeshStandardMaterial({map:texture, roughness:.88}));
    ball.name = 'PracticeBasketball';
    return ball;
}

const board = {x:45.012, y:10.622, z:33.806, nx:.999211, nz:.039704, floor:9.02};
const boardKey = 'yhg.blackboard.204.v1';
const boardId = 'blackboard-204';
function cleanNote(value) {
    return Array.from(value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, 32).join('');
}
function nearBoard(p) {
    const x = p.x - board.x, z = p.z - board.z;
    const front = x*board.nx + z*board.nz;
    return Math.abs(p.y-board.floor) <= .7 && front > .1 && front <= 3.2 &&
        Math.abs(z*board.nx - x*board.nz) <= 2.55;
}

function createChalkboard(scene, controller, requestOpen, announce, sendRoomNote) {
    let note = '', chalk = null;
    try { note = cleanNote(localStorage.getItem(boardKey) || ''); } catch { /* Play without storage. */ }
    let soloNote = note, inRoom = false, saving = false;
    const dialog = document.createElement('dialog');
    dialog.id = 'activity-board';
    dialog.setAttribute('aria-labelledby', 'activity-board-title');
    dialog.innerHTML = `<form>
        <label for="board-note" id="activity-board-title">204 教室黑板</label>
        <input id="board-note" type="text" placeholder="写一句板书" aria-describedby="board-help" autocomplete="off" maxlength="64">
        <p id="board-help">最多 32 个字，保存在本机。</p>
        <div class="board-actions"><button type="button" id="board-erase">擦掉板书</button>
        <button type="button" id="board-close">返回</button><button type="button" id="board-save">写到黑板</button></div>
    </form>`;
    document.getElementById('game').append(dialog);
    const input = dialog.querySelector('input'), erase = dialog.querySelector('#board-erase');
    function paint() {
        if (!note) { if (chalk) chalk.visible = false; return; }
        if (!chalk) {
            const canvas = document.createElement('canvas');
            canvas.width = 1024;
            canvas.height = 256;
            const texture = new THREE.CanvasTexture(canvas);
            texture.colorSpace = THREE.SRGBColorSpace;
            const material = new THREE.MeshBasicMaterial({map:texture, transparent:true, depthWrite:false, toneMapped:false});
            chalk = new THREE.Mesh(new THREE.PlaneGeometry(4.42, .97), material);
            chalk.name = 'Room204Chalk';
            chalk.position.set(board.x + .04*board.nx, board.y, board.z + .04*board.nz);
            chalk.rotation.y = Math.atan2(board.nx, board.nz);
            scene.add(chalk);
        }
        const texture = chalk.material.map, ctx = texture.image.getContext('2d');
        ctx.clearRect(0, 0, 1024, 256);
        ctx.font = '58px "KaiTi", "STKaiti", "Noto Sans CJK SC", sans-serif';
        ctx.fillStyle = '#efeeda';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        let line = '';
        const lines = [];
        for (const char of note) {
            if (line && ctx.measureText(line + char).width > 985) { lines.push(line); line = ''; }
            line += char;
        }
        lines.push(line);
        lines.forEach((text, i) => ctx.fillText(text, 512, 128 + 78 * (i - (lines.length-1)/2)));
        texture.needsUpdate = true;
    }
    function update() {
        if (!note) return;
        const p = controller.position;
        const inView = Math.abs(p.y-board.floor) < 1.9 && Math.abs(p.x-board.x) < 19 && Math.abs(p.z-board.z) < 10;
        if (inView && !chalk) paint();
        if (chalk) chalk.visible = inView;
    }
    async function save(value) {
        if (saving) return;
        const text = cleanNote(value);
        if (inRoom) {
            saving = true;
            try {
                if (!await sendRoomNote(text) || !inRoom) return;
            } finally { saving = false; }
        } else {
            note = soloNote = text;
            try {
                if (note) localStorage.setItem(boardKey, note);
                else localStorage.removeItem(boardKey);
            } catch { /* The note still belongs to this play session. */ }
            paint();
            update();
        }
        if (dialog.open) requestOpen(false);
        announce(text ? '板书已写好' : '黑板已擦净');
    }
    function setRoomNote(text) {
        const shared = typeof text === 'string';
        if (inRoom !== shared && dialog.open) requestOpen(false);
        inRoom = shared;
        const next = shared ? cleanNote(text) : soloNote;
        dialog.querySelector('#board-help').textContent = shared ? '最多 32 个字，房间里的同学都能看到。' : '最多 32 个字，保存在本机。';
        if (note === next) return false;
        note = next;
        erase.disabled = !note;
        paint();
        update();
        return true;
    }
    function limitText() {
        const chars = Array.from(input.value);
        if (chars.length > 32) input.value = chars.slice(0, 32).join('');
    }
    let composing = false, lastComposition = -Infinity;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => {
        composing = false;
        lastComposition = performance.now();
        limitText();
    });
    input.addEventListener('input', event => { if (!event.isComposing && !composing) limitText(); });
    // Some mobile keyboards also submit the form on the Enter that accepts an IME candidate.
    // Keep that key available to the IME and ignore the associated implicit submit.
    input.addEventListener('keydown', event => {
        if (event.isComposing || event.keyCode === 229) lastComposition = performance.now();
    });
    dialog.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        if (!composing && performance.now()-lastComposition > 80) save(input.value);
    });
    dialog.querySelector('#board-save').addEventListener('click', () => { input.blur(); save(input.value); });
    erase.addEventListener('click', () => save(''));
    dialog.querySelector('#board-close').addEventListener('click', () => requestOpen(false));
    dialog.addEventListener('cancel', event => { event.preventDefault(); requestOpen(false); });
    return {update, setRoomNote, setOpen(open) {
        if (open && !dialog.open) {
            composing = false;
            lastComposition = -Infinity;
            erase.disabled = !note;
            input.value = note;
            dialog.showModal();
            input.focus({preventScroll:true});
        } else if (!open && dialog.open) {
            input.blur();
            dialog.close();
        }
    }};
}

export function createCampusActivities({scene, controller, world, onRequestBoard, sendRoomNote}) {
    const hoops = readHoops(world), hud = document.getElementById('hud');
    const meter = document.createElement('div');
    meter.id = 'shot-meter';
    meter.hidden = true;
    meter.innerHTML = '<span>指针进入绿色区时出手</span><i><b></b></i>';
    const pointer = meter.querySelector('b');
    const toast = document.createElement('div');
    toast.id = 'activity-result';
    toast.setAttribute('role','status');
    toast.hidden = true;
    hud.append(meter, toast);
    let toastTimer, shot = null, ball = null, attempts = 0, goals = 0;
    function announce(message) {
        clearTimeout(toastTimer);
        toast.textContent = message;
        toast.hidden = false;
        toastTimer = setTimeout(() => { toast.hidden = true; }, 2400);
    }
    const blackboard = createChalkboard(scene, controller, onRequestBoard, announce, sendRoomNote);
    function candidate() {
        if (shot) return shot.phase === 'aim' && Number.isFinite(shootingDistance(shot.hoop, controller.position))
            ? {id:shot.hoop.id, kind:'basket', action:'出手', name:shot.hoop.name} : null;
        const p = controller.position;
        if (nearBoard(p)) return {id:boardId, kind:'board', action:'写板书', name:'204 教室黑板'};
        let nearest = null, best = Infinity;
        for (const hoop of hoops) {
            const distance = shootingDistance(hoop, p);
            if (distance < best) { best = distance; nearest = hoop; }
        }
        return nearest ? {id:nearest.id, kind:'basket', action:'准备投篮', name:nearest.name} : null;
    }
    function endShot() {
        if (shot?.previousDistance != null && controller.distance === 5.5) controller.setDistance(shot.previousDistance);
        shot = null;
        if (ball) ball.visible = false;
        meter.hidden = true;
    }
    function holdBall() {
        const p = controller.position, dx = shot.hoop.x-p.x, dz = shot.hoop.z-p.z, len = Math.hypot(dx,dz);
        ball.position.set(p.x + .46*dx/len, p.y + .88, p.z + .46*dz/len);
    }
    function interact(id) {
        const target = candidate();
        if (!target || target.id !== id) return false;
        if (id === boardId) { onRequestBoard(true); return true; }
        if (!shot) {
            const hoop = hoops.find(h => h.id === id);
            shot = {phase:'aim', hoop, time:0, power:0};
            if (!ball) { ball = makeBall(); scene.add(ball); }
            ball.visible = true;
            clearTimeout(toastTimer);
            toast.hidden = true;
            meter.hidden = false;
            pointer.style.left = '0%';
            holdBall();
            const p = controller.position;
            controller.cameraYaw = Math.atan2(hoop.x-p.x, p.z-hoop.z);
            controller.yaw = controller.cameraYaw;
            controller.pitch = -.10;
            // At close range the normal walking view can cut off the apex of the shot.
            // Restore the previous follow distance unless the player zooms during practice.
            if (controller.distance < 5.5) {
                shot.previousDistance = controller.distance;
                controller.setDistance(5.5);
            }
            return true;
        }
        holdBall();
        const {hoop, power} = shot, from = ball.position;
        const dx = hoop.x-from.x, dz = hoop.z-from.z, distance = Math.hypot(dx,dz);
        const error = power - .5;
        const offset = Math.abs(error) <= .13 ? error*.63 : Math.sign(error)*(.30+Math.abs(error)*1.30);
        const travel = .94 + .024*distance;
        const gravity = 13.5;
        shot = {phase:'flight', hoop, time:0, previousDistance:shot.previousDistance, from:from.clone(), gravity, travel,
            vx:(dx - offset*dz/distance)/travel, vz:(dz + offset*dx/distance)/travel,
            vy:(hoop.y-from.y+.5*gravity*travel*travel)/travel,
            scored:Math.abs(offset) <= .085, reported:false};
        meter.hidden = true;
        return true;
    }
    function update(dt) {
        blackboard.update();
        if (!shot) return;
        shot.time += dt;
        const t = shot.time;
        if (shot.phase === 'aim') {
            if (!Number.isFinite(shootingDistance(shot.hoop, controller.position)) || t >= 12) {
                endShot();
                return;
            }
            shot.power = 1 - Math.abs((t/1.02) % 2 - 1);
            pointer.style.left = (shot.power*100).toFixed(1) + '%';
            holdBall();
            return;
        }
        ball.position.set(shot.from.x + shot.vx*t, shot.from.y + shot.vy*t - .5*shot.gravity*t*t,
            shot.from.z + shot.vz*t);
        ball.rotation.z -= dt*5;
        if (!shot.reported && t >= shot.travel) {
            shot.reported = true;
            attempts++;
            if (shot.scored) goals++;
            announce((shot.scored ? '投中！' : '未投中') + '　' + goals + ' / ' + attempts);
        }
        if (t > shot.travel && ball.position.y <= shot.hoop.y-3+.12) endShot();
    }
    return {candidate, interact, update, setBoardOpen:blackboard.setOpen, setRoomNote:blackboard.setRoomNote, isAnimating:() => Boolean(shot),
        reset() { endShot(); clearTimeout(toastTimer); toast.hidden = true; blackboard.update(); }};
}
