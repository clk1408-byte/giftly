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
  if (ev.past) return fmtDate(ev.date) + ' · past';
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
    ev = list.find(e => !e.date || e.date >= S.today) || list[0] || null;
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
window.addEventListener('hashchange', () => { if (parseJoin(location.hash)) boot(); });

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
      <li>Go in on bigger gifts together and split the cost.</li>
      <li>Nobody ever sees what's been bought for them. The surprise is opening it.</li>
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
  const link = it.url ? `<a class="linkish" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-stop>View item ↗</a>` : '';
  return `<div class="meta">${it.price != null ? `<span class="price">${money(it.price)}</span>` : ''}
    <span class="chip ${p[1]}">${p[0]}</span>${(it.qty || 1) > 1 ? `<span class="muted small">wants ${it.qty}</span>` : ''}${link}</div>`;
}
function linkBtn() { return ''; }   // links now sit in the meta line as a small text link

function groupBox(it, g) {
  const org = g.organizerId === S.me.id;
  const me = g.people.find(p => p.memberId === S.me.id);
  const names = g.people.map(p => {
    const who = p.memberId === S.me.id ? 'you' : esc(firstName(p.memberId));
    return `<span class="gp ${p.paid ? 'paid' : ''}">${who} ${money(p.amount)}${p.paid && p.memberId !== g.organizerId ? ' ✓' : ''}</span>`;
  }).join('');
  let btns = '';
  if (org) btns = `<button class="btn sm" data-act="manageGroup" data-id="${it.id}" data-g="${g.id}">Manage</button>`;
  else if (me) btns = `${me.paid ? '' : `<button class="btn sm" data-act="paidMine" data-g="${g.id}">I've paid ${esc(firstName(g.organizerId))}</button>`}<button class="btn sm ghost" data-act="leaveGroup" data-g="${g.id}">Leave</button>`;
  else if (g.open) btns = `<button class="btn sm green" data-act="joinGroup" data-g="${g.id}">Join (${money(g.cost / (g.people.length + 1))} each)</button>`;
  return `<div class="group-box ${g.mine ? 'in' : ''}">
    <div><b>👥 Group gift</b> <span class="muted small">by ${org ? 'you' : esc(firstName(g.organizerId))} · ${g.cost != null ? money(g.cost) : 'cost not set'} · ${g.status === 'bought' ? 'bought' : 'planned'}${g.open ? ' · open to join' : ''}</span></div>
    <div class="gpeople">${names}</div>
    ${btns ? `<div class="actions" style="margin-top:8px">${btns}</div>` : ''}</div>`;
}

/** Everything a shopper can do with an item, in order. The first one with primary:true becomes the main button. */
function giveActions(it) {
  const acts = [];
  if (it.mine) {
    acts.push({ act: 'buy', label: it.mine.status === 'bought' ? 'Edit purchase' : 'Mark as bought', primary: true, green: it.mine.status !== 'bought' });
    acts.push({ act: 'startGroup', label: 'Split with others' });
    acts.push({ act: 'unclaim', label: 'Unclaim', danger: true });
  } else if (!myGroup(it) && it.available > 0) {
    acts.push({ act: 'claim', label: "I'll get this", primary: true, green: true });
    acts.push({ act: 'startGroup', label: 'Go in on it together' });
  }
  if ((it.offList && it.addedByMe) || it.iManage) acts.push({ act: 'editItem', label: 'Edit details' });
  return acts;
}

function statusLine(it) {
  const g = myGroup(it);
  const names = it.buyers && it.buyers.length ? it.buyers.filter(c => c.buyerId !== S.me.id).map(c => firstName(c.buyerId)).join(', ') : '';
  const extra = it.offList ? (it.addedByMe ? ' · an extra gift you added' : ' · an extra gift, not on their list') : '';
  if (it.mine) {
    const q = it.mine.qty > 1 ? ` (${it.mine.qty})` : '';
    if (it.mine.status === 'bought') return ['mine', `You bought this${q}${it.mine.cost != null ? ' · paid ' + money(it.mine.cost) : ''}${extra}`];
    return ['mine', `You're getting this${q}${extra}`];
  }
  if (g) return ['mine', `You're in on a group gift · your share ${money(myShare(g))}`];
  if (it.available > 0) return ['open', (it.qty || 1) > 1 ? `Available · ${it.available} of ${it.qty} still needed` : 'Available'];
  if (it.groups.some(x => x.open)) return ['open', 'Group gift · you can join'];
  return ['taken', `${names ? names + ' is' : 'Someone else is'} getting this${extra}`];
}

function dismissed() { return readJSON('giftly.dismissed'); }

