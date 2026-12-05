// Giftly app: screens and interactions. Data rules live in core.js (and on the server).
import { getConn, setConn, cachedState, parseJoin, inviteLink, call, resetDemo } from './api.js';

const $ = s => document.querySelector(s);
const view = $('#view');
const sheet = $('#sheet');
const sheetBody = $('#sheetBody');
const UI_KEY = 'giftly.ui';
const SEEN_KEY = 'giftly.seen';

let S = null;                       // what the server says this person can see
let ui = Object.assign({ tab: 'mine', eventId: '', person: '', hideTaken: false, showArchived: false }, readJSON(UI_KEY));
ui.person = '';
let busy = 0;

// ---------------- helpers ----------------
function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }
function saveUi() { localStorage.setItem(UI_KEY, JSON.stringify({ tab: ui.tab, eventId: ui.eventId, hideTaken: ui.hideTaken })); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const money = n => n == null || n === '' ? '' : new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
const member = id => S.members.find(m => m.id === id) || { id, name: 'Someone', color: '#999' };
const firstName = id => member(id).name.split(' ')[0];
const initials = n => String(n).trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (m, cls = '') => `<span class="avatar ${cls}" style="background:${esc(m.color || '#999')}">${esc(initials(m.name))}</span>`;
const EMOJI = { christmas: '🎄', birthday: '🎂', other: '🎁' };
const PRI = { 1: ['Really want', 'berry'], 2: ['Would like', 'gold'], 3: ['Nice idea', 'grey'] };

function fmtDate(d, long) {
  if (!d) return '';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-CA', long ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
}
function daysUntil(d) {
  if (!d || !S) return null;
  return Math.round((new Date(d + 'T12:00:00') - new Date(S.today + 'T12:00:00')) / 864e5);
}
function countdown(ev) {
  if (ev.revealed) return 'Revealed 🎉';
  const n = daysUntil(ev.date);
  if (n == null) return 'No date set';
  if (n === 1) return fmtDate(ev.date) + ' · tomorrow!';
  return fmtDate(ev.date) + ' · ' + n + ' days to go';
}
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms);
}
function sync(state) { $('#syncDot').dataset.state = state; }

// ---------------- data ----------------
async function refresh(quiet) {
  if (!getConn()) return;
  busy++; sync('busy');
  try {
    const res = await call('state');
    S = res.state; sync('ok'); render();
  } catch (e) {
    sync('off');
    if (e.code === 401) return showRelink(e.message);
    if (!quiet) toast(S ? 'Offline: showing what was last loaded.' : e.message);
    if (!S) renderFatal(e.message);
  } finally { busy--; }
}

async function act(action, params, okMsg) {
  busy++; sync('busy');
  try {
    const res = await call(action, params);
    S = res.state; sync('ok'); render();
    if (okMsg) toast(okMsg);
    return res.result || {};
  } catch (e) {
    sync(navigator.onLine ? 'ok' : 'off');
    if (e.code === 401) { showRelink(e.message); return null; }
    toast(navigator.onLine ? e.message : 'You\'re offline. Try again when you have signal.', 3500);
    if (e.code === 409) refresh(true);
    return null;
  } finally { busy--; }
}

function activeEvents() {
  return S.events.filter(e => !e.archived).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}
function currentEvent() {
  let ev = S.events.find(e => e.id === ui.eventId);
  if (!ev) {
    const list = activeEvents();
    ev = list.find(e => !e.revealed && (!e.date || e.date >= S.today)) || list[0] || null;
    ui.eventId = ev ? ev.id : '';
  }
  return ev;
}
function itemsOf(evId, ownerId) {
  return S.items.filter(i => i.eventId === evId && (!ownerId || i.ownerId === ownerId))
    .sort((a, b) => (a.priority || 2) - (b.priority || 2) || String(a.createdAt).localeCompare(String(b.createdAt)));
}
function seenAt(evId, who) { return readJSON(SEEN_KEY)[evId + ':' + who] || ''; }
function markSeen(evId, who) { const s = readJSON(SEEN_KEY); s[evId + ':' + who] = new Date().toISOString(); localStorage.setItem(SEEN_KEY, JSON.stringify(s)); }
function isNew(it) { const s = seenAt(it.eventId, it.ownerId); return !s ? false : it.createdAt > s && it.createdAt !== undefined; }

// ---------------- boot ----------------
async function boot() {
  const join = parseJoin(location.hash);
  if (join) {
    setConn(join);
    history.replaceState(null, '', location.pathname);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!getConn()) return renderWelcome();
  S = cachedState();
  if (S) render();
  await refresh(!!S);
  if (join && S) toast('Welcome, ' + S.me.name + '! 🎁', 3000);
}

setInterval(() => { if (document.visibilityState === 'visible' && !sheet.open && !busy && getConn()) refresh(true); }, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && getConn() && !busy) refresh(true); });
window.addEventListener('online', () => refresh(true));

// ---------------- welcome ----------------
function renderWelcome() {
  $('#topbar').hidden = true; $('#tabbar').hidden = true; $('#demoBanner').hidden = true;
  document.body.style.paddingBottom = '0';
  view.innerHTML = `
  <div class="welcome">
    <img src="icons/icon-512.png" alt="">
    <h1>Giftly</h1>
    <p class="tag">Wish lists that keep the surprise.</p>
    <div class="card" style="padding:16px;text-align:left">
      <b>Got a link from the organizer?</b>
      <p class="muted small" style="margin:6px 0 10px">Just open it on this phone. Or paste it here:</p>
      <input class="f-input" id="joinInput" placeholder="https://…#join=…" autocomplete="off" autocapitalize="off">
      <button class="btn primary block" id="joinBtn" style="margin-top:10px">Open my lists</button>
    </div>
    <ol class="how muted">
      <li>Everyone makes a wish list for the occasion.</li>
      <li>You tick off what you're buying for others, so nobody doubles up.</li>
      <li>Nobody sees what's been bought for them until the big day.</li>
    </ol>
    <button class="btn ghost" id="demoBtn">Try the demo with a pretend family</button>
  </div>`;
  $('#joinBtn').onclick = () => {
    const j = parseJoin($('#joinInput').value);
    if (!j) return toast('That doesn\'t look like a Giftly link.');
    setConn(j); boot();
  };
  $('#demoBtn').onclick = () => { setConn({ demo: true, as: 'tami' }); ui.tab = 'give'; boot(); };
}

