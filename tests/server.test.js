// Run: node tests/server.test.js — runs Code.gs against a fake Google Sheet.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const sheets = {};
function Sheet(name) {
  this.name = name; this.rows = []; this.hidden = false;
}
Sheet.prototype = {
  getLastRow() { return this.rows.length; },
  getRange(r, c, nr, nc) {
    const sh = this;
    return {
      setValues(v) { v.forEach((row, i) => { sh.rows[r - 1 + i] = row.map(x => x); }); return this; },
      getValues() { return sh.rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)); },
      clearContent() { for (let i = 0; i < nr; i++) sh.rows[r - 1 + i] = Array(nc).fill(''); sh.rows = sh.rows.filter(x => x.some(y => y !== '')); return this; },
      setFontWeight() { return this; }, setNumberFormat() { return this; }
    };
  },
  setFrozenRows() {}, hideSheet() { this.hidden = true; }
};
const logs = [];
const sandbox = {
  console,
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ setSpreadsheetTimeZone() {}, getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet(n)) }) },
  ScriptApp: { getService: () => ({ getUrl: () => sandbox.__url || 'https://script.google.com/macros/s/AKfyTEST123/exec' }) },
  Logger: { log: m => logs.push(m) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: {
    formatDate: (d, tz, f) => f === 'yyyy-MM-dd' ? '2026-12-05' : d.toISOString(),
    computeDigest: () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 256) - 128),
    DigestAlgorithm: { SHA_256: 1 }, getUuid: () => String(Math.random())
  },
  ContentService: { createTextOutput: s => ({ s, setMimeType() { return s; } }), MimeType: { JSON: 1 } },
  HtmlService: { createHtmlOutput: s => s }
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), sandbox);

sandbox.setup();
const link = logs.join('\n').match(/#join=(\S+)/)[1];
assert.ok(link.startsWith('AKfyTEST123.'), link);
const key = link.split('.')[1];
assert.ok(sheets['Purchases (spoilers)'].hidden);

const call = (k, action, params) => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify({ k, action, params }) } }));

let r = call(key, 'state');
assert.equal(r.ok, true); assert.equal(r.state.me.name, 'Christian');
const tami = call(key, 'addMember', { name: 'Tami' }).result;
const ev = call(key, 'createEvent', { name: 'Christmas', type: 'christmas', date: '2026-12-25' }).result.id;
const item = call(tami.key, 'addItem', { eventId: ev, name: 'Kindle', price: 159.99, qty: 2 }).result.id;
r = call(key, 'claim', { id: item });
assert.equal(r.state.items[0].mine.qty, 1);
assert.equal(r.state.items[0].available, 1);
// round-trip through the sheet keeps types
r = call(tami.key, 'state');
assert.equal(r.state.items[0].price, 159.99); assert.equal(r.state.items[0].qty, 2);
assert.ok(!('taken' in r.state.items[0]));
assert.equal(r.state.events[0].everyone, true);
const g = call(key, 'startGroup', { itemId: item, people: [], cost: 160 });
assert.equal(g.ok, true, g.error);
r = call(key, 'state');
assert.equal(r.state.items[0].groups[0].cost, 160); assert.equal(r.state.items[0].groups[0].open, true);
assert.equal(r.state.items[0].groups[0].people[0].paid, true);
call(key, 'setBudget', { eventId: ev, amount: 300 });
assert.equal(call(key, 'state').state.budgets[0].amount, 300);
assert.ok(sheets['Group shares (spoilers)'].hidden && sheets['Budgets (private)'].hidden);
r = call(tami.key, 'state'); assert.ok(!('groups' in r.state.items[0]));
r = call('nope', 'state'); assert.equal(r.ok, false); assert.equal(r.code, 401);

// product-page parser
const p = sandbox.parseProductPage('<title>X | Amazon.ca</title><meta property="og:image" content="//img/x.jpg"><script type="application/ld+json">{"@type":"Product","name":"Kindle Paperwhite","model":"M2L4K","offers":{"price":"159.99"}}</script>', 'https://amazon.ca/x');
assert.equal(p.name, 'Kindle Paperwhite'); assert.equal(p.price, '159.99'); assert.equal(p.model, 'M2L4K'); assert.equal(p.image, 'https://img/x.jpg');
sandbox.__url = 'https://script.google.com/macros/s/AKfyDEV/dev'; logs.length = 0; sandbox.printLinks();
assert.ok(/Deployment ID/.test(logs[0]) && !/AKfyDEV/.test(logs.join('')), 'dev URL must not be used in links');
console.log('Server tests passed.');
