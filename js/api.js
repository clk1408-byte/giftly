// Talks to the Giftly server (Google Apps Script), or to a pretend one in demo mode.
// Both answer with { state, result } where state is only what this person may see.
/* global GiftCore */

const CONN = 'giftly.conn';
const CACHE = 'giftly.cache';
const DEMO_DB = 'giftly.demo2';

export function getConn() { try { return JSON.parse(localStorage.getItem(CONN)) || null; } catch { return null; } }
export function setConn(c) { if (c) localStorage.setItem(CONN, JSON.stringify(c)); else { localStorage.removeItem(CONN); localStorage.removeItem(CACHE); } }
export function cachedState() { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch { return null; } }

/** Reads "#join=DEPLOYMENT.KEY" (or a full pasted link) into a connection. */
export function parseJoin(text) {
  const m = String(text || '').match(/join=([A-Za-z0-9_-]{10,})\.([A-Za-z0-9]{12,})/);
  return m ? { sid: m[1], key: m[2] } : null;
}
export function inviteLink(conn, key) {
  return location.origin + location.pathname.replace(/index\.html$/, '') + '#join=' + conn.sid + '.' + key;
}

export async function call(action = 'state', params = {}) {
  const conn = getConn();
  if (!conn) throw new Error('Not connected');
  let res;
  if (conn.demo) res = demoCall(conn, action, params);
  else {
    const r = await fetch('https://script.google.com/macros/s/' + conn.sid + '/exec', {
      method: 'POST', body: JSON.stringify({ k: conn.key, action, params }), redirect: 'follow'
    });
    if (!r.ok) throw new Error('The server didn\'t answer (' + r.status + ').');
    res = await r.json();
  }
  if (!res.ok) { const e = new Error(res.error || 'Something went wrong'); e.code = res.code; throw e; }
  if (res.state) localStorage.setItem(CACHE, JSON.stringify(res.state));
  return res;
}

// ---------------- demo mode: the real rules, running on this phone only ----------------

