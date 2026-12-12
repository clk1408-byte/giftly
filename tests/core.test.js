// Run: node tests/core.test.js
// Checks the secrecy rules (the person receiving never sees what's been bought), group gifts and budgets.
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
  const tami = C.apply(db, 'chris', 'addMember', { name: 'Tami' }, c).id;
  const dylan = C.apply(db, 'chris', 'addMember', { name: 'Dylan' }, c).id;
  const jess = C.apply(db, 'chris', 'addMember', { name: 'Jess' }, c).id;
  const ev = C.apply(db, 'chris', 'createEvent', { name: 'Christmas 2026', type: 'christmas', date: '2026-12-25' }, c).id;
  return { db, tami, dylan, jess, ev, c };
}
function test(name, fn) { fn(); console.log('ok  ' + name); }
const view = (db, who, today = '2026-12-05') => C.viewFor(db, who, today);
const json = v => JSON.stringify(v);
const SECRET_KEYS = ['taken', 'available', 'groups', 'mine', 'buyers', 'removed', 'offList', 'editedAfterClaim', 'addedBy'];
function assertClean(v, owner) {
  v.items.filter(i => i.ownerId === owner).forEach(it => SECRET_KEYS.forEach(k => assert.ok(!(k in it), 'leaked ' + k + ' on ' + it.name)));
}

test('owner sees own list with no buying info, before and long after the date', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Kindle', model: 'Paperwhite', price: '$159.99', url: 'amazon.ca/x' }, c).id;
  C.apply(db, 'chris', 'claim', { id, status: 'bought', cost: 140 }, c);
  const other = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Scarf', price: 60 }, c).id;
  C.apply(db, 'chris', 'startGroup', { itemId: other, people: [dylan] }, c);
  for (const day of ['2026-12-05', '2026-12-25', '2027-06-01']) {
    const v = view(db, tami, day);
    assert.equal(v.items.length, 2);
    assertClean(v, tami);
    assert.ok(!/buyerId|organizerId|"people"/.test(json(v)));
  }
  const it = view(db, tami).items.find(i => i.id === id);
  assert.equal(it.price, 159.99); assert.equal(it.url, 'https://amazon.ca/x');
});

test('other givers see it as taken, without the buyer by default', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Kindle' }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  const d = view(db, dylan).items.find(i => i.id === id);
  assert.equal(d.available, 0); assert.equal(d.mine, null); assert.ok(!d.buyers);
  assert.equal(view(db, 'chris').items.find(i => i.id === id).mine.status, 'planned');
  assert.throws(() => C.apply(db, dylan, 'claim', { id }, c), /just got this/);
});

test('showBuyers lets givers see names, still hidden from the owner', () => {
  const { db, tami, dylan, ev, c } = setup();
  C.apply(db, 'chris', 'updateEvent', { id: ev, showBuyers: true }, c);
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Scarf' }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  assert.equal(view(db, dylan).items.find(i => i.id === id).buyers[0].buyerId, 'chris');
  assertClean(view(db, tami), tami);
});

test('gifts not on the list are invisible to the owner, always', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, 'chris', 'addItem', { eventId: ev, ownerId: tami, name: 'Spa day' }, c).id;
  assert.ok(!view(db, tami).items.some(i => i.id === id));
  assert.ok(!view(db, tami, '2027-01-01').items.some(i => i.id === id));
  const d = view(db, dylan).items.find(i => i.id === id);
  assert.equal(d.offList, true); assert.equal(d.available, 0); assert.ok(!d.addedBy);
  assert.equal(view(db, 'chris').items.find(i => i.id === id).addedBy, 'chris');
});

test('removing a picked item looks normal to the owner, buyer keeps it', () => {
  const { db, tami, dylan, ev, c } = setup();
  const a = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Picked' }, c).id;
  const b = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Not picked' }, c).id;
  C.apply(db, 'chris', 'claim', { id: a }, c);
  assert.deepEqual(C.apply(db, tami, 'removeItem', { id: a }, c), C.apply(db, tami, 'removeItem', { id: b }, c));
  assert.ok(!view(db, tami).items.length);
  assert.ok(!view(db, dylan).items.length);
  const mine = view(db, 'chris').items.find(i => i.id === a);
  assert.equal(mine.removed, true); assert.ok(mine.mine);
});

test('there is no reveal action any more', () => {
  const { db, ev, c } = setup();
  assert.throws(() => C.apply(db, 'chris', 'revealEvent', { id: ev }, c), /Unknown action/);
});