function giveCard(it, ev) {
  const part = myPart(it);
  const [kind, text] = statusLine(it);
  const taken = kind === 'taken';
  const acts = giveActions(it);
  const main = acts.find(a => a.primary);
  const more = acts.filter(a => a !== main);
  const changeKey = it.id + ':' + it.updatedAt;
  const notes = [];
  if (part && it.removed) notes.push(`They took this off their list after you picked it.`);
  if (part && it.editedAfterClaim && !dismissed()[changeKey]) notes.push(`Details updated ${esc(fmtDate(String(it.updatedAt).slice(0, 10)))}. Worth a quick look. <button class="x" data-act="dismissChange" data-key="${esc(changeKey)}" aria-label="Dismiss">✕</button>`);
  return `<div class="card item ${taken ? 'taken' : ''} ${part ? 'mineclaim' : ''}">
    ${isNew(it) && !part ? '<span class="newdot" title="New"></span>' : ''}
    ${itemThumb(it)}
    <div class="grow"><div class="name">${esc(it.name)}</div>${it.model ? `<div class="model">${esc(it.model)}</div>` : ''}
      ${it.description ? `<div class="desc">${esc(it.description)}</div>` : ''}${itemMeta(it)}
      <div class="status-line ${kind}">${esc(text)}</div>
      ${notes.map(n => `<div class="note-quiet">${n}</div>`).join('')}
      ${it.mine && it.mine.note ? `<div class="desc muted">📝 ${esc(it.mine.note)}</div>` : ''}
      ${it.groups.map(g => groupBox(it, g)).join('')}
      ${main || more.length ? `<div class="card-actions">
        ${main ? `<button class="btn ${main.green ? 'green' : ''}" data-act="${main.act}" data-id="${it.id}">${main.label}</button>` : ''}
        ${more.length ? `<button class="btn more-btn" data-act="more" data-id="${it.id}" aria-label="More actions">⋯</button>` : ''}
      </div>` : ''}</div></div>`;
}

function moreSheet(it) {
  const acts = giveActions(it).filter(a => !a.primary);
  openSheet(`${head(esc(it.name))}
    <div class="card" style="overflow:hidden">${acts.map(a => `<button class="list-btn" data-act="${a.act}" data-id="${it.id}" data-from-more="1" style="${a.danger ? 'color:var(--berry);' : ''}min-height:52px">${a.label}</button>`).join('')}
    ${it.url ? `<a class="list-btn" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-stop style="min-height:52px;text-decoration:none;color:inherit">Open link ↗</a>` : ''}</div>`);
}

// ---------------- money helpers ----------------
const myGroup = it => (it.groups || []).find(g => g.mine);
const myShare = g => { const p = g.people.find(x => x.memberId === S.me.id); return p ? p.amount || 0 : 0; };
/** What I'm putting toward one item, and whether it's bought yet. */
function myPart(it) {
  if (it.mine) return { amount: it.mine.cost != null ? it.mine.cost : (it.price || 0) * it.mine.qty, status: it.mine.status, kind: 'solo' };
  const g = myGroup(it);
  if (g) return { amount: myShare(g), status: g.status, kind: 'group', group: g };
  return null;
}
function budgetOf(evId, rid = '') { const b = (S.budgets || []).find(x => x.eventId === evId && (x.recipientId || '') === rid); return b ? b.amount : null; }
const statusChip = s => s === 'bought' ? '<span class="chip green">Bought</span>' : '<span class="chip gold">Planned</span>';