function today() {
  const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function rid(p) { return p + Math.random().toString(36).slice(2, 10); }

function demoDb() {
  try { const db = JSON.parse(localStorage.getItem(DEMO_DB)); if (db) return db; } catch { /* reseed */ }
  const db = seedDemo(); localStorage.setItem(DEMO_DB, JSON.stringify(db)); return db;
}
export function resetDemo() { localStorage.removeItem(DEMO_DB); localStorage.removeItem(CACHE); }

function demoCall(conn, action, params) {
  const db = demoDb();
  const ctx = { now: new Date().toISOString(), today: today(), id: rid, key: () => rid('k') };
  try {
    let result = {};
    if (action === 'unfurl') return { ok: true, data: { error: 'Fill from link works once Giftly is connected to your Google Sheet.' } };
    if (action !== 'state') { result = GiftCore.apply(db, conn.as, action, params, ctx) || {}; localStorage.setItem(DEMO_DB, JSON.stringify(db)); }
    return { ok: true, result, state: GiftCore.viewFor(db, conn.as, ctx.today) };
  } catch (e) { return { ok: false, error: e.message, code: e.code }; }
}

function seedDemo() {
  const y = new Date().getFullYear();
  const xmas = (new Date() > new Date(y, 11, 25) ? y + 1 : y) + '-12-25';
  const t = new Date().toISOString();
  const M = (id, name, role, color) => ({ id, name, key: 'k' + id, role, active: true, color, createdAt: t });
  const db = { members: [
    M('chris', 'Christian', 'organizer', '#e4572e'), M('tami', 'Tami', 'organizer', '#2e86ab'), M('dylan', 'Dylan', 'member', '#7a9e4b'),
    M('jess', 'Jess', 'member', '#c03f7a'), M('mark', 'Mark', 'member', '#f2a541'), M('lynn', 'Lynn', 'member', '#6c4ab6')
  ], events: [], items: [], claims: [], shares: [], budgets: [] };
  db.events.push({ id: 'xmas', name: 'Christmas ' + xmas.slice(0, 4), type: 'christmas', date: xmas, notes: 'Gift opening at Lynn\'s, Christmas morning.', recipients: [],
    createdBy: 'tami', showBuyers: false, budget: 75, archived: false, createdAt: t });
  db.events.push({ id: 'dbday', name: 'Dylan\'s birthday', type: 'birthday', date: (y + 1) + '-02-14', notes: '', recipients: ['dylan'],
    createdBy: 'dylan', showBuyers: false, budget: null, archived: false, createdAt: t });
  const I = (id, ev, owner, name, model, price, priority, extra = {}) => db.items.push(Object.assign({ id, eventId: ev, ownerId: owner, addedBy: owner, name, model,
    description: '', price, url: '', image: '', priority, qty: 1, createdAt: t, updatedAt: t, removed: false }, extra));
  I('i1', 'xmas', 'tami', 'E-reader', 'Kobo Clara BW', 179.99, 1, { url: 'https://www.kobo.com', description: 'The black-and-white one, not colour. Any case is fine.' });
  I('i2', 'xmas', 'tami', 'Cozy wool socks', 'Smartwool Everyday, size M', 29.99, 2, { qty: 3, description: 'Any colours except yellow.' });
  I('i3', 'xmas', 'tami', 'Cookbook', 'Ottolenghi Simple', 45, 3);
  I('i4', 'xmas', 'chris', 'Running headlamp', 'Petzl Swift RL', 129.95, 1, { url: 'https://www.mec.ca', description: 'For winter morning runs.' });
  I('i5', 'xmas', 'chris', 'Foam roller', 'TriggerPoint GRID', 49.99, 2);
  I('i6', 'xmas', 'chris', 'Coffee beans', 'Any local roaster, whole bean', 22, 3, { qty: 2 });
  I('i7', 'xmas', 'dylan', 'Lego set', 'Lego Technic 42171', 89.99, 1, { url: 'https://www.lego.com/en-ca' });
  I('i8', 'xmas', 'dylan', 'Hoodie', 'Roots Cooper Beaver, size L, grey', 88, 2);
  I('i9', 'xmas', 'jess', 'Plant stand', 'Bamboo, 3-tier', 59.99, 2);
  I('i10', 'xmas', 'jess', 'Candle', 'Any cedar scent', 25, 3);
  I('i11', 'xmas', 'mark', 'Cordless drill', 'DeWalt 20V Max DCD771C2', 149, 1);
  I('i12', 'xmas', 'lynn', 'Photo book', 'Family photos from this year', 60, 1);
  I('i13', 'dbday', 'dylan', 'Video game', 'Mario Kart World (Switch 2)', 89.99, 1);
  I('i14', 'dbday', 'dylan', 'Bluetooth speaker', 'JBL Flip 6', 129.99, 2);
  const Cl = (item, buyer, status = 'planned', cost = null, extra = {}) => { const c = Object.assign({ id: rid('c'), itemId: item, buyerId: buyer, qty: 1, note: '', at: t, status, cost, group: false, open: false }, extra); db.claims.push(c); return c; };
  const Sh = (claim, who, paid = false, amount = null) => db.shares.push({ id: rid('s'), claimId: claim.id, memberId: who, amount, paid, joinedAt: t });
  Cl('i1', 'chris', 'bought', 159.99); Cl('i2', 'dylan'); Cl('i7', 'jess', 'bought'); Cl('i11', 'tami'); Cl('i13', 'mark');
  // Tami's group gift for Christian: the headlamp, split with Lynn and Mark, open to more
  const g1 = Cl('i4', 'tami', 'bought', null, { group: true, open: true, cost: 129.95 });
  Sh(g1, 'tami', true); Sh(g1, 'lynn', true); Sh(g1, 'mark');
  // Christian's group gift for Lynn: the photo book, split with Jess
  const g2 = Cl('i12', 'chris', 'planned', null, { group: true, open: true, cost: 60 });
  Sh(g2, 'chris', true); Sh(g2, 'jess');
  db.items.push({ id: 'i15', eventId: 'xmas', ownerId: 'chris', addedBy: 'lynn', name: 'Race entry gift card', model: 'Running Room', description: '', price: 50, url: '', image: '',
    priority: 2, qty: 1, createdAt: t, updatedAt: t, removed: false });
  Cl('i15', 'lynn');
  db.budgets.push({ memberId: 'chris', eventId: 'xmas', recipientId: '', amount: 400 }, { memberId: 'chris', eventId: 'xmas', recipientId: 'tami', amount: 200 },
    { memberId: 'tami', eventId: 'xmas', recipientId: '', amount: 350 });
  return db;
}