function renderFatal(msg) {
  view.innerHTML = `<div class="empty"><span class="em">📡</span>Couldn't reach Giftly.<br><span class="small">${esc(msg)}</span>
    <p><button class="btn" id="retry">Try again</button> <button class="btn ghost" id="unlink">Use a different link</button></p></div>`;
  $('#retry').onclick = () => refresh();
  $('#unlink').onclick = () => { setConn(null); renderWelcome(); };
}

function showRelink(msg) {
  S = null;
  view.innerHTML = `<div class="empty"><span class="em">🔑</span>${esc(msg)}<p><button class="btn primary" id="unlink">Enter a new link</button></p></div>`;
  $('#tabbar').hidden = true; $('#topbar').hidden = true;
  $('#unlink').onclick = () => { setConn(null); renderWelcome(); };
}

// ---------------- main render ----------------
function render() {
  if (!S) return;
  document.body.style.paddingBottom = '';
  const conn = getConn();
  $('#topbar').hidden = false; $('#tabbar').hidden = false;
  const ev = currentEvent();
  $('#occEmoji').textContent = ev ? EMOJI[ev.type] || '🎁' : '🎁';
  $('#occName').textContent = ev ? ev.name : 'Giftly';
  $('#occSub').textContent = ev ? countdown(ev) : 'Create your first occasion';

  const db = $('#demoBanner');
  if (conn.demo) {
    db.hidden = false;
    db.innerHTML = `<b>Demo</b> Viewing as <select id="demoAs">${S.members.filter(m => m.active).map(m => `<option value="${m.id}" ${m.id === S.me.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
      <span class="small">Switch people to see what each one can see.</span>`;
    $('#demoAs').onchange = e => { setConn(Object.assign(conn, { as: e.target.value })); ui.person = ''; refresh(); };
  } else db.hidden = true;

  // Default tab: if this occasion isn't for me, my list makes no sense.
  if (ev && !ev.amRecipient && ui.tab === 'mine') ui.tab = 'give';
  document.querySelectorAll('.tabbar button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false'));
  const newCount = ev ? S.items.filter(i => i.eventId === ev.id && i.ownerId !== S.me.id && isNew(i)).length : 0;
  $('#giveBadge').hidden = !newCount; $('#giveBadge').textContent = newCount;

  if (!ev) return renderNoEvent();
  if (ui.tab === 'mine') renderMine(ev);
  else if (ui.tab === 'bought') renderBought(ev);
  else if (ui.person) renderPerson(ev, ui.person);
  else renderGive(ev);
  saveUi();
}

function renderNoEvent() {
  view.innerHTML = `<div class="empty"><span class="em">🎁</span><b>No occasions yet.</b><br>Start one for Christmas, a birthday, or anything else.
    <p><button class="btn primary" data-act="newEvent">+ New occasion</button></p></div>`;
}

function itemThumb(it) {
  return it.image ? `<div class="thumb" style="background-image:url('${esc(it.image)}')"></div>` : `<div class="thumb">${it.priority === 1 ? '⭐' : '🎁'}</div>`;
}
function itemMeta(it) {
  const p = PRI[it.priority || 2];
  return `<div class="meta">${it.price != null ? `<span class="price">${money(it.price)}</span>` : ''}
    <span class="chip ${p[1]}">${p[0]}</span>${(it.qty || 1) > 1 ? `<span class="chip">Wants ${it.qty}</span>` : ''}</div>`;
}
function linkBtn(it) {
  return it.url ? `<a class="btn sm" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-stop>Open link ↗</a>` : '';
}

// ---------------- My list ----------------
function renderMine(ev) {
  const mine = itemsOf(ev.id, S.me.id);
  const own = mine.filter(i => !i.offList);
  const extras = mine.filter(i => i.offList);
  const givers = S.members.filter(m => m.active && m.id !== S.me.id).length;
  let h = '';
  if (ev.revealed) {
    h += `<div class="banner"><div class="confetti">🎉</div><div class="big" style="text-align:center">It's revealed! Here's who got you what.</div></div>`;
  } else {
    h += `<div class="banner"><div class="big">Your ${esc(ev.type === 'christmas' ? 'Christmas' : ev.type === 'birthday' ? 'birthday' : '')} list</div>
      <div class="note">Shared with ${givers} ${givers === 1 ? 'person' : 'people'}. Add as much detail as you can: model, size, colour, a link.</div>
      <div class="secret"><span>🤫</span><span>You'll never see what's been bought or by whom until ${ev.autoReveal && ev.date ? fmtDate(ev.date, true) : 'an organizer reveals it'}. Change or remove things freely: nobody's surprise gets spoiled.</span></div></div>`;
  }
  h += `<div class="fab-row">${ev.revealed || ev.archived ? '' : '<button class="btn primary" data-act="addItem">+ Add an item</button>'}
    ${!ev.revealed && S.items.some(i => i.ownerId === S.me.id && i.eventId !== ev.id && !i.offList) ? '<button class="btn" data-act="copyItems">Copy from another list</button>' : ''}</div>`;
  if (!own.length) h += `<div class="empty"><span class="em">📝</span>${ev.revealed ? 'Your list was empty.' : 'Nothing on your list yet.<br>Tap <b>Add an item</b> to start.'}</div>`;
  h += `<div class="stack">${own.map(it => mineCard(it, ev)).join('')}</div>`;
  if (ev.revealed && extras.length) h += `<h3>Surprises (not on your list)</h3><div class="stack">${extras.map(it => mineCard(it, ev)).join('')}</div>`;
  view.innerHTML = h;
}
function mineCard(it, ev) {
  let from = '';
  if (ev.revealed) {
    from = it.claims && it.claims.length
      ? `<div class="from">🎁 From ${it.claims.map(c => esc(member(c.buyerId).name) + (c.qty > 1 ? ' ×' + c.qty : '')).join(', ')}</div>`
      : `<div class="from" style="color:var(--mute)">Not bought this time</div>`;
  }
  return `<div class="card item ${ev.revealed ? '' : 'clickable'}" ${ev.revealed ? '' : `data-act="editItem" data-id="${it.id}"`}>
    ${itemThumb(it)}
    <div class="grow"><div class="name">${esc(it.name)}</div>${it.model ? `<div class="model">${esc(it.model)}</div>` : ''}
      ${it.description ? `<div class="desc">${esc(it.description)}</div>` : ''}${itemMeta(it)}
      ${it.url ? `<div class="actions">${linkBtn(it)}</div>` : ''}${from}</div></div>`;
}

// ---------------- Shop for ----------------
function renderGive(ev) {
  const people = ev.recipients.filter(id => id !== S.me.id);
  let h = `<h2>Who are you shopping for?</h2>`;
  if (ev.notes) h += `<div class="banner" style="margin-bottom:12px"><div class="note" style="margin:0">📌 ${esc(ev.notes)}</div></div>`;
  if (!people.length) {
    h += `<div class="empty"><span class="em">${EMOJI[ev.type]}</span>This occasion is for you! There's nothing for you to shop for.<p><button class="btn primary" data-tab-go="mine">Go to my list</button></p></div>`;
    view.innerHTML = h; return;
  }
  h += `<div class="card" style="overflow:hidden">`;
  people.forEach(id => {
    const m = member(id);
    const list = itemsOf(ev.id, id).filter(i => !i.removed);
    const onList = list.filter(i => !i.offList);
    const open = onList.filter(i => i.available > 0).length;
    const covered = onList.length ? Math.round((onList.length - open) / onList.length * 100) : 0;
    const mineCount = list.filter(i => i.myQty > 0).length;
    const fresh = list.filter(isNew).length;
    h += `<button class="person list-btn" data-person="${id}">${avatar(m)}
      <span class="grow"><b>${esc(m.name)}</b> ${fresh ? `<span class="chip berry">${fresh} new</span>` : ''}
        <div class="count">${onList.length ? `${onList.length} idea${onList.length > 1 ? 's' : ''} · ${open} still available` : 'No list yet'}${mineCount ? ` · <span style="color:var(--green);font-weight:600">you: ${mineCount}</span>` : ''}</div>
        ${onList.length ? `<div class="bar"><i style="width:${covered}%"></i></div>` : ''}</span>
      <span class="chev">›</span></button>`;
  });
  h += `</div>`;
  if (ev.budget) h += `<p class="muted small" style="margin:12px 4px">Suggested budget: about ${money(ev.budget)} per person.</p>`;
  if (!ev.revealed) h += `<p class="muted small" style="margin:12px 4px">When you mark something, everyone else shopping sees it as taken${ev.showBuyers ? ' (and that it was you)' : ', but not who took it'}. ${'The person receiving never sees it.'}</p>`;
  view.innerHTML = h;
}

function renderPerson(ev, pid) {
  const m = member(pid);
  const all = itemsOf(ev.id, pid);
  const spent = all.reduce((s, i) => s + (i.myQty ? (i.price || 0) * i.myQty : 0), 0);
  const list = ui.hideTaken ? all.filter(i => i.available > 0 || i.myQty > 0) : all;
  let h = `<button class="backlink" data-act="back">‹ Everyone</button>
    <div class="row" style="margin:6px 2px 12px">${avatar(m)}<div class="grow"><h2 style="margin:0">${esc(m.name)}'s list</h2>
    <div class="muted small">${all.filter(i => !i.offList).length} ideas${spent ? ` · you're spending ${money(spent)}` : ''}${ev.budget ? ` · budget ${money(ev.budget)}` : ''}</div></div></div>`;
  if (!ev.revealed) h += `<label class="toggle-row"><span>Hide what's already taken</span><input type="checkbox" id="hideTaken" ${ui.hideTaken ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--plum)"></label>`;
  if (!all.length) h += `<div class="empty"><span class="em">📝</span>${esc(m.name)} hasn't added anything yet.</div>`;
  else if (!list.length) h += `<div class="empty"><span class="em">✅</span>Everything on ${esc(m.name)}'s list is taken.</div>`;
  h += `<div class="stack">${list.map(it => giveCard(it, ev)).join('')}</div>`;
  if (!ev.revealed && !ev.archived) h += `<div class="fab-row"><button class="btn" data-act="addOffList" data-owner="${pid}">+ Add a gift that's not on their list</button></div>
    <p class="muted small" style="margin:0 4px">Getting ${esc(m.name)} something else? Add it so others know. ${esc(m.name)} won't see it.</p>`;
  view.innerHTML = h;
  const ht = $('#hideTaken'); if (ht) ht.onchange = e => { ui.hideTaken = e.target.checked; render(); };
  if (all.length) markSeen(ev.id, pid);
}

function giveCard(it, ev) {
  const mine = it.myQty > 0;
  const taken = !mine && it.available === 0;
  const names = it.claims && it.claims.length ? it.claims.map(c => c.buyerId === S.me.id ? 'you' : firstName(c.buyerId)).join(', ') : '';
  let status = '', actions = linkBtn(it);
  if (it.offList) status += `<span class="chip gold">Not on their list${it.addedBy ? ' · added by ' + (it.addedBy === S.me.id ? 'you' : esc(firstName(it.addedBy))) : ''}</span>`;
  if (ev.revealed) {
    status += names ? `<span class="chip green">🎁 From ${esc(names)}</span>` : `<span class="chip grey">Nobody got this</span>`;
  } else if (mine) {
    status += `<span class="chip green">✓ You're getting this${it.myQty > 1 ? ' ×' + it.myQty : ''}</span>`;
    if ((it.qty || 1) > 1) status += `<span class="chip">${it.taken} of ${it.qty} taken</span>`;
    if (it.editedAfterClaim) status += `<span class="chip berry">Changed since you picked it</span>`;
    if (it.removed) status += `<span class="chip berry">Taken off their list after you picked it</span>`;
    actions += `<button class="btn sm" data-act="note" data-id="${it.id}">${it.myNote ? 'Edit note' : 'Add note'}</button>
      <button class="btn sm ghost" data-act="unclaim" data-id="${it.id}">Undo</button>`;
    if (!it.offList && it.available > 0) actions += `<button class="btn sm" data-act="claimQty" data-id="${it.id}">Change amount</button>`;
  } else if (taken) {
    status += `<span class="chip grey">Taken${names ? ' by ' + esc(names) : ''}</span>`;
  } else {
    if ((it.qty || 1) > 1) status += `<span class="chip">${it.available} of ${it.qty} still needed</span>`;
    actions = `<button class="btn sm green" data-act="claim" data-id="${it.id}">I'm getting this</button>` + actions;
  }
  return `<div class="card item ${taken && !ev.revealed ? 'taken' : ''} ${mine && !ev.revealed ? 'mineclaim' : ''} ${it.removed ? 'removed' : ''} ${it.offList && it.addedByMe && !ev.revealed ? 'clickable' : ''}" ${it.offList && it.addedByMe && !ev.revealed ? `data-act="editItem" data-id="${it.id}"` : ''}>
    ${isNew(it) && !mine ? '<span class="newdot" title="New"></span>' : ''}
    ${itemThumb(it)}
    <div class="grow"><div class="name">${esc(it.name)}</div>${it.model ? `<div class="model">${esc(it.model)}</div>` : ''}
      ${it.description ? `<div class="desc">${esc(it.description)}</div>` : ''}${itemMeta(it)}
      ${status ? `<div class="meta">${status}</div>` : ''}
      ${mine && it.myNote ? `<div class="desc muted">📝 ${esc(it.myNote)}</div>` : ''}
      ${actions ? `<div class="actions">${actions}</div>` : ''}</div></div>`;
}

// ---------------- I'm giving ----------------
function renderBought(ev) {
  const mine = S.items.filter(i => i.eventId === ev.id && i.myQty > 0);
  const byPerson = {};
  mine.forEach(i => (byPerson[i.ownerId] = byPerson[i.ownerId] || []).push(i));
  const total = mine.reduce((s, i) => s + (i.price || 0) * i.myQty, 0);
  let h = `<h2>What I'm giving</h2>`;
  if (!mine.length) h += `<div class="empty"><span class="em">🛍️</span>You haven't marked anything yet.<br>Pick gifts from <b>Shop for</b>.</div>`;
  Object.keys(byPerson).forEach(pid => {
    const m = member(pid);
    const list = byPerson[pid];
    const sub = list.reduce((s, i) => s + (i.price || 0) * i.myQty, 0);
    const over = ev.budget && sub > ev.budget;
    h += `<h3 class="row" style="text-transform:none;letter-spacing:0;font-size:16px;color:var(--ink)">${avatar(m, 'sm')} <span class="grow">For ${esc(m.name)}</span>
      <span class="${over ? 'chip berry' : 'price'}">${money(sub)}${ev.budget ? ' / ' + money(ev.budget) : ''}</span></h3>
      <div class="card" style="overflow:hidden">${list.map(i => `<div class="list-btn" style="cursor:default">
        <div class="grow"><b>${esc(i.name)}</b>${i.myQty > 1 ? ' ×' + i.myQty : ''}${i.model ? `<div class="muted small">${esc(i.model)}</div>` : ''}
        ${i.myNote ? `<div class="small muted">📝 ${esc(i.myNote)}</div>` : ''}
        ${i.removed ? '<div class="small" style="color:var(--berry)">Taken off their list after you picked it</div>' : ''}
        ${i.editedAfterClaim ? '<div class="small" style="color:var(--berry)">Changed since you picked it</div>' : ''}</div>
        <span class="price">${i.price != null ? money(i.price * i.myQty) : ''}</span>
        ${ev.revealed ? '' : `<button class="btn sm ghost" data-act="unclaim" data-id="${i.id}">Undo</button>`}</div>`).join('')}</div>`;
  });
  if (mine.length) h += `<div class="card total" style="margin-top:14px"><span>Total</span><span>${money(total)}</span></div>`;
  if (ev.revealed) h += matrix(ev);
  else h += `<p class="muted small" style="margin:16px 4px">On ${ev.date && ev.autoReveal ? fmtDate(ev.date, true) : 'reveal day'}, everyone can see who gave what.</p>`;
  view.innerHTML = h;
}

function matrix(ev) {
  const people = S.members.filter(m => m.active);
  const recips = ev.recipients.map(member);
  const count = {};
  S.items.filter(i => i.eventId === ev.id && i.claims).forEach(i => i.claims.forEach(c => {
    const k = c.buyerId + '>' + i.ownerId; count[k] = (count[k] || 0) + c.qty;
  }));
  const givers = people.filter(g => recips.some(r => count[g.id + '>' + r.id]));
  if (!givers.length) return '';
  return `<h3>Who gave what</h3><div class="card matrix-wrap" style="padding:8px">
    <table class="matrix"><thead><tr><th>From ↓ / To →</th>${recips.map(r => `<th>${esc(firstName(r.id))}</th>`).join('')}</tr></thead>
    <tbody>${givers.map(g => `<tr><td>${esc(g.name)}</td>${recips.map(r => {
      if (g.id === r.id) return '<td class="self">–</td>';
      const n = count[g.id + '>' + r.id]; return `<td class="${n ? 'has' : ''}">${n || ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="muted small" style="margin:8px 4px">Numbers are gifts. Open a person in <b>Shop for</b> to see exactly which ones.</p>`;
}

// ---------------- sheets (bottom panels) ----------------
function openSheet(html, onMount) {
  sheetBody.innerHTML = html;
  if (!sheet.open) sheet.showModal();
  sheetBody.scrollTop = 0;
  if (onMount) onMount(sheetBody);
}
function closeSheet() { if (sheet.open) sheet.close(); }
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
const head = title => `<div class="sheet-head"><h2>${title}</h2><button class="icon-btn" style="background:var(--soft);color:var(--ink)" data-close aria-label="Close">✕</button></div>`;

function confirmSheet(title, text, okLabel, danger) {
  return new Promise(res => {
    openSheet(`${head(esc(title))}<p>${text}</p><div class="sheet-actions"><button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okLabel)}</button></div>`, b => {
      b.querySelector('[data-yes]').onclick = () => { closeSheet(); res(true); };
      b.querySelector('[data-no]').onclick = () => { closeSheet(); res(false); };
      b.querySelector('[data-close]').onclick = () => { closeSheet(); res(false); };
    });
  });
}

function itemSheet(it, opts = {}) {
  const ev = currentEvent();
  const isNewItem = !it;
  it = it || { priority: 2, qty: 1 };
  const owner = opts.ownerId ? member(opts.ownerId) : null;
  const title = isNewItem ? (owner ? `Gift for ${esc(owner.name)}` : 'Add to my list') : 'Edit item';
  openSheet(`${head(title)}
    ${owner ? `<div class="secret" style="margin-top:0"><span>🤫</span><span>${esc(owner.name)} won't see this. Other people shopping will see it's covered, so they don't buy the same thing.</span></div>` : ''}
    <form id="itemForm" autocomplete="off">
      <div class="unfurl-row"><label class="f">Link (optional)<input name="url" type="url" inputmode="url" placeholder="Paste a store link" value="${esc(it.url || '')}"></label>
        <button type="button" class="btn" id="unfurlBtn" style="margin-bottom:1px">Fill in</button></div>
      <label class="f">What is it?<input name="name" required maxlength="140" placeholder="e.g. Running headlamp" value="${esc(it.name || '')}"></label>
      <label class="f">Brand / model<input name="model" maxlength="140" placeholder="e.g. Petzl Swift RL" value="${esc(it.model || '')}"></label>
      <label class="f">Details<textarea name="description" maxlength="1500" placeholder="Size, colour, where to buy, anything that helps">${esc(it.description || '')}</textarea></label>
      <div class="f-row"><label class="f">Price (about)<input name="price" inputmode="decimal" placeholder="$" value="${it.price ?? ''}"></label>
        <label class="f">How many<input name="qty" type="number" min="1" max="99" value="${it.qty || 1}"></label></div>
      <label class="f">How much do you want it?</label>
      <div class="seg">${[1, 2, 3].map(p => `<label><input type="radio" name="priority" value="${p}" ${(it.priority || 2) === p ? 'checked' : ''}>${PRI[p][0]}</label>`).join('')}</div>
      <input type="hidden" name="image" value="${esc(it.image || '')}">
      <div id="imgPrev">${it.image ? `<img class="preview-img" src="${esc(it.image)}" alt=""><button type="button" class="btn sm ghost" id="noImg">Remove picture</button>` : ''}</div>
      <div class="sheet-actions">${isNewItem ? '' : '<button type="button" class="btn danger" id="delItem">Remove</button>'}<button class="btn primary" type="submit">${isNewItem ? 'Add' : 'Save'}</button></div>
    </form>`, b => {
    const f = b.querySelector('#itemForm');
    const bindNoImg = () => { const n = b.querySelector('#noImg'); if (n) n.onclick = () => { f.image.value = ''; b.querySelector('#imgPrev').innerHTML = ''; }; };
    bindNoImg();
    b.querySelector('#unfurlBtn').onclick = async () => {
      const url = f.url.value.trim(); if (!url) return toast('Paste a link first.');
      const btn = b.querySelector('#unfurlBtn'); btn.disabled = true; btn.textContent = '…';
      try {
        const res = await call('unfurl', { url });
        const d = res.data || {};
        if (d.error) toast(d.error, 4000);
        else {
          if (d.name && !f.name.value) f.name.value = d.name;
          const mdl = [d.brand, d.model].filter(Boolean).join(' ');
          if (mdl && !f.model.value) f.model.value = mdl;
          if (d.price && !f.price.value) f.price.value = d.price;
          if (d.image) { f.image.value = d.image; b.querySelector('#imgPrev').innerHTML = `<img class="preview-img" src="${esc(d.image)}" alt=""><button type="button" class="btn sm ghost" id="noImg">Remove picture</button>`; bindNoImg(); }
          toast(d.name ? 'Filled in from the store page. Check it over.' : 'Couldn\'t find details on that page.');
        }
      } catch (e) { toast(e.message); }
      btn.disabled = false; btn.textContent = 'Fill in';
    };
    f.onsubmit = async e => {
      e.preventDefault();
      const p = Object.fromEntries(new FormData(f));
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      let ok;
      if (isNewItem) ok = await act('addItem', Object.assign(p, { eventId: ev.id, ownerId: opts.ownerId || S.me.id }), owner ? 'Added. Others will see it\'s covered.' : 'Added to your list.');
      else ok = await act('updateItem', Object.assign(p, { id: it.id }), 'Saved.');
      btn.disabled = false;
      if (ok) closeSheet();
    };
    const del = b.querySelector('#delItem');
    if (del) del.onclick = async () => {
      if (await confirmSheet('Remove this?', `Remove <b>${esc(it.name)}</b>${it.offList ? '' : ' from your list'}?`, 'Remove', true)) act('removeItem', { id: it.id }, 'Removed.');
    };
  });
}

function copySheet() {
  const ev = currentEvent();
  const others = S.events.filter(e => e.id !== ev.id && S.items.some(i => i.eventId === e.id && i.ownerId === S.me.id && !i.offList));
  openSheet(`${head('Copy from another list')}
    <p class="muted small">Pick things from an earlier list to put on this one.</p>
    <form id="copyForm">${others.map(e => `<h3>${EMOJI[e.type]} ${esc(e.name)}</h3><div class="card" style="padding:4px 12px">${itemsOf(e.id, S.me.id).filter(i => !i.offList).map(i => `
      <label class="check"><input type="checkbox" name="i" value="${i.id}"><span>${esc(i.name)}${i.model ? `<small>${esc(i.model)}</small>` : ''}</span></label>`).join('')}<div style="height:10px"></div></div>`).join('')}
    <div class="sheet-actions"><button class="btn primary" type="submit">Copy to ${esc(ev.name)}</button></div></form>`, b => {
    b.querySelector('#copyForm').onsubmit = async e => {
      e.preventDefault();
      const ids = [...b.querySelectorAll('input[name=i]:checked')].map(x => x.value);
      if (!ids.length) return toast('Tick at least one item.');
      const r = await act('copyItems', { toEventId: ev.id, itemIds: ids });
      if (r) { toast('Copied ' + r.copied + ' item' + (r.copied === 1 ? '' : 's') + '.'); closeSheet(); }
    };
  });
}

function noteSheet(it) {
  openSheet(`${head('Note to yourself')}<p class="muted small">Only you see this. Handy for where you ordered it or when it arrives.</p>
    <form id="noteForm"><label class="f">Note<textarea name="note" maxlength="300" placeholder="e.g. Ordered on Amazon, arriving Dec 12">${esc(it.myNote || '')}</textarea></label>
    <div class="sheet-actions"><button class="btn primary" type="submit">Save</button></div></form>`, b => {
    b.querySelector('#noteForm').onsubmit = async e => {
      e.preventDefault();
      if (await act('claim', { id: it.id, qty: it.myQty, note: e.target.note.value }, 'Note saved.')) closeSheet();
    };
  });
}

function qtySheet(it) {
  const max = it.available + it.myQty;
  openSheet(`${head('How many are you getting?')}<p class="muted small">${esc(firstName(it.ownerId))} wants ${it.qty}. ${it.available + it.myQty} not taken by anyone else.</p>
    <form id="qtyForm"><div class="seg">${Array.from({ length: max }, (_, k) => k + 1).map(n => `<label><input type="radio" name="q" value="${n}" ${n === (it.myQty || 1) ? 'checked' : ''}>${n}</label>`).join('')}</div>
    <div class="sheet-actions"><button class="btn green" type="submit">Save</button></div></form>`, b => {
    b.querySelector('#qtyForm').onsubmit = async e => {
      e.preventDefault();
      if (await act('claim', { id: it.id, qty: +e.target.q.value }, 'Got it.')) closeSheet();
    };
  });
}

// ---------------- occasions ----------------
function occasionSheet() {
  const list = S.events.filter(e => ui.showArchived || !e.archived).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  openSheet(`${head('Occasions')}
    <div class="card" style="overflow:hidden">${list.map(e => `<div class="list-btn ${e.id === ui.eventId ? 'active' : ''}" style="padding:0">
      <button class="list-btn" style="border:0;background:none" data-pick="${e.id}"><span style="font-size:24px">${EMOJI[e.type]}</span>
        <span class="grow"><b>${esc(e.name)}</b>${e.archived ? ' <span class="chip grey">Archived</span>' : ''}<div class="muted small">${esc(countdown(e))}${e.everyone ? ' · everyone' : ' · for ' + esc(e.recipients.map(firstName).join(', '))}</div></span></button>
      ${e.canEdit ? `<button class="btn sm ghost" data-edit="${e.id}" style="margin-right:8px">Edit</button>` : ''}</div>`).join('') || '<div class="empty">No occasions yet.</div>'}</div>
    <div class="sheet-actions"><button class="btn primary" data-act="newEvent">+ New occasion</button></div>
    ${S.events.some(e => e.archived) ? `<p style="text-align:center"><button class="btn ghost sm" id="togArch">${ui.showArchived ? 'Hide' : 'Show'} archived</button></p>` : ''}`, b => {
    b.querySelectorAll('[data-pick]').forEach(x => x.onclick = () => { ui.eventId = x.dataset.pick; ui.person = ''; closeSheet(); render(); });
    b.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => eventSheet(S.events.find(e => e.id === x.dataset.edit)));
    const t = b.querySelector('#togArch'); if (t) t.onclick = () => { ui.showArchived = !ui.showArchived; occasionSheet(); };
  });
}

function eventSheet(ev) {
  const isNew = !ev;
  const y = new Date().getFullYear();
  ev = ev || { type: 'birthday', name: S.me.name + '\'s birthday', autoReveal: true, showBuyers: false, everyone: false, recipients: [S.me.id], date: '' };
  const org = S.me.role === 'organizer';
  const active = S.members.filter(m => m.active);
  openSheet(`${head(isNew ? 'New occasion' : 'Edit occasion')}
    <form id="evForm" autocomplete="off">
      <label class="f">Kind</label>
      <div class="seg" id="typeSeg">${['christmas', 'birthday', 'other'].map(t => `<label><input type="radio" name="type" value="${t}" ${ev.type === t ? 'checked' : ''}>${EMOJI[t]} ${t === 'other' ? 'Other' : t[0].toUpperCase() + t.slice(1)}</label>`).join('')}</div>
      <label class="f">Name<input name="name" required maxlength="80" placeholder="e.g. Dylan's birthday" value="${esc(ev.name || '')}"></label>
      <label class="f">Date (gifts are opened)<input name="date" type="date" value="${esc(ev.date || '')}"></label>
      <label class="f">Who's receiving gifts?</label>
      <div class="seg"><label><input type="radio" name="who" value="all" ${ev.everyone ? 'checked' : ''}>Everyone</label><label><input type="radio" name="who" value="some" ${ev.everyone ? '' : 'checked'}>Pick people</label></div>
      <div class="people-picks" id="picks" ${ev.everyone ? 'hidden' : ''}>${active.map(m => `<label><input type="checkbox" name="r" value="${m.id}" ${!ev.everyone && ev.recipients.includes(m.id) ? 'checked' : ''}>${esc(m.name)}</label>`).join('')}</div>
      <label class="f">Suggested budget per person (optional)<input name="budget" inputmode="decimal" placeholder="$" value="${ev.budget ?? ''}"></label>
      <label class="f">Notes for everyone (optional)<textarea name="notes" maxlength="500" placeholder="e.g. Gift opening at Grandma's, 10 am">${esc(ev.notes || '')}</textarea></label>
      <label class="check"><input type="checkbox" name="autoReveal" ${ev.autoReveal ? 'checked' : ''}><span>Reveal automatically on the date<small>On that day everyone sees who bought what. Untick to have an organizer reveal it by hand.</small></span></label>
      <label class="check"><input type="checkbox" name="showBuyers" ${ev.showBuyers ? 'checked' : ''}><span>Gift givers can see who bought what<small>Handy for going in on a gift together. The person receiving still sees nothing.</small></span></label>
      <div class="sheet-actions"><button class="btn primary" type="submit">${isNew ? 'Create' : 'Save'}</button></div>
      ${!isNew && org ? `<h3>Organizer</h3><div class="stack">
        <button type="button" class="btn block" id="revealBtn">${ev.revealed ? 'Hide the reveal again' : '🎉 Reveal now'}</button>
        <button type="button" class="btn block" id="archBtn">${ev.archived ? 'Unarchive' : 'Archive (hide from the list)'}</button>
        <button type="button" class="btn block danger" id="delEv">Delete occasion and its lists</button></div>` : ''}
      ${!isNew && !org ? `<button type="button" class="btn block" id="archBtn" style="margin-top:14px">${ev.archived ? 'Unarchive' : 'Archive'}</button>` : ''}
    </form>`, b => {
    const f = b.querySelector('#evForm');
    f.querySelectorAll('input[name=who]').forEach(r => r.onchange = () => { b.querySelector('#picks').hidden = f.who.value === 'all'; });
    f.querySelectorAll('input[name=type]').forEach(r => r.onchange = () => {
      const auto = !f.name.value || /^Christmas \d{4}$|'s birthday$/.test(f.name.value);
      if (!auto) return;
      if (r.value === 'other') f.name.value = '';
      if (r.value === 'christmas') { f.name.value = 'Christmas ' + (new Date() > new Date(y, 11, 25) ? y + 1 : y); f.date.value = f.name.value.slice(-4) + '-12-25'; f.who.value = 'all'; b.querySelector('#picks').hidden = true; }
      if (r.value === 'birthday') { f.name.value = S.me.name + '\'s birthday'; f.who.value = 'some'; b.querySelector('#picks').hidden = false; }
    });
    f.onsubmit = async e => {
      e.preventDefault();
      const recipients = f.who.value === 'all' ? [] : [...f.querySelectorAll('input[name=r]:checked')].map(x => x.value);
      if (f.who.value !== 'all' && !recipients.length) return toast('Pick who is receiving gifts.');
      const p = { name: f.name.value, type: f.type.value, date: f.date.value, recipients, budget: f.budget.value, notes: f.notes.value, autoReveal: f.autoReveal.checked, showBuyers: f.showBuyers.checked };
      const r = isNew ? await act('createEvent', p, 'Occasion created. Time to make lists!') : await act('updateEvent', Object.assign(p, { id: ev.id }), 'Saved.');
      if (r) { if (isNew) { ui.eventId = r.id; ui.tab = recipients.length && !recipients.includes(S.me.id) ? 'give' : 'mine'; render(); } closeSheet(); }
    };
    const rv = b.querySelector('#revealBtn');
    if (rv) rv.onclick = async () => {
      const amIn = ev.amRecipient;
      if (!ev.revealed && !(await confirmSheet('Reveal now?', `Everyone, including the people receiving, will see who bought what${amIn ? ', and so will you for your own list' : ''}.`, 'Reveal'))) return;
      if (await act('revealEvent', { id: ev.id, revealed: !ev.revealed }, ev.revealed ? 'Hidden again.' : 'Revealed! 🎉')) render();
    };
    const ar = b.querySelector('#archBtn');
    if (ar) ar.onclick = async () => { if (await act('updateEvent', { id: ev.id, archived: !ev.archived }, ev.archived ? 'Back on the list.' : 'Archived.')) { ui.eventId = ''; closeSheet(); render(); } };
    const del = b.querySelector('#delEv');
    if (del) del.onclick = async () => {
      if (await confirmSheet('Delete this occasion?', `<b>${esc(ev.name)}</b> and every list and purchase in it will be deleted for everyone. This can't be undone.`, 'Delete', true)) {
        if (await act('deleteEvent', { id: ev.id }, 'Deleted.')) { ui.eventId = ''; render(); }
      }
    };
  });
}

// ---------------- settings & people ----------------
function settingsSheet() {
  const conn = getConn();
  const org = S.me.role === 'organizer';
  const colors = ['#e4572e', '#2e86ab', '#7a9e4b', '#c03f7a', '#f2a541', '#6c4ab6', '#17a398', '#b5651d', '#4d6cfa', '#d1495b'];
  openSheet(`${head('Me')}
    <form id="meForm"><label class="f">My name<input name="name" maxlength="40" value="${esc(S.me.name)}"></label>
      <label class="f">My colour</label><div class="people-picks">${colors.map(c => `<label style="background:${c};border-color:${c};width:36px;height:36px;padding:0;justify-content:center;color:#fff"><input type="radio" name="color" value="${c}" ${S.me.color === c ? 'checked' : ''}>${S.me.color === c ? '✓' : ''}</label>`).join('')}</div>
      <div class="sheet-actions"><button class="btn primary" type="submit">Save</button></div></form>
    ${org ? `<h3>People</h3><div class="card" style="overflow:hidden">${S.members.map(m => `<button class="list-btn" data-member="${m.id}" style="${m.active ? '' : 'opacity:.5'}">${avatar(m, 'sm')}<span class="grow">${esc(m.name)}${m.id === S.me.id ? ' (you)' : ''}</span>
      ${m.role === 'organizer' ? '<span class="chip">Organizer</span>' : ''}${m.active ? '' : '<span class="chip grey">Removed</span>'}<span class="chev">›</span></button>`).join('')}</div>
      <div class="sheet-actions"><button class="btn" id="addPerson">+ Add a person</button></div>
      <p class="muted small">Each person gets their own private link. Whoever opens it is signed in as that person, so send each link only to its owner.</p>` : ''}
    <h3>Put Giftly on your home screen</h3>
    <div class="card small" style="padding:12px 14px"><b>iPhone:</b> in Safari, tap Share → <b>Add to Home Screen</b>.<br><b>Android:</b> in Chrome, tap ⋮ → <b>Install app</b> (or Add to Home screen).</div>
    <h3>This phone</h3>
    <div class="stack">${conn.demo ? '<button class="btn block" id="resetDemo">Reset the demo</button><button class="btn block" id="leave">Leave the demo</button>' : '<button class="btn block danger" id="leave">Sign out on this phone</button>'}</div>
    <p class="muted small" style="text-align:center;margin-top:18px">Giftly · your own app, no ads or tracking</p>`, b => {
    b.querySelector('#meForm').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (await act('updateMe', { name: fd.get('name'), color: fd.get('color') || S.me.color }, 'Saved.')) closeSheet();
    };
    b.querySelectorAll('input[name=color]').forEach(r => r.onchange = () => b.querySelectorAll('input[name=color]').forEach(x => { x.parentElement.lastChild.textContent = x.checked ? '✓' : ''; }));
    b.querySelectorAll('[data-member]').forEach(x => x.onclick = () => personSheet(x.dataset.member));
    const ap = b.querySelector('#addPerson');
    if (ap) ap.onclick = () => openSheet(`${head('Add a person')}<form id="apForm"><label class="f">Name<input name="name" required maxlength="40" placeholder="e.g. Dylan"></label>
      <label class="check"><input type="checkbox" name="org"><span>Organizer<small>Can add people, create any occasion and reveal early.</small></span></label>
      <div class="sheet-actions"><button class="btn primary" type="submit">Add and get their link</button></div></form>`, bb => {
      bb.querySelector('#apForm').onsubmit = async e => {
        e.preventDefault();
        const r = await act('addMember', { name: e.target.name.value, role: e.target.org.checked ? 'organizer' : 'member' });
        if (r) shareLinkSheet(r.id, r.key);
      };
    });
    b.querySelector('#leave').onclick = async () => {
      if (conn.demo || await confirmSheet('Sign out?', 'You\'ll need your personal link to get back in. Your lists stay safe.', 'Sign out', true)) { closeSheet(); setConn(null); S = null; renderWelcome(); }
    };
    const rd = b.querySelector('#resetDemo');
    if (rd) rd.onclick = () => { resetDemo(); closeSheet(); refresh(); toast('Demo reset.'); };
  });
}