// ---------------- My list ----------------
function renderMine(ev) {
  const own = itemsOf(ev.id, S.me.id);
  const givers = S.members.filter(m => m.active && m.id !== S.me.id).length;
  let h = `<div class="banner"><div class="big">Your ${esc(ev.type === 'christmas' ? 'Christmas ' : ev.type === 'birthday' ? 'birthday ' : '')}list</div>
    <div class="note">Shared with ${givers} ${givers === 1 ? 'person' : 'people'}. Add as much detail as you can: model, size, colour, a link.</div>
    <div class="secret"><span>🤫</span><span>The app never shows you what's been bought or by whom. You'll find out when you open your presents. Change or remove things freely: nobody's surprise gets spoiled.</span></div></div>`;
  h += `<div class="fab-row">${ev.archived ? '' : '<button class="btn primary" data-act="addItem">+ Add an item</button>'}
    ${S.items.some(i => i.ownerId === S.me.id && i.eventId !== ev.id) ? '<button class="btn" data-act="copyItems">Copy from another list</button>' : ''}</div>`;
  if (!own.length) h += `<div class="empty"><span class="em">📝</span>Nothing on your list yet.<br>Tap <b>Add an item</b> to start.</div>`;
  h += `<div class="stack">${own.map(it => `<div class="card item clickable" data-act="editItem" data-id="${it.id}">
    ${itemThumb(it)}
    <div class="grow"><div class="name">${esc(it.name)}</div>${it.model ? `<div class="model">${esc(it.model)}</div>` : ''}
      ${it.description ? `<div class="desc">${esc(it.description)}</div>` : ''}${itemMeta(it)}
      </div></div>`).join('')}</div>`;
  view.innerHTML = h;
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
    const joinable = list.filter(i => !myPart(i) && i.groups.some(g => g.open)).length;
    const covered = onList.length ? Math.round((onList.length - open) / onList.length * 100) : 0;
    const spent = list.reduce((s, i) => s + (myPart(i)?.amount || 0), 0);
    const fresh = list.filter(isNew).length;
    h += `<button class="person list-btn" data-person="${id}">${avatar(m)}
      <span class="grow"><b>${esc(m.name)}</b> ${fresh ? `<span class="chip berry">${fresh} new</span>` : ''}
        <div class="count">${onList.length ? `${onList.length} idea${onList.length > 1 ? 's' : ''} · ${open} still available` : 'No list yet'}${joinable ? ` · ${joinable} group gift${joinable > 1 ? 's' : ''} to join` : ''}${spent ? ` · <span style="color:var(--green);font-weight:600">you: ${money(spent)}</span>` : ''}</div>
        ${onList.length ? `<div class="bar"><i style="width:${covered}%"></i></div>` : ''}</span>
      <span class="chev">›</span></button>`;
  });
  h += `</div>`;
  if (ev.budget) h += `<p class="muted small" style="margin:12px 4px">Suggested spend: about ${money(ev.budget)} per person.</p>`;
  h += `<p class="muted small" style="margin:12px 4px">When you pick something, everyone else shopping sees it as taken${ev.showBuyers ? ' (and that it was you)' : ', but not who took it'}. The person receiving never sees any of this.</p>`;
  view.innerHTML = h;
}

function renderPerson(ev, pid) {
  const m = member(pid);
  const all = itemsOf(ev.id, pid);
  const spent = all.reduce((s, i) => s + (myPart(i)?.amount || 0), 0);
  const pb = budgetOf(ev.id, pid);
  const list = ui.hideTaken ? all.filter(i => i.available > 0 || myPart(i) || i.groups.some(g => g.open)) : all;
  let h = `<button class="backlink" data-act="back">‹ Everyone</button>
    <div class="row" style="margin:6px 2px 12px">${avatar(m)}<div class="grow"><h2 style="margin:0">${esc(m.name)}'s list</h2>
    <div class="muted small">${(n => n + (n === 1 ? ' idea' : ' ideas'))(all.filter(i => !i.offList).length)}${spent || pb ? ` · you: ${money(spent)}${pb ? ' of ' + money(pb) : ''}` : ''}</div></div></div>`;
  h += `<label class="toggle-row"><span>Hide what's already taken</span><input type="checkbox" id="hideTaken" ${ui.hideTaken ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--plum)"></label>`;
  if (!all.length) h += `<div class="empty"><span class="em">📝</span>${esc(m.name)} hasn't added anything yet.</div>`;
  else if (!list.length) h += `<div class="empty"><span class="em">✅</span>Everything on ${esc(m.name)}'s list is taken.</div>`;
  h += `<div class="stack">${list.map(it => giveCard(it, ev)).join('')}</div>`;
  const iManage = (m.managers || []).includes(S.me.id);
  if (iManage && !ev.archived) h = h.replace('<label class="toggle-row">', `<div class="secret" style="margin:0 0 10px"><span>🧸</span><span>You look after ${esc(m.name)}'s list. Add the things ${esc(m.name)} would like, and edit them any time.</span></div><div class="fab-row" style="margin-top:0"><button class="btn primary" data-act="addForList" data-owner="${pid}">+ Add to ${esc(m.name)}'s list</button></div><label class="toggle-row">`);
  if (!ev.archived && !iManage) h += `<div class="fab-row"><button class="btn" data-act="addOffList" data-owner="${pid}">+ I'm giving something not on the list</button></div>
    <p class="muted small" style="margin:0 4px">Getting ${esc(m.name)} something extra, alone or as a group? Add it here so others know it's covered. ${esc(m.name)} won't see it.</p>`;
  view.innerHTML = h;
  const ht = $('#hideTaken'); if (ht) ht.onchange = e => { ui.hideTaken = e.target.checked; render(); };
  if (all.length) markSeen(ev.id, pid);
}

