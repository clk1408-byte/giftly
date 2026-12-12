/* ====================== Giftly server (Google Apps Script) ======================
 * Paste ALL of Code.gs into the Apps Script editor of your Giftly Google Sheet.
 * (Code.gs = js/core.js + this file, joined by tools/build.js. Don't edit Code.gs by hand.)
 *
 * The Sheet is the database. Each person reaches it only through this script with
 * their own private link, and the script decides what each person is allowed to see.
 */

// The address of the app on GitHub Pages. Used to build invite links.
var APP_URL = 'https://clk1408-byte.github.io/giftly/';
var TZ = 'America/Toronto';

var TABLES = {
  members: { sheet: 'People', cols: ['id', 'name', 'key', 'role', 'active', 'color', 'createdAt', 'managers'] },
  events: { sheet: 'Occasions', cols: ['id', 'name', 'type', 'date', 'notes', 'recipients', 'createdBy', 'showBuyers', 'budget', 'archived', 'createdAt', 'participants'] },
  items: { sheet: 'Items', cols: ['id', 'eventId', 'ownerId', 'addedBy', 'name', 'model', 'description', 'price', 'url', 'image', 'priority', 'qty', 'createdAt', 'updatedAt', 'removed', 'removedAt'] },
  claims: { sheet: 'Purchases (spoilers)', cols: ['id', 'itemId', 'buyerId', 'qty', 'note', 'at', 'status', 'cost', 'group', 'open'], hidden: true },
  shares: { sheet: 'Group shares (spoilers)', cols: ['id', 'claimId', 'memberId', 'amount', 'paid', 'joinedAt'], hidden: true },
  budgets: { sheet: 'Budgets (private)', cols: ['memberId', 'eventId', 'recipientId', 'amount'], hidden: true }
};
var BOOL = { active: 1, showBuyers: 1, archived: 1, removed: 1, group: 1, open: 1, paid: 1 };
var NUM = { price: 1, budget: 1, priority: 1, qty: 1, cost: 1, amount: 1 };
var LIST = { recipients: 1, participants: 1, managers: 1 };

// ---------- run once from the editor ----------

/**
 * Creates the tabs and the first organizer, then prints that person's private link.
 * In the editor: pick "setup" in the function list, press Run, then open View → Logs.
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  Object.keys(TABLES).forEach(function (t) { sheetFor(t); });
  var db = load();
  var first = db.members[0];
  if (!first) {
    first = { id: 'm' + rand(6), name: 'Christian', key: rand(24), role: 'organizer', active: true, color: GiftCore.COLORS[0], createdAt: new Date().toISOString() };
    db.members.push(first);
    save(db);
  }
  Logger.log(linkHelp(first));
}

function linkHelp(m) {
  var url = ScriptApp.getService().getUrl() || '';
  if (/\/exec$/.test(url)) return m.name + ': ' + inviteLink(url, m.key);
  // Run from the editor, Google gives the private test address (ending /dev), which only
  // works for you while signed in. Use the public Web app URL instead.
  return m.name + '\'s key: ' + m.key + '\nOpen Deploy → Manage deployments, copy the Deployment ID, then your link is:\n' +
    APP_URL + '#join=<Deployment ID>.' + m.key;
}

/** Prints everyone's private link again, in case you need to resend one. */
function printLinks() {
  load().members.forEach(function (m) { if (m.active) Logger.log(linkHelp(m)); });
}