async function personSheet(id) {
  const m = member(id);
  openSheet(`${head(esc(m.name))}
    <form id="pForm"><label class="f">Name<input name="name" maxlength="40" value="${esc(m.name)}"></label>
    <label class="check"><input type="checkbox" name="org" ${m.role === 'organizer' ? 'checked' : ''}><span>Organizer</span></label>
    <div class="sheet-actions"><button class="btn primary" type="submit">Save</button></div></form>
    <h3>Their private link</h3><div class="stack">
      <button class="btn block" id="share">Send ${esc(firstName(id))} their link</button>
      <button class="btn block" id="reset">Make a new link (the old one stops working)</button>
      <button class="btn block ${m.active ? 'danger' : ''}" id="active">${m.active ? 'Remove from the group' : 'Add back to the group'}</button></div>`, b => {
    b.querySelector('#pForm').onsubmit = async e => {
      e.preventDefault();
      if (await act('updateMember', { id, name: e.target.name.value, role: e.target.org.checked ? 'organizer' : 'member' }, 'Saved.')) settingsSheet();
    };
    b.querySelector('#share').onclick = async () => {
      const r = await act('memberLinks', {});
      const mm = r && r.members.find(x => x.id === id);
      if (mm) shareLinkSheet(id, mm.key);
    };
    b.querySelector('#reset').onclick = async () => {
      if (!(await confirmSheet('Make a new link?', `${esc(m.name)}'s current link will stop working. You'll need to send them the new one.`, 'Make new link'))) return personSheet(id);
      const r = await act('resetKey', { id });
      if (r) shareLinkSheet(id, r.key);
    };
    b.querySelector('#active').onclick = async () => {
      if (m.active && !(await confirmSheet('Remove ' + m.name + '?', 'Their link stops working and they drop off everyone\'s lists. Their past lists are kept, and you can add them back later.', 'Remove', true))) return personSheet(id);
      if (await act('updateMember', { id, active: !m.active }, m.active ? 'Removed.' : 'Added back.')) settingsSheet();
    };
  });
}

