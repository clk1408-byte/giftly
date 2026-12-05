// Run: node tests/core.test.js
// Checks the secrecy rules: the person receiving must never see what's been bought.
const assert = require('assert');
const C = require('../js/core.js');

let n = 0;
function ctx(today = '2026-12-05') {
  return { now: today + 'T12:00:00Z', today, id: p => p + (++n), key: () => 'k' + (++n) };
}
function setup() {
  const db = C.emptyDb();
  db.members.push({ id: 'chris', name: 'Christian', key: 'kc', role: 'organizer', active: true });
  const c = ctx();
  const tami = C.apply(db, 'chris', 'addMember', { name: 'Tami' }, c);
  const dylan = C.apply(db, 'chris', 'addMember', { name: 'Dylan' }, c);
  const ev = C.apply(db, 'chris', 'createEvent', { name: 'Christmas 2026', type: 'christmas', date: '2026-12-25' }, c).id;
  return { db, tami: tami.id, dylan: dylan.id, ev, c };
}
function test(name, fn) { fn(); console.log('ok  ' + name); }
const view = (db, who, today = '2026-12-05') => C.viewFor(db, who, today);
const json = v => JSON.stringify(v);

test('owner sees own list but no buying info before reveal', () => {
  const { db, tami, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Kindle', model: 'Paperwhite', price: '$159.99', url: 'amazon.ca/x' }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  const v = view(db, tami);
  const it = v.items.find(i => i.id === id);
  assert.equal(it.name, 'Kindle'); assert.equal(it.price, 159.99); assert.equal(it.url, 'https://amazon.ca/x');
  for (const k of ['taken', 'available', 'claims', 'myQty', 'claimCount', 'removed']) assert.ok(!(k in it), 'leaked ' + k);
  assert.ok(!json(v).includes('"buyerId"'));
});

test('other givers see it as taken, without the buyer by default', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Kindle' }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  const d = view(db, dylan).items.find(i => i.id === id);
  assert.equal(d.available, 0); assert.equal(d.myQty, 0); assert.ok(!d.claims);
  const ch = view(db, 'chris').items.find(i => i.id === id);
  assert.equal(ch.myQty, 1);
  assert.throws(() => C.apply(db, dylan, 'claim', { id }, c), /just got this/);
});

test('showBuyers lets givers see names, still hidden from the owner', () => {
  const { db, tami, dylan, ev, c } = setup();
  C.apply(db, 'chris', 'updateEvent', { id: ev, showBuyers: true }, c);
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Scarf' }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  assert.equal(view(db, dylan).items.find(i => i.id === id).claims[0].buyerId, 'chris');
  assert.ok(!('claims' in view(db, tami).items.find(i => i.id === id)));
});

test('off-list gifts are invisible to the owner until reveal', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, 'chris', 'addItem', { eventId: ev, ownerId: tami, name: 'Spa day' }, c).id;
  assert.ok(!view(db, tami).items.some(i => i.id === id));
  const d = view(db, dylan).items.find(i => i.id === id);
  assert.equal(d.offList, true); assert.equal(d.available, 0); assert.ok(!d.addedBy);
  assert.equal(view(db, 'chris').items.find(i => i.id === id).addedBy, 'chris');
  const after = view(db, tami, '2026-12-25').items.find(i => i.id === id);
  assert.equal(after.addedBy, 'chris'); assert.equal(after.claims[0].buyerId, 'chris');
});

test('removing a bought item looks normal to the owner, buyer keeps it', () => {
  const { db, tami, dylan, ev, c } = setup();
  const a = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Bought one' }, c).id;
  const b = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Not bought' }, c).id;
  C.apply(db, 'chris', 'claim', { id: a }, c);
  const r1 = C.apply(db, tami, 'removeItem', { id: a }, c);
  const r2 = C.apply(db, tami, 'removeItem', { id: b }, c);
  assert.deepEqual(r1, r2);
  assert.ok(!view(db, tami).items.length);
  assert.ok(!view(db, dylan).items.length);
  const mine = view(db, 'chris').items.find(i => i.id === a);
  assert.equal(mine.removed, true); assert.equal(mine.myQty, 1);
});