test('planned vs bought, with the price actually paid', () => {
  const { db, tami, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Boots', price: 200 }, c).id;
  C.apply(db, 'chris', 'claim', { id }, c);
  C.apply(db, 'chris', 'claim', { id, status: 'bought', cost: '$149.50' }, c);
  const m = view(db, 'chris').items[0].mine;
  assert.equal(m.status, 'bought'); assert.equal(m.cost, 149.5);
});

test('group gift: split evenly, join, leave, paid tracking', () => {
  const { db, tami, dylan, jess, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Stand mixer', price: 100 }, c).id;
  const g = C.apply(db, 'chris', 'startGroup', { itemId: id, people: [dylan] }, c).id;
  let it = view(db, jess).items[0];
  assert.equal(it.available, 0); assert.equal(it.groups.length, 1);
  assert.deepEqual(it.groups[0].people.map(p => p.amount), [50, 50]);
  assert.equal(it.groups[0].mine, false);
  C.apply(db, jess, 'joinGroup', { id: g }, c);
  it = view(db, jess).items[0];
  assert.deepEqual(it.groups[0].people.map(p => p.amount), [33.34, 33.33, 33.33]); // organizer takes the extra cent
  assert.equal(it.groups[0].people[0].paid, true);                                 // organizer paid the store
  assert.throws(() => C.apply(db, dylan, 'setPaid', { id: g, memberId: jess, paid: true }, c), /organizer/);
  C.apply(db, jess, 'setPaid', { id: g, memberId: jess, paid: true }, c);
  C.apply(db, 'chris', 'setPaid', { id: g, memberId: dylan, paid: true }, c);
  assert.ok(view(db, 'chris').items[0].groups[0].people.every(p => p.paid));
  C.apply(db, jess, 'leaveGroup', { id: g }, c);
  assert.equal(view(db, 'chris').items[0].groups[0].people.length, 2);
  assert.throws(() => C.apply(db, tami, 'joinGroup', { id: g }, c), /own list/);
  assert.throws(() => C.apply(db, 'chris', 'startGroup', { itemId: id, people: [tami] }, c), /own list|just got/);
});

test('group gift: custom amounts, rest split evenly, closed groups, cancel', () => {
  const { db, tami, dylan, jess, ev, c } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Bike', price: 500 }, c).id;
  const g = C.apply(db, 'chris', 'startGroup', { itemId: id, people: [dylan, jess], cost: 450, amounts: { [jess]: 50 }, open: false }, c).id;
  const ppl = view(db, 'chris').items[0].groups[0].people;
  const by = Object.fromEntries(ppl.map(p => [p.memberId, p.amount]));
  assert.deepEqual(by, { chris: 200, [dylan]: 200, [jess]: 50 });
  const outsider = C.apply(db, 'chris', 'addMember', { name: 'Mark' }, c).id;
  assert.throws(() => C.apply(db, outsider, 'joinGroup', { id: g }, c), /closed/);
  assert.throws(() => C.apply(db, dylan, 'updateGroup', { id: g, cost: 1 }, c), /organizing/);
  C.apply(db, 'chris', 'updateGroup', { id: g, amounts: { [jess]: null } }, c);
  assert.deepEqual(view(db, 'chris').items[0].groups[0].people.map(p => p.amount), [150, 150, 150]);
  C.apply(db, 'chris', 'cancelGroup', { id: g }, c);
  assert.equal(view(db, dylan).items[0].available, 1);
  assert.equal(db.shares.length, 0);
});

test('group gift on a gift not on the list; own pick turns into a group', () => {
  const { db, tami, dylan, ev, c } = setup();
  const id = C.apply(db, 'chris', 'addItem', { eventId: ev, ownerId: tami, name: 'Weekend away', price: 400 }, c).id;
  C.apply(db, 'chris', 'startGroup', { itemId: id, people: [dylan] }, c);
  assert.equal(db.claims.filter(x => x.itemId === id).length, 1);
  const d = view(db, dylan).items[0];
  assert.equal(d.groups[0].mine, true); assert.equal(d.groups[0].people[1].amount, 200);
  assert.equal(d.addedBy, 'chris');
  assert.ok(!view(db, tami).items.length);
  C.apply(db, 'chris', 'cancelGroup', { id: d.groups[0].id }, c);
  assert.ok(!db.items.some(i => i.id === id), 'off-list gift with no buyer is gone');
});

test('private budgets: only mine come back', () => {
  const { db, tami, dylan, ev, c } = setup();
  C.apply(db, 'chris', 'setBudget', { eventId: ev, amount: 500 }, c);
  C.apply(db, 'chris', 'setBudget', { eventId: ev, recipientId: tami, amount: 200 }, c);
  C.apply(db, dylan, 'setBudget', { eventId: ev, amount: 100 }, c);
  assert.equal(view(db, 'chris').budgets.length, 2);
  assert.equal(view(db, dylan).budgets[0].amount, 100);
  C.apply(db, 'chris', 'setBudget', { eventId: ev, recipientId: tami, amount: '' }, c);
  assert.equal(view(db, 'chris').budgets.length, 1);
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

test('owner edits after a pick are flagged to the buyer only', () => {
  const { db, tami, ev } = setup();
  const id = C.apply(db, tami, 'addItem', { eventId: ev, name: 'Shoes' }, ctx('2026-12-05')).id;
  C.apply(db, 'chris', 'claim', { id }, ctx('2026-12-06'));
  C.apply(db, tami, 'updateItem', { id, description: 'Size 8 please' }, ctx('2026-12-07'));
  assert.equal(view(db, 'chris').items[0].editedAfterClaim, true);
  assertClean(view(db, tami), tami);
});

test('keys are never in a view; deactivated links stop working; last organizer is kept', () => {
  const { db, tami, c } = setup();
  assert.ok(!json(view(db, 'chris')).includes('"key"'));
  assert.throws(() => C.apply(db, tami, 'memberLinks', {}, c), /organizer/);
  assert.equal(C.apply(db, 'chris', 'memberLinks', {}, c).members.length, 4);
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

// ---- separate family groups ----
test('occasions are only visible to the people in them', () => {
  const { db, tami, dylan, jess, ev, c } = setup();
  C.apply(db, 'chris', 'updateEvent', { id: ev, participants: ['chris', tami, dylan] }, c);
  const lk = C.apply(db, 'chris', 'createEvent', { name: 'Lloyd-Kohls Christmas', type: 'christmas', date: '2026-12-25', participants: ['chris', tami, jess] }, c).id;
  const item = C.apply(db, jess, 'addItem', { eventId: lk, name: 'Scarf' }, c).id;
  const other = C.apply(db, dylan, 'addItem', { eventId: ev, name: 'Lego' }, c).id;
  // Dylan sees only the first occasion, Jess only the second; Tami and Christian both.
  assert.deepEqual(view(db, dylan).events.map(e => e.id), [ev]);
  assert.deepEqual(view(db, jess).events.map(e => e.id), [lk]);
  assert.equal(view(db, tami).events.length, 2);
  assert.ok(!view(db, dylan).items.some(i => i.id === item));
  assert.ok(!view(db, dylan).members.some(m => m.id === jess), 'people outside your groups are hidden');
  // Outsiders can't touch it, even with the id.
  assert.throws(() => C.apply(db, dylan, 'claim', { id: item }, c), /isn't one of yours/);
  assert.throws(() => C.apply(db, jess, 'claim', { id: other }, c), /isn't one of yours/);
  assert.throws(() => C.apply(db, dylan, 'addItem', { eventId: lk, name: 'x' }, c), /isn't one of yours/);
  // Everyone in it receives by default; Dylan isn't a recipient of the second one.
  assert.deepEqual(view(db, tami).events.find(e => e.id === lk).recipients.sort(), ['chris', tami, jess].sort());
  C.apply(db, tami, 'claim', { id: item }, c);
  assert.equal(view(db, 'chris').items.find(i => i.id === item).available, 0);
});

test('a member creating a group occasion is always included', () => {
  const { db, tami, dylan, c } = setup();
  const b = C.apply(db, dylan, 'createEvent', { name: 'Bday', type: 'birthday', recipients: [dylan], participants: [tami] }, c).id;
  assert.ok(view(db, dylan).events.some(e => e.id === b));
  assert.deepEqual(view(db, dylan).events.find(e => e.id === b).recipients, [dylan]);
});
console.log('Group tests passed.');

test('parents can manage a young child\'s list', () => {
  const { db, tami, dylan, jess, ev, c } = setup();
  const kid = C.apply(db, 'chris', 'addMember', { name: 'Niko' }, c).id;
  assert.throws(() => C.apply(db, jess, 'updateMember', { id: kid, managers: [jess] }, c), /organizer/);
  C.apply(db, 'chris', 'updateMember', { id: kid, managers: [jess, tami] }, c);
  const id = C.apply(db, jess, 'addItem', { eventId: ev, ownerId: kid, forList: true, name: 'Duplo' }, c).id;
  const it = db.items.find(i => i.id === id);
  assert.equal(it.addedBy, kid); assert.equal(db.claims.length, 0, 'not treated as a gift from the parent');
  // It's a normal item on his list for everyone shopping.
  const d = view(db, dylan).items.find(i => i.id === id);
  assert.equal(d.offList, false); assert.equal(d.available, 1); assert.ok(!d.iManage);
  assert.equal(view(db, jess).items.find(i => i.id === id).iManage, true);
  // The other parent can edit it; others can't.
  C.apply(db, tami, 'updateItem', { id, description: 'Size 2T' }, c);
  assert.throws(() => C.apply(db, dylan, 'updateItem', { id, name: 'x' }, c), /Only the person/);
  // Without forList, a parent's item is still a secret gift from them.
  C.apply(db, jess, 'addItem', { eventId: ev, ownerId: kid, name: 'Surprise' }, c);
  assert.equal(db.claims.length, 1);
  // Removing a picked item hides it but keeps it for the buyer.
  C.apply(db, dylan, 'claim', { id }, c);
  C.apply(db, jess, 'removeItem', { id }, c);
  assert.equal(view(db, dylan).items.find(i => i.id === id).removed, true);
  assert.ok(!view(db, kid).items.some(i => i.id === id));
});
console.log('Manager tests passed.');
