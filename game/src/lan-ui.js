export function createLanInterface(actions) {
    const byId = id => document.getElementById(id);
    const game = byId('game'), hud = byId('hud');
    const roomButton = document.createElement('button');
    roomButton.type = 'button';
    roomButton.id = 'settings-lan';
    roomButton.textContent = '局域网房间';
    roomButton.setAttribute('aria-haspopup', 'dialog');
    byId('settings-panel').querySelector('.settings-actions').prepend(roomButton);
    const soloButton = document.createElement('button');
    soloButton.type = 'button'; soloButton.id = 'settings-solo-commands';
    soloButton.textContent = '单机指令';
    soloButton.setAttribute('aria-haspopup', 'dialog');
    roomButton.after(soloButton);
    const chatButton = document.createElement('button');
    chatButton.type = 'button';
    chatButton.id = 'lan-chat-open';
    chatButton.hidden = true;
    chatButton.setAttribute('aria-label', '房间聊天');
    chatButton.setAttribute('aria-haspopup', 'dialog');
    chatButton.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7.5L6 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z"/><path d="M7 9h10M7 13h6"/></svg><span hidden></span>';
    const unreadBadge = chatButton.querySelector('span');
    const toast = document.createElement('div');
    toast.id = 'lan-toast';
    toast.setAttribute('role', 'status');
    toast.hidden = true;
    hud.append(chatButton, toast);

    const room = document.createElement('dialog'), chat = document.createElement('dialog');
    room.id = 'lan-room'; chat.id = 'lan-chat';
    room.className = chat.className = 'lan-dialog';
    room.setAttribute('aria-labelledby', 'lan-room-title');
    chat.setAttribute('aria-labelledby', 'lan-chat-title');
    room.innerHTML = `<div class="lan-inner">
      <header><h2 id="lan-room-title">局域网房间</h2><button id="lan-room-back" type="button">返回校园</button></header>
      <p id="lan-room-status" role="status"></p>
      <form id="lan-entry">
        <label for="lan-address">房主地址</label>
        <div class="lan-line"><input id="lan-address" type="text" inputmode="url" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="例如 192.168.1.8:18761"><button id="lan-join" class="lan-primary" type="submit">加入房间</button></div>
        <a id="lan-direct" hidden referrerpolicy="no-referrer">直接打开房间网页</a>
        <button id="lan-host" type="button" hidden>在本机创建房间</button>
      </form>
      <section id="lan-inside" hidden>
        <div id="lan-share"><label for="lan-invite">邀请同一 Wi-Fi 的玩家</label>
        <div class="lan-line"><input id="lan-invite" readonly><button id="lan-copy" type="button">复制地址</button></div></div>
        <p id="lan-loopback" hidden>请把电脑开服窗口显示的局域网玩家地址发给同学。</p>
        <h3>房间成员 <span id="lan-count"></span></h3><ul id="lan-people"></ul>
        <div class="lan-actions"><button id="lan-leave" type="button">离开房间</button><button id="lan-room-chat" class="lan-primary" type="button">去聊天</button></div>
      </section>
    </div>`;
    chat.innerHTML = `<div class="lan-inner">
      <header><h2 id="lan-chat-title">房间聊天</h2><div><button id="lan-chat-room" type="button">房间成员</button> <button id="lan-chat-back" type="button">返回校园</button></div></header>
      <ol id="lan-messages" role="log" aria-live="polite" aria-label="聊天记录"></ol>
      <form id="lan-compose"><label id="lan-input-label" class="lan-sr" for="lan-text">聊天内容</label><div class="lan-line"><input id="lan-text" type="text" enterkeyhint="send" autocomplete="off" maxlength="640" placeholder="和同学说句话"><button id="lan-send" type="button" class="lan-primary">发送</button></div></form>
      <div id="lan-commands" hidden><div id="lan-give-choices" aria-label="填写领物指令">
        <button id="lan-give-sparkler" type="button">填写烟花棒指令</button><button id="lan-give-box" type="button">填写烟花箱指令</button>
      </div><div id="lan-give-aerial">
        <label>礼花形状<select id="lan-give-shape" aria-label="礼花形状">
          <option value="球形礼花">球形</option><option value="爱心礼花">爱心</option>
          <option value="星形礼花">星形</option>
          <option value="2027礼花" data-new-pattern>2027</option><option value="校徽礼花" data-new-pattern>校徽</option>
          <option value="祝福礼花" data-new-show>前程似锦</option><option value="混合礼花" data-new-show>超长混合</option>
          <option value="双层礼花" data-new-natural>双色双层</option><option value="锦冠礼花" data-new-natural>锦冠金丝</option>
          <option value="闪星礼花" data-new-natural>闪星</option><option value="游星礼花" data-new-natural>游星</option>
        </select></label>
        <label>规格<select id="lan-give-size" aria-label="礼花规格">
          <option value="小">小</option><option value="中" selected>中</option>
          <option value="大">大</option><option value="特大">特大</option>
          <option value="超长" data-long-spec disabled>超长 · 约 3 分钟</option>
        </select></label><button id="lan-give-aerial-fill" type="button">填写礼花指令</button>
      </div><div id="lan-give-novelty">
        <label>年节小烟火（标准规格）<select id="lan-give-novelty-item" aria-label="年节小烟火">
          <option value="窜天猴">窜天猴</option><option value="飞天水母">飞天水母</option>
          <option value="地面陀螺">地面陀螺</option><option value="七彩转轮">七彩转轮</option>
          <option value="彩珠筒">彩珠筒</option><option value="鞭炮">鞭炮</option>
        </select></label><button id="lan-give-novelty-fill" type="button">填写小烟火指令</button>
      </div><p id="lan-command-help"></p></div>
    </div>`;
    game.append(room, chat);
    const address = byId('lan-address'), invite = byId('lan-invite'), input = byId('lan-text');
    const direct = byId('lan-direct');
    function setDirectLink(url) {
        if (url) direct.href = url;
        else direct.removeAttribute('href');
        direct.hidden = !url;
    }
    address.addEventListener('input', () => setDirectLink(''));
    const messages = byId('lan-messages');
    let panel = null, unread = 0, logOwner = null, connectionName = '', toastTimer = 0;
    let composing = false, confirmedAt = -Infinity, sending = false;
    function request(panel) { actions.open(panel); }
    roomButton.onclick = () => request('room');
    soloButton.onclick = () => request('chat');
    chatButton.onclick = () => request('chat');
    byId('lan-room-back').onclick = byId('lan-chat-back').onclick = () => request(null);
    byId('lan-room-chat').onclick = () => request('chat');
    byId('lan-chat-room').onclick = () => request('room');
    byId('lan-host').onclick = () => actions.join(true);
    byId('lan-entry').onsubmit = event => { event.preventDefault(); actions.join(false, address.value); };
    byId('lan-leave').onclick = () => actions.leave();
    function fillGive(item,size) {
        input.value = '/give @s ' + item + (item === 'sparkler' ? '' : ' 1') + (size ? ' ' + size : '');
        input.focus({preventScroll:true});
        input.setSelectionRange(input.value.length, input.value.length);
    }
    byId('lan-give-sparkler').onclick = () => fillGive('sparkler');
    byId('lan-give-box').onclick = () => fillGive('firework_box');
    byId('lan-give-novelty-fill').onclick = () => fillGive(byId('lan-give-novelty-item').value);
    byId('lan-give-aerial-fill').onclick = () => fillGive(byId('lan-give-shape').value,byId('lan-give-size').value);
    let regularSize = '中';
    function syncGiveSize() {
        const size = byId('lan-give-size'), mixed = byId('lan-give-shape').value === '混合礼花';
        if (size.value !== '超长') regularSize = size.value;
        for (const option of size.options) option.disabled = option.hasAttribute('data-long-spec') ? !mixed : mixed;
        size.value = mixed ? '超长' : regularSize;
        size.disabled = mixed;
    }
    byId('lan-give-shape').onchange = syncGiveSize;
    function notify(text) {
        if (!text) return;
        if (panel === 'room') { byId('lan-room-status').textContent = text; return; }
        if (panel === 'chat') { append([{kind:'private', text}]); return; }
        clearTimeout(toastTimer);
        toast.textContent = text; toast.hidden = false;
        toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
    }
    byId('lan-copy').onclick = async () => {
        try {
            if (!navigator.clipboard?.writeText) throw Error();
            await navigator.clipboard.writeText(invite.value);
            notify('邀请地址已复制');
        } catch {
            invite.focus(); invite.select();
            let copied = false;
            try { copied = document.execCommand('copy'); } catch { /* The address stays selected. */ }
            notify(copied ? '邀请地址已复制' : '已选中邀请地址，可以长按复制。');
        }
    };
    function updateUnread() {
        unreadBadge.textContent = unread > 99 ? '99+' : String(unread);
        unreadBadge.hidden = !unread;
        chatButton.setAttribute('aria-label', unread ? '房间聊天，' + unread + ' 条未读' : '房间聊天');
    }
    function append(items) {
        if (!items?.length) return;
        const follow = panel !== 'chat' || messages.scrollHeight - messages.clientHeight - messages.scrollTop < 38;
        const additions = document.createDocumentFragment();
        for (const item of items) {
            const row = document.createElement('li');
            if (item.kind === 'chat') {
                const who = document.createElement('b');
                who.textContent = item.nickname;
                row.append(who, document.createTextNode('　' + item.text));
                if (panel !== 'chat' && String(item.id) !== logOwner) unread++;
            } else {
                row.className = 'lan-notice';
                row.textContent = item.text;
            }
            additions.append(row);
        }
        messages.append(additions);
        while (messages.childElementCount > 120) messages.firstElementChild.remove();
        if (follow) messages.scrollTop = messages.scrollHeight;
        updateUnread();
    }
    async function send() {
        const original = input.value, text = original.trim();
        if (!text || sending) return;
        if (Array.from(text).length > 160) { notify('每条消息最多 160 个字。'); return; }
        sending = true; byId('lan-send').disabled = true;
        try {
            if (await actions.say(text) && input.value === original) input.value = '';
        } finally {
            sending = false; byId('lan-send').disabled = false;
        }
    }
    byId('lan-send').onclick = send;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; confirmedAt = performance.now(); });
    input.addEventListener('keydown', event => {
        if (event.isComposing || event.keyCode === 229) confirmedAt = performance.now();
    });
    byId('lan-compose').onsubmit = event => {
        event.preventDefault();
        if (!composing && performance.now() - confirmedAt > 80) send();
    };
    for (const dialog of [room, chat]) dialog.addEventListener('cancel', event => { event.preventDefault(); request(null); });
    function setOpen(next) {
        if (next !== 'room' && next !== 'chat') next = null;
        if (next === panel) return;
        panel = next;
        if (room.open && next !== 'room') room.close();
        if (chat.open && next !== 'chat') chat.close();
        if (next === 'room') {
            room.showModal();
            byId('lan-room-status').textContent = connectionName;
        } else if (next === 'chat') {
            chat.showModal();
            unread = 0; updateUnread();
            messages.scrollTop = messages.scrollHeight;
            input.focus({preventScroll:true});
        }
    }
    return {append, notify, setOpen, setDirectLink,
        setAddress(value) { address.value = value; },
        primeCommand() { if (!input.value) input.value = '/'; },
        render({phase, admin, id, url, status, native, hostBridge, hosting, itemsSupported, aerialSupported, patternSupported, showSupported, naturalSupported, noveltySupported}) {
            const joined = phase === 'joined' || phase === 'retry';
            const busy = phase === 'joining' || phase === 'leaving';
            const solo = phase === 'offline';
            connectionName = status;
            byId('lan-room-status').textContent = status;
            byId('lan-entry').hidden = joined;
            byId('lan-inside').hidden = !joined;
            byId('lan-host').hidden = !native;
            byId('lan-host').disabled = busy || !hostBridge;
            byId('lan-join').disabled = busy || (native && !hostBridge);
            address.disabled = busy;
            invite.value = url ? url + '/?join=1' : '';
            byId('lan-share').hidden = !url; byId('lan-loopback').hidden = !!url;
            byId('lan-leave').textContent = hosting ? '关闭房间' : '离开房间';
            soloButton.hidden = !solo;
            byId('lan-chat-title').textContent = solo ? '单机指令' : '房间聊天';
            byId('lan-chat-room').hidden = solo;
            input.placeholder = solo ? '输入 /give 指令领取道具' : '和同学说句话';
            byId('lan-input-label').textContent = solo ? '单机指令' : '聊天内容';
            byId('lan-commands').hidden = !(solo || (joined && admin));
            byId('lan-give-choices').hidden = !solo && !itemsSupported;
            byId('lan-give-aerial').hidden = !solo && !aerialSupported;
            byId('lan-give-novelty').hidden = !solo && !noveltySupported;
            for (const option of byId('lan-give-shape').querySelectorAll('[data-new-pattern]')) {
                option.disabled = !solo && !patternSupported;
            }
            for (const option of byId('lan-give-shape').querySelectorAll('[data-new-show]')) {
                option.disabled = !solo && !showSupported;
            }
            for (const option of byId('lan-give-shape').querySelectorAll('[data-new-natural]')) {
                option.disabled = !solo && !naturalSupported;
            }
            if (!solo && !patternSupported &&
                ['2027礼花','校徽礼花'].includes(byId('lan-give-shape').value)) byId('lan-give-shape').value = '球形礼花';
            if (!solo && !showSupported &&
                ['祝福礼花','混合礼花'].includes(byId('lan-give-shape').value)) byId('lan-give-shape').value = '球形礼花';
            if (!solo && !naturalSupported &&
                ['双层礼花','锦冠礼花','闪星礼花','游星礼花'].includes(byId('lan-give-shape').value)) byId('lan-give-shape').value = '球形礼花';
            syncGiveSize();
            byId('lan-command-help').textContent = solo ? '填好后点发送。/help 查看用法。' :
                naturalSupported ? '把 @s 换成玩家编号可以赠送道具。混合礼花约 3 分钟。/help 查看房主指令。' :
                showSupported ? '把 @s 换成玩家编号可以赠送道具。双层、锦冠、闪星和游星礼花需要房主更新到 2.6。' :
                patternSupported ? '把 @s 换成玩家编号可以赠送道具。祝福和超长混合礼花需要房主更新到 2.5。' :
                aerialSupported ? '把 @s 换成玩家编号可以赠送道具。2027 和校徽礼花需要房主更新到 2.4。' :
                itemsSupported ? '当前房间支持烟花棒和喷射箱。升空礼花需要房主更新到 2.3。' :
                '/help 查看房主指令。领用烟花需要房主更新到 2.2。';
            chatButton.hidden = !joined;
            if (String(id ?? '') !== (logOwner ?? '')) {
                logOwner = id == null ? null : String(id);
                messages.replaceChildren(); input.value = ''; unread = 0; updateUnread();
            }
            if (busy && panel === 'chat') request('room');
        },
        people(players, myId) {
            const list = byId('lan-people'), items = document.createDocumentFragment();
            for (const player of players) {
                const row = document.createElement('li');
                row.textContent = '#' + player.id + ' ' + player.nickname +
                    (String(myId) === String(player.id) ? '（我）' : '') + (player.admin ? ' · 房主' : '');
                items.append(row);
            }
            list.replaceChildren(items);
            byId('lan-count').textContent = '(' + players.length + ')';
        }};
}