test('auto reveal on the date shows everyone who bought what', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Kindle' }, c).id;
  C.apply(db, dylan, 'claim', { id, note: 'with gift card' }, c);
  const t = view(db, tami, '2026-12-25');
  assert.equal(t.events[0].revealed, true);
  assert.equal(t.items[0].claims[0].buyerId, dylan);
  assert.equal(view(db, 'chris', '2026-12-25').items[0].claims[0].buyerId, dylan);
});

test('manual reveal is organizer-only; a recipient cannot move the date into the past', () => {
  const { db, tami, ev, c } = setup();
  assert.throws(() => C.apply(db, tami, 'revealEvent', { id: ev }, c), /organizer/);
  const bday = C.apply(db, tami, 'createEvent', { name: "Tami's birthday", type: 'birthday', date: '2027-03-02', recipients: [tami] }, c).id;
  assert.throws(() => C.apply(db, tami, 'updateEvent', { id: bday, date: '2026-12-01' }, c), /reveal/);
  C.apply(db, tami, 'updateEvent', { id: bday, date: '2027-03-03' }, c);
  C.apply(db, 'chris', 'revealEvent', { id: ev }, c);
  assert.equal(view(db, tami).events.find(e => e.id === ev).revealed, true);
});

test('birthday: only the birthday person can have a list', () => {
  const { db, tami, dylan, c } = setup();
  const b = C.apply(db, dylan, 'createEvent', { name: "Dylan's birthday", type: 'birthday', date: '2027-02-10', recipients: [dylan] }, c).id;
  C.apply(db, dylan, 'addItem', { eventId: b, name: 'Lego' }, c);
  assert.throws(() => C.apply(db, tami, 'addItem', { eventId: b, name: 'x' }, c), /isn't receiving/);
  assert.equal(view(db, tami).items.length, 1);
});

test('quantities: several people can each take one', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Books', qty: 3 }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  C.apply(db, dylan, 'claim', { id }, c);
  assert.equal(view(db, dylan).items[0].available, 1);
  assert.throws(() => C.apply(db, 'chris', 'claim', { id, qty: 3 }, c), /Only 2 left/);
  C.apply(db, 'chris', 'unclaim', { id }, c);
  assert.equal(view(db, dylan).items[0].available, 2);
});

test('owner edits after a purchase are flagged to the buyer only', () => {
  const { db, tami, ev } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Shoes' }, ctx('2026-12-05')).id;
  C.apply(db, 'chris', 'claim', { id }, ctx('2026-12-06'));
  C.apply(db, tami, 'updateItem', { id, description: 'Size 8 please' }, ctx('2026-12-07'));
  assert.equal(view(db, 'chris').items[0].editedAfterClaim, true);
  assert.ok(!('editedAfterClaim' in view(db, tami).items[0]));
});

test('keys are never in a view; deactivated links stop working; last organizer is kept', () => {
  const { db, tami, c } = setup();
  assert.ok(!json(view(db, 'chris')).includes('"key"'));
  assert.throws(() => C.apply(db, tami, 'memberLinks', {}, c), /organizer/);
  assert.equal(C.apply(db, 'chris', 'memberLinks', {}, c).members.length, 3);
  assert.throws(() => C.apply(db, 'chris', 'updateMember', { id: 'chris', role: 'member' }, c), /at least one organizer/);
  C.apply(db, 'chris', 'updateMember', { id: tami, active: false }, c);
  assert.throws(() => view(db, tami), /no longer active/);
});

test('copy items from an old list', () => {
  const { db, tami, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Socks' }, c).id;
  const b = C.apply(db, 'chris', 'createEvent', { name: 'Bday', date: '2027-05-01', recipients: [tami] }, c).id;
  assert.equal(C.apply(db, tami, 'copyItems', { toEventId: b, itemIds: [id] }, c).copied, 1);
  assert.equal(view(db, tami).items.filter(i => i.eventId === b).length, 1);
});

console.log('\nAll core tests passed.');
