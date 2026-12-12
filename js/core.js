/* Giftly core: the data rules, shared by the Apps Script server and the in-browser demo.
 *
 * The one rule that matters: a person never learns anything in the app about gifts
 * for themselves (what was bought, who bought it, group gifts, or extra gifts that
 * aren't on their list). There is no reveal: they find out when they open the presents.
 * All filtering happens here, on the server, so the phone of the person receiving
 * never even downloads that information.
 *
 * Plain script (no import/export) so the same file can be pasted into Apps Script
 * and loaded with a <script> tag in the browser.
 */
var GiftCore = (function () {
  'use strict';

  var COLORS = ['#e4572e', '#2e86ab', '#7a9e4b', '#c03f7a', '#f2a541', '#6c4ab6', '#17a398', '#b5651d', '#4d6cfa', '#d1495b'];

  function emptyDb() { return { members: [], events: [], items: [], claims: [], shares: [], budgets: [] }; }
  function norm(db) { ['members', 'events', 'items', 'claims', 'shares', 'budgets'].forEach(function (k) { if (!db[k]) db[k] = []; }); return db; }

  function err(msg, code) { var e = new Error(msg); e.code = code || 400; return e; }

  function str(v, max) {
    if (v === undefined || v === null) return '';
    v = String(v).replace(/^\s+|\s+$/g, '');
    return max && v.length > max ? v.slice(0, max) : v;
  }
  function num(v) {
    if (v === '' || v === undefined || v === null) return null;
    var n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) && String(v).replace(/[^0-9]/g, '') !== '' ? Math.round(n * 100) / 100 : null;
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
  function isActive(db, id) { var m = find(db.members, id); return !!(m && m.active); }

  /** Who is in an occasion (sees it, shops it). Empty list = everyone in Giftly. */
  function participantsOf(db, ev) {
    if (ev.participants && ev.participants.length) return ev.participants.filter(function (id) { return isActive(db, id); });
    return activeMembers(db).map(function (m) { return m.id; });
  }
  /** Who receives gifts. Empty list = everyone in the occasion. Always a subset of the participants. */
  function recipientsOf(db, ev) {
    var people = participantsOf(db, ev);
    if (ev.recipients && ev.recipients.length) return ev.recipients.filter(function (id) { return people.indexOf(id) >= 0; });
    return people;
  }
  /** Organizers see every occasion so they can manage them; everyone else only their own. */
  function canSee(db, ev, me) { return me.role === 'organizer' || participantsOf(db, ev).indexOf(me.id) >= 0; }
  function isRecipient(db, ev, memberId) { return recipientsOf(db, ev).indexOf(memberId) >= 0; }

  function claimsFor(db, itemId) { return db.claims.filter(function (c) { return c.itemId === itemId; }); }
  function sharesFor(db, claimId) { return db.shares.filter(function (s) { return s.claimId === claimId; }); }
  function taken(db, itemId) { return claimsFor(db, itemId).reduce(function (s, c) { return s + (c.qty || 1); }, 0); }

  /**
   * Splits a group gift. People with a custom amount pay that; everyone else
   * splits what's left evenly. Leftover cents go to the organizer.
   */
  function splitShares(claim, shares) {
    var total = claim.cost || 0;
    var fixed = 0, open = [];
    shares.forEach(function (s) { if (s.amount !== null && s.amount !== undefined && s.amount !== '') fixed += Number(s.amount); else open.push(s); });
    var rest = Math.max(0, Math.round((total - fixed) * 100));
    var each = open.length ? Math.floor(rest / open.length) : 0;
    var extra = open.length ? rest - each * open.length : 0;
    var out = {};
    shares.forEach(function (s) {
      if (open.indexOf(s) < 0) out[s.memberId] = Number(s.amount);
      else out[s.memberId] = each / 100;
    });
    if (extra) {
      var who = open.filter(function (s) { return s.memberId === claim.buyerId; })[0] || open[0];
      out[who.memberId] = Math.round((out[who.memberId] * 100) + extra) / 100;
    }
    return out;
  }

  function publicMember(m) { return { id: m.id, name: m.name, color: m.color, role: m.role, active: m.active, managers: m.managers || [] }; }
  /** A parent can look after a young child's list: add, edit and remove items on it as if it were the child. */
  function manages(db, meId, ownerId) { var o = find(db.members, ownerId); return !!(o && (o.managers || []).indexOf(meId) >= 0); }
  /** May this person change this list item? (the one who added it, or someone who manages the list it's on) */
  function canEditItem(db, me, it) { return it.addedBy === me.id || (it.addedBy === it.ownerId && manages(db, me.id, it.ownerId)); }

  function publicEvent(db, ev, me, today) {
    return {
      id: ev.id, name: ev.name, type: ev.type, date: ev.date, notes: ev.notes || '',
      recipients: recipientsOf(db, ev), everyone: !(ev.recipients && ev.recipients.length),
      participants: participantsOf(db, ev), allMembers: !(ev.participants && ev.participants.length),
      amIn: participantsOf(db, ev).indexOf(me.id) >= 0,
      createdBy: ev.createdBy, showBuyers: !!ev.showBuyers, budget: ev.budget, archived: !!ev.archived,
      past: !!(ev.date && today && ev.date < today),
      amRecipient: isRecipient(db, ev, me.id),
      canEdit: me.role === 'organizer' || ev.createdBy === me.id
    };
  }

  function groupView(db, c, meId) {
    var shares = sharesFor(db, c.id);
    var split = splitShares(c, shares);
    return {
      id: c.id, organizerId: c.buyerId, cost: c.cost, open: !!c.open, status: c.status || 'planned', qty: c.qty || 1,
      note: c.buyerId === meId ? (c.note || '') : '',
      people: shares.map(function (s) {
        return { memberId: s.memberId, amount: split[s.memberId], custom: s.amount !== null && s.amount !== undefined && s.amount !== '', paid: !!s.paid };
      }),
      mine: shares.some(function (s) { return s.memberId === meId; })
    };
  }

  /** Everything one person is allowed to see. This is the only function whose output leaves the server. */
  function viewFor(db, meId, today) {
    norm(db);
    var me = find(db.members, meId);
    if (!me || !me.active) throw err('This link is no longer active. Ask an organizer for a new one.', 401);
    var visible = db.events.filter(function (ev) { return canSee(db, ev, me); });
    var events = visible.map(function (ev) { return publicEvent(db, ev, me, today); });
    // Only show people you share an occasion with (organizers see everyone).
    var known = {}; known[me.id] = true;
    visible.forEach(function (ev) { participantsOf(db, ev).forEach(function (id) { known[id] = true; }); });
    var evById = {}; events.forEach(function (e) { evById[e.id] = e; });
    var items = [];

    db.items.forEach(function (it) {
      var ev = evById[it.eventId];
      if (!ev) return;
      var offList = it.addedBy && it.addedBy !== it.ownerId;
      var base = {
        id: it.id, eventId: it.eventId, ownerId: it.ownerId,
        name: it.name, model: it.model, description: it.description, price: it.price,
        url: it.url, image: it.image, priority: it.priority, qty: it.qty || 1,
        createdAt: it.createdAt, updatedAt: it.updatedAt
      };

      if (it.ownerId === me.id) {
        // The person receiving: their own list exactly as they wrote it. Nothing else, ever.
        if (offList || it.removed) return;
        items.push(base);
        return;
      }

      // Someone else's item: I'm a gift giver here.
      var claims = claimsFor(db, it.id);
      var solo = null, groups = [], inGroup = false;
      claims.forEach(function (c) {
        if (c.group) { var g = groupView(db, c, me.id); groups.push(g); if (g.mine) inGroup = true; }
        else if (c.buyerId === me.id) solo = c;
      });
      if (it.removed && !solo && !inGroup) return;   // quietly dropped from the list
      base.offList = !!offList;
      base.removed = !!it.removed;
      if (!offList && manages(db, me.id, it.ownerId)) base.iManage = true;
      base.taken = taken(db, it.id);
      base.available = Math.max(0, base.qty - base.taken);
      base.groups = groups;
      base.mine = solo ? { qty: solo.qty || 1, note: solo.note || '', status: solo.status || 'planned', cost: solo.cost, at: solo.at } : null;
      var myAt = solo ? solo.at : (inGroup ? groups.filter(function (g) { return g.mine; })[0] && (find(db.claims, groups.filter(function (g) { return g.mine; })[0].id) || {}).at : '');
      base.editedAfterClaim = !!(myAt && it.updatedAt && it.updatedAt > myAt);
      if (ev.showBuyers) base.buyers = claims.filter(function (c) { return !c.group; }).map(function (c) { return { buyerId: c.buyerId, qty: c.qty || 1 }; });
      if (offList) {
        base.addedByMe = it.addedBy === me.id;
        if (ev.showBuyers || base.addedByMe || groups.length) base.addedBy = it.addedBy;
      }
      items.push(base);
    });

    return {
      me: { id: me.id, name: me.name, color: me.color, role: me.role },
      members: db.members.filter(function (m) { return me.role === 'organizer' || known[m.id]; }).map(publicMember),
      events: events,
      items: items,
      budgets: db.budgets.filter(function (b) { return b.memberId === me.id; }).map(function (b) { return { eventId: b.eventId, recipientId: b.recipientId || '', amount: b.amount }; }),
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
  function requireGroup(db, id) { var c = find(db.claims, id); if (!c || !c.group) throw err('That group gift no longer exists.', 404); return c; }
  function canEditEvent(me, ev) { return me.role === 'organizer' || ev.createdBy === me.id; }

  function itemFields(p, it) {
    if ('name' in p) { it.name = str(p.name, 140); if (!it.name) throw err('Give the item a name.'); }
    if ('model' in p) it.model = str(p.model, 140);
    if ('description' in p) it.description = str(p.description, 6000);
    if ('price' in p) it.price = num(p.price);
    if ('url' in p) it.url = cleanUrl(p.url);
    if ('image' in p) it.image = cleanUrl(p.image);
    if ('priority' in p) { var pr = parseInt(p.priority, 10); it.priority = pr >= 1 && pr <= 3 ? pr : 2; }
    if ('qty' in p) { var q = parseInt(p.qty, 10); it.qty = q >= 1 && q <= 99 ? q : 1; }
  }

  function eventFields(db, p, ev) {
    if ('name' in p) { ev.name = str(p.name, 80); if (!ev.name) throw err('Give the occasion a name.'); }
    if ('type' in p) ev.type = ['christmas', 'birthday', 'other'].indexOf(p.type) >= 0 ? p.type : 'other';
    if ('notes' in p) ev.notes = str(p.notes, 500);
    if ('budget' in p) ev.budget = num(p.budget);
    if ('showBuyers' in p) ev.showBuyers = !!p.showBuyers;
    if ('date' in p) ev.date = cleanDate(p.date);
    if ('participants' in p) ev.participants = (p.participants || []).filter(function (id) { return isActive(db, id); });
    if ('recipients' in p) ev.recipients = (p.recipients || []).filter(function (id) { return isActive(db, id); });
  }

  function giverCheck(db, it, memberId) {
    if (it.ownerId === memberId) throw err('That\'s your own list.', 403);
    if (!isActive(db, memberId)) throw err('Someone in the group isn\'t active any more.');
  }

  /** After a buyer lets go: an off-list gift or removed item nobody holds any more is simply gone. */
  function tidy(db, it) {
    if ((it.addedBy !== it.ownerId || it.removed) && !claimsFor(db, it.id).length) db.items = db.items.filter(function (i) { return i.id !== it.id; });
  }

  function setGroupPeople(db, c, item, me, p, ctx) {
    var ids = [c.buyerId];
    (p.people || []).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    ids.forEach(function (id) { giverCheck(db, item, id); });
    if (ids.length < 2 && !c.open) throw err('Add at least one other person, or let others join.');
    var amounts = p.amounts || {};
    var old = sharesFor(db, c.id);
    db.shares = db.shares.filter(function (s) { return s.claimId !== c.id; });
    ids.forEach(function (id) {
      var prev = old.filter(function (s) { return s.memberId === id; })[0];
      var a = id in amounts ? num(amounts[id]) : (prev ? prev.amount : null);
      db.shares.push({ id: prev ? prev.id : ctx.id('s'), claimId: c.id, memberId: id, amount: a === undefined ? null : a,
        paid: id === c.buyerId ? true : !!(prev && prev.paid), joinedAt: prev ? prev.joinedAt : ctx.now });
    });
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
      var ev = { id: ctx.id('e'), name: '', type: 'other', date: '', notes: '', participants: [], recipients: [], createdBy: me.id,
        showBuyers: false, budget: null, archived: false, createdAt: ctx.now };
      eventFields(db, p, ev);
      if (!ev.name) throw err('Give the occasion a name.');
      db.events.push(ev);
      return { id: ev.id };
    },
    updateEvent: function (db, me, p) {
      var ev = requireEvent(db, p.id);
      if (!canEditEvent(me, ev)) throw err('Only an organizer or whoever created this occasion can change it.', 403);
      eventFields(db, p, ev);
      if ('archived' in p) ev.archived = !!p.archived;
      return {};
    },
    deleteEvent: function (db, me, p) {
      requireOrganizer(me);
      var ev = requireEvent(db, p.id);
      var ids = db.items.filter(function (i) { return i.eventId === ev.id; }).map(function (i) { return i.id; });
      var cids = db.claims.filter(function (c) { return ids.indexOf(c.itemId) >= 0; }).map(function (c) { return c.id; });
      db.shares = db.shares.filter(function (s) { return cids.indexOf(s.claimId) < 0; });
      db.claims = db.claims.filter(function (c) { return cids.indexOf(c.id) < 0; });
      db.items = db.items.filter(function (i) { return i.eventId !== ev.id; });
      db.budgets = db.budgets.filter(function (b) { return b.eventId !== ev.id; });
      db.events = db.events.filter(function (e) { return e.id !== ev.id; });
      return {};
    },

    // --- list items ---
    addItem: function (db, me, p, ctx) {
      var ev = requireEvent(db, p.eventId);
      if (ev.archived) throw err('This occasion is archived.');
      var ownerId = p.ownerId || me.id;
      if (!isRecipient(db, ev, ownerId)) throw err('That person isn\'t receiving gifts for this occasion.');
      // Adding to a list you manage puts it on their list, as if they'd added it themselves.
      var asOwner = ownerId !== me.id && p.forList && manages(db, me.id, ownerId);
      var it = { id: ctx.id('i'), eventId: ev.id, ownerId: ownerId, addedBy: asOwner ? ownerId : me.id, name: '', model: '', description: '',
        price: null, url: '', image: '', priority: 2, qty: 1, createdAt: ctx.now, updatedAt: ctx.now, removed: false };
      itemFields(p, it);
      if (!it.name) throw err('Give the item a name.');
      db.items.push(it);
      // A gift that's not on their list is yours by definition.
      if (ownerId !== me.id && !asOwner) db.claims.push({ id: ctx.id('c'), itemId: it.id, buyerId: me.id, qty: it.qty, note: str(p.note, 300),
        at: ctx.now, status: 'planned', cost: null, group: false, open: false });
      return { id: it.id };
    },
    updateItem: function (db, me, p, ctx) {
      var it = requireItem(db, p.id);
      if (!canEditItem(db, me, it)) throw err('Only the person who added this item can edit it.', 403);
      var before = JSON.stringify([it.name, it.model, it.description, it.price, it.url, it.priority, it.qty]);
      itemFields(p, it);
      if (JSON.stringify([it.name, it.model, it.description, it.price, it.url, it.priority, it.qty]) !== before) it.updatedAt = ctx.now;
      return {};
    },
    removeItem: function (db, me, p, ctx) {
      var it = requireItem(db, p.id);
      if (!canEditItem(db, me, it)) throw err('Only the person who added this item can remove it.', 403);
      if (claimsFor(db, it.id).length && it.addedBy === it.ownerId) {
        // Someone already picked it. Hide it from the owner but keep it for the buyers,
        // and answer exactly as for a normal delete so nothing is given away.
        it.removed = true; it.removedAt = ctx.now;
      } else {
        var cids = claimsFor(db, it.id).map(function (c) { return c.id; });
        db.shares = db.shares.filter(function (s) { return cids.indexOf(s.claimId) < 0; });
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

    // --- buying on your own ---
    claim: function (db, me, p, ctx) {
      var it = requireItem(db, p.id);
      giverCheck(db, it, me.id);
      var mine = claimsFor(db, it.id).filter(function (c) { return !c.group && c.buyerId === me.id; })[0];
      if (it.removed && !mine) throw err('This item was taken off the list.');
      var want = 'qty' in p ? parseInt(p.qty, 10) : (mine ? mine.qty : 1); if (!(want >= 1)) want = 1;
      var others = taken(db, it.id) - (mine ? mine.qty || 1 : 0);
      if (others + want > (it.qty || 1)) throw err(others >= (it.qty || 1) ? 'Someone just got this one. Pick something else!' : 'Only ' + ((it.qty || 1) - others) + ' left.', 409);
      if (!mine) { mine = { id: ctx.id('c'), itemId: it.id, buyerId: me.id, qty: want, note: '', at: ctx.now, status: 'planned', cost: null, group: false, open: false }; db.claims.push(mine); }
      mine.qty = want;
      if ('note' in p) mine.note = str(p.note, 300);
      if ('status' in p) mine.status = p.status === 'bought' ? 'bought' : 'planned';
      if ('cost' in p) mine.cost = num(p.cost);
      return { id: mine.id };
    },
    unclaim: function (db, me, p) {
      var it = requireItem(db, p.id);
      db.claims = db.claims.filter(function (c) { return !(c.itemId === it.id && c.buyerId === me.id && !c.group); });
      tidy(db, it);
      return {};
    },

    // --- group gifts ---
    /** Start a group gift on an item (turning your own pick into one, if you had one). */
    startGroup: function (db, me, p, ctx) {
      var it = requireItem(db, p.itemId);
      giverCheck(db, it, me.id);
      var mine = claimsFor(db, it.id).filter(function (c) { return !c.group && c.buyerId === me.id; })[0];
      if (it.removed && !mine) throw err('This item was taken off the list.');
      var qty = mine ? mine.qty || 1 : 1;
      if (!mine && taken(db, it.id) + qty > (it.qty || 1)) throw err('Someone just got this one. You can join their group gift if they opened one.', 409);
      var c = { id: ctx.id('c'), itemId: it.id, buyerId: me.id, qty: qty, note: str(p.note, 300), at: ctx.now,
        status: p.status === 'bought' ? 'bought' : (mine ? mine.status : 'planned'), cost: num(p.cost), group: true, open: p.open !== false };
      if (c.cost === null) c.cost = mine && mine.cost !== null && mine.cost !== undefined ? mine.cost : (it.price !== null ? it.price * qty : null);
      if (mine) db.claims = db.claims.filter(function (x) { return x.id !== mine.id; });
      db.claims.push(c);
      setGroupPeople(db, c, it, me, p, ctx);
      return { id: c.id };
    },
    updateGroup: function (db, me, p, ctx) {
      var c = requireGroup(db, p.id);
      if (c.buyerId !== me.id) throw err('Only the person organizing this group gift can change it.', 403);
      var it = requireItem(db, c.itemId);
      if ('cost' in p) c.cost = num(p.cost);
      if ('open' in p) c.open = !!p.open;
      if ('status' in p) c.status = p.status === 'bought' ? 'bought' : 'planned';
      if ('note' in p) c.note = str(p.note, 300);
      if ('people' in p || 'amounts' in p) {
        if (!('people' in p)) p.people = sharesFor(db, c.id).map(function (s) { return s.memberId; });
        setGroupPeople(db, c, it, me, p, ctx);
      }
      return {};
    },
    joinGroup: function (db, me, p, ctx) {
      var c = requireGroup(db, p.id);
      var it = requireItem(db, c.itemId);
      giverCheck(db, it, me.id);
      if (!c.open) throw err('This group gift is closed. Ask ' + (find(db.members, c.buyerId) || {}).name + ' to add you.');
      if (sharesFor(db, c.id).some(function (s) { return s.memberId === me.id; })) return {};
      db.shares.push({ id: ctx.id('s'), claimId: c.id, memberId: me.id, amount: null, paid: false, joinedAt: ctx.now });
      return {};
    },
    leaveGroup: function (db, me, p) {
      var c = requireGroup(db, p.id);
      if (c.buyerId === me.id) throw err('You\'re organizing this one. Hand it off by cancelling it, or keep it going.');
      db.shares = db.shares.filter(function (s) { return !(s.claimId === c.id && s.memberId === me.id); });
      return {};
    },
    cancelGroup: function (db, me, p) {
      var c = requireGroup(db, p.id);
      if (c.buyerId !== me.id) throw err('Only the person organizing this group gift can cancel it.', 403);
      var it = find(db.items, c.itemId);
      db.shares = db.shares.filter(function (s) { return s.claimId !== c.id; });
      db.claims = db.claims.filter(function (x) { return x.id !== c.id; });
      if (it) tidy(db, it);
      return {};
    },
    /** The organizer marks a share as received, or a person marks their own as sent. */
    setPaid: function (db, me, p) {
      var c = requireGroup(db, p.id);
      if (c.buyerId !== me.id && p.memberId !== me.id) throw err('Only the organizer can mark someone else as paid.', 403);
      var s = sharesFor(db, c.id).filter(function (x) { return x.memberId === p.memberId; })[0];
      if (!s) throw err('That person isn\'t in this group gift.');
      s.paid = !!p.paid;
      return {};
    },

    // --- my private budget ---
    setBudget: function (db, me, p) {
      var ev = requireEvent(db, p.eventId);
      var rid = p.recipientId || '';
      if (rid && !isRecipient(db, ev, rid)) throw err('That person isn\'t receiving gifts for this occasion.');
      var amt = num(p.amount);
      db.budgets = db.budgets.filter(function (b) { return !(b.memberId === me.id && b.eventId === ev.id && (b.recipientId || '') === rid); });
      if (amt !== null) db.budgets.push({ memberId: me.id, eventId: ev.id, recipientId: rid, amount: amt });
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
      if ('managers' in p) m.managers = (p.managers || []).filter(function (id) { return id !== m.id && isActive(db, id); });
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
    norm(db);
    var fn = actions[action];
    if (!fn) throw err('Unknown action: ' + action);
    var me = requireMember(db, meId);
    params = params || {};
    // Everything that touches an occasion is limited to the people in it.
    var ev = occasionFor(db, params);
    if (ev && !canSee(db, ev, me)) throw err('That occasion isn\'t one of yours.', 404);
    var out = fn(db, me, params, ctx);
    if (action === 'createEvent' || action === 'updateEvent') {
      var made = find(db.events, action === 'createEvent' ? out.id : params.id);
      // Whoever makes an occasion for a group should stay able to see it.
      if (made && made.participants && made.participants.length && !canSee(db, made, me)) made.participants.push(me.id);
    }
    return out;
  }

  function occasionFor(db, p) {
    var id = p.eventId || p.toEventId;
    if (id) return find(db.events, id);
    if (p.itemId) { var a = find(db.items, p.itemId); return a ? find(db.events, a.eventId) : null; }
    if (!p.id) return null;
    var ev = find(db.events, p.id); if (ev) return ev;
    var it = find(db.items, p.id); if (it) return find(db.events, it.eventId);
    var c = find(db.claims, p.id); if (c) { var ci = find(db.items, c.itemId); return ci ? find(db.events, ci.eventId) : null; }
    return null;
  }

  function memberByKey(db, key) {
    if (!key) return null;
    for (var i = 0; i < db.members.length; i++) if (db.members[i].key === key) return db.members[i];
    return null;
  }

  var READ_ONLY = { memberLinks: true };

  return {
    emptyDb: emptyDb, viewFor: viewFor, apply: apply, memberByKey: memberByKey, splitShares: splitShares,
    recipientsOf: recipientsOf, participantsOf: participantsOf, COLORS: COLORS, READ_ONLY: READ_ONLY, actionNames: Object.keys(actions)
  };
})();

if (typeof module !== 'undefined') module.exports = GiftCore;