function shareLinkSheet(id, key) {
  const conn = getConn();
  const m = member(id);
  const link = conn.demo ? '(demo: links only work once Giftly is set up)' : inviteLink(conn, key);
  const msg = `Hi ${firstName(id)}! Here's your own link to our family gift lists on Giftly. Add the things you'd like, and see everyone else's lists. Please keep it to yourself: it's how the app knows it's you.\n\n${link}`;
  openSheet(`${head('Send ' + esc(m.name) + ' their link')}
    <p class="muted small">Text or email this to ${esc(m.name)} only. Opening it on their phone signs them in.</p>
    <textarea class="f-input" readonly rows="6" id="linkText">${esc(msg)}</textarea>
    <div class="sheet-actions"><button class="btn" id="copy">Copy</button>${navigator.share ? '<button class="btn primary" id="shareNow">Share…</button>' : ''}</div>
    <p style="text-align:center"><button class="btn ghost sm" id="done">Done</button></p>`, b => {
    b.querySelector('#copy').onclick = async () => { try { await navigator.clipboard.writeText(msg); toast('Copied.'); } catch { b.querySelector('#linkText').select(); toast('Select and copy the text.'); } };
    const s = b.querySelector('#shareNow');
    if (s) s.onclick = () => navigator.share({ title: 'Giftly', text: msg }).catch(() => {});
    b.querySelector('#done').onclick = () => settingsSheet();
  });
}