// ---------------- Budget ----------------
function renderBought(ev) {
  const people = ev.recipients.filter(id => id !== S.me.id);
  const mineAll = S.items.filter(i => i.eventId === ev.id && myPart(i));
  let planned = 0, bought = 0;
  mineAll.forEach(i => { const p = myPart(i); if (p.status === 'bought') bought += p.amount; else planned += p.amount; });
  const total = planned + bought;
  const budget = budgetOf(ev.id);
  const pct = budget ? Math.min(100, Math.round(total / budget * 100)) : 0;
  const over = budget && total > budget;
  let h = `<h2>My budget</h2>
    <div class="card" style="padding:14px 16px">
      <div class="row"><div class="grow"><div class="muted small">${budget ? 'Total budget' : 'No budget set'}</div><div class="bignum">${budget ? money(budget) : '—'}</div></div>
        <button class="btn sm" data-act="setBudget" data-r="">${budget ? 'Change' : 'Set budget'}</button></div>
      ${budget ? `<div class="bar" style="height:10px;margin-top:10px"><i style="width:${pct}%;${over ? 'background:var(--berry)' : ''}"></i></div>` : ''}
      <div class="stats">
        <div><span class="muted small">Bought</span><b>${money(bought)}</b></div>
        <div><span class="muted small">Planned</span><b>${money(planned)}</b></div>
        <div><span class="muted small">${budget ? (over ? 'Over by' : 'Left') : 'Total'}</span><b style="${over ? 'color:var(--berry)' : ''}">${budget ? money(Math.abs(budget - total)) : money(total)}</b></div>
      </div>
      <div class="muted small" style="margin-top:8px">Only you see your budget.${ev.budget ? ` The suggested spend for this occasion is ${money(ev.budget)} per person.` : ''}</div>
    </div>`;

  // Money for group gifts
  const owedToMe = [], iOwe = [];
  mineAll.forEach(i => (i.groups || []).filter(g => g.mine).forEach(g => {
    if (g.organizerId === S.me.id) g.people.filter(p => !p.paid && p.memberId !== S.me.id).forEach(p => owedToMe.push({ i, g, p }));
    else { const me = g.people.find(p => p.memberId === S.me.id); if (me && !me.paid) iOwe.push({ i, g, p: me }); }
  }));
  if (owedToMe.length || iOwe.length) {
    h += `<h3>Group gift money</h3><div class="card" style="overflow:hidden">`;
    iOwe.forEach(({ i, g, p }) => { h += `<div class="list-btn" style="cursor:default"><div class="grow"><b>You owe ${esc(member(g.organizerId).name)} ${money(p.amount)}</b><div class="muted small">${esc(i.name)} for ${esc(member(i.ownerId).name)}</div></div>
      <button class="btn sm" data-act="paidMine" data-g="${g.id}">I've paid</button></div>`; });
    owedToMe.forEach(({ i, g, p }) => { h += `<div class="list-btn" style="cursor:default"><div class="grow"><b>${esc(member(p.memberId).name)} owes you ${money(p.amount)}</b><div class="muted small">${esc(i.name)} for ${esc(member(i.ownerId).name)}</div></div>
      <button class="btn sm" data-act="markPaid" data-g="${g.id}" data-m="${p.memberId}">Got it</button></div>`; });
    h += `</div>`;
  }

  h += `<h3>By person</h3>`;
  if (!people.length) h += `<div class="empty">This occasion is for you, so there's no one to shop for.</div>`;
  people.forEach(pid => {
    const m = member(pid);
    const list = mineAll.filter(i => i.ownerId === pid);
    const sub = list.reduce((s, i) => s + myPart(i).amount, 0);
    const pb = budgetOf(ev.id, pid);
    const pover = pb && sub > pb;
    h += `<div class="card" style="overflow:hidden;margin-bottom:10px">
      <div class="list-btn" style="cursor:default">${avatar(m, 'sm')}<b class="grow">${esc(m.name)}</b>
        <span class="${pover ? 'chip berry' : 'price'}">${money(sub)}${pb ? ' / ' + money(pb) : ''}</span>
        <button class="btn sm ghost" data-act="setBudget" data-r="${pid}">${pb ? 'Budget' : 'Set budget'}</button></div>
      ${list.map(i => { const p = myPart(i); return `<div class="list-btn" data-person-go="${pid}" style="padding-left:52px">
        <div class="grow"><b>${esc(i.name)}</b>${p.kind === 'solo' && i.mine.qty > 1 ? ' ×' + i.mine.qty : ''}
          <div class="muted small">${p.kind === 'group' ? `Your share of ${money(p.group.cost)} with ${p.group.people.length - 1} other${p.group.people.length > 2 ? 's' : ''}` : (i.model ? esc(i.model) : '')}</div>
          ${i.removed ? '<div class="small" style="color:var(--berry)">Taken off their list after you picked it</div>' : ''}
          ${i.editedAfterClaim ? '<div class="small" style="color:var(--berry)">Changed since you picked it</div>' : ''}</div>
        ${statusChip(p.status)}<span class="price">${money(p.amount)}</span></div>`; }).join('') || `<div class="list-btn muted small" style="padding-left:52px;cursor:default">Nothing picked yet</div>`}
    </div>`;
  });
  view.innerHTML = h;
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
  const forList = !!opts.forList || !!(it && it.iManage);
  const title = isNewItem ? (forList ? `Add to ${esc(owner.name)}'s list` : owner ? `Gift for ${esc(owner.name)}` : 'Add to my list') : 'Edit item';
  openSheet(`${head(title)}
    ${owner && !forList ? `<div class="secret" style="margin-top:0"><span>🤫</span><span>${esc(owner.name)} won't see this. Other people shopping will see it's covered, so they don't buy the same thing.</span></div>` : ''}
    <form id="itemForm" autocomplete="off">
      <div class="unfurl-row"><label class="f">Link (optional)<input name="url" type="url" inputmode="url" placeholder="Paste a store link" value="${esc(it.url || '')}"></label>
        <button type="button" class="btn" id="unfurlBtn" style="margin-bottom:1px">Fill in</button></div>
      <label class="f">What is it?<input name="name" required maxlength="140" placeholder="e.g. Running headlamp" value="${esc(it.name || '')}"></label>
      <label class="f">Brand / model<input name="model" maxlength="140" placeholder="e.g. Petzl Swift RL" value="${esc(it.model || '')}"></label>
      <label class="f">Details<textarea name="description" maxlength="6000" placeholder="Size, colour, where to buy, anything that helps">${esc(it.description || '')}</textarea></label>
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
      if (isNewItem) ok = await act('addItem', Object.assign(p, { eventId: ev.id, ownerId: opts.ownerId || S.me.id, forList }), forList ? `Added to ${owner.name}'s list.` : owner ? 'Added. Others will see it\'s covered.' : 'Added to your list.');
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

function buySheet(it) {
  const m = it.mine;
  const max = it.available + m.qty;
  openSheet(`${head('Your gift for ' + esc(firstName(it.ownerId)))}
    <p style="margin-top:0"><b>${esc(it.name)}</b>${it.model ? `<br><span class="muted small">${esc(it.model)}</span>` : ''}</p>
    <form id="buyForm">
      <label class="f">Status</label>
      <div class="seg"><label><input type="radio" name="status" value="planned" ${m.status !== 'bought' ? 'checked' : ''}>Planning to buy</label><label><input type="radio" name="status" value="bought" ${m.status === 'bought' ? 'checked' : ''}>Bought ✓</label></div>
      ${max > 1 ? `<label class="f">How many<select name="qty">${Array.from({ length: max }, (_, k) => k + 1).map(n => `<option ${n === m.qty ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      <label class="f">What you paid (for your budget)<input name="cost" inputmode="decimal" placeholder="${it.price != null ? money(it.price * m.qty) + ' (list price)' : '$'}" value="${m.cost ?? ''}"></label>
      <label class="f">Note to yourself<textarea name="note" maxlength="300" placeholder="e.g. Ordered on Amazon, arriving Dec 12">${esc(m.note || '')}</textarea></label>
      <p class="muted small">Only you see the price you paid and your note.</p>
      <div class="sheet-actions"><button class="btn primary" type="submit">Save</button></div></form>`, b => {
    b.querySelector('#buyForm').onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      const p = { id: it.id, status: f.status.value, cost: f.cost.value, note: f.note.value };
      if (f.qty) p.qty = +f.qty.value;
      if (await act('claim', p, p.status === 'bought' ? 'Marked as bought.' : 'Saved.')) closeSheet();
    };
  });
}

function groupSheet(it, g) {
  const isNew = !g;
  const owner = member(it.ownerId);
  const givers = S.members.filter(m => m.active && m.id !== it.ownerId);
  const cur = g ? g.people : [{ memberId: S.me.id, amount: null, custom: false, paid: true }];
  const inIds = cur.map(p => p.memberId);
  const custom = {}; cur.forEach(p => { if (p.custom) custom[p.memberId] = p.amount; });
  const defCost = g ? g.cost : (it.mine && it.mine.cost != null ? it.mine.cost : (it.price != null ? it.price * (it.mine ? it.mine.qty : 1) : ''));
  openSheet(`${head(isNew ? 'Go in on it together' : 'Group gift')}
    <p style="margin-top:0"><b>${esc(it.name)}</b> for ${esc(owner.name)}</p>
    <form id="gForm" autocomplete="off">
      <label class="f">Total cost<input name="cost" inputmode="decimal" placeholder="$" value="${defCost ?? ''}"></label>
      <label class="f">Who's in? <span style="font-weight:400">(you're buying it and collecting the money)</span></label>
      <div class="people-picks">${givers.map(m => `<label><input type="checkbox" name="p" value="${m.id}" ${inIds.includes(m.id) ? 'checked' : ''} ${m.id === S.me.id ? 'disabled' : ''}>${esc(m.id === S.me.id ? 'You' : m.name)}</label>`).join('')}</div>
      <label class="check"><input type="checkbox" name="open" ${!g || g.open ? 'checked' : ''}><span>Others can join<small>Everyone shopping sees it and can add themselves. The cost re-splits automatically.</small></span></label>
      <label class="f">Split</label>
      <div class="seg"><label><input type="radio" name="split" value="even" ${Object.keys(custom).length ? '' : 'checked'}>Evenly</label><label><input type="radio" name="split" value="custom" ${Object.keys(custom).length ? 'checked' : ''}>Custom amounts</label></div>
      <div id="splitRows" class="card" style="margin-top:8px;overflow:hidden"></div>
      <p class="muted small" id="splitNote"></p>
      <label class="f">Status</label>
      <div class="seg"><label><input type="radio" name="status" value="planned" ${!g || g.status !== 'bought' ? 'checked' : ''}>Planning to buy</label><label><input type="radio" name="status" value="bought" ${g && g.status === 'bought' ? 'checked' : ''}>Bought ✓</label></div>
      <label class="f">Note (only you see it)<textarea name="note" maxlength="300">${esc(g ? g.note : '')}</textarea></label>
      <div class="sheet-actions">${isNew ? '' : '<button type="button" class="btn danger" id="cancelG">Cancel group gift</button>'}<button class="btn primary" type="submit">${isNew ? 'Start group gift' : 'Save'}</button></div>
    </form>`, b => {
    const f = b.querySelector('#gForm');
    const paid = {}; cur.forEach(p => { paid[p.memberId] = p.paid; });
    const people = () => [S.me.id, ...[...f.querySelectorAll('input[name=p]:checked')].map(x => x.value).filter(x => x !== S.me.id)];
    const draw = () => {
      const ids = people();
      const isCustom = f.split.value === 'custom';
      const cost = Number(String(f.cost.value).replace(/[^0-9.]/g, '')) || 0;
      const shares = ids.map(id => ({ memberId: id, amount: isCustom && custom[id] !== undefined && custom[id] !== '' ? custom[id] : null }));
      const split = GiftCore.splitShares({ cost, buyerId: S.me.id }, shares);
      b.querySelector('#splitRows').innerHTML = ids.map(id => `<div class="list-btn" style="cursor:default">${avatar(member(id), 'sm')}<span class="grow">${esc(id === S.me.id ? 'You' : member(id).name)}</span>
        ${isCustom ? `<input class="f-input amt" data-m="${id}" inputmode="decimal" placeholder="${money(split[id])}" value="${custom[id] ?? ''}" style="width:110px;margin:0">` : `<b>${money(split[id])}</b>`}
        ${!isNew && id !== S.me.id && inIds.includes(id) ? `<button type="button" class="btn sm ${paid[id] ? 'green' : ''}" data-paid="${id}">${paid[id] ? 'Paid ✓' : 'Not paid'}</button>` : ''}</div>`).join('');
      const sum = ids.reduce((s, id) => s + (split[id] || 0), 0);
      b.querySelector('#splitNote').textContent = isCustom ? (Math.abs(sum - cost) > 0.009 ? `Amounts add up to ${money(sum)}, not ${money(cost)}.` : 'Leave an amount blank to split the rest evenly.') : (ids.length < 2 ? 'Tick who\'s going in with you, or leave it open for others to join.' : '');
      b.querySelectorAll('.amt').forEach(inp => inp.oninput = () => { custom[inp.dataset.m] = inp.value.trim(); const pos = inp.selectionStart; draw(); const again = b.querySelector(`.amt[data-m="${inp.dataset.m}"]`); again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* */ } });
      b.querySelectorAll('[data-paid]').forEach(btn => btn.onclick = async () => {
        const id = btn.dataset.paid;
        if (await act('setPaid', { id: g.id, memberId: id, paid: !paid[id] }, !paid[id] ? member(id).name + ' marked as paid.' : 'Marked as not paid.')) { paid[id] = !paid[id]; draw(); }
      });
    };
    f.querySelectorAll('input[name=p], input[name=split]').forEach(x => x.onchange = draw);
    f.cost.oninput = draw;
    draw();
    f.onsubmit = async e => {
      e.preventDefault();
      const ids = people();
      if (ids.length < 2 && !f.open.checked) return toast('Pick at least one other person, or let others join.');
      const amounts = {};
      ids.forEach(id => { amounts[id] = f.split.value === 'custom' && custom[id] !== undefined && custom[id] !== '' ? custom[id] : null; });
      const p = { cost: f.cost.value, people: ids.filter(x => x !== S.me.id), amounts, open: f.open.checked, status: f.status.value, note: f.note.value };
      const ok = isNew ? await act('startGroup', Object.assign(p, { itemId: it.id }), 'Group gift started. Others see it as taken.') : await act('updateGroup', Object.assign(p, { id: g.id }), 'Saved.');
      if (ok) closeSheet();
    };
    const cg = b.querySelector('#cancelG');
    if (cg) cg.onclick = async () => {
      if (await confirmSheet('Cancel this group gift?', `Everyone drops out and <b>${esc(it.name)}</b> becomes available again${it.offList ? ' (this gift you added will be removed)' : ''}.`, 'Cancel group gift', true)) act('cancelGroup', { id: g.id }, 'Group gift cancelled.');
      else groupSheet(it, g);
    };
  });
}

function budgetSheet(rid) {
  const ev = currentEvent();
  const cur = budgetOf(ev.id, rid);
  openSheet(`${head(rid ? 'Budget for ' + esc(member(rid).name) : 'My budget for ' + esc(ev.name))}
    <p class="muted small">Only you see this. It's just to help you keep track.</p>
    <form id="bForm"><label class="f">Amount<input name="amount" inputmode="decimal" placeholder="$" value="${cur ?? ''}"></label>
    <div class="sheet-actions">${cur != null ? '<button type="button" class="btn" id="clearB">Clear</button>' : ''}<button class="btn primary" type="submit">Save</button></div></form>`, b => {
    b.querySelector('#bForm').onsubmit = async e => { e.preventDefault(); if (await act('setBudget', { eventId: ev.id, recipientId: rid, amount: e.target.amount.value }, 'Budget saved.')) closeSheet(); };
    const c = b.querySelector('#clearB'); if (c) c.onclick = async () => { if (await act('setBudget', { eventId: ev.id, recipientId: rid, amount: '' }, 'Budget cleared.')) closeSheet(); };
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
  const active = S.members.filter(m => m.active);
  const cur = currentEvent();
  ev = ev || { type: 'birthday', name: S.me.name + '\'s birthday', showBuyers: false, everyone: false, recipients: [S.me.id], date: '',
    allMembers: !cur || cur.allMembers, participants: cur ? cur.participants : [] };
  const inIds = ev.allMembers ? active.map(m => m.id) : ev.participants;
  const org = S.me.role === 'organizer';
  openSheet(`${head(isNew ? 'New occasion' : 'Edit occasion')}
    <form id="evForm" autocomplete="off">
      <label class="f">Kind</label>
      <div class="seg" id="typeSeg">${['christmas', 'birthday', 'other'].map(t => `<label><input type="radio" name="type" value="${t}" ${ev.type === t ? 'checked' : ''}>${EMOJI[t]} ${t === 'other' ? 'Other' : t[0].toUpperCase() + t.slice(1)}</label>`).join('')}</div>
      <label class="f">Name<input name="name" required maxlength="80" placeholder="e.g. Dylan's birthday" value="${esc(ev.name || '')}"></label>
      <label class="f">Date (gifts are opened)<input name="date" type="date" value="${esc(ev.date || '')}"></label>
      <label class="f">Who's in this occasion? <span style="font-weight:400">(only they see it and its lists)</span></label>
      <div class="people-picks" id="inPicks">${active.map(m => `<label><input type="checkbox" name="in" value="${m.id}" ${inIds.includes(m.id) ? 'checked' : ''}>${esc(m.name)}</label>`).join('')}</div>
      <label class="f">Who's receiving gifts?</label>
      <div class="seg"><label><input type="radio" name="who" value="all" ${ev.everyone ? 'checked' : ''}>Everyone in it</label><label><input type="radio" name="who" value="some" ${ev.everyone ? '' : 'checked'}>Pick people</label></div>
      <div class="people-picks" id="picks" ${ev.everyone ? 'hidden' : ''}>${active.map(m => `<label><input type="checkbox" name="r" value="${m.id}" ${!ev.everyone && ev.recipients.includes(m.id) ? 'checked' : ''}>${esc(m.name)}</label>`).join('')}</div>
      <label class="f">Suggested spend per person (optional, everyone sees it)<input name="budget" inputmode="decimal" placeholder="$" value="${ev.budget ?? ''}"></label>
      <label class="f">Notes for everyone (optional)<textarea name="notes" maxlength="500" placeholder="e.g. Gift opening at Grandma's, 10 am">${esc(ev.notes || '')}</textarea></label>
      <label class="check"><input type="checkbox" name="showBuyers" ${ev.showBuyers ? 'checked' : ''}><span>Gift givers can see who's getting what<small>Otherwise others just see "Taken". Group gifts always show who's in. The person receiving never sees any of it.</small></span></label>
      <div class="sheet-actions"><button class="btn primary" type="submit">${isNew ? 'Create' : 'Save'}</button></div>
      ${!isNew && org ? `<h3>Organizer</h3><div class="stack">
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
      let participants = [...f.querySelectorAll('input[name=in]:checked')].map(x => x.value);
      recipients.forEach(id => { if (!participants.includes(id)) participants.push(id); });
      if (participants.length < 2) return toast('Pick at least two people for this occasion.');
      const p = { name: f.name.value, type: f.type.value, date: f.date.value, recipients, participants, budget: f.budget.value, notes: f.notes.value, showBuyers: f.showBuyers.checked };
      const r = isNew ? await act('createEvent', p, 'Occasion created. Time to make lists!') : await act('updateEvent', Object.assign(p, { id: ev.id }), 'Saved.');
      if (r) { if (isNew) { ui.eventId = r.id; ui.tab = recipients.length && !recipients.includes(S.me.id) ? 'give' : 'mine'; render(); } closeSheet(); }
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
      <label class="check"><input type="checkbox" name="org"><span>Organizer<small>Can add people and manage any occasion.</small></span></label>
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
    <label class="f">Who looks after ${esc(firstName(id))}'s list? <span style="font-weight:400">(for young kids: they can add and edit items on it)</span></label>
    <div class="people-picks">${S.members.filter(x => x.active && x.id !== id).map(x => `<label><input type="checkbox" name="mgr" value="${x.id}" ${(m.managers || []).includes(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div>
    <div class="sheet-actions"><button class="btn primary" type="submit">Save</button></div></form>
    <h3>Their private link</h3><div class="stack">
      <button class="btn block" id="share">Send ${esc(firstName(id))} their link</button>
      <button class="btn block" id="reset">Make a new link (the old one stops working)</button>
      <button class="btn block ${m.active ? 'danger' : ''}" id="active">${m.active ? 'Remove from the group' : 'Add back to the group'}</button></div>`, b => {
    b.querySelector('#pForm').onsubmit = async e => {
      e.preventDefault();
      const managers = [...e.target.querySelectorAll('input[name=mgr]:checked')].map(x => x.value);
      if (await act('updateMember', { id, name: e.target.name.value, role: e.target.org.checked ? 'organizer' : 'member', managers }, 'Saved.')) settingsSheet();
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
  const pg = e.target.closest('[data-person-go]');
  if (pg) { ui.tab = 'give'; ui.person = pg.dataset.personGo; render(); window.scrollTo(0, 0); return; }
  const person = e.target.closest('[data-person]');
  if (person) { ui.person = person.dataset.person; render(); window.scrollTo(0, 0); return; }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  if (a.dataset.fromMore) closeSheet();
  const id = a.dataset.id;
  const it = id ? S.items.find(i => i.id === id) : null;
  switch (a.dataset.act) {
    case 'back': ui.person = ''; render(); break;
    case 'addItem': itemSheet(null); break;
    case 'editItem': if (it) itemSheet(it); break;
    case 'addOffList': itemSheet(null, { ownerId: a.dataset.owner }); break;
    case 'addForList': itemSheet(null, { ownerId: a.dataset.owner, forList: true }); break;
    case 'copyItems': copySheet(); break;
    case 'claim':
      a.disabled = true;
      await act('claim', { id, qty: 1 }, (it.qty || 1) > 1 ? 'Got 1. Tap Mark as bought to change how many.' : 'It\'s yours. Others now see it as taken.');
      break;
    case 'buy': buySheet(it); break;
    case 'more': moreSheet(it); break;
    case 'dismissChange': { const d = dismissed(); d[a.dataset.key] = 1; localStorage.setItem('giftly.dismissed', JSON.stringify(d)); render(); break; }
    case 'unclaim':
      if (it.offList || it.removed) {
        if (!(await confirmSheet('Undo?', it.offList ? 'This gift you added will be removed.' : 'They took this off their list, so it will disappear once you let it go.', 'Undo'))) return;
      }
      await act('unclaim', { id }, 'Unclaimed. It\'s available again.');
      break;
    case 'startGroup': groupSheet(it, null); break;
    case 'manageGroup': groupSheet(it, it.groups.find(g => g.id === a.dataset.g)); break;
    case 'joinGroup': a.disabled = true; await act('joinGroup', { id: a.dataset.g }, 'You\'re in! Your share is shown on the gift.'); break;
    case 'leaveGroup':
      if (await confirmSheet('Leave this group gift?', 'The cost re-splits among the others.', 'Leave', true)) act('leaveGroup', { id: a.dataset.g }, 'You left the group gift.');
      break;
    case 'paidMine': a.disabled = true; await act('setPaid', { id: a.dataset.g, memberId: S.me.id, paid: true }, 'Marked as paid.'); break;
    case 'markPaid': a.disabled = true; await act('setPaid', { id: a.dataset.g, memberId: a.dataset.m, paid: true }, 'Marked as paid.'); break;
    case 'setBudget': budgetSheet(a.dataset.r || ''); break;
    case 'newEvent': eventSheet(null); break;
  }
});
$('#occasionBtn').onclick = () => occasionSheet();
$('#settingsBtn').onclick = () => settingsSheet();

boot();