function inviteLink(execUrl, key) {
  var id = (String(execUrl).match(/\/s\/([^/]+)\//) || [])[1] || '';
  return APP_URL + '#join=' + id + '.' + key;
}

// ---------- web endpoints ----------

function doGet(e) {
  // A plain visit to the script address. Nothing private here.
  return HtmlService.createHtmlOutput('<p style="font:16px sans-serif">Giftly server is running. Open the app: <a href="' + APP_URL + '">' + APP_URL + '</a></p>');
}

/** Every request from the app: { k: personal key, action: 'state' | <mutation> | 'unfurl', params: {...} } */
function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = handle(req);
  } catch (x) {
    out = { ok: false, error: x && x.message ? x.message : String(x), code: (x && x.code) || 500 };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle(req) {
  var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var action = String(req.action || 'state');

  if (action === 'unfurl') {
    var dbr = load();
    if (!GiftCore.memberByKey(dbr, req.k)) throw codeErr('Not signed in.', 401);
    return { ok: true, data: unfurl(req.params && req.params.url) };
  }

  var readOnly = action === 'state' || GiftCore.READ_ONLY[action];
  var lock = null;
  if (!readOnly) { lock = LockService.getScriptLock(); lock.waitLock(20000); }
  try {
    var db = load();
    var me = GiftCore.memberByKey(db, req.k);
    if (!me) throw codeErr('This link isn\'t recognised. Ask an organizer for a new one.', 401);
    var result = {};
    if (action !== 'state') {
      var ctx = { now: new Date().toISOString(), today: today, id: function (p) { return p + rand(8); }, key: function () { return rand(24); } };
      result = GiftCore.apply(db, me.id, action, req.params || {}, ctx) || {};
      if (!readOnly) save(db);
    }
    return { ok: true, result: result, state: GiftCore.viewFor(db, me.id, today) };
  } finally {
    if (lock) lock.releaseLock();
  }
}

function codeErr(m, c) { var e = new Error(m); e.code = c; return e; }

function rand(n) {
  var a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random() + Date.now());
  for (var i = 0; i < n; i++) s += a.charAt(((bytes[i % bytes.length] + 256) + Math.floor(Math.random() * 256)) % a.length);
  return s;
}

// ---------- Sheet storage ----------

function sheetFor(t) {
  var def = TABLES[t], ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(def.sheet);
  if (!sh) {
    sh = ss.insertSheet(def.sheet);
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (def.hidden) sh.hideSheet();
  }
  return sh;
}

function load() {
  var db = GiftCore.emptyDb();
  Object.keys(TABLES).forEach(function (t) {
    var def = TABLES[t], sh = sheetFor(t);
    var n = sh.getLastRow() - 1;
    if (n < 1) return;
    var rows = sh.getRange(2, 1, n, def.cols.length).getValues();
    db[t] = rows.filter(function (r) { return r[0] !== ''; }).map(function (r) {
      var o = {};
      def.cols.forEach(function (c, i) {
        var v = r[i];
        if (BOOL[c]) v = v === true || v === 'TRUE' || v === 'true';
        else if (NUM[c]) v = v === '' ? null : Number(v);
        else if (LIST[c]) v = v ? String(v).split(',').filter(String) : [];
        else if (v instanceof Date) v = Utilities.formatDate(v, TZ, c === 'date' ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss'Z'");
        else v = v === null || v === undefined ? '' : String(v);
        o[c] = v;
      });
      return o;
    });
  });
  return db;
}

function save(db) {
  Object.keys(TABLES).forEach(function (t) {
    var def = TABLES[t], sh = sheetFor(t);
    var rows = db[t].map(function (o) {
      return def.cols.map(function (c) {
        var v = o[c];
        if (LIST[c]) return (v || []).join(',');
        if (v === null || v === undefined) return '';
        return v;
      });
    });
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols]); // keeps headers current when a column is added
    var old = sh.getLastRow() - 1;
    if (old > 0) sh.getRange(2, 1, old, def.cols.length).clearContent();
    if (rows.length) {
      var rg = sh.getRange(2, 1, rows.length, def.cols.length);
      rg.setNumberFormat('@'); // keep dates and ids as plain text
      rg.setValues(rows.map(function (r) { return r.map(function (v) { return typeof v === 'boolean' || typeof v === 'number' ? String(v) : v; }); }));
    }
  });
}

// ---------- "Fill from link": read the product page's title, picture and price ----------

function unfurl(url) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  var res = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true, followRedirects: true, validateHttpsCertificates: true,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', 'Accept-Language': 'en-CA,en;q=0.9' }
  });
  if (res.getResponseCode() >= 400) return { error: 'That store didn\'t let us read the page (' + res.getResponseCode() + '). Fill it in by hand.' };
  var html = res.getContentText().slice(0, 600000);
  return parseProductPage(html, url);
}

function parseProductPage(html, url) {
  function meta(names) {
    for (var i = 0; i < names.length; i++) {
      var re = new RegExp('<meta[^>]+(?:property|name|itemprop)=["\']' + names[i] + '["\'][^>]*>', 'i');
      var tag = (html.match(re) || [])[0];
      if (tag) { var c = (tag.match(/content=["']([^"']*)["']/i) || [])[1]; if (c) return decode(c); }
    }
    return '';
  }
  function decode(s) {
    return String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); }).trim();
  }
  var out = {
    name: meta(['og:title', 'twitter:title']),
    description: meta(['og:description', 'description', 'twitter:description']),
    image: meta(['og:image', 'og:image:secure_url', 'twitter:image']),
    price: meta(['product:price:amount', 'og:price:amount', 'price']),
    brand: meta(['product:brand', 'og:brand', 'brand'])
  };
  // JSON-LD product data (most big stores have it)
  var blocks = html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || [];
  blocks.forEach(function (b) {
    try {
      var j = JSON.parse(b.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, ''));
      var list = [].concat(j['@graph'] || j);
      list.forEach(function (p) {
        if (!p || String(p['@type']).indexOf('Product') < 0) return;
        if (!out.name && p.name) out.name = decode(p.name);
        if (!out.image && p.image) out.image = [].concat(p.image)[0].url || [].concat(p.image)[0];
        if (!out.brand && p.brand) out.brand = p.brand.name || p.brand;
        if (p.model || p.mpn || p.sku) out.model = String(p.model && p.model.name || p.model || p.mpn || p.sku);
        var off = [].concat(p.offers || [])[0];
        if (off && !out.price) out.price = off.price || off.lowPrice || (off.priceSpecification && off.priceSpecification.price) || '';
      });
    } catch (x) { /* ignore broken blocks */ }
  });
  if (!out.name) out.name = decode((html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '');
  if (out.image && /^\/\//.test(out.image)) out.image = 'https:' + out.image;
  if (out.image && /^\//.test(out.image)) out.image = url.replace(/^(https?:\/\/[^/]+).*$/, '$1') + out.image;
  out.name = String(out.name).replace(/\s*[|\-–:]\s*(Amazon\.ca|Amazon\.com|Best Buy Canada|Walmart\.ca|Canadian Tire|Indigo).*$/i, '').slice(0, 140);
  out.description = String(out.description || '').slice(0, 400);
  return out;
}