// ---------------- clicks ----------------
document.addEventListener('click', async e => {
  if (e.target.closest('[data-stop]')) return;           // let links open
  const close = e.target.closest('[data-close]');
  if (close && !close.closest('[data-handled]')) { closeSheet(); return; }
  const tab = e.target.closest('.tabbar button');
  if (tab) { ui.tab = tab.dataset.tab; ui.person = ''; render(); window.scrollTo(0, 0); return; }
  const go = e.target.closest('[data-tab-go]');
  if (go) { ui.tab = go.dataset.tabGo; render(); return; }
  const person = e.target.closest('[data-person]');
  if (person) { ui.person = person.dataset.person; render(); window.scrollTo(0, 0); return; }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const id = a.dataset.id;
  const it = id ? S.items.find(i => i.id === id) : null;
  switch (a.dataset.act) {
    case 'back': ui.person = ''; render(); break;
    case 'addItem': itemSheet(null); break;
    case 'editItem': if (it) itemSheet(it); break;
    case 'addOffList': itemSheet(null, { ownerId: a.dataset.owner }); break;
    case 'copyItems': copySheet(); break;
    case 'claim':
      a.disabled = true;
      if ((it.qty || 1) > 1 && it.available > 1) { a.disabled = false; return qtySheet(it); }
      await act('claim', { id, qty: 1 }, 'It\'s yours. Others now see it as taken.');
      break;
    case 'claimQty': qtySheet(it); break;
    case 'unclaim':
      if (it.offList || it.removed) {
        if (!(await confirmSheet('Undo?', it.offList ? 'This gift you added will be removed.' : 'They took this off their list, so it will disappear once you let it go.', 'Undo'))) return;
      }
      await act('unclaim', { id }, 'Undone. It\'s available again.');
      break;
    case 'note': noteSheet(it); break;
    case 'newEvent': eventSheet(null); break;
  }
});
$('#occasionBtn').onclick = () => occasionSheet();
$('#settingsBtn').onclick = () => settingsSheet();

boot();
