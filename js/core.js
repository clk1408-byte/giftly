/* Giftly core: the data rules, shared by the Apps Script server and the in-browser demo.
 *
 * The one rule that matters: a person never learns anything about gifts for
 * themselves (what was bought, who bought it, or extra off-list gifts) until
 * that occasion is revealed. All filtering happens here, on the server, so the
 * phone of the person receiving never even downloads that information.
 *
 * Plain script (no import/export) so the same file can be pasted into Apps Script
 * and loaded with a <script> tag in the browser.
 */
var GiftCore = (function () {
  'use strict';

  var PRIORITIES = { 1: 'Really want', 2: 'Would like', 3: 'Nice idea' };
  var COLORS = ['#e4572e', '#2e86ab', '#7a9e4b', '#c03f7a', '#f2a541', '#6c4ab6', '#17a398', '#b5651d', '#4d6cfa', '#d1495b'];

  function emptyDb() { return { members: [], events: [], items: [], claims: [] }; }

  function err(msg, code) { var e = new Error(msg); e.code = code || 400; return e; }

  function str(v, max) {
    if (v === undefined || v === null) return '';
    v = String(v).replace(/\s+$/,'').replace(/^\s+/,'');
    return max && v.length > max ? v.slice(0, max) : v;
  }
  function num(v) {
    if (v === '' || v === undefined || v === null) return null;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  function cleanUrl(v) {
    v = str(v, 2000);
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v) ? v : '';
  }
  function cleanDate(v) { v = str(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; }

  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function activeMembers(db) { return db.members.filter(function (m) { return m.active; }); }

  function recipientsOf(db, ev) {
    if (ev.recipients && ev.recipients.length) return ev.recipients.filter(function (id) { var m = find(db.members, id); return m && m.active; });
    return activeMembers(db).map(function (m) { return m.id; });
  }
  function isRecipient(db, ev, memberId) { return recipientsOf(db, ev).indexOf(memberId) >= 0; }

  /** Revealed = an organizer pressed Reveal, or the occasion's date has arrived (auto-reveal). */
  function isRevealed(ev, today) {
    if (ev.revealed) return true;
    return !!(ev.autoReveal && ev.date && today && today >= ev.date);
  }

  function claimsFor(db, itemId) { return db.claims.filter(function (c) { return c.itemId === itemId; }); }
  function taken(db, itemId) { return claimsFor(db, itemId).reduce(function (s, c) { return s + (c.qty || 1); }, 0); }

  function publicMember(m) { return { id: m.id, name: m.name, color: m.color, role: m.role, active: m.active }; }

  function publicEvent(db, ev, me, today) {
    return {
      id: ev.id, name: ev.name, type: ev.type, date: ev.date, notes: ev.notes || '',
      recipients: recipientsOf(db, ev), everyone: !(ev.recipients && ev.recipients.length),
      createdBy: ev.createdBy, autoReveal: !!ev.autoReveal, showBuyers: !!ev.showBuyers,
      budget: ev.budget, archived: !!ev.archived,
      revealed: isRevealed(ev, today), revealedAt: ev.revealedAt || '',
      amRecipient: isRecipient(db, ev, me.id),
      canEdit: me.role === 'organizer' || ev.createdBy === me.id
    };
  }

  /**
   * Everything one person is allowed to see. This is the only function whose
   * output leaves the server.
   */
  function viewFor(db, meId, today) {
    var me = find(db.members, meId);
    if (!me || !me.active) throw err('This link is no longer active. Ask an organizer for a new one.', 401);
    var events = db.events.map(function (ev) { return publicEvent(db, ev, me, today); });
    var evById = {}; events.forEach(function (e) { evById[e.id] = e; });
    var items = [];

    db.items.forEach(function (it) {
      var ev = evById[it.eventId];
      if (!ev) return;
      var revealed = ev.revealed;
      var mine = it.ownerId === me.id;
      var offList = it.addedBy && it.addedBy !== it.ownerId;
      var claims = claimsFor(db, it.id);
      var myClaim = null;
      claims.forEach(function (c) { if (c.buyerId === me.id) myClaim = c; });

      var base = {
        id: it.id, eventId: it.eventId, ownerId: it.ownerId,
        name: it.name, model: it.model, description: it.description, price: it.price,
        url: it.url, image: it.image, priority: it.priority, qty: it.qty || 1,
        createdAt: it.createdAt, updatedAt: it.updatedAt, offList: !!offList
      };

      if (mine && !revealed) {
        // The person receiving: their own list exactly as they wrote it, nothing else.
        if (offList || it.removed) return;
        items.push(base);
        return;
      }

      if (mine && revealed) {
        if (it.removed && !claims.length) return;
        base.removed = !!it.removed;
        base.claims = claims.map(function (c) { return { buyerId: c.buyerId, qty: c.qty || 1 }; });
        base.taken = taken(db, it.id);
        if (offList) base.addedBy = it.addedBy;
        items.push(base);
        return;
      }

      // Someone else's item: I'm a gift giver here.
      if (it.removed && !myClaim && !revealed) return;          // quietly dropped from the list
      if (it.removed && !claims.length) return;
      var showNames = revealed || ev.showBuyers;
      base.removed = !!it.removed;
      base.taken = taken(db, it.id);
      base.available = Math.max(0, base.qty - base.taken);
      base.myQty = myClaim ? (myClaim.qty || 1) : 0;
      base.myNote = myClaim ? (myClaim.note || '') : '';
      base.myClaimAt = myClaim ? myClaim.at : '';
      base.editedAfterClaim = !!(myClaim && it.updatedAt && it.updatedAt > myClaim.at);
      base.claimCount = claims.length;
      if (showNames) base.claims = claims.map(function (c) { return { buyerId: c.buyerId, qty: c.qty || 1 }; });
      if (offList) {
        base.addedByMe = it.addedBy === me.id;
        if (showNames || base.addedByMe) base.addedBy = it.addedBy;
      }
      items.push(base);
    });

    return {
      me: { id: me.id, name: me.name, color: me.color, role: me.role },
      members: db.members.map(publicMember),
      events: events,
      items: items,
      today: today
    };
  }

  // ---------- mutations: each checks permissions, then changes db in place ----------

  function requireMember(db, meId) {
    var me = find(db.members, meId);
    if (!me || !me.active) throw err('This link is no longer active.', 401);
    return me;
  }
  function requireOrganizer(me) { if (me.role !== 'organizer') throw err('Only an organizer can do that.', 403); }
  function requireEvent(db, id) { var ev = find(db.events, id); if (!ev) throw err('That occasion no longer exists.', 404); return ev; }
  function requireItem(db, id) { var it = find(db.items, id); if (!it) throw err('That item no longer exists.', 404); return it; }
  function canEditEvent(me, ev) { return me.role === 'organizer' || ev.createdBy === me.id; }

  function itemFields(p, it) {
    if ('name' in p) { it.name = str(p.name, 140); if (!it.name) throw err('Give the item a name.'); }
    if ('model' in p) it.model = str(p.model, 140);
    if ('description' in p) it.description = str(p.description, 1500);
    if ('price' in p) it.price = num(p.price);
    if ('url' in p) it.url = cleanUrl(p.url);
    if ('image' in p) it.image = cleanUrl(p.image);
    if ('priority' in p) { var pr = parseInt(p.priority, 10); it.priority = pr >= 1 && pr <= 3 ? pr : 2; }
    if ('qty' in p) { var q = parseInt(p.qty, 10); it.qty = q >= 1 && q <= 99 ? q : 1; }
  }

  function eventFields(db, p, ev, me, today) {
    if ('name' in p) { ev.name = str(p.name, 80); if (!ev.name) throw err('Give the occasion a name.'); }
    if ('type' in p) ev.type = ['christmas', 'birthday', 'other'].indexOf(p.type) >= 0 ? p.type : 'other';
    if ('notes' in p) ev.notes = str(p.notes, 500);
    if ('budget' in p) ev.budget = num(p.budget);
    if ('autoReveal' in p) ev.autoReveal = !!p.autoReveal;
    if ('showBuyers' in p) ev.showBuyers = !!p.showBuyers;
    if ('recipients' in p) {
      var r = (p.recipients || []).filter(function (id) { var m = find(db.members, id); return m && m.active; });
      ev.recipients = r;
    }
    if ('date' in p) {
      var d = cleanDate(p.date);
      // Someone receiving gifts can't move the date into the past to peek early.
      if (d && !ev.revealed && d <= today && isRecipient(db, ev, me.id) && d !== ev.date) {
        throw err('The date can\'t be today or earlier: that would reveal the gifts right away. Ask an organizer to reveal it.');
      }
      ev.date = d;
    }
  }

  var actions = {
    // --- profile ---
    updateMe: function (db, me, p) {
      if ('name' in p) { var n = str(p.name, 40); if (!n) throw err('Name can\'t be empty.'); me.name = n; }
      if ('color' in p && /^#[0-9a-f]{6}$/i.test(p.color)) me.color = p.color;
      return {};
    },

    // --- occasions ---
    createEvent: function (db, me, p, ctx) {
      var ev = { id: ctx.id('e'), name: '', type: 'other', date: '', notes: '', recipients: [], createdBy: me.id,
        autoReveal: true, showBuyers: false, budget: null, revealed: false, revealedAt: '', archived: false, createdAt: ctx.now };
      eventFields(db, p, ev, me, ctx.today);
      if (!ev.name) throw err('Give the occasion a name.');
      db.events.push(ev);
      return { id: ev.id };
    },
    updateEvent: function (db, me, p, ctx) {
      var ev = requireEvent(db, p.id);
      if (!canEditEvent(me, ev)) throw err('Only an organizer or whoever created this occasion can change it.', 403);
      eventFields(db, p, ev, me, ctx.today);
      if ('archived' in p) ev.archived = !!p.archived;
      return {};
    },
    revealEvent: function (db, me, p, ctx) {
      requireOrganizer(me);
      var ev = requireEvent(db, p.id);
      ev.revealed = p.revealed !== false;
      ev.revealedAt = ev.revealed ? ctx.now : '';
      return {};
    },
    deleteEvent: function (db, me, p) {
      requireOrganizer(me);
      var ev = requireEvent(db, p.id);
      var ids = db.items.filter(function (i) { return i.eventId === ev.id; }).map(function (i) { return i.id; });
      db.claims = db.claims.filter(function (c) { return ids.indexOf(c.itemId) < 0; });
      db.items = db.items.filter(function (i) { return i.eventId !== ev.id; });
      db.events = db.events.filter(function (e) { return e.id !== ev.id; });
      return {};
    },

    // --- list items ---
    addItem: function (db, me, p, ctx) {
      var ev = requireEvent(db, p.eventId);
      if (ev.archived) throw err('This occasion is archived.');
      var ownerId = p.ownerId || me.id;
      if (!isRecipient(db, ev, ownerId)) throw err('That person isn\'t receiving gifts for this occasion.');
      var it = { id: ctx.id('i'), eventId: ev.id, ownerId: ownerId, addedBy: me.id, name: '', model: '', description: '',
        price: null, url: '', image: '', priority: 2, qty: 1, createdAt: ctx.now, updatedAt: ctx.now, removed: false };
      itemFields(p, it);
      if (!it.name) throw err('Give the item a name.');
      db.items.push(it);
      // An off-list gift is something you're giving that isn't on their list: it's yours by definition.
      if (ownerId !== me.id) db.claims.push({ id: ctx.id('c'), itemId: it.id, buyerId: me.id, qty: it.qty, note: str(p.note, 300), at: ctx.now });
      return { id: it.id };
    },
    updateItem: function (db, me, p, ctx) {
      var it = requireItem(db, p.id);
      if (it.addedBy !== me.id) throw err('Only the person who added this item can edit it.', 403);
      var before = JSON.stringify([it.name, it.model, it.description, it.price, it.url, it.priority, it.qty]);
      itemFields(p, it);
      if (JSON.stringify([it.name, it.model, it.description, it.price, it.url, it.priority, it.qty]) !== before) it.updatedAt = ctx.now;
      return {};
    },
    removeItem: function (db, me, p, ctx) {
      var it = requireItem(db, p.id);
      if (it.addedBy !== me.id) throw err('Only the person who added this item can remove it.', 403);
      if (claimsFor(db, it.id).length && it.ownerId === me.id) {
        // Someone already bought it. Hide it from the owner but keep it for the buyer,
        // and answer exactly as for a normal delete so nothing is given away.
        it.removed = true; it.removedAt = ctx.now;
      } else {
        db.claims = db.claims.filter(function (c) { return c.itemId !== it.id; });
        db.items = db.items.filter(function (i) { return i.id !== it.id; });
      }
      return {};
    },
    copyItems: function (db, me, p, ctx) {
      var to = requireEvent(db, p.toEventId);
      if (!isRecipient(db, to, me.id)) throw err('You aren\'t receiving gifts for that occasion.');
      var n = 0;
      (p.itemIds || []).forEach(function (id) {
        var src = find(db.items, id);
        if (!src || src.ownerId !== me.id || src.addedBy !== me.id) return;
        db.items.push({ id: ctx.id('i'), eventId: to.id, ownerId: me.id, addedBy: me.id, name: src.name, model: src.model,
          description: src.description, price: src.price, url: src.url, image: src.image, priority: src.priority, qty: src.qty || 1,
          createdAt: ctx.now, updatedAt: ctx.now, removed: false });
        n++;
      });
      return { copied: n };
    },

    // --- buying ---
    claim: function (db, me, p, ctx) {
      var it = requireItem(db, p.id);
      if (it.ownerId === me.id) throw err('That\'s your own list.', 403);
      var ev = requireEvent(db, it.eventId);
      if (it.removed) throw err('This item was taken off the list.');
      var want = parseInt(p.qty, 10); if (!(want >= 1)) want = 1;
      var mine = null; claimsFor(db, it.id).forEach(function (c) { if (c.buyerId === me.id) mine = c; });
      var others = taken(db, it.id) - (mine ? mine.qty || 1 : 0);
      if (others + want > (it.qty || 1)) throw err(others >= (it.qty || 1) ? 'Someone just got this one. Pick something else!' : 'Only ' + ((it.qty || 1) - others) + ' left.', 409);
      if (mine) { mine.qty = want; if ('note' in p) mine.note = str(p.note, 300); }
      else db.claims.push({ id: ctx.id('c'), itemId: it.id, buyerId: me.id, qty: want, note: str(p.note, 300), at: ctx.now });
      return {};
    },
    unclaim: function (db, me, p) {
      var it = requireItem(db, p.id);
      db.claims = db.claims.filter(function (c) { return !(c.itemId === it.id && c.buyerId === me.id); });
      // An off-list gift with no buyer left, or a removed item nobody holds any more, is simply gone.
      if ((it.addedBy !== it.ownerId || it.removed) && !claimsFor(db, it.id).length) db.items = db.items.filter(function (i) { return i.id !== it.id; });
      return {};
    },

    // --- people (organizers) ---
    addMember: function (db, me, p, ctx) {
      requireOrganizer(me);
      var name = str(p.name, 40); if (!name) throw err('Enter a name.');
      var m = { id: ctx.id('m'), name: name, key: ctx.key(), role: p.role === 'organizer' ? 'organizer' : 'member', active: true,
        color: COLORS[db.members.length % COLORS.length], createdAt: ctx.now };
      db.members.push(m);
      return { id: m.id, key: m.key };
    },
    updateMember: function (db, me, p) {
      requireOrganizer(me);
      var m = find(db.members, p.id); if (!m) throw err('Not found.', 404);
      if ('name' in p) { var n = str(p.name, 40); if (n) m.name = n; }
      if ('role' in p || 'active' in p) {
        var role = 'role' in p ? (p.role === 'organizer' ? 'organizer' : 'member') : m.role;
        var active = 'active' in p ? !!p.active : m.active;
        var orgsLeft = db.members.filter(function (x) { return x.active && x.role === 'organizer' && x.id !== m.id; }).length;
        if ((role !== 'organizer' || !active) && m.role === 'organizer' && orgsLeft === 0) throw err('There has to be at least one organizer.');
        m.role = role; m.active = active;
      }
      return {};
    },
    resetKey: function (db, me, p, ctx) {
      requireOrganizer(me);
      var m = find(db.members, p.id); if (!m) throw err('Not found.', 404);
      m.key = ctx.key();
      return { key: m.key };
    },
    memberLinks: function (db, me) {
      requireOrganizer(me);
      return { members: db.members.map(function (m) { return { id: m.id, name: m.name, key: m.key, active: m.active, role: m.role }; }) };
    }
  };

  /** Run one action for one person. ctx = { now, today, id(prefix), key() }. */
  function apply(db, meId, action, params, ctx) {
    var fn = actions[action];
    if (!fn) throw err('Unknown action: ' + action);
    var me = requireMember(db, meId);
    return fn(db, me, params || {}, ctx);
  }

  function memberByKey(db, key) {
    if (!key) return null;
    for (var i = 0; i < db.members.length; i++) if (db.members[i].key === key) return db.members[i];
    return null;
  }

  var READ_ONLY = { memberLinks: true };

  return {
    emptyDb: emptyDb, viewFor: viewFor, apply: apply, memberByKey: memberByKey, isRevealed: isRevealed,
    recipientsOf: recipientsOf, PRIORITIES: PRIORITIES, COLORS: COLORS, READ_ONLY: READ_ONLY, actionNames: Object.keys(actions)
  };
})();

if (typeof module !== 'undefined') module.exports = GiftCore;
