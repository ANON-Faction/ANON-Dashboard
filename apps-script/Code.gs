// =====================================================================
// ANON Dashboard — Code.gs (organized to match the website layout)
//
//  1. Config, Entry Point & Shared Helpers
//  2. Authentication, Sessions & Access Control
//  3. You -> Player Live
//  4. You -> Player Crime Overview
//  5. You -> Player Hits
//  6. You -> Vault & Discord Requests
//  7. Site Chat (Linked to Discord)
//  8. Faction -> Faction Live (Members, Chain Live, Watch, Overview, Goal)
//  9. Faction -> Previous Chains
// 10. Faction -> Races
// 11. Faction -> Halloween
// 12. Leaders -> Faction Stocks
// 13. Leaders -> Member Activity & Role Review
// 14. Leaders -> Organised Crimes
// 15. Leaders -> Past Years & Automated Rollover
// 16. Leaders -> Faction Ledger
// 17. Background Jobs & Health Check
// 18. One-Off / Legacy Utilities (safe to delete if unused)
// =====================================================================

// =====================================================================
// 1. CONFIG, ENTRY POINT & SHARED HELPERS
// =====================================================================

const FACTION_ID = Number(PropertiesService.getScriptProperties().getProperty('FACTION_ID')) || 0;

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'ANON API' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function getBackendLinks(token) {
  requireTab_(requireSession_(token), 'backendLinks');   // only '*' accounts pass
  return { main: PropertiesService.getScriptProperties().getProperty('SHEET_URL_MAIN') || '' };
}

// Helper function to convert Unix seconds into an exact UTC date/time string
function parseUTCDate(v) {
  if (!v) return "";
  const d = new Date(typeof v === "number" ? v * 1000 : v);
  return isNaN(d.getTime()) ? v : Utilities.formatDate(d, "UTC", "yyyy-MM-dd HH:mm:ss");
}

// Shared helpers
function tornKey_() { return PropertiesService.getScriptProperties().getProperty('TORN_API_KEY'); }

function cleanId_(v) {
  var s = String(v == null ? '' : v).trim();
  if (!/^\d{1,12}$/.test(s)) throw new Error('That is not a valid ID.');
  return s;
}

function toNum_(v) {
  if (typeof v === 'number') return v;
  return parseFloat(String(v === null || v === undefined ? '' : v).replace(/[\$,%\s]/g, '')) || 0;
}

function round2_(x) { return Math.round((Number(x) || 0) * 100) / 100; }

function rollProp_(k, d) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  return (v === null || v === '') ? d : v;
}

function escH_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escCell_(v) { return typeof v === 'string' ? escH_(v) : v; }          // keeps numbers as numbers

function escGrid_(grid) {
  return (grid || []).map(function (row) { return (row || []).map(escCell_); });
}

function escItems_(items) {
  return (items || []).map(function (x) { return { label: escH_(x.label), value: escH_(x.value) }; });
}

function cacheGetBig_(key) {
  var c = CacheService.getScriptCache(), n = Number(c.get(key + '_n'));
  if (!n) return null;
  var keys = []; for (var i = 0; i < n; i++) keys.push(key + '_' + i);
  var got = c.getAll(keys), out = '';
  for (var j = 0; j < n; j++) {
    var p = got[key + '_' + j];
    if (p == null) return null;
    out += p;
  }
  return out;
}

function cachePutBig_(key, str, ttl) {
  var c = CacheService.getScriptCache(), size = 30000, n = Math.ceil(str.length / size), o = {};
  for (var i = 0; i < n; i++) o[key + '_' + i] = str.substr(i * size, size);
  o[key + '_n'] = String(n);
  try { c.putAll(o, ttl || 120); } catch (e) { Logger.log('cachePutBig_ failed: ' + e.message); }
}

function cacheBust_(key) { CacheService.getScriptCache().remove(key + '_n'); }

function notifyLeaders_(text) {
  const url = String(PropertiesService.getScriptProperties().getProperty('LEADER_WEBHOOK_URL') || '').trim();
  if (!url) {
    Logger.log('notifyLeaders_: LEADER_WEBHOOK_URL is not set');
    return { ok: false, reason: 'LEADER_WEBHOOK_URL is not set' };
  }
  try {
    const resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ content: String(text).slice(0, 1900), allowed_mentions: { parse: [] } }),
      muteHttpExceptions: true
    });
    const code = resp.getResponseCode();
    if (code >= 200 && code < 300) return { ok: true };
    const body = resp.getContentText().slice(0, 200);
    Logger.log('notifyLeaders_: Discord returned ' + code + ' ' + body);
    return { ok: false, reason: 'Discord HTTP ' + code + ': ' + body };
  } catch (e) {
    Logger.log('notifyLeaders_ error: ' + e.message);
    return { ok: false, reason: e.message };
  }
}

function logWebsite_(text) {
  var url = String(PropertiesService.getScriptProperties().getProperty('WEBSITE_LOG_WEBHOOK_URL') || '').trim();
  if (!url) return notifyLeaders_(text);
  try {
    var resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ content: String(text).slice(0, 1900), allowed_mentions: { parse: [] }, flags: 4 }),
      muteHttpExceptions: true
    });
    var code = resp.getResponseCode();
    if (code >= 200 && code < 300) return { ok: true };
    Logger.log('logWebsite_: Discord returned ' + code + ' ' + resp.getContentText().slice(0, 200));
    return { ok: false, reason: 'Discord HTTP ' + code };
  } catch (e) {
    Logger.log('logWebsite_ error: ' + e.message);
    return { ok: false, reason: e.message };
  }
}

// =====================================================================
// 2. AUTHENTICATION, SESSIONS & ACCESS CONTROL
// =====================================================================

var ACCESS_ = {
  'leader': ['*'], 'co-leader': ['*'], 'co-lead3r': ['*'],
  'council-committee': ['*'], 'council': ['*'], 'operations': ['*']
};

var MEMBER_TABS_ = ['playerOverview','tornLive','factionLive','playerCrimes','playerHits','factionOverview','chains','races','halloween','treasury','chat'];
['cyberpunks','cybercontrol','support','security','hackers','specialist','attackers','firewall','masks']
  .forEach(function(r){ ACCESS_[r] = MEMBER_TABS_; });

// Positions allowed to see every member's vault balance (lowercase)
var VAULT_VIEW_ALL_ = ['leader', 'co-leader', 'co-lead3r'];

function loginWithApiKey(apiKey) {
  const key = String(apiKey || '').trim();
  try {
    if (!FACTION_ID) return { success: false, message: 'Site is not configured.' };
    if (!/^[A-Za-z0-9]{8,64}$/.test(key)) {
      return { success: false, message: 'That does not look like a valid API key.' };
    }

    const resp = UrlFetchApp.fetch(
      'https://api.torn.com/user/?selections=profile&key=' + encodeURIComponent(key),
      { muteHttpExceptions: true }
    );
    const p = JSON.parse(resp.getContentText());
    if (p.error) {
      return { success: false, message: 'Torn rejected that key (' + (p.error.error || 'error') + ').' };
    }

    const id = String(p.player_id || (p.profile && p.profile.id) || p.id || '').trim();
    const name = String(p.name || (p.profile && p.profile.name) || '').trim();
    const f = p.faction || {};
    const factionId = Number(f.faction_id || f.id || (p.profile && p.profile.faction_id) || 0);
    const position = String(f.position || '').trim();

    if (!id) return { success: false, message: 'Could not read your Torn profile.' };
    if (factionId !== FACTION_ID) return { success: false, message: 'That account is not in the faction.' };

    const props = PropertiesService.getScriptProperties();
    const list = n => String(props.getProperty(n) || '').split(',').map(s => s.trim()).filter(Boolean);
    const leaders = list('LEADER_IDS');
    const members = list('MEMBER_IDS');
    const posList = list('LEADER_POSITIONS');
    const leaderPositions = (posList.length ? posList : ['Leader', 'Co-leader']).map(s => s.toLowerCase());

    const isLeader = leaders.indexOf(id) !== -1 || leaderPositions.indexOf(position.toLowerCase()) !== -1;
    if (!isLeader && members.length && members.indexOf(id) === -1) {
      return { success: false, message: 'Your account has not been given access. Ask a leader.' };
    }

    const role = isLeader ? 'leader' : 'member';
    const tabs = tabsForPosition_(position, isLeader);
    const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    CacheService.getScriptCache().put(
      'sess_' + token,
      JSON.stringify({ id: id, name: name, role: role, position: position, tabs: tabs }),
      21600
    );
    return { success: true, token: token, role: role, name: name, id: id, position: position, tabs: tabs };
  } catch (err) {
    Logger.log('Login error: ' + String(err.message).split(key).join('***'));
    return { success: false, message: 'Login failed. Please try again.' };
  }
}

function logoutSession(token) {
  const s = getSession_(token);
  if (token) CacheService.getScriptCache().remove('sess_' + token);
  if (s) removePresence_(s.id);
  return true;
}

function getSession_(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get('sess_' + token);
  return raw ? JSON.parse(raw) : null;
}

function requireSession_(token) {
  const s = getSession_(token);
  if (!s) throw new Error('Session expired. Please log in again.');
  return s;
}

function tabsForPosition_(position, isLeader) {
  var p = String(position || '').trim().toLowerCase();
  if (isLeader) return ['*'];
  if (ACCESS_[p]) return ACCESS_[p];
  return ['playerOverview','tornLive','playerCrimes','chat'];
}

function requireTab_(session, key) {
  var t = session.tabs || [];
  if (t.indexOf('*') === -1 && t.indexOf(key) === -1) throw new Error('Not allowed.');
}

function canViewAllBalances_(session) {
  var p = String(session.position || '').trim().toLowerCase();
  return VAULT_VIEW_ALL_.indexOf(p) !== -1;
}

function getMemberList(token) {
  const s = requireSession_(token);
  if (!canViewAllBalances_(s)) return [{ id: s.id, name: s.name }]; // everyone else: themselves only

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  const data = sheet.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < data.length; i++) {
    const id = String(data[i][1]).trim();
    const name = String(data[i][2]).trim();
    if (id && name) out.push({ id: id, name: name });
  }
  return out;
}

function getFactionOnline(token) {
  requireSession_(token);
  const cache = CacheService.getScriptCache();
  const hit = cache.get('fac_online');
  if (hit) return JSON.parse(hit);

  const key = PropertiesService.getScriptProperties().getProperty('TORN_API_KEY');
  const resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(key), { muteHttpExceptions: true });
  const j = JSON.parse(resp.getContentText());
  if (j.error) return { error: 'Torn: ' + (j.error.error || 'error') };

  const order = { Online: 0, Idle: 1, Offline: 2 };
  const members = Object.keys(j.members || {}).map(function (id) {
    const m = j.members[id];
    return { id: id, name: m.name, status: (m.last_action && m.last_action.status) || 'Offline',
             relative: (m.last_action && m.last_action.relative) || '', state: (m.status && m.status.state) || '' };
  }).sort(function (a, b) { return (order[a.status] ?? 3) - (order[b.status] ?? 3); });

  const count = function (st) { return members.filter(function (m) { return m.status === st; }).length; };
  const out = { online: count('Online'), idle: count('Idle'), offline: count('Offline'), total: members.length, members: members };
  cache.put('fac_online', JSON.stringify(out), 60);
  return out;
}

function pingPresence(token) {
  const s = requireSession_(token);
  return updatePresence_(function (list, now) { list[s.id] = { n: s.name, t: now }; });
}

function removePresence_(id) {
  updatePresence_(function (list) { delete list[id]; });
}

function updatePresence_(mutate) {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  const read = function () { const raw = cache.get('presence'); return raw ? JSON.parse(raw) : {}; };
  let list = read();
  if (lock.tryLock(3000)) {
    try {
      list = read();
      const now = Date.now();
      mutate(list, now);
      Object.keys(list).forEach(function (k) { if (now - list[k].t > 150000) delete list[k]; });
      cache.put('presence', JSON.stringify(list), 600);
    } finally { lock.releaseLock(); }
  }
  return Object.keys(list).map(function (k) { return { id: k, name: list[k].n }; });
}

// =====================================================================
// 3. YOU -> PLAYER LIVE
// =====================================================================

var LIVE_MAP_ = {
  battle:   ['u:battlestats'],
  activity: ['u:events', 'u:travel', 'u:revives', 'u:refills'],
  drugs:    ['u:cooldowns', 'u:personalstats'],
  crimes:   ['p:crimes', 'u:skills'],
  work:     ['u:workstats', 'u:jobpoints'],
  jobfac:   ['u:profile', 'c:profile'],
  merits:   ['u:merits'],
  perks:    ['u:perks'],
  all:      ['p:all', 'u:personalstats']
};

// Only the stat numbers are stored (never the API key). Each member only ever gets their own rows back.
var BL_SHEET_ = 'BattleLog';

// Live Torn data from the member's own key. Never stored, cached or logged.
function getLiveStatus(token, userKey) {
  const s = requireSession_(token);
  const key = String(userKey || '').trim();
  if (!/^[A-Za-z0-9]{8,64}$/.test(key)) return { error: 'Missing API key. Log in again.' };

  const groups = ['profile', 'bars', 'cooldowns'];
  const reqs = groups.map(function (g) {
    return { url: 'https://api.torn.com/user/?selections=' + g + '&key=' + encodeURIComponent(key), muteHttpExceptions: true };
  });
  const out = { data: {}, locked: [] };
  UrlFetchApp.fetchAll(reqs).forEach(function (resp, i) {
    let j; try { j = JSON.parse(resp.getContentText()); } catch (e) { j = { error: { code: 0 } }; }
    if (j.error) { out.locked.push({ name: groups[i], code: j.error.code }); return; }
    const g = groups[i];
    out.data[g] = (j[g] && typeof j[g] === 'object') ? j[g] : j;   // cooldowns arrives wrapped, so unwrap it
  });
  const p = out.data.profile;
  if (!p || String(p.player_id) !== String(s.id)) return { error: 'That key does not match your login.' };
  return out;
}

function getLiveProfile(token, userKey) {
  const s = requireSession_(token);
  requireTab_(s, 'tornLive');
  const key = String(userKey || '').trim();
  if (!/^[A-Za-z0-9]{8,64}$/.test(key)) return { error: 'Missing API key. Log in again.' };

  const sel = ['profile', 'bars', 'cooldowns', 'networth', 'merits', 'battlestats', 'personalstats'];
  const STATS = 'networth,attackswon,xantaken,refills,boostersused';
  const DAYS = [1, 7, 30];
  const now = Math.floor(Date.now() / 1000);

  const reqs = sel.map(function (n) {
    return { url: 'https://api.torn.com/user/?selections=' + n + '&key=' + encodeURIComponent(key), muteHttpExceptions: true };
  });
  reqs.push({ url: 'https://api.torn.com/company/?selections=profile&key=' + encodeURIComponent(key), muteHttpExceptions: true });
  DAYS.forEach(function (d) {
    reqs.push({
      url: 'https://api.torn.com/v2/user/personalstats?stat=' + STATS + '&timestamp=' + (now - d * 86400),
      headers: { Authorization: 'ApiKey ' + key }, muteHttpExceptions: true
    });
  });

  let res;
  try { res = UrlFetchApp.fetchAll(reqs); } catch (e) { return { error: 'Could not reach Torn. Try again.' }; }
  const parse = function (r) { try { return JSON.parse(r.getContentText()); } catch (e) { return { error: { code: 0 } }; } };

  const out = { data: {}, locked: [], cur: {}, hist: { d1: {}, d7: {}, d30: {} } };
  sel.forEach(function (n, i) {
    const j = parse(res[i]);
    if (j.error) { out.locked.push({ name: n, code: j.error.code }); return; }
    out.data[n] = (j[n] && typeof j[n] === 'object') ? j[n] : j;
  });

  const p = out.data.profile;
  if (!p || String(p.player_id || p.id || '') !== String(s.id)) return { error: 'That key does not match your login.' };

  const cj = parse(res[sel.length]);
  if (!cj.error) out.data.company = (cj.company && typeof cj.company === 'object') ? cj.company : cj;

  const ps = out.data.personalstats || {};
  STATS.split(',').forEach(function (k) { if (ps[k] !== undefined) out.cur[k] = Number(ps[k]); });

  const readHist = function (j) {
    const o = {}, arr = j && j.personalstats;
    if (Array.isArray(arr)) arr.forEach(function (x) { o[x.name] = Number(x.value); });
    else if (arr && typeof arr === 'object') Object.keys(arr).forEach(function (k) {
      const v = arr[k]; o[k] = (v && typeof v === 'object') ? Number(v.value) : Number(v);
    });
    return o;
  };
  DAYS.forEach(function (d, i) {
    const h = parse(res[sel.length + 1 + i]);
    if (!h.error) out.hist['d' + d] = readHist(h);
  });
  delete out.data.personalstats;
  return out;
}

function battleLogSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(BL_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(BL_SHEET_);
    sh.getRange('A:C').setNumberFormat('@');
    sh.appendRow(['Torn ID', 'Name', 'History JSON (date, str, def, spd, dex)']);
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}

function battleHistory_(s, b) {
  var today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd');
  var row = [today, Number(b.strength) || 0, Number(b.defense) || 0, Number(b.speed) || 0, Number(b.dexterity) || 0];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = battleLogSheet_(), last = sh.getLastRow(), rowIdx = 0, hist = [];
    if (last > 1) {
      var ids = sh.getRange(2, 1, last - 1, 1).getDisplayValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]).trim() === String(s.id)) { rowIdx = i + 2; break; }
      }
    }
    if (rowIdx) {
      try { hist = JSON.parse(String(sh.getRange(rowIdx, 3).getValue() || '[]')); } catch (e) { hist = []; }
    }
    var lastRow = hist.length ? hist[hist.length - 1] : null;
    var same = lastRow && lastRow[0] === today && lastRow[1] === row[1] && lastRow[2] === row[2] && lastRow[3] === row[3] && lastRow[4] === row[4];
    if (!same) {
      if (lastRow && lastRow[0] === today) hist[hist.length - 1] = row; else hist.push(row);
      hist = hist.slice(-400);
      var json = JSON.stringify(hist);
      if (rowIdx) {
        sh.getRange(rowIdx, 2).setValue(String(s.name || ''));
        sh.getRange(rowIdx, 3).setValue(json);
      } else {
        sh.appendRow([String(s.id), String(s.name || ''), json]);
      }
    }
    return hist;
  } finally {
    lock.releaseLock();
  }
}

function getLiveSection(token, userKey, section) {
  const s = requireSession_(token);
  requireTab_(s, 'tornLive');
  const key = String(userKey || '').trim();
  if (!/^[A-Za-z0-9]{8,64}$/.test(key)) return { error: 'Missing API key. Log in again.' };
  const codes = LIVE_MAP_[section];
  if (!codes) return { error: 'Unknown section.' };
  const items = codes.map(function (c) { return liveReq_(c, key); });
  let res;
  try { res = UrlFetchApp.fetchAll(items.map(function (x) { return x.req; })); }
  catch (e) { return { error: 'Could not reach Torn. Try again.' }; }
  const out = { section: section, data: {}, locked: [] };
  res.forEach(function (r, i) {
    let j; try { j = JSON.parse(r.getContentText()); } catch (e) { j = { error: { code: 0 } }; }
    if (j.error) { out.locked.push({ name: items[i].name, code: j.error.code }); return; }
    if (items[i].name === 'profile') j = { job: j.job, faction: j.faction, property: j.property };
    out.data[items[i].name] = unwrap_(j);
  });
  if (section === 'battle' && out.data.battlestats) {
    try { out.history = battleHistory_(s, out.data.battlestats); }
    catch (e) { out.historyError = String(e.message || e); }
  }
  return out;
}

function liveReq_(code, key) {
  var t = code.split(':'), k = encodeURIComponent(key);
  if (t[0] === 'u') return { name: t[1], req: { url: 'https://api.torn.com/user/?selections=' + t[1] + '&key=' + k, muteHttpExceptions: true } };
  if (t[0] === 'c') return { name: 'company', req: { url: 'https://api.torn.com/company/?selections=' + t[1] + '&key=' + k, muteHttpExceptions: true } };
  return { name: 'stats_' + t[1], req: { url: 'https://api.torn.com/v2/user/personalstats?cat=' + t[1], headers: { Authorization: 'ApiKey ' + key }, muteHttpExceptions: true } };
}

function unwrap_(j) {
  for (var n = 0; n < 2; n++) {
    var ks = (j && typeof j === 'object') ? Object.keys(j) : [];
    if (ks.length === 1 && j[ks[0]] && typeof j[ks[0]] === 'object' && !Array.isArray(j[ks[0]])) j = j[ks[0]]; else break;
  }
  return j;
}

function liveCtx_(token, userKey) {
  var s = requireSession_(token);
  requireTab_(s, 'tornLive');
  var key = String(userKey || '').trim();
  if (!/^[A-Za-z0-9]{8,64}$/.test(key)) throw new Error('Missing API key. Log in again.');
  return { s: s, key: key };
}

function lv2_(path, key) {
  return { url: 'https://api.torn.com/v2/' + path, headers: { Authorization: 'ApiKey ' + key }, muteHttpExceptions: true };
}

function lv1_(sel, key, base) {
  return { url: 'https://api.torn.com/' + (base || 'user') + '/?selections=' + sel + '&key=' + encodeURIComponent(key), muteHttpExceptions: true };
}

function jp_(r) {
  try { return JSON.parse(r.getContentText()); } catch (e) { return { error: { code: 0, error: 'Bad reply from Torn' } }; }
}

function errMsg_(j) { return (j && j.error) ? (j.error.error || 'error') : ''; }

// Reads any personalstats reply shape into { statName: number }
function psCollect_(j) {
  var out = {}, p = j && j.personalstats;
  if (!p) return out;
  var walk = function (o) {
    if (Array.isArray(o)) {
      o.forEach(function (x) {
        if (x && typeof x === 'object' && x.name !== undefined && x.value !== undefined) out[x.name] = Number(x.value);
        else walk(x);
      });
    } else if (o && typeof o === 'object') {
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (v && typeof v === 'object') {
          if (v.value !== undefined && isFinite(Number(v.value))) out[k] = Number(v.value); else walk(v);
        } else if (v !== '' && v !== null && isFinite(Number(v))) out[k] = Number(v);
      });
    }
  };
  walk(p);
  return out;
}

// Reads the given stats at several "days ago" offsets. Stats go 10 per call (Torn's limit).
function seriesCore_(key, stats, offs) {
  var groups = [];
  for (var i = 0; i < stats.length; i += 10) groups.push(stats.slice(i, i + 10));
  var now = Math.floor(Date.now() / 1000), reqs = [], meta = [];
  offs.forEach(function (o) {
    var ts = o === 0 ? now : now - o * 86400;
    groups.forEach(function (g) {
      reqs.push(lv2_('user/personalstats?stat=' + g.join(',') + '&timestamp=' + ts, key));
      meta.push(o);
    });
  });
  if (reqs.length > 130) throw new Error('Too many readings requested.');
  var res = UrlFetchApp.fetchAll(reqs), byOff = {}, err = '';
  res.forEach(function (r, i) {
    var j = jp_(r);
    if (j.error) { err = err || errMsg_(j); return; }
    var o = meta[i];
    byOff[o] = byOff[o] || {};
    var m = psCollect_(j);
    Object.keys(m).forEach(function (k) { byOff[o][k] = m[k]; });
  });
  return { points: offs.map(function (o) { return { off: o, v: byOff[o] || {} }; }), error: err };
}

function getLiveSeries(token, userKey, statsCsv, offsets) {
  var c = liveCtx_(token, userKey);
  var stats = String(statsCsv || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^[a-z0-9_]{2,40}$/.test(x); });
  if (!stats.length || stats.length > 24) throw new Error('Bad stat list.');
  var offs = (offsets || []).map(Number).filter(function (x) { return isFinite(x) && x >= 0 && x <= 800; });
  if (!offs.length || offs.length > 60) throw new Error('Bad day list.');
  var ck = 'ser_' + c.s.id + '_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, stats.join(',') + '|' + offs.join(','))).replace(/=/g, '');
  var hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);
  var out = seriesCore_(c.key, stats, offs);
  var any = out.points.some(function (p) { return Object.keys(p.v).length > 0; });
  if (!any) throw new Error('Torn: ' + (out.error || 'no data returned'));
  cachePutBig_(ck, JSON.stringify(out), 600);
  return out;
}

// Overview: 7/30 day changes plus Hall of Fame
function getLiveOverviewExtra(token, userKey) {
  var c = liveCtx_(token, userKey);
  var ck = 'ovx_' + c.s.id, hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);
  var s = seriesCore_(c.key, ['networth', 'xantaken', 'refills', 'attackswon', 'useractivity', 'boostersused'], [0, 7, 30]);
  var h = jp_(UrlFetchApp.fetch(lv1_('hof', c.key).url, { muteHttpExceptions: true }));
  var out = { points: s.points, error: s.error, hof: h.hof || null, hofError: errMsg_(h) };
  cachePutBig_(ck, JSON.stringify(out), 600);
  return out;
}

// Gym tab: battle stats, bars and perks in one go
function getLiveGym(token, userKey) {
  var c = liveCtx_(token, userKey);
  var rs = UrlFetchApp.fetchAll([lv1_('battlestats', c.key), lv1_('bars', c.key), lv1_('perks', c.key)]);
  var b = jp_(rs[0]), bars = jp_(rs[1]), pk = jp_(rs[2]);
  if (b.error) throw new Error('Torn: ' + errMsg_(b));
  return { battle: b, bars: bars.error ? null : bars, perks: pk.error ? null : pk };
}

// Job & faction tab
function getLiveJobFac(token, userKey) {
  var c = liveCtx_(token, userKey);
  var rs = UrlFetchApp.fetchAll([
    lv1_('profile', c.key), lv1_('profile', c.key, 'company'), lv1_('jobpoints', c.key),
    lv2_('user/property', c.key), lv2_('user/equipment', c.key), lv2_('user/job', c.key), lv1_('properties', c.key)
  ]);
  var o = rs.map(jp_), pick = function (j) { return j.error ? null : j; };
  if (o[0].error) throw new Error('Torn: ' + errMsg_(o[0]));
  return { profile: o[0], company: pick(o[1]), jobpoints: pick(o[2]), property: pick(o[3]), equipment: pick(o[4]), job: pick(o[5]), properties: pick(o[6]) };
}

function awardDefs_() {
  var hit = cacheGetBig_('awdefs2');
  if (hit) return JSON.parse(hit);
  var j = jp_(UrlFetchApp.fetch('https://api.torn.com/torn/?selections=honors,medals&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true }));
  if (j.error) throw new Error('Torn: ' + errMsg_(j));
  var out = [];
  ['honors', 'medals'].forEach(function (k) {
    var o = j[k] || {};
    Object.keys(o).forEach(function (id) {
      var x = o[id], t = x.type;
      out.push([k === 'honors' ? 'h' : 'm', Number(id), String(x.name || ''), String(x.description || ''),
        (t && typeof t === 'object') ? String(t.title || t.name || '') : (typeof t === 'string' ? t : ''),
        Number(x.circulation) || 0, String(x.rarity || '')]);
    });
  });
  cachePutBig_('awdefs2', JSON.stringify(out), 21000);
  return out;
}

function getLiveAwards(token, userKey) {
  var c = liveCtx_(token, userKey);
  var defs = awardDefs_();
  var rs = UrlFetchApp.fetchAll([lv1_('honors,medals', c.key), lv2_('user/personalstats?cat=all', c.key)]);
  var u = jp_(rs[0]);
  if (u.error) throw new Error('Torn: ' + errMsg_(u));
  var ids = function (v) {
    if (Array.isArray(v)) return v.map(Number);
    if (v && typeof v === 'object') return Object.keys(v).map(Number);
    return [];
  };
  return {
    defs: defs,
    earned: { h: ids(u.honors_awarded || u.honors), m: ids(u.medals_awarded || u.medals) },
    stats: psCollect_(jp_(rs[1]))
  };
}

function getLiveReport(token, userKey, catsCsv) {
  var c = liveCtx_(token, userKey);
  var cats = String(catsCsv || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^[a-z_]{3,20}$/.test(x); }).slice(0, 4);
  if (!cats.length) throw new Error('Bad report.');
  var ck = 'rep_' + c.s.id + '_' + cats.join('-'), hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);
  var rs = UrlFetchApp.fetchAll(cats.map(function (x) { return lv2_('user/personalstats?cat=' + x, c.key); }));
  var out = { cats: {}, error: '' };
  rs.forEach(function (r, i) {
    var j = jp_(r);
    if (j.error) { out.error = out.error || errMsg_(j); return; }
    out.cats[cats[i]] = psCollect_(j);
  });
  if (!Object.keys(out.cats).length) throw new Error('Torn: ' + (out.error || 'no data'));
  cachePutBig_(ck, JSON.stringify(out), 600);
  return out;
}

function companyLogSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('CompanyLog');
  if (!sh) {
    sh = ss.insertSheet('CompanyLog');
    sh.getRange('A:B').setNumberFormat('@');
    sh.appendRow(['Torn ID', 'Date (UTC)', 'Income', 'Goods cost', 'Wages', 'Ad budget', 'Stock units', 'Customers', 'Source']);
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}

function companyUpsert_(id, date, v, source, keepManual) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = companyLogSheet_(), last = sh.getLastRow(), row = 0;
    if (last > 1) {
      var d = sh.getRange(2, 1, last - 1, 2).getDisplayValues();
      for (var i = 0; i < d.length; i++) if (d[i][0] === String(id) && d[i][1] === date) { row = i + 2; break; }
    }
    if (row && keepManual && String(sh.getRange(row, 9).getValue()) === 'manual') return;
    var line = [String(id), date, v.income, v.goods, v.wages, v.ad, v.stock, v.cust || 0, source];
    if (!row) row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 9).setValues([line]);
    sh.getRange(row, 1, 1, 2).setNumberFormat('@');
    sh.getRange(row, 1, 1, 2).setValues([[String(id), date]]);
  } finally { lock.releaseLock(); }
}

function getCompanyData(token, userKey, days) {
  var c = liveCtx_(token, userKey);
  days = Math.max(7, Math.min(400, Number(days) || 30));
  var j = jp_(UrlFetchApp.fetch(lv1_('profile,detailed,stock', c.key, 'company').url, { muteHttpExceptions: true }));
  if (j.error) return { error: 'Torn: ' + errMsg_(j) + ' (a company needs a key with Limited access or higher)' };
  var co = j.company || {}, det = j.company_detailed || {}, st = j.company_stock || {};
  var wages = 0, emp = co.employees || {};
  Object.keys(emp).forEach(function (k) { wages += Number(emp[k].wage) || 0; });
  var goods = 0, units = 0;
  Object.keys(st).forEach(function (n) {
    var it = st[n];
    goods += (Number(it.cost) || 0) * (Number(it.sold_amount) || 0);
    units += Number(it.in_stock) || 0;
  });
  var income = Number(co.daily_income) || 0, ad = Number(det.advertising_budget) || 0;
  var yest = Utilities.formatDate(new Date(Date.now() - 86400000), 'UTC', 'yyyy-MM-dd');
  if (income || wages) {
    companyUpsert_(c.s.id, yest, { income: income, goods: goods, wages: wages, ad: ad, stock: units, cust: Number(co.daily_customers) || 0 }, 'auto', true);
  }
  var sh = companyLogSheet_(), rows = [];
  if (sh.getLastRow() > 1) {
    var cutoff = Utilities.formatDate(new Date(Date.now() - days * 86400000), 'UTC', 'yyyy-MM-dd');
    sh.getRange(2, 1, sh.getLastRow() - 1, 9).getDisplayValues().forEach(function (r) {
      if (r[0] !== String(c.s.id) || r[1] < cutoff) return;
      var n = function (x) { return Number(String(x).replace(/,/g, '')) || 0; };
      var inc = n(r[2]), g = n(r[3]), w = n(r[4]), a = n(r[5]);
      rows.push({ date: r[1], income: inc, goods: g, wages: w, ad: a, profit: inc - g - w - a, stock: n(r[6]), cust: n(r[7]), src: r[8] });
    });
    rows.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  return {
    company: {
      name: co.name || '', type: co.company_type || '', rating: co.rating, director: co.director,
      employees: co.employees_hired, capacity: co.employees_capacity, funds: det.company_bank,
      efficiency: det.efficiency, popularity: det.popularity, daysOld: co.days_old
    },
    rows: rows
  };
}

function saveCompanyDay(token, v) {
  var s = requireSession_(token);
  requireTab_(s, 'tornLive');
  v = v || {};
  var date = String(v.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Use the date format YYYY-MM-DD.');
  var n = function (x) { var y = Number(x); return isFinite(y) ? Math.round(y) : 0; };
  companyUpsert_(s.id, date, { income: n(v.income), goods: n(v.goods), wages: n(v.wages), ad: n(v.ad), stock: n(v.stock), cust: 0 }, 'manual', false);
  return true;
}

// =====================================================================
// 4. YOU -> PLAYER CRIME OVERVIEW
// =====================================================================

function getMemberCrimes(token, requestedTornId) {
  var s = requireSession_(token);
  requireTab_(s, 'playerCrimes');
  var admin = canViewAllBalances_(s);
  var id = String(admin ? (requestedTornId || s.id) : s.id).trim();
  var key = 'mc_' + (admin ? 'a' : 'm') + '_' + id;
  var hit = cacheGetBig_(key);
  if (hit) return JSON.parse(hit);
  var out = getMemberCrimesBuild_(token, requestedTornId);
  cachePutBig_(key, JSON.stringify(out), 120);
  return out;
}

function getMemberCrimesBuild_(token, requestedTornId) {
  const s = requireSession_(token);
  requireTab_(s, 'playerCrimes');
  const admin = canViewAllBalances_(s);
  const tornId = String(admin ? (requestedTornId || s.id) : s.id).trim();
  const YEAR = new Date().getFullYear();

  const rows = getCrimeRows_();
  if (rows === null) return { error: "Sheet 'Crimes' not found." };

  const clean = v => String(v == null ? '' : v).replace(/^'/, '').trim();
  const pct = r => (r === null || r === undefined) ? null : Math.round(r * 1000) / 10;
  const tz = Session.getScriptTimeZone();

  const all = [];
  rows.forEach(row => {
    const d = getCrimeDate_(row);
    if (!d || d.getFullYear() !== YEAR) return;

    const slots = getSlots_(row);
    const mine = slots.find(sl => clean(sl.id) === tornId);
    if (!mine) return;

    const item = {
      ts: d.getTime(),
      date: Utilities.formatDate(d, tz, 'dd/MM/yyyy'),
      crime: String(row[COL.NAME]).trim(),
      level: parseInt(row[COL.LEVEL]) || 0,
      status: String(row[COL.STATUS] || '').trim(),
      failed: isFailure_(row[COL.STATUS]),
      respect: toNum_(row[COL.RESPECT]),
      slot: mine.slot,
      passRate: pct(mine.rate),
      pay: Math.round(toNum_(row[COL.INDIVIDUAL_PAY])),
      paidOut: String(row[COL.PAID_OUT] || '').trim()
    };
    if (admin) {
      item.team = slots.map(sl => ({ slot: sl.slot, name: sl.name, passRate: pct(sl.rate) }));
    }
    all.push(item);
  });

  all.sort((a, b) => b.ts - a.ts);

  let failed = 0, pay = 0, rateSum = 0, rateCount = 0;
  all.forEach(c => {
    if (c.failed) failed++;
    pay += c.pay;
    if (c.passRate !== null) { rateSum += c.passRate; rateCount++; }
  });
  const total = all.length;

  return {
    success: true,
    admin: admin,
    tornId: tornId,
    year: YEAR,
    summary: {
      total: total,
      successes: total - failed,
      failures: failed,
      successRate: total ? Math.round((total - failed) / total * 1000) / 10 : 0,
      totalPay: pay,
      avgPassRate: rateCount ? Math.round(rateSum / rateCount * 10) / 10 : null
    },
    crimes: all.slice(0, 300).map(c => { delete c.ts; return c; })
  };
}

// =====================================================================
// 5. YOU -> PLAYER HITS
// =====================================================================

var BONUS_RESPECT_ = [10, 20, 40, 80, 160, 320, 640, 1280, 2560];

function isBonusRespect_(r) {
  return BONUS_RESPECT_.some(function (v) { return Math.abs(r - v) < 0.0001; });
}

function cleanCell_(x) { return String(x == null ? '' : x).replace(/^'/, '').trim(); }

function toRespect_(v) {
  if (typeof v === 'number') return v;
  return parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
}

function normDate_(v) {
  var pad = function (n) { return ('0' + n).slice(-2); };
  if (v instanceof Date && !isNaN(v.getTime())) {
    return { s: Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'), month: v.getMonth() + 1 };
  }
  var t = String(v == null ? '' : v).trim();
  if (!t) return { s: '', month: '' };
  var m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);   // dd/mm/yyyy
  if (m) {
    return { s: m[3] + '-' + pad(m[2]) + '-' + pad(m[1]) + ' ' + pad(m[4] || 0) + ':' + pad(m[5] || 0) + ':' + pad(m[6] || 0), month: +m[2] };
  }
  var iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return { s: t, month: iso ? +iso[2] : '' };
}

function yearOf_(r) {
  var s = String(normDate_(r[1]).s || normDate_(r[2]).s || '');
  var m = s.match(/\b(20\d{2})\b/);
  return m ? m[1] : '';
}

// one row per attacker > defender per year; rows with no attacker are keyed by their own attack
function pairKey_(r) {
  var n = function (x) { return cleanCell_(x).toLowerCase(); };
  var att = n(r[3]) || n(r[4]);
  var def = n(r[7]) || n(r[8]);
  if (!att) {
    var id = n(r[0]);
    if (id && !/^\d+(\.\d+)?e[+-]?\d+$/i.test(id)) return 'x:' + id;
    return 'x:' + normDate_(r[1]).s + '|' + normDate_(r[2]).s + '|' + def;
  }
  return yearOf_(r) + '|' + att + '>' + def;
}

// Builds A-W with P-W as plain results (same logic as your formulas)
function buildHitRow_(row, memberMap, w1) {
  var started = normDate_(row[1]), ended = normDate_(row[2]);
  var month = ended.month || started.month || '';
  var id = /^\d+(\.\d+)?e[+-]?\d+$/i.test(row[0]) ? '' : row[0];   // drop rounded 5.24E+08 IDs
  var txt = function (x) { return x ? "'" + x : ''; };
  var attacker = row[4], defender = row[8], resp = row[12];
  var member = memberMap[attacker.toLowerCase()] || '';                     // P
  var s = member ? resp : -resp;                                            // S
  var t = s < 0.01 ? 'Loss' : 'Gain';                                       // T
  return [
    id, started.s, ended.s, txt(row[3]), txt(attacker), txt(row[5]), txt(row[6]),
    txt(row[7]), txt(defender), txt(row[9]), txt(row[10]), row[11], resp, row[13], row[14],
    member,                                   // P
    row[11],                                  // Q = L
    defender,                                 // R = I
    s, t, month,                              // S, T, U
    t === 'Gain' ? attacker + '.' + month : '',          // V
    t === 'Loss' ? defender + '.' + month + w1 : ''      // W
  ];
}

function importPlayerHitsCore_(rawText) {
  var text = String(rawText || '');
  if (!text.trim()) return { error: 'Nothing to import.' };

  var res = { pasted: 0, added: 0, replaced: 0, duplicates: 0, bonus: 0, nonPositive: 0, inbound: 0, invalid: 0, removed: 0 };
  var EPS = 0.0001;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('PlayerHits');
    if (!sheet) return { error: "Sheet 'PlayerHits' not found." };

    var memberMap = {}, memberCount = 0;
    var ms = ss.getSheetByName('MemberActivity');
    if (ms && ms.getLastRow() > 1) {
      ms.getRange(2, 3, ms.getLastRow() - 1, 1).getValues().forEach(function (r) {
        var n = cleanCell_(r[0]);
        if (n) { memberMap[n.toLowerCase()] = n; memberCount++; }
      });
    }
    if (!memberCount) return { error: 'No members found in MemberActivity column C, import stopped.' };
    var isMember = function (name) { return !!memberMap[cleanCell_(name).toLowerCase()]; };

    var toDelete = {}, best = {};
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      sheet.getRange(2, 1, lastRow - 1, 15).getValues().forEach(function (r, i) {
        if (!cleanCell_(r[4]) && !cleanCell_(r[8])) return;
        var resp = toRespect_(r[12]);
        if (isNaN(resp) || resp <= 0 || isBonusRespect_(resp) || !isMember(r[4])) { toDelete[i + 2] = true; return; }
        var k = pairKey_(r), b = best[k];
        if (!b) best[k] = { row: i + 2, resp: resp };
        else if (resp > b.resp + EPS) { toDelete[b.row] = true; best[k] = { row: i + 2, resp: resp }; }
        else toDelete[i + 2] = true;
      });
    }

    var w1 = String(sheet.getRange('W1').getDisplayValue() || '');
    var cand = {}, order = [];
    text.split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      var c = line.split('\t');
      var first = cleanCell_(c[0]).toLowerCase();
      if (first === 'attack id' || first === 'id') return;
      res.pasted++;
      if (c.length < 13) { res.invalid++; return; }
      var row = [];
      for (var j = 0; j < 15; j++) row.push(cleanCell_(c[j]));
      var resp = toRespect_(row[12]);
      if (isNaN(resp)) { res.invalid++; return; }
      if (!isMember(row[4])) { res.inbound++; return; }
      if (resp <= 0) { res.nonPositive++; return; }
      if (isBonusRespect_(resp)) { res.bonus++; return; }
      row[12] = resp;
      var k = pairKey_(row);
      if (!cand[k]) { cand[k] = row; order.push(k); }
      else { res.duplicates++; if (resp > cand[k][12] + EPS) cand[k] = row; }
    });

    var fresh = [];
    order.forEach(function (k) {
      var row = cand[k], b = best[k];
      if (b && row[12] <= b.resp + EPS) { res.duplicates++; return; }
      if (b) { toDelete[b.row] = true; res.replaced++; }
      fresh.push(buildHitRow_(row, memberMap, w1));
    });

    var n = fresh.length;
    if (n) {
      sheet.insertRowsBefore(2, n);
      sheet.getRange(2, 1, n, 23).setValues(fresh);
      res.added = n;
    }
    var del = Object.keys(toDelete).map(function (x) { return Number(x) + n; })
      .sort(function (a, b) { return b - a; });
    res.removed = del.length;
    var i = 0;
    while (i < del.length) {
      var start = del[i], count = 1;
      while (i + count < del.length && del[i + count] === start - count) count++;
      sheet.deleteRows(start - count + 1, count);
      i += count;
    }
    return res;
  } finally {
    lock.releaseLock();
  }
}

function importPlayerHits(token, rawText) {
  var s = requireSession_(token);
  requireTab_(s, 'playerHitsImport');
  var res = importPlayerHitsCore_(rawText);
  if (!res.error) CacheService.getScriptCache().remove('ph5_' + (s.id || s.name));
  return res;
}

function getPlayerHits(token) {
  var s = requireSession_(token);
  requireTab_(s, 'playerHits');
  var name = String(s.name || '').trim();
  if (!name) return JSON.stringify({ error: 'No player name in session.' });

  var cache = CacheService.getScriptCache();
  var ck = 'ph5_' + (s.id || name);
  var hit = cache.get(ck);
  if (hit) return hit;

  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PlayerHits');
  if (!sheet) return JSON.stringify({ error: "Sheet 'PlayerHits' not found." });
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return JSON.stringify({ error: 'No data yet.' });

  var thisYear = Utilities.formatDate(new Date(), 'UTC', 'yyyy');
  var target = cleanCell_(name).toLowerCase();
  var all = sheet.getRange(2, 1, lastRow - 1, 15).getDisplayValues();
  var bestBy = {};
  all.forEach(function (r) {
    if (cleanCell_(r[4]).toLowerCase() !== target) return;
    if (yearOf_(r) !== thisYear) return;
    var resp = toRespect_(r[12]);
    if (isNaN(resp) || resp <= 0 || isBonusRespect_(resp)) return;
    var k = pairKey_(r);
    if (!bestBy[k] || resp > bestBy[k].resp) {
      bestBy[k] = { resp: resp, row: [r[1] || r[2], r[8], r[10], r[11], r[12], r[13]] };
    }
  });
  var rows = Object.keys(bestBy).map(function (k) { return bestBy[k].row; });
  if (!rows.length) return JSON.stringify({ error: 'No hits found for ' + name + ' in ' + thisYear + '.' });

  var header = ['Started (UTC)', 'Defender', 'Defender Faction', 'Result', 'Respect', 'Chain'];
  var stamp = thisYear + ' · Updated ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'd MMM HH:mm');
  var out = JSON.stringify({ lastUpdated: stamp, tableData: [header].concat(rows) });
  cache.put(ck, out, 60);
  return out;
}

// =====================================================================
// 6. YOU -> VAULT & DISCORD REQUESTS
// =====================================================================

const VAULT_COL = Number(PropertiesService.getScriptProperties().getProperty('VAULT_COL')) || 57;

function syncVaultBalances() {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('TORN_API_KEY');
  const resp = UrlFetchApp.fetch('https://api.torn.com/v2/faction/balance', {
    method: 'get',
    headers: { 'Authorization': 'ApiKey ' + key },
    muteHttpExceptions: true
  });
  const json = JSON.parse(resp.getContentText());
  if (json.error) {
    Logger.log('Torn API error: ' + JSON.stringify(json.error));
    return; // keep the old data if the sync fails
  }

  const byId = {};
  ((json.balance && json.balance.members) || []).forEach(m => { byId[String(m.id)] = m.money; });

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (sheet.getMaxColumns() < VAULT_COL) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), VAULT_COL - sheet.getMaxColumns());
  }
  if (!String(sheet.getRange(1, VAULT_COL).getValue()).trim()) {
    sheet.getRange(1, VAULT_COL).setValue('Vault Balance');
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const n = lastRow - 1;
  const ids = sheet.getRange(2, 2, n, 1).getValues(); // column B = Torn ID
  const encrypt = !!getVaultKey_();                    // if VAULT_KEY is set, balances are stored encrypted
  const out = ids.map(r => {
    const id = String(r[0]).trim();
    if (!Object.prototype.hasOwnProperty.call(byId, id)) return [''];
    return [encrypt ? encryptVaultValue_(byId[id], id) : byId[id]];
  });
  const target = sheet.getRange(2, VAULT_COL, n, 1);
  target.setNumberFormat(encrypt ? '@' : '#,##0');     // set the format first, then the values
  target.setValues(out);

  props.setProperty('VAULT_LAST_SYNC', new Date().toISOString());
}

function createHourlyVaultTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'syncVaultBalances') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncVaultBalances').timeBased().everyHours(1).create();
}

function getVaultMoney_(tornId) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (!sheet || sheet.getLastRow() < 2 || sheet.getMaxColumns() < VAULT_COL) return 0;
  const n = sheet.getLastRow() - 1;
  const ids = sheet.getRange(2, 2, n, 1).getValues();
  const vals = sheet.getRange(2, VAULT_COL, n, 1).getValues();
  for (let i = 0; i < n; i++) {
    if (String(ids[i][0]).trim() === String(tornId).trim()) return readVaultCell_(vals[i][0], String(tornId).trim());
  }
  return 0;
}

// HMAC-SHA256 stream cipher with a random nonce per cell, plus an authentication tag that is
// tied to the member's Torn ID (so a value can't be copied to another member's row or edited).
function getVaultKey_() {
  const k = PropertiesService.getScriptProperties().getProperty('VAULT_KEY');
  if (!k || !String(k).trim()) return null;
  const key = String(k).trim();
  if (key.length < 16) throw new Error('VAULT_KEY must be at least 16 characters long.');
  return key;
}

function u8_(signedBytes) { return Array.prototype.map.call(signedBytes, function (b) { return b & 255; }); }

function s8_(unsignedBytes) { return unsignedBytes.map(function (b) { return b > 127 ? b - 256 : b; }); }

function strBytes_(str) { return u8_(Utilities.newBlob(String(str)).getBytes()); }

function hmac_(keyU8, dataU8) {
  return u8_(Utilities.computeHmacSha256Signature(s8_(dataU8), s8_(keyU8)));
}

function vaultKeys_() {
  const key = getVaultKey_();
  if (!key) throw new Error('VAULT_KEY is not set.');
  const k = strBytes_(key);
  return { enc: hmac_(k, strBytes_('vault-enc')), mac: hmac_(k, strBytes_('vault-mac')) };
}

function vaultKeyStream_(kEnc, nonce, length) {
  let out = [];
  for (let counter = 0; out.length < length; counter++) {
    out = out.concat(hmac_(kEnc, nonce.concat([counter >> 8, counter & 255])));
  }
  return out.slice(0, length);
}

function encryptVaultValue_(value, tornId) {
  const keys = vaultKeys_();
  const hex = Utilities.getUuid().replace(/-/g, '');
  const nonce = [];
  for (let i = 0; i < 12; i++) nonce.push(parseInt(hex.substr(i * 2, 2), 16));
  const plain = strBytes_(String(Math.round(Number(value) || 0)));
  const ks = vaultKeyStream_(keys.enc, nonce, plain.length);
  const ct = plain.map(function (b, i) { return b ^ ks[i]; });
  const tag = hmac_(keys.mac, strBytes_(String(tornId)).concat([0], nonce, ct)).slice(0, 16);
  return 'enc1:' + Utilities.base64EncodeWebSafe(s8_(nonce.concat(ct, tag)));
}

function decryptVaultValue_(text, tornId) {
  const keys = vaultKeys_();
  const raw = u8_(Utilities.base64DecodeWebSafe(String(text).slice(5)));
  if (raw.length < 12 + 1 + 16) throw new Error('Vault balance data is corrupted.');
  const nonce = raw.slice(0, 12);
  const tag = raw.slice(raw.length - 16);
  const ct = raw.slice(12, raw.length - 16);
  const expected = hmac_(keys.mac, strBytes_(String(tornId)).concat([0], nonce, ct)).slice(0, 16);
  let diff = 0;
  for (let i = 0; i < 16; i++) diff |= (tag[i] ^ expected[i]);
  if (diff !== 0) throw new Error('Vault balance failed its security check (wrong key, edited, or moved cell).');
  const ks = vaultKeyStream_(keys.enc, nonce, ct.length);
  const plain = ct.map(function (b, i) { return String.fromCharCode(b ^ ks[i]); }).join('');
  const n = Number(plain);
  if (!isFinite(n)) throw new Error('Vault balance data is corrupted.');
  return n;
}

// One cell from column BE -> a number. Blank = 0. With a key set, only encrypted values are accepted.
function readVaultCell_(cell, tornId) {
  if (cell === '' || cell === null || cell === undefined) return 0;
  if (typeof cell === 'string' && cell.indexOf('enc1:') === 0) return decryptVaultValue_(cell, tornId);
  if (getVaultKey_()) throw new Error('Vault balances are not encrypted yet. Run syncVaultBalances once.');
  return Number(cell) || 0;
}

function getVaultLastUpdated_() {
  const iso = PropertiesService.getScriptProperties().getProperty('VAULT_LAST_SYNC');
  return iso ? new Date(iso) : null;
}

function vaultUpdatedText_() {
  const updated = getVaultLastUpdated_();
  return updated ? Utilities.formatDate(updated, Session.getScriptTimeZone(), 'd MMM HH:mm') : null;
}

// Leadership (canViewAllBalances_) may pass any Torn ID. Everyone else always gets their own,
// whatever ID the browser sends. Only leadership also gets the full team for each crime.
function handleMemberRequest(data) {
  data = data || {};
  const s = getSession_(data.token);
  if (!s) return { success: false, expired: true, message: 'Session expired. Please log in again.' };
  requireTab_(s, 'treasury');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rosterSheet = ss.getSheetByName('MemberActivity');
  const requestsSheet = ss.getSheetByName('FundRequests') || ss.insertSheet('FundRequests');

  // Only leadership positions may act on another member
  const tornId = canViewAllBalances_(s) ? String(data.tornId || s.id).trim() : s.id;
  const amount = Number(data.amount) || 0;
  const reason = String(data.reason || '').trim().slice(0, 300);

  const rosterData = rosterSheet.getDataRange().getValues();
  let name = null;
  for (let i = 1; i < rosterData.length; i++) {
    if (String(rosterData[i][1]).trim() === tornId) { name = rosterData[i][2]; break; }
  }
  if (!name) return { success: false, message: 'Member not found on the roster.' };

  if (data.type === 'balance') {
    const balance = getVaultMoney_(tornId);
    const updatedText = vaultUpdatedText_();
    if (!updatedText) return { success: false, message: "Balances haven't synced yet. Please try again later." };
    return {
      success: true,
      balance: balance,
      updated: updatedText,
      message: `💰 ${name}, your faction vault balance is $${balance.toLocaleString()} (updated ${updatedText}).`
    };
  }

    if (data.type === 'request') {
    if (amount <= 0) return { success: false, message: 'Enter a valid amount.' };
    var why = reason || 'No reason given';
    requestsSheet.appendRow([new Date(), name, tornId, amount, why, 'Pending']);
    const note = notifyLeaders_(`📥 **Fund request** from ${name} [${tornId}] (via website)\nAmount: $${amount.toLocaleString()}\nReason: ${why}`);
    if (!note.ok) {
      return { success: true, message: '⚠️ Your request was saved, but the Discord alert failed. Please tell a leader.' };
    }
    return { success: true, message: `✅ Your request for $${amount.toLocaleString()} was sent to the vault channel.` };
  }

  return { success: false, message: 'Unknown request type.' };
}

function handleDiscordRequest_(data) {
  data = data || {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rosterSheet = ss.getSheetByName('MemberActivity');
  const requestsSheet = ss.getSheetByName('FundRequests') || ss.insertSheet('FundRequests');

  const discordId = String(data.discordId || '').trim();
  const amount = Number(data.amount) || 0;
  const reason = String(data.reason || '').trim();

  const rosterData = rosterSheet.getDataRange().getValues();

  // Find the "Discord ID" column by header (checks the first 3 rows)
  let discordCol = -1, headerRow = -1;
  for (let r = 0; r < Math.min(3, rosterData.length) && discordCol === -1; r++) {
    const c = rosterData[r].findIndex(h => String(h).trim().toLowerCase() === 'discord id');
    if (c !== -1) { discordCol = c; headerRow = r; }
  }
  if (discordCol === -1) {
    return { success: false, message: "No 'Discord ID' column found on the MemberActivity sheet." };
  }

  // B = Torn ID, C = name
  let name = null, tornId = null;
  for (let i = headerRow + 1; i < rosterData.length; i++) {
    if (String(rosterData[i][discordCol]).trim() === discordId) {
      tornId = String(rosterData[i][1]).trim();
      name = rosterData[i][2];
      break;
    }
  }
  if (!name) {
    return { success: false, message: 'Your Discord account is not linked to a Torn member. Please contact a leader.' };
  }

  if (data.type === 'balance') {
    const balance = getVaultMoney_(tornId);
    const updatedText = vaultUpdatedText_();
    if (!updatedText) return { success: false, message: "Balances haven't synced yet. Please try again later." };
    return { success: true, message: `💰 ${name}, your faction vault balance is $${balance.toLocaleString()} (updated ${updatedText}).` };
  }

    if (data.type === 'request') {
    if (amount <= 0) return { success: false, message: 'Enter a valid amount.' };
    var why = reason || 'No reason given';
    requestsSheet.appendRow([new Date(), name, tornId, amount, why, 'Pending']);
    const note = notifyLeaders_(`📥 **Fund request** from ${name} [${tornId}] (via website)\nAmount: $${amount.toLocaleString()}\nReason: ${why}`);
    if (!note.ok) {
      return { success: true, message: '⚠️ Your request was saved, but the Discord alert failed. Please tell a leader.' };
    }
    return { success: true, message: `✅ Your request for $${amount.toLocaleString()} was sent to the vault channel.` };
  }

  return { success: false, message: 'Unknown request type.' };
}

// =====================================================================
// 7. SITE CHAT (LINKED TO DISCORD)
// =====================================================================

var CHAT_SHEET_ = 'Chat';

var CHAT_KEEP_ = 50;

var CHAT_LEN_ = 300;

function chatSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(CHAT_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(CHAT_SHEET_);
    sh.appendRow(['ID', 'Time (ms)', 'Source', 'Torn ID', 'Name', 'Text', 'Discord msg ID', 'Deleted']);
    sh.getRange('C:G').setNumberFormat('@');   // plain text, so a name like 6-3 is never turned into a date
  }
  return sh;
}

function chatClean_(t) {
  return String(t == null ? '' : t)
    .replace(/<[@#][!&]?\d+>/g, '')                       // discord mention tokens
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_LEN_);
}

function chatIsMod_(s) { return (s.tabs || []).indexOf('*') > -1; }

function chatSeq_(bump) {
  var p = PropertiesService.getScriptProperties();
  var n = Number(p.getProperty('CHAT_SEQ')) || 0;
  if (bump) { n++; p.setProperty('CHAT_SEQ', String(n)); }
  return n;
}

function chatRebuild_() {
  var sh = chatSheet_(), last = sh.getLastRow(), msgs = [];
  if (last > 1) {
    var start = Math.max(2, last - 199);
    sh.getRange(start, 1, last - start + 1, 8).getValues().forEach(function (r) {
      if (r[7] || !r[0]) return;                           // deleted or blank
      msgs.push({ id: Number(r[0]), t: Number(r[1]), src: String(r[2]), uid: String(r[3]),
                  name: String(r[4]), text: String(r[5]), d: String(r[6]) });
    });
  }
  var st = { ver: chatSeq_(false), msgs: msgs.slice(-CHAT_KEEP_) };
  CacheService.getScriptCache().put('chat_state', JSON.stringify(st), 21600);
  return st;
}

function chatLoad_() {
  var raw = CacheService.getScriptCache().get('chat_state');
  return raw ? JSON.parse(raw) : chatRebuild_();
}

function chatReply_(s) {
  var st = chatLoad_();
  return { ver: st.ver, msgs: st.msgs, mod: chatIsMod_(s) };
}

function chatPush_(msg) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var st = chatLoad_();
    if (msg.d && st.msgs.some(function (m) { return m.d === msg.d; })) return st;   // duplicate from Discord
    var id = chatSeq_(true);
    msg.id = id; msg.t = Date.now();
    chatSheet_().appendRow([id, msg.t, msg.src, msg.uid || '', msg.name, msg.text, msg.d || '', '']);
    st.msgs.push(msg);
    st.msgs = st.msgs.slice(-CHAT_KEEP_);
    st.ver = id;
    CacheService.getScriptCache().put('chat_state', JSON.stringify(st), 21600);
    return st;
  } finally { lock.releaseLock(); }
}

function getChat(token, ver) {
  var s = requireSession_(token);
  requireTab_(s, 'chat');
  var st = chatLoad_();
  if (Number(ver) === st.ver) return { same: true, ver: st.ver };
  return { ver: st.ver, msgs: st.msgs, mod: chatIsMod_(s) };
}

function sendChat(token, text) {
  var s = requireSession_(token);
  requireTab_(s, 'chat');
  var clean = chatClean_(text);
  if (!clean) throw new Error('Type a message first.');

  var cache = CacheService.getScriptCache(), rl = 'chatrl_' + s.id;
  if (cache.get(rl)) throw new Error('Slow down, one message every 2 seconds.');
  cache.put(rl, '1', 2);

  var name = String(s.name || 'Unknown').slice(0, 40);
  chatPush_({ src: 'site', uid: String(s.id), name: name, text: clean });
  chatToDiscord_(name, clean);
  return chatReply_(s);
}

function deleteChat(token, id) {
  var s = requireSession_(token);
  requireTab_(s, 'chat');
  if (!chatIsMod_(s)) throw new Error('Not allowed.');
  id = Number(id);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = chatSheet_(), n = Math.max(sh.getLastRow() - 1, 1);
    var ids = sh.getRange(2, 1, n, 1).getValues();
    for (var i = ids.length - 1; i >= 0; i--) {
      if (Number(ids[i][0]) === id) { sh.getRange(i + 2, 8).setValue('Y'); break; }
    }
    chatSeq_(true);       // new version number, so every open chat refreshes
    chatRebuild_();
  } finally { lock.releaseLock(); }
  return chatReply_(s);
}

function chatToDiscord_(name, text) {
  var url = String(PropertiesService.getScriptProperties().getProperty('CHAT_WEBHOOK_URL') || '').trim();
  if (!url) return;
  try {
    UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        content: ('**' + String(name).replace(/[*_`~|>\\]/g, '') + ':** ' + text).slice(0, 1900),
        allowed_mentions: { parse: [] },
        flags: 4                                           // no link embeds
      }),
      muteHttpExceptions: true
    });
  } catch (e) { Logger.log('chatToDiscord_ error: ' + e.message); }
}

function chatFromDiscord_(data) {
  var text = chatClean_(data.text);
  if (!text) return { success: true, skipped: true };
  var map = chatDiscordMap_(), who = map[String(data.discordId || '').trim()];
  var name = who ? who.name : (chatClean_(data.discordName).slice(0, 40) || 'Discord user');
  chatPush_({ src: 'discord', uid: who ? who.id : '', name: name, text: text, d: String(data.messageId || '') });
  return { success: true };
}

// =====================================================================
// 8. FACTION -> FACTION LIVE (MEMBERS, CHAIN LIVE, WATCH, OVERVIEW & GOAL)
// =====================================================================

function getFactionLive(token, part) {
  requireTab_(requireSession_(token), 'factionLive');
  const sel = { basic: 'basic', chain: 'chain', chains: 'chains' }[part];
  if (!sel) return { error: 'Unknown part.' };
  const cache = CacheService.getScriptCache(), ck = 'facl_' + part;
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);

  const key = PropertiesService.getScriptProperties().getProperty('TORN_API_KEY');
  const resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=' + sel + '&key=' + encodeURIComponent(key), { muteHttpExceptions: true });
  const j = JSON.parse(resp.getContentText());
  if (j.error) return { error: 'Torn: ' + (j.error.error || 'error') };

  if (part === 'basic' && j.members) {
    Object.keys(j.members).forEach(function (id) {
      const m = j.members[id];
      j.members[id] = { name: m.name, level: m.level, position: m.position, days_in_faction: m.days_in_faction, status: m.status, last_action: m.last_action };
    });
  }
  if (part === 'chains' && j.chains) {
    const keep = {};
    Object.keys(j.chains).sort(function (a, b) { return Number(b) - Number(a); }).slice(0, 25).forEach(function (k) { keep[k] = j.chains[k]; });
    j.chains = keep;
  }
  const out = { part: part, at: Date.now(), data: j };
  cache.put(ck, JSON.stringify(out), part === 'chain' ? 20 : 60);
  return out;
}

// Hits per hour for a chain, read from Torn's faction attacks (v2)
function chainAccess_(s) {
  var t = s.tabs || [];
  return t.indexOf('*') > -1 || t.indexOf('chains') > -1 || t.indexOf('factionLive') > -1;
}

function getChainHourly(token, startTs, endTs) {
  var s = requireSession_(token);
  if (!chainAccess_(s)) throw new Error('Not allowed.');
  startTs = Math.floor(Number(startTs)); endTs = Math.floor(Number(endTs));
  if (!(startTs > 1e9) || !(endTs > startTs)) throw new Error('Bad chain times.');
  var now = Math.floor(Date.now() / 1000), live = endTs > now - 600;
  if (endTs > now) endTs = now;
  if (endTs - startTs > 14 * 86400) throw new Error('That chain is too long to chart.');

  var ck = 'chh_' + startTs + '_' + (live ? 'l' + Math.floor(now / 120) : endTs);
  var hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);

  var key = tornKey_(), nH = Math.ceil((endTs - startTs + 1) / 3600), hours = [], i;
  for (i = 0; i < nH; i++) hours.push(0);
  var cursor = startTs - 60, seen = {}, total = 0, pages = 0, truncated = false, MAXP = 60;

  while (pages < MAXP) {
    pages++;
    var resp = UrlFetchApp.fetch('https://api.torn.com/v2/faction/attacks?limit=100&sort=asc&from=' + cursor + '&to=' + endTs,
      { headers: { Authorization: 'ApiKey ' + key }, muteHttpExceptions: true });
    var j = JSON.parse(resp.getContentText());
    if (j.error) throw new Error('Torn: ' + (j.error.error || 'error'));
    var list = j.attacks || [];
    if (!list.length) break;
    var maxTs = cursor;
    list.forEach(function (a) {
      var ts = Number(a.started || a.timestamp_started || a.ended) || 0;
      if (ts > maxTs) maxTs = ts;
      var id = String(a.id);
      if (seen[id]) return;
      seen[id] = 1;
      var af = (a.attacker && a.attacker.faction) ? Number(a.attacker.faction.id) : Number(a.attacker_faction);
      var ch = Number(a.chain) || 0;
      var rg = Number(a.respect_gain != null ? a.respect_gain : a.respect) || 0;
      if (af !== FACTION_ID || ch < 1 || rg <= 0 || ts < startTs) return;
      var idx = Math.min(nH - 1, Math.max(0, Math.floor((ts - startTs) / 3600)));
      hours[idx]++; total++;
    });
    if (list.length < 100) break;
    cursor = maxTs > cursor ? maxTs : cursor + 1;
    if (pages >= MAXP) truncated = true;
  }
  var out = { start: startTs, end: endTs, hours: hours, total: total, pages: pages, truncated: truncated, until: cursor };
  cachePutBig_(ck, JSON.stringify(out), live ? 120 : 3600);
  return out;
}

function chainAlertsOn_() {
  return String(PropertiesService.getScriptProperties().getProperty('CHAIN_ALERTS') || 'on').trim().toLowerCase() !== 'off';
}

function getChainAlertSetting(token) {
  requireTab_(requireSession_(token), 'chainAlertsAdmin');
  var props = PropertiesService.getScriptProperties();
  return {
    on: chainAlertsOn_(),
    by: String(props.getProperty('CHAIN_ALERTS_BY') || ''),
    at: String(props.getProperty('CHAIN_ALERTS_AT') || '')
  };
}

function setChainAlertSetting(token, on) {
  var s = requireSession_(token);
  requireTab_(s, 'chainAlertsAdmin');
  var props = PropertiesService.getScriptProperties();
  var who = String(s.name || s.id);
  props.setProperty('CHAIN_ALERTS', on ? 'on' : 'off');
  props.setProperty('CHAIN_ALERTS_BY', who);
  props.setProperty('CHAIN_ALERTS_AT', Utilities.formatDate(new Date(), 'UTC', 'd MMM HH:mm') + ' UTC');
  if (!on) props.setProperty('CHAIN_ALERT_STATE', JSON.stringify({ active: false }));
  chainDiscord_((on ? '🔔 Chain alerts switched ON by ' : '🔕 Chain alerts switched OFF by ') + who + '.', false);
  return getChainAlertSetting(token);
}

function chainDiscord_(text, ping) {
  var props = PropertiesService.getScriptProperties();
  var url = String(props.getProperty('CHAIN_WEBHOOK_URL') || '').trim();
  if (!url) { Logger.log('CHAIN_WEBHOOK_URL is not set'); return false; }
  var role = ping ? String(props.getProperty('CHAIN_PING_ROLE_ID') || '').replace(/\D/g, '') : '';

  var send = function (withRole) {
    var body = {
      content: ((withRole ? '<@&' + role + '> ' : '') + text).slice(0, 1900),
      allowed_mentions: withRole ? { roles: [role] } : { parse: [] },
      flags: 4
    };
    try {
      var resp = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
      var c = resp.getResponseCode();
      if (c < 200 || c >= 300) Logger.log('chainDiscord_ (' + (withRole ? 'with ping' : 'plain') + '): Discord returned ' + c + ' ' + resp.getContentText().slice(0, 200));
      return c >= 200 && c < 300;
    } catch (e) {
      Logger.log('chainDiscord_ error: ' + e.message);
      return false;
    }
  };

  if (role && send(true)) return true;
  return send(false);
}

function chainAlertStep_() {
  var props = PropertiesService.getScriptProperties();
  var resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=chain&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true });
  var j; try { j = JSON.parse(resp.getContentText()); } catch (e) { return null; }
  if (!j || j.error || !j.chain) return null;

  var cur = Number(j.chain.current) || 0, to = Number(j.chain.timeout) || 0;
  var st = {}; try { st = JSON.parse(props.getProperty('CHAIN_ALERT_STATE') || '{}'); } catch (e) { st = {}; }
  var clock = function (s) { return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
  var active = cur >= 1 && to > 0;

  if (active) {
    if (!st.active) st = { active: true, live: false, low: 0, cur: cur };
    if (!st.live && cur >= 10) { st.live = true; chainDiscord_('🔗 **Chain is live** at ' + cur + ' hits.', false); }

    var level = to <= 60 ? 3 : (to <= 120 ? 2 : (to <= 300 ? 1 : 0));
    if (level > (st.low || 0)) {
      if (level === 3) chainDiscord_('🆘 **About 1 minute left (' + clock(to) + ')** at ' + cur + ' hits. Someone save the chain now!', true);
      else if (level === 2) chainDiscord_('🚨 **Chain timer ' + clock(to) + '** at ' + cur + ' hits. Hit now!', true);
      else chainDiscord_('⚠️ Chain timer under 5 minutes (' + clock(to) + ') at ' + cur + ' hits.', true);
    }
    st.low = level;
    st.cur = cur;
  } else if (st.active) {
    if (st.live) chainDiscord_('💥 **Chain ended** at about ' + st.cur + ' hits (last count seen).', false);
    st = { active: false };
  }
  props.setProperty('CHAIN_ALERT_STATE', JSON.stringify(st));
  return active ? to : null;
}

function chainAlertCheck() {
  var props = PropertiesService.getScriptProperties();
  if (!String(props.getProperty('CHAIN_WEBHOOK_URL') || '').trim()) return;
  if (!chainAlertsOn_()) return;
  var left = chainAlertStep_(), tries = 0;
  while (left !== null && left > 0 && left <= 150 && tries < 3) {
    Utilities.sleep(15000);
    left = chainAlertStep_();
    tries++;
  }
}

function createChainAlertTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'chainAlertCheck') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('chainAlertCheck').timeBased().everyMinutes(1).create();
}

// Chain watch: hourly slots, 70 minutes long (10 minute handover overlap)
// Sheet: ChainWatch (created automatically). Run createChainWatchTrigger once.
var CW_SHEET_ = 'ChainWatch';

var CW_LEN_ = 4200;          // 70 minutes in seconds

var CW_DAYS_ = 7;            // how far ahead people can book (calendar days incl. today)

var CW_MAX_MINE_ = 24;       // most upcoming slots one member can hold (leaders exempt)

var CW_KEEP_DAYS_ = 90;      // how long old rows stay in the sheet (handy for paying the xanax)

// Scheduled chains: keep in sync with SCH_START_ / SCH_STEP_ / SCH_N_ in Index.html
var CW_CH_START_ = Date.UTC(2027, 0, 3, 14, 0, 0) / 1000;

var CW_CH_STEP_ = 14 * 86400;

var CW_CH_N_ = 26;

var CW_CH_DUR_ = 86400;      // each chain is watched for 24 hours from its start

function cwIsLeader_(s) { return (s.tabs || []).indexOf('*') > -1; }

function cwSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(CW_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(CW_SHEET_);
    sh.getRange('B:F').setNumberFormat('@');
    sh.getRange(1, 1, 1, 6).setValues([['Slot start (unix)', 'Torn ID', 'Name', 'Added by', 'Added (UTC)', 'Slot (UTC)']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function cwRead_() {
  var sh = cwSheet_(), n = sh.getLastRow() - 1, out = [];
  if (n < 1) return out;
  sh.getRange(2, 1, n, 3).getValues().forEach(function (r, i) {
    var t = Number(r[0]);
    if (!(t > 0)) return;
    out.push({ row: i + 2, t: t, id: String(r[1]).replace(/^'/, '').trim(), name: String(r[2]).replace(/^'/, '').trim() });
  });
  return out;
}

function cwChains_() {
  var a = [];
  for (var i = 0; i < CW_CH_N_; i++) {
    var s = CW_CH_START_ + i * CW_CH_STEP_;
    a.push({ i: i, start: s, end: s + CW_CH_DUR_ });
  }
  return a;
}

function cwBuild_(s) {
  var now = Math.floor(Date.now() / 1000), lo = Math.floor(now / 3600) * 3600 - 3600;
  var hit = cacheGetBig_('cwdata'), taken;
  if (hit) taken = JSON.parse(hit);
  else {
    taken = cwRead_().filter(function (x) { return x.t >= lo; }).map(function (x) { return [x.t, x.id, x.name]; });
    cachePutBig_('cwdata', JSON.stringify(taken), 30);
  }
  var out = { now: now, chains: cwChains_(), taken: taken, leader: cwIsLeader_(s), me: String(s.id) };
  if (out.leader) out.roster = memberRoster_().list.map(function (m) { return { id: m.id, name: m.name }; });
  return out;
}

function cwSlotOk_(slot, now) {
  slot = Number(slot);
  if (!isFinite(slot) || slot % 3600 !== 0) throw new Error('Bad slot.');
  if (slot < Math.floor(now / 3600) * 3600) throw new Error('That slot has already started.');
  var inside = cwChains_().some(function (c) { return slot >= c.start && slot < c.end; });
  if (!inside) throw new Error('Slots only exist during the scheduled chains.');
  return slot;
}

function cwAdd_(slot, id, name, by, limit) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var rows = cwRead_(), cur = Math.floor(Date.now() / 3600000) * 3600;
    if (rows.some(function (x) { return x.t === slot; })) throw new Error('That slot is already taken.');
    if (limit && rows.filter(function (x) { return x.id === String(id) && x.t >= cur; }).length >= CW_MAX_MINE_) {
      throw new Error('You already hold ' + CW_MAX_MINE_ + ' upcoming slots.');
    }
    var sh = cwSheet_(), r = sh.getLastRow() + 1;
    sh.getRange(r, 2, 1, 5).setNumberFormat('@');
    sh.getRange(r, 1, 1, 6).setValues([[slot, String(id), String(name), String(by), new Date().toISOString(),
      Utilities.formatDate(new Date(slot * 1000), 'UTC', 'yyyy-MM-dd HH:mm')]]);
  } finally { lock.releaseLock(); }
  cacheBust_('cwdata');
}

function getChainWatch(token) {
  var s = requireSession_(token);
  requireTab_(s, 'factionLive');
  return cwBuild_(s);
}

function joinChainWatch(token, slot) {
  var s = requireSession_(token);
  requireTab_(s, 'factionLive');
  slot = cwSlotOk_(slot, Math.floor(Date.now() / 1000));
  cwAdd_(slot, s.id, s.name, s.name, !cwIsLeader_(s));
  return cwBuild_(s);
}

function assignChainWatch(token, slot, tornId) {
  var s = requireSession_(token);
  requireTab_(s, 'factionLive');
  if (!cwIsLeader_(s)) throw new Error('Not allowed.');
  slot = cwSlotOk_(slot, Math.floor(Date.now() / 1000));
  tornId = cleanId_(tornId);
  var who = memberRoster_().list.filter(function (m) { return m.id === tornId; })[0];
  if (!who) throw new Error('Member not found on the roster.');
  cwAdd_(slot, who.id, who.name, s.name, false);
  return cwBuild_(s);
}

function leaveChainWatch(token, slot) {
  var s = requireSession_(token);
  requireTab_(s, 'factionLive');
  slot = Number(slot);
  var now = Math.floor(Date.now() / 1000), leader = cwIsLeader_(s);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var hit = cwRead_().filter(function (x) { return x.t === slot; })[0];
    if (!hit) throw new Error('Nobody is signed up for that slot.');
    if (!leader && hit.id !== String(s.id)) throw new Error('Not allowed.');
    if (leader ? slot + CW_LEN_ <= now : slot < Math.floor(now / 3600) * 3600) throw new Error('That slot has already started.');
    cwSheet_().deleteRow(hit.row);
  } finally { lock.releaseLock(); }
  cacheBust_('cwdata');
  return cwBuild_(s);
}

function cwPrune_() {
  var sh = cwSheet_(), cutoff = Math.floor(Date.now() / 1000) - CW_KEEP_DAYS_ * 86400;
  cwRead_().filter(function (x) { return x.t < cutoff; }).map(function (x) { return x.row; })
    .sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}

// Discord ping about 10 minutes before an EMPTY slot starts (only while a chain is running).
// Uses CHAIN_WEBHOOK_URL / CHAIN_PING_ROLE_ID and respects the chain alerts on/off switch.
function chainWatchReminder() {
  var props = PropertiesService.getScriptProperties();
  if (!String(props.getProperty('CHAIN_WEBHOOK_URL') || '').trim() || !chainAlertsOn_()) return;
  var now = Math.floor(Date.now() / 1000), next = (Math.floor(now / 3600) + 1) * 3600, left = next - now;
  if (now % 86400 < 300) { try { cwPrune_(); } catch (e) {} }
  if (left > 660) return;
  if (props.getProperty('CW_PINGED') === String(next)) return;
  var ch = cwChains_().filter(function (c) { return next >= c.start && next < c.end; })[0];
  if (!ch) return;                                                   // not a chain day
  if (cwRead_().some(function (x) { return x.t === next; })) return; // someone has it
  if (next !== ch.start) {                                           // after the first slot, only while the chain is live
    var j;
    try { j = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=chain&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true }).getContentText()); }
    catch (e) { return; }
    if (!j || j.error || !j.chain || !(Number(j.chain.current) >= 1 && Number(j.chain.timeout) > 0)) return;
  }
  var hm = Utilities.formatDate(new Date(next * 1000), 'UTC', 'HH:mm');
  chainDiscord_('👀 **Chain watch slot empty: ' + hm + ' TCT** (chain ' + (ch.i + 1) + ', starts in about ' + Math.round(left / 60) + ' min). Nobody is signed up to watch. ' +
    'Add your name in the dashboard under Faction Live > Current Chain. 1 Xanax per hour on watch.', true);
  props.setProperty('CW_PINGED', String(next));
}

function createChainWatchTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'chainWatchReminder') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('chainWatchReminder').timeBased().everyMinutes(5).create();
}

// Pulls the first table
function getFactionOverviewData(token) {
  requireTab_(requireSession_(token), 'factionOverview');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Faction Overview');
  return sheet.getRange('J2:u16').getDisplayValues(); // Update to exact rows for Table 1
}

// Pulls the second table
function getRespectGoalData(token) {
  requireTab_(requireSession_(token), 'factionOverview');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Faction Overview');
  return sheet.getRange('w2:AC16').getDisplayValues(); // Update to exact rows for Table 2
}

function yearViewBuild_(year, withMembers) {
  var now = new Date(), nowY = now.getUTCFullYear(), nowM = now.getUTCMonth() + 1;
  var pad = function (n) { return ('0' + n).slice(-2); };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var arch = readArchive_(year), roster = memberRoster_(), live = null, snaps = readSnaps_();
  var months = [], members = {};
  for (var m = 1; m <= 12; m++) {
    months.push({ m: m, src: 'none', h: 0, gain: 0, lost: 0, respect: null, ocN: 0, ocFailed: 0, ocResp: 0, ocCash: 0, ocCost: 0, chains: 0, chainHits: 0, chainResp: 0, races: 0 });
  }
  var addMember = function (id, name, x) {
    if (!withMembers) return;
    if (!members[id]) members[id] = { name: name, h: 0, r: 0, l: 0 };
    members[id].h += x.h; members[id].r += x.r; members[id].l += x.l;
  };

  for (var mo = 1; mo <= 12; mo++) {
    var row = months[mo - 1];
    if (arch.byMonth[mo]) {
      row.src = 'archive';
      Object.keys(arch.byMonth[mo]).forEach(function (id) {
        var x = arch.byMonth[mo][id];
        row.h += x.h; row.gain += x.r; row.lost += x.l;
        addMember(id, x.name, { h: x.h, r: x.r, l: x.l });
      });
    } else if (year === nowY && mo <= nowM) {
      if (!live) live = attackYearTotals_(year);
      row.src = 'live';
      var t = live[mo] || {};
      Object.keys(t).forEach(function (key) {
        var p = roster.byKey[key];
        row.h += t[key].h; row.gain += t[key].r; row.lost += t[key].l;
        if (p) addMember(p.id, p.name, { h: t[key].h, r: t[key].r, l: t[key].l });
      });
    }
  }

  var snapAt = function (d) {
    var v = null;
    for (var i = 0; i < snaps.length; i++) { if (snaps[i][0] <= d) v = snaps[i]; else break; }
    return v;
  };
  var lastOf = function (y, mm) { return new Date(Date.UTC(y, mm, 0)).getUTCDate(); };
  var dayStr = function (y, mm, d) { return y + '-' + pad(mm) + '-' + pad(d); };
  for (var mi = 1; mi <= 12; mi++) {
    if (year > nowY || (year === nowY && mi > nowM)) break;
    var endD = (year === nowY && mi === nowM) ? Utilities.formatDate(now, 'UTC', 'yyyy-MM-dd') : dayStr(year, mi, lastOf(year, mi));
    var py = mi === 1 ? year - 1 : year, pm = mi === 1 ? 12 : mi - 1;
    var startD = dayStr(py, pm, lastOf(py, pm));
    var minStart = Utilities.formatDate(new Date(Date.UTC(py, pm - 1, lastOf(py, pm)) - 7 * 86400000), 'UTC', 'yyyy-MM-dd');
    var eR = snapAt(endD), sR = snapAt(startD);
    if (eR && sR && eR[0] >= dayStr(year, mi, 1) && sR[0] >= minStart) months[mi - 1].respect = eR[1] - sR[1];
  }

  (getCrimeRows_() || []).forEach(function (cr) {
    var d = getCrimeDate_(cr);
    if (!d || d.getFullYear() !== year) return;
    var r = months[d.getMonth()];
    r.ocN++;
    if (isFailure_(cr[COL.STATUS])) r.ocFailed++;
    r.ocResp += toNum_(cr[COL.RESPECT]);
    r.ocCash += toNum_(cr[COL.MONEY]);
    r.ocCost += toNum_(cr[COL.EQUIP_COST]);
  });

  var seenC = {}, cl = ss.getSheetByName('Chain Log');
  if (cl && cl.getLastRow() > 1) {
    cl.getRange(2, 1, cl.getLastRow() - 1, 17).getDisplayValues().forEach(function (r) {
      var id = String(r[0]).replace(/^'/, '').trim();
      if (!id) return;
      var dm = String(r[1]).match(/(\d{4})[\/-](\d{2})/);
      var y = dm ? Number(dm[1]) : Number(String(r[16]).trim());
      var mm = dm ? Number(dm[2]) : 0;
      if (y !== year || mm < 1 || mm > 12) return;
      var c = months[mm - 1];
      if (!seenC[id]) { seenC[id] = 1; c.chains++; }
      c.chainHits += Number(String(r[6]).replace(/,/g, '')) || 0;
      c.chainResp += Number(String(r[7]).replace(/,/g, '')) || 0;
    });
  }

  var seenR = {}, unplaced = 0, rl = ss.getSheetByName('Race Log');
  if (rl && rl.getLastRow() > 1) {
    rl.getRange(2, 1, rl.getLastRow() - 1, 5).getDisplayValues().forEach(function (r) {
      var id = String(r[0]).replace(/^'/, '').trim();
      if (!id || seenR[id]) return;
      var dm = String(r[4]).match(/(\d{4})[\/-](\d{2})/);
      if (dm) {
        var mm = Number(dm[2]);
        if (Number(dm[1]) !== year || mm < 1 || mm > 12) return;
        seenR[id] = 1;
        months[mm - 1].races++;
      } else {
        var ym = String(r[4]).match(/\b(20\d{2})\b/);
        if (ym && Number(ym[1]) === year) { seenR[id] = 1; unplaced++; }
      }
    });
  }

  var tot = { h: 0, gain: 0, lost: 0, respect: 0, ocN: 0, ocFailed: 0, ocResp: 0, ocCash: 0, ocCost: 0, chains: 0, chainHits: 0, chainResp: 0, races: unplaced };
  months.forEach(function (r) {
    ['gain', 'lost', 'ocResp', 'ocCash', 'ocCost', 'chainResp'].forEach(function (k) { r[k] = round2_(r[k]); });
    Object.keys(tot).forEach(function (k) {
      if (k === 'respect') { if (r.respect !== null) tot.respect += r.respect; }
      else tot[k] += r[k];
    });
  });
  ['gain', 'lost', 'ocResp', 'ocCash', 'ocCost', 'chainResp'].forEach(function (k) { tot[k] = round2_(tot[k]); });

  var years = {};
  years[nowY] = true;
  years[year] = true;
  var ash = ss.getSheetByName(ROLL_ARCHIVE_);
  if (ash && ash.getLastRow() > 1) {
    ash.getRange(2, 1, ash.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) {
      var y = Number(r[0]);
      if (y >= 2000 && y <= 2100) years[y] = true;
    });
  }
  var list = withMembers ? Object.keys(members).map(function (id) {
    var x = members[id];
    return { name: x.name, h: x.h, r: round2_(x.r), l: round2_(x.l) };
  }).sort(function (a, b) { return b.r - a.r; }) : null;

  return {
    year: year,
    years: Object.keys(years).map(Number).sort(function (a, b) { return b - a; }),
    months: months,
    totals: tot,
    members: list,
    updated: Utilities.formatDate(now, 'UTC', 'd MMM HH:mm') + ' UTC'
  };
}

function getYearView(token, year) {
  var s = requireSession_(token);
  requireTab_(s, 'factionOverview');
  year = Number(year);
  if (!(year >= 2000 && year <= 2100)) throw new Error('That is not a valid year.');
  var leader = (s.tabs || []).indexOf('*') > -1;
  var ck = 'yv_' + year + (leader ? 'L' : 'M'), hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);
  var out = yearViewBuild_(year, leader);
  cachePutBig_(ck, JSON.stringify(out), 120);
  return out;
}

// Faction goal: live respect count (run createGoalSnapshotTrigger once)
// Script Properties (all optional): GOAL_YEAR (2027), GOAL_RESPECT (2500000), GOAL_BASELINE
function goalYear_() {
  var n = Number(PropertiesService.getScriptProperties().getProperty('GOAL_YEAR'));
  var y = new Date().getUTCFullYear();
  return (isFinite(n) && n > y) ? n : y;
}

function goalTarget_() { return Number(PropertiesService.getScriptProperties().getProperty('GOAL_RESPECT')) || 2500000; }

function factionRespectNow_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('goal_now');
  if (hit) return Number(hit);
  var resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true });
  var j = JSON.parse(resp.getContentText());
  if (j.error) throw new Error('Torn: ' + (j.error.error || 'error'));
  var r = Number(j.respect);
  if (!isFinite(r)) throw new Error('Torn did not return the faction respect.');
  cache.put('goal_now', String(r), 60);
  return r;
}

function snapSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('FactionRespect');
  if (!sh) {
    sh = ss.insertSheet('FactionRespect');
    sh.getRange('A:A').setNumberFormat('@');
    sh.appendRow(['Date (UTC)', 'Faction respect', 'Updated']);
  }
  return sh;
}

function snapDateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'UTC', 'yyyy-MM-dd');
  return String(v).trim().slice(0, 10);
}

function snapshotFactionRespect() {
  CacheService.getScriptCache().remove('goal_now');
  var r = factionRespectNow_();
  var today = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'), iso = new Date().toISOString();
  var sh = snapSheet_(), last = sh.getLastRow();
  if (last > 1 && snapDateStr_(sh.getRange(last, 1).getValue()) === today) {
    sh.getRange(last, 2, 1, 2).setValues([[r, iso]]);
  } else {
    sh.appendRow([today, r, iso]);
  }
  warmGoalCaches_(); warmGoalFull_();
}

function createGoalSnapshotTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'snapshotFactionRespect') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('snapshotFactionRespect').timeBased().everyHours(1).create();
}

function readSnaps_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('FactionRespect');
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .map(function (r) { return [snapDateStr_(r[0]), Number(r[1])]; })
    .filter(function (r) { return /^\d{4}-\d{2}-\d{2}$/.test(r[0]) && isFinite(r[1]); })
    .sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
}

function snapAtOrBefore_(snaps, dateStr) {
  var v = null;
  for (var i = 0; i < snaps.length; i++) { if (snaps[i][0] <= dateStr) v = snaps[i][1]; else break; }
  return v;
}

// Hits from the Attacks sheet: column C date, E attacker, M respect, S net respect (positive = ours)
function goalOc_(year) {
  var cache = CacheService.getScriptCache(), ck = 'goaloc_' + year, hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  var out = []; for (var i = 0; i < 12; i++) out.push(0);
  (getCrimeRows_() || []).forEach(function (row) {
    var d = getCrimeDate_(row);
    if (d && d.getFullYear() === year) out[d.getMonth()] += toNum_(row[COL.RESPECT]);
  });
  try { cache.put(ck, JSON.stringify(out), 21000); } catch (e) {}
  return out;
}

function goalHits_(year) {
  var ck = 'goalhits_' + year, hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);
  var z = function () { var a = []; for (var i = 0; i < 12; i++) a.push(0); return a; };
  var out = { gain: z(), loss: z(), players: {} };
  var arch = readArchive_(year), roster = memberRoster_(), live = null;
  var addP = function (nm, mo, v) {
    if (!(v > 0) || !nm) return;
    if (!out.players[nm]) out.players[nm] = z();
    out.players[nm][mo] += v;
  };
  for (var m = 1; m <= 12; m++) {
    if (arch.byMonth[m]) {
      Object.keys(arch.byMonth[m]).forEach(function (id) {
        var x = arch.byMonth[m][id];
        out.gain[m - 1] += x.r;
        out.loss[m - 1] += x.l;
        addP(x.name, m - 1, x.nb);
      });
    } else {
      if (!live) live = attackYearTotals_(year);
      var t = live[m] || {};
      Object.keys(t).forEach(function (key) {
        var p = roster.byKey[key];
        out.gain[m - 1] += t[key].r;
        out.loss[m - 1] += t[key].l;
        addP(p ? p.name : key, m - 1, t[key].nb);
      });
    }
  }
  cachePutBig_(ck, JSON.stringify(out), 21000);
  return out;
}

function warmGoalCaches_() {
  try {
    var y = goalYear_(), c = CacheService.getScriptCache();
    cacheBust_('goalhits_' + y); c.remove('goaloc_' + y);
    goalHits_(y); goalOc_(y);
  } catch (e) { Logger.log('warmGoalCaches_ failed: ' + e.message); }
}

function buildFactionGoal_() {
  var year = goalYear_(), goal = goalTarget_(), notes = [];
  var cur = factionRespectNow_(), snaps = readSnaps_();
  var now = new Date(), nowY = now.getUTCFullYear(), nowM = now.getUTCMonth();
  var started = nowY >= year;

  var baseline = null;
  var over = PropertiesService.getScriptProperties().getProperty('GOAL_BASELINE');
  if (over && isFinite(Number(over))) { baseline = Number(over); notes.push('Start of ' + year + ' respect was set by hand (GOAL_BASELINE).'); }
  if (baseline === null) baseline = snapAtOrBefore_(snaps, (year - 1) + '-12-31');
  if (baseline === null) {
    for (var s0 = 0; s0 < snaps.length; s0++) { if (snaps[s0][0] >= year + '-01-01') { baseline = snaps[s0][1]; notes.push('No reading from 31 Dec ' + (year - 1) + ' exists, so the first reading of ' + year + ' is used as the start. Early respect may be missing.'); break; } }
  }
  if (!started) { baseline = cur; }
  if (baseline === null) { baseline = cur; notes.push('No starting reading yet, so progress shows 0. Run snapshotFactionRespect and set GOAL_BASELINE if you know the figure.'); }
  var gained = cur - baseline;

  var pad = function (n) { return ('0' + n).slice(-2); };
  var lastDay = function (m) { return year + '-' + pad(m + 1) + '-' + pad(new Date(Date.UTC(year, m + 1, 0)).getUTCDate()); };
  var hitsD = goalHits_(year), ocD = goalOc_(year);
  var months = [], totHits = 0, totOc = 0;
  for (var m = 0; m < 12; m++) {
    var isFuture = (year > nowY) || (year === nowY && m > nowM);
    var isCur = (year === nowY && m === nowM);
    var startRef = (m === 0) ? baseline : snapAtOrBefore_(snaps, lastDay(m - 1));
    var endVal = isFuture ? null : (isCur ? cur : snapAtOrBefore_(snaps, lastDay(m)));
    var total = (!isFuture && startRef !== null && endVal !== null) ? endVal - startRef : null;
    var hits = hitsD.gain[m] - hitsD.loss[m], oc = ocD[m];
    totHits += hits; totOc += oc;
    months.push({
      m: m + 1, future: isFuture, total: total,
      hits: isFuture ? null : hits, oc: isFuture ? null : oc,
      other: total === null ? null : total - hits - oc
    });
  }

  var top = function (arr) { return arr.filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 25).map(function (x) { return [x[0], Math.round(x[1] * 10) / 10]; }); };
  var names = Object.keys(hitsD.players);
  var pYear = top(names.map(function (nm) { return [nm, hitsD.players[nm].reduce(function (a, b) { return a + b; }, 0)]; }));
  var pMonths = {};
  for (var k = 0; k < 12; k++) { pMonths[String(k + 1)] = top(names.map(function (nm) { return [nm, hitsD.players[nm][k]]; })); }

  var dayMs = 86400000, y0 = Date.UTC(year, 0, 1), y1 = Date.UTC(year + 1, 0, 1);
  var daysTotal = (y1 - y0) / dayMs;
  var elapsed = Math.max(0, Math.min(daysTotal, (now.getTime() - y0) / dayMs));
  var daysLeft = daysTotal - elapsed;

  notes.push('Hits come from the Attacks sheet (net of respect lost), organised crimes from the Crimes sheet. Territories and other is what is left of the faction respect gained.');
  notes.push('Top contributors count respect from hits only and leave out chain bonus hits.');

  return {
    year: year, goal: goal, started: started, baseline: baseline, current: cur, gained: gained,
    daysLeft: Math.round(daysLeft), perDay: (daysLeft > 0 && gained < goal) ? (goal - gained) / daysLeft : null,
    projected: elapsed >= 1 ? gained / elapsed * daysTotal : null,
    totals: { hits: totHits, oc: totOc, other: gained - totHits - totOc },
    months: months, players: { year: pYear, months: pMonths }, notes: notes
  };
}

// (Code.gs: getFactionGoal is renamed buildFactionGoal_, see notes)
function getFactionGoal(token) {
  requireTab_(requireSession_(token), 'factionLive');
  var hit = cacheGetBig_('goalfull');
  if (hit) return JSON.parse(hit);
  var out = buildFactionGoal_();
  cachePutBig_('goalfull', JSON.stringify(out), 600);
  return out;
}

function warmGoalFull_() {
  try {
    cacheBust_('goalfull');
    cachePutBig_('goalfull', JSON.stringify(buildFactionGoal_()), 3600);
  } catch (e) { Logger.log('warmGoalFull_ failed: ' + e.message); }
}

// =====================================================================
// 9. FACTION -> PREVIOUS CHAINS
// =====================================================================

function getChainDataOverview(token) {
  requireTab_(requireSession_(token), 'chains');
  var hit = cacheGetBig_('chainov');
  if (hit) return hit;
  var out = getChainDataOverviewBuild_(token);
  cachePutBig_('chainov', out, 180);
  return out;
}

function getChainDataOverviewBuild_(token) {
  requireTab_(requireSession_(token), 'chains');
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var logSheet = ss.getSheetByName("Chain Log");

  var result = {
    overallStats: [],
    yearlyStats: {}, // Added to store stats grouped by Column Q year
    chainArchives: {},
    bonusTracker: {},
    bonusLeaderboard: [],
    activeRoster: [] 
  };

  if (!logSheet) {
    return JSON.stringify(result);
  }

  var lastRow = logSheet.getLastRow();

  if (lastRow < 2) {
    return JSON.stringify(result);
  }

  // --- 1. FETCH ACTIVE ROSTER (Col Y) & AVERAGE HITS (Col Z) ---
  var activeRosterSet = new Set();
  var avgHitsMap = {};
  var maxRows = logSheet.getMaxRows();
  
  if (maxRows >= 2) {
    var rosterAndHitsValues = logSheet.getRange(2, 25, maxRows - 1, 2).getDisplayValues();
    
    rosterAndHitsValues.forEach(function(row) {
      var rawRosterName = String(row[0] || "").trim(); // Column Y
      var rawColZ = String(row[1] || "").trim();       // Column Z

      if (rawRosterName.startsWith("'")) {
        rawRosterName = rawRosterName.substring(1);
      }
      if (rawRosterName.includes("GMT") && (rawRosterName.includes("Mar 06") || rawRosterName.includes("Jun 03"))) {
        rawRosterName = "6-3";
      }

      var activeNameLower = rawRosterName.toLowerCase();
      
      if (activeNameLower !== "") {
        activeRosterSet.add(activeNameLower);
        result.activeRoster.push(rawRosterName);

        var cleanZ = rawColZ.replace(/,/g, '');
        var numMatch = cleanZ.match(/([\d.]+)/);
        avgHitsMap[activeNameLower] = numMatch ? parseFloat(numMatch[1]) : 0;
      }
    });
  }

  // Fetch log data up to Column Z (26 columns total: Index 0 to 25)
  var logData = logSheet.getRange(2, 1, lastRow - 1, 26).getDisplayValues();

  var playerStats = {};
  var yearlyPlayerStats = {}; // Tracks stats broken down by year
  var chainArchives = {};

  // First Pass: Build chain archives, overall stats, and yearly stats
  logData.forEach(function(row) {
    var chainId = String(row[0] || "").trim();

    var playerName = String(row[4] || "").trim();
    if (playerName.startsWith("'")) {
      playerName = playerName.substring(1);
    }
    if (playerName.includes("GMT") && (playerName.includes("Mar 06") || playerName.includes("Jun 03"))) {
      playerName = "6-3";
    }

    var playerNameLower = playerName.toLowerCase();
    var rowYear = String(row[16] || "").trim(); // Column Q (Year)

    if (!chainId) {
      return;
    }

    if (!chainArchives[chainId]) {
      chainArchives[chainId] = {
        chainId: chainId,
        chainNumber: row[15] || "", 
        year: rowYear,        
        startTime: row[1] || "",
        endTime: row[2] || "",
        chainTime: row[11] || "",
        totalHits: 0,
        totalRespect: 0,
        players: [],
        bonusData: null,
        activeRoster: null
      };
    }

    var archive = chainArchives[chainId];

    if (playerName !== "") {
      archive.players.push({
        rank: row[3] || "",
        playerName: playerName,
        playerId: row[5] || "",
        hits: Number(row[6]) || 0,
        respect: Number(row[7]) || 0,
        hitPercent: row[8] || "",
        respectPercent: row[9] || "",
        loggedAt: row[10] || "",
        chainTime: row[11] || "",
        hitsSummary: row[12] || "",
        respectSummary: row[13] || "",
        bonusesJson: row[14] || ""
      });

      archive.totalHits += Number(row[6]) || 0;
      archive.totalRespect += Number(row[7]) || 0;

      if (activeRosterSet.has(playerNameLower)) {
        // 1. Overall Stats (All data in sheet combined)
        if (!playerStats[playerName]) {
          playerStats[playerName] = {
            playerName: playerName,
            chainRuns: 0,
            totalHits: 0,
            totalRespect: 0
          };
        }
        playerStats[playerName].chainRuns += 1;
        playerStats[playerName].totalHits += Number(row[6]) || 0;
        playerStats[playerName].totalRespect += Number(row[7]) || 0;

        // 2. Yearly Stats (Grouped by Column Q Year)
        if (rowYear) {
          if (!yearlyPlayerStats[rowYear]) {
            yearlyPlayerStats[rowYear] = {};
          }
          if (!yearlyPlayerStats[rowYear][playerName]) {
            yearlyPlayerStats[rowYear][playerName] = {
              playerName: playerName,
              chainRuns: 0,
              totalHits: 0,
              totalRespect: 0
            };
          }
          yearlyPlayerStats[rowYear][playerName].chainRuns += 1;
          yearlyPlayerStats[rowYear][playerName].totalHits += Number(row[6]) || 0;
          yearlyPlayerStats[rowYear][playerName].totalRespect += Number(row[7]) || 0;
        }
      }
    }
  });

  // Second Pass: Process columns (U, V, W, X) for Bonus/Meta Data
  logData.forEach(function(row) {
    var metaChainId = String(row[20] || "").trim();

    if (!metaChainId) {
      return;
    }

    if (!chainArchives[metaChainId]) {
      return; 
    }

    var archive = chainArchives[metaChainId];

    if (row[21] !== "" && row[21] != null) {
      archive.year = row[21];
    }

    if (row[22] !== "" && row[22] != null) {
      archive.chainNumber = row[22];
    }

    var bonusJson = row[23];
    archive.bonusData = parseChainJson_(bonusJson);

    if (archive.bonusData === null && bonusJson !== "" && bonusJson != null) {
      archive.bonusData = bonusJson;
    }

    result.bonusTracker[metaChainId] = archive.bonusData;
  });

  Object.keys(chainArchives).forEach(function(chainId) {
    chainArchives[chainId].players.sort(function(a, b) {
      var rankA = Number(a.rank);
      var rankB = Number(b.rank);

      if (!isNaN(rankA) && !isNaN(rankB)) {
        return rankA - rankB;
      }
      return 0;
    });
  });

  // Format Overall Stats
  result.overallStats = Object.keys(playerStats)
    .map(function(key) {
      return playerStats[key];
    })
    .sort(function(a, b) {
      return b.totalHits - a.totalHits;
    });

  // Format Yearly Stats
  Object.keys(yearlyPlayerStats).forEach(function(yr) {
    result.yearlyStats[yr] = Object.keys(yearlyPlayerStats[yr])
      .map(function(key) {
        return yearlyPlayerStats[yr][key];
      })
      .sort(function(a, b) {
        return b.totalHits - a.totalHits;
      });
  });

  var bonusLeaderboardMap = {};

  Object.keys(result.bonusTracker).forEach(function(chainId) {
    var bData = result.bonusTracker[chainId];
    if (Array.isArray(bData)) {
      bData.forEach(function(bonus) {
        var attackerStr = bonus.attacker || "";
        if (attackerStr) {
          var cleanName = attackerStr.split("[")[0].trim();
          if (cleanName.startsWith("'")) cleanName = cleanName.substring(1);
          var cleanNameLower = cleanName.toLowerCase();

          if (activeRosterSet.has(cleanNameLower)) {
            if (!bonusLeaderboardMap[cleanName]) {
              bonusLeaderboardMap[cleanName] = {
                playerName: cleanName,
                totalBonuses: 0,
                milestones: {}
              };
            }
            bonusLeaderboardMap[cleanName].totalBonuses += 1;
            
            var mKey = bonus.milestone || "Other";
            bonusLeaderboardMap[cleanName].milestones[mKey] = (bonusLeaderboardMap[cleanName].milestones[mKey] || 0) + 1;
          }
        }
      });
    }
  });

  result.bonusLeaderboard = Object.keys(bonusLeaderboardMap)
    .map(function(key) { return bonusLeaderboardMap[key]; })
    .sort(function(a, b) { return b.totalBonuses - a.totalBonuses; });
  result.chainArchives = chainArchives;

  // COMPILE "NOT RECEIVED" MILESTONE LISTS
  var milestoneThresholds = [500, 1000, 2500, 5000, 10000];
  var milestoneNotReceived = {};

  var receivedMilestones = {};
  milestoneThresholds.forEach(function(m) {
    receivedMilestones[m] = new Set();
  });

  Object.keys(result.bonusTracker || {}).forEach(function(key) {
    var bData = result.bonusTracker[key];
    var bonusesArray = Array.isArray(bData) ? bData : [bData];
    
    bonusesArray.forEach(function(bonus) {
      if (!bonus) return;
      
      var attackerStr = bonus.attacker || "";
      var mValue = Number(bonus.rawMilestone || String(bonus.milestone).replace(/,/g, '')); 
      
      if (attackerStr) {
        var cleanName = attackerStr.split("[")[0].trim().toLowerCase();
        if (cleanName.startsWith("'")) cleanName = cleanName.substring(1);
        
        if (milestoneThresholds.indexOf(mValue) !== -1 && activeRosterSet.has(cleanName)) {
          receivedMilestones[mValue].add(cleanName);
        }
      }
    });
  });

  milestoneThresholds.forEach(function(m) {
    milestoneNotReceived[m] = [];
    
    activeRosterSet.forEach(function(activeNameLower) {
      if (!receivedMilestones[m].has(activeNameLower)) {
        var originalName = result.activeRoster.find(function(name) {
          return name.toLowerCase() === activeNameLower;
        }) || activeNameLower;

        var avgHitsVal = avgHitsMap[activeNameLower] || 0;

        milestoneNotReceived[m].push({
          playerName: originalName,
          milestone: m,
          avgHits: avgHitsVal
        });
      }
    });

    milestoneNotReceived[m].sort(function(a, b) {
      var hitsA = Number(a.avgHits) || 0;
      var hitsB = Number(b.avgHits) || 0;

      if (hitsB !== hitsA) {
        return hitsB - hitsA;
      }
      return a.playerName.localeCompare(b.playerName);
    });
  });

  result.milestoneNotReceived = milestoneNotReceived;

  return JSON.stringify(result);
}

function parseChainJson_(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    return value;
  }

  var text = value.trim();

  if (text === "") {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

function saveChainLogToSheet(token, chainData) {
  requireTab_(requireSession_(token), 'chainsImport');   // '*' accounts only
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var logSheet = ss.getSheetByName("Chain Log");
  
  if (!logSheet) {
    logSheet = ss.insertSheet("Chain Log");
  }
  
  var chainId = String(chainData.chainId || "").trim();
  var startTime = String(chainData.startTime || "").trim();
  var endTime = String(chainData.endTime || "").trim();
  var chainTime = String(chainData.chainTime || "").trim();
  var hitsSummary = String(chainData.hitsSummary || "").trim();
  var respectSummary = String(chainData.respectSummary || "").trim();
  var bonusesJson = String(chainData.bonusesJson || "[]");
  var inputChainNumber = String(chainData.chainNumber || "").trim();
  
  // Extract 4-digit year from startTime (used for Column V and Column Q)
  var yearMatch = startTime.match(/\b(20\d{2})\b/);
  var chainYear = yearMatch ? yearMatch[1] : new Date().getFullYear().toString();

  // Find the next available row in Column U to place the meta info
  var lastRow = logSheet.getLastRow();
  var metaTargetRow = lastRow < 2 ? 2 : lastRow + 1;
  
  var colURange = logSheet.getRange(2, 21, Math.max(logSheet.getMaxRows() - 1, 1), 1).getValues();
  for (var i = 0; i < colURange.length; i++) {
    if (colURange[i][0] === "" || colURange[i][0] == null) {
      metaTargetRow = i + 2;
      break;
    }
  }

  // 1. Write the Meta info into Columns U, V, W, X at the next available slot
  logSheet.getRange(metaTargetRow, 21).setValue(chainId);       // Col U: Chain ID
  logSheet.getRange(metaTargetRow, 22).setValue(chainYear);     // Col V: Year from date
  
  // If Column W already has a chain number pre-existing, use it; otherwise fallback to inputChainNumber
  var existingChainNum = logSheet.getRange(metaTargetRow, 23).getValue();
  var finalChainNumber = (existingChainNum !== "" && existingChainNum != null) ? String(existingChainNum).trim() : inputChainNumber;
  if (!existingChainNum) {
    logSheet.getRange(metaTargetRow, 23).setValue(finalChainNumber); // Col W: Chain Number
  }
  
  logSheet.getRange(metaTargetRow, 24).setValue(bonusesJson);   // Col X: Bonus JSON Data

  // 2. Append individual player rows, ensuring Column O gets the bonus info and Column P gets the correct Chain Number
  chainData.players.forEach(function(player) {
    var rowData = [];
    
    rowData[0] = chainId;                      // Col A: Chain ID
    rowData[1] = startTime;                    // Col B: Start Time
    rowData[2] = endTime;                      // Col C: End Time
    rowData[3] = player.rank;                  // Col D: Rank
    rowData[4] = player.name;                  // Col E: Player Name
    rowData[5] = player.id;                    // Col F: Player ID
    rowData[6] = player.hits;                  // Col G: Hits
    rowData[7] = player.respect;               // Col H: Respect
    rowData[8] = player.hitPct;                // Col I: Hit %
    rowData[9] = player.respectPct;            // Col J: Respect %
    rowData[10] = "";                          // Col K: Logged At
    rowData[11] = chainTime;                   // Col L: Chain Time
    rowData[12] = hitsSummary;                 // Col M: Hits Summary
    rowData[13] = respectSummary;              // Col N: Respect Summary
    rowData[14] = bonusesJson;                 // Col O: Bonus Info
    
    // Column P & Q (Indices 15 & 16) - Filled for EVERY line inputted
    rowData[15] = finalChainNumber;            // Col P: Chain Number (pulled from Column W)
    rowData[16] = chainYear;                   // Col Q: Year from date string
    
    logSheet.appendRow(rowData);
  });
  cacheBust_('chainov');
  return "Success";
}

// Faction chains: list, report, import into the Chain Log
function importedChainIds_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Chain Log'), out = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) {
      var v = String(r[0]).replace(/^'/, '').trim();
      if (v) out[v] = true;
    });
  }
  return out;
}

function getFactionChains(token) {
  requireTab_(requireSession_(token), 'factionLive');
  var res = getFactionLive(token, 'chains');
  if (!res || res.error) return { error: (res && res.error) || 'No response.' };
  var chains = (res.data && res.data.chains) || {};
  var done = importedChainIds_();
  var list = Object.keys(chains).map(function (id) {
    var c = chains[id];
    return { id: id, chain: Number(c.chain) || 0, respect: Math.round((Number(c.respect) || 0) * 100) / 100,
             members: Number(c.members) || 0, start: Number(c.start) || 0, end: Number(c.end) || 0, imported: !!done[id] };
  }).sort(function (a, b) { return Number(b.id) - Number(a.id); });
  return { chains: list };
}

// Reads Torn's chain report (tries the v2 layout first, then v1) into one tidy shape
function parseChainReport_(j) {
  var rep = j.chainreport || j;
  var det = rep.details || rep;
  var out = {
    id: String(rep.id || ''), chain: Number(det.chain) || 0, respect: Number(det.respect) || 0,
    start: Number(rep.start) || 0, end: Number(rep.end) || 0, members: [], bonuses: []
  };
  var att = rep.attackers;
  if (Array.isArray(att)) {
    att.forEach(function (a) {
      var at = a.attacks, rs = a.respect;
      var hits = (at && typeof at === 'object') ? at.total : at;
      var resp = (rs && typeof rs === 'object') ? rs.total : rs;
      out.members.push({ id: String(a.id), hits: Number(hits) || 0, respect: Number(resp) || 0,
                         bonus: Number(at && typeof at === 'object' ? at.bonuses : 0) || 0 });
    });
  } else if (rep.members && typeof rep.members === 'object') {
    Object.keys(rep.members).forEach(function (id) {
      var m = rep.members[id], at = m.attacks, rs = m.respect;
      out.members.push({ id: String(id), hits: Number((at && typeof at === 'object') ? at.total : at) || 0,
                         respect: Number((rs && typeof rs === 'object') ? rs.total : rs) || 0, bonus: Number(m.bonus) || 0 });
    });
  }
  (rep.bonuses || []).forEach(function (b) {
    out.bonuses.push({
      attackerId: String(b.attacker_id != null ? b.attacker_id : (b.attacker != null ? b.attacker : '')),
      defenderId: String(b.defender_id != null ? b.defender_id : (b.defender != null ? b.defender : '')),
      chain: Number(b.chain) || 0, respect: Number(b.respect) || 0
    });
  });
  return out;
}

function chainReportBuild_(chainId) {
  var ck = 'crep_' + chainId, hit = cacheGetBig_(ck);
  if (hit) return JSON.parse(hit);
  var key = tornKey_(), j = null, msg = '';
  try {
    var r2 = UrlFetchApp.fetch('https://api.torn.com/v2/faction/' + chainId + '/chainreport', { headers: { Authorization: 'ApiKey ' + key }, muteHttpExceptions: true });
    j = JSON.parse(r2.getContentText());
    if (j.error) { msg = j.error.error || 'error'; j = null; }
  } catch (e) { j = null; }
  if (!j) {
    var r1 = UrlFetchApp.fetch('https://api.torn.com/faction/' + chainId + '?selections=chainreport&key=' + encodeURIComponent(key), { muteHttpExceptions: true });
    var j1 = JSON.parse(r1.getContentText());
    if (j1.error) throw new Error('Torn: ' + (j1.error.error || msg || 'error'));
    j = j1;
  }
  var rep = parseChainReport_(j);
  if (!rep.members.length) throw new Error('Torn returned no attackers for that chain.');
  if (!rep.id) rep.id = chainId;
  var map = nameMap_();
  rep.members.forEach(function (m) { m.name = nameFor_(m.id, map); });
  rep.members.sort(function (a, b) { return b.respect - a.respect; });
  rep.bonuses.forEach(function (b) { b.attacker = nameFor_(b.attackerId, map); b.defender = nameFor_(b.defenderId, map); });
  cachePutBig_(ck, JSON.stringify(rep), 3600);
  return rep;
}

function getChainReport(token, chainId) {
  requireTab_(requireSession_(token), 'factionLive');
  chainId = cleanId_(chainId);
  var rep = chainReportBuild_(chainId);
  rep.imported = !!importedChainIds_()[chainId];
  return rep;
}

function nextChainNumber_(year) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Chain Log');
  if (!sh || sh.getLastRow() < 2) return 1;
  var n = sh.getLastRow() - 1;
  var P = sh.getRange(2, 16, n, 1).getDisplayValues(), Q = sh.getRange(2, 17, n, 1).getDisplayValues(), max = 0;
  for (var i = 0; i < n; i++) {
    if (String(Q[i][0]).trim() === String(year)) {
      var m = String(P[i][0]).match(/\d+/);
      if (m && Number(m[0]) > max) max = Number(m[0]);
    }
  }
  return max + 1;
}

function fmtDuration_(sec) {
  sec = Math.max(0, Math.round(sec));
  var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60, o = [];
  if (d) o.push(d + 'd'); if (h) o.push(h + 'h'); if (m) o.push(m + 'm'); o.push(s + 's');
  return o.join(' ');
}

// Does what the "Import Chain Log" box does, but from Torn's own report
function importFactionChain(token, chainId) {
  var s = requireSession_(token);
  requireTab_(s, 'chainsImport');
  chainId = cleanId_(chainId);
  if (importedChainIds_()[chainId]) throw new Error('Chain ' + chainId + ' is already in the Chain Log.');
  var rep = chainReportBuild_(chainId);

  var fmt = function (ts) { return Utilities.formatDate(new Date(ts * 1000), 'UTC', 'yyyy/MM/dd HH:mm') + ' UTC'; };
  var totalHits = 0, totalResp = 0;
  rep.members.forEach(function (m) { totalHits += m.hits; totalResp += m.respect; });
  var safe = function (nm) { return (nm.indexOf('-') > -1 && nm.charAt(0) !== "'") ? "'" + nm : nm; };

  var players = rep.members.map(function (m, i) {
    return {
      rank: i + 1, name: safe(m.name), id: m.id, hits: m.hits, respect: Math.round(m.respect * 100) / 100,
      hitPct: totalHits ? (m.hits / totalHits * 100).toFixed(2) + '%' : '',
      respectPct: totalResp ? (m.respect / totalResp * 100).toFixed(2) + '%' : ''
    };
  });
  var bonuses = rep.bonuses.map(function (b) {
    return { attacker: b.attacker + ' [' + b.attackerId + ']', defender: b.defender + ' [' + b.defenderId + ']',
             milestone: String(b.chain), rawMilestone: b.chain, respect: b.respect };
  });
  var year = rep.start ? Number(Utilities.formatDate(new Date(rep.start * 1000), 'UTC', 'yyyy')) : new Date().getFullYear();

  return saveChainLogToSheet(token, {
    chainId: chainId,
    startTime: rep.start ? fmt(rep.start) : '',
    endTime: rep.end ? fmt(rep.end) : '',
    chainTime: (rep.start && rep.end) ? fmtDuration_(rep.end - rep.start) : '',
    hitsSummary: totalHits + ' hits',
    respectSummary: (Math.round(totalResp * 100) / 100) + ' respect',
    bonusesJson: JSON.stringify(bonuses),
    chainNumber: String(nextChainNumber_(year)),
    players: players
  });
}

function getChainYearlyArchives(token) {
  requireTab_(requireSession_(token), 'chains');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Chain Log");

  if (!sheet) {
    return { error: "Sheet 'Chain Log' not found." };
  }

  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    return { data: [] };
  }

  const rows = data.slice(1);
  const yearlyMap = {};

  rows.forEach(row => {
    const year = row[16] ? row[16].toString().trim() : "Unknown";
    const playerName = row[4] ? escCell_(row[4].toString().trim()) : "Unknown Player";

    if (!yearlyMap[year]) {
      yearlyMap[year] = {
        year: year,
        players: {}
      };
    }

    if (!yearlyMap[year].players[playerName]) {
      yearlyMap[year].players[playerName] = {
        playerName: playerName,
        chainsParticipated: 0,
        totalHits: 0,
        totalRespect: 0
      };
    }

    yearlyMap[year].players[playerName].chainsParticipated += 1;
    yearlyMap[year].players[playerName].totalHits += Number(row[6]) || 0;
    yearlyMap[year].players[playerName].totalRespect += Number(row[7]) || 0;
  });

  const sortedYears = Object.keys(yearlyMap).sort((a, b) => b - a).map(year => {
    const playerArray = Object.values(yearlyMap[year].players).sort((a, b) => b.totalHits - a.totalHits);
    return {
      year: year,
      players: playerArray
    };
  });

  return { data: sortedYears };
}

// =====================================================================
// 10. FACTION -> RACES
// =====================================================================

var RACE27_POINTS_ = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

var CLASS_RANK_ = { A: 0, B: 1, C: 2, D: 3, E: 4 };

var GK_BONUS_ = 2, GK_TOP_ = 15, GK_BEATS_A_ = 3;

var CLASS_PRIZES_ = {
  A: ['4x Xanax', '2x Xanax', '1x Xanax'],
  B: ['2x Xanax', '1x Xanax', '1x Box of Medical Supplies'],
  C: ['1x Xanax', '2x Box of Medical Supplies', '1x Box of Medical Supplies'],
  D: ['2x Box of Medical Supplies', '1x Box of Medical Supplies'],
  E: ['1x Box of Medical Supplies']
};

var CLASS_LAST_PRIZE_ = '1x Lollipop';

var CLASS_MIN_RACES_ = 1;

// 5 RACE // 
function getPointsForPosition(position) {
  const pointsMap = { 1: 25, 2: 18, 3: 15, 4: 12, 5: 10, 6: 8, 7: 6, 8: 4, 9: 2, 10: 1 };
  return pointsMap[position] || 0;
}

function parseAndImportRaceText(token, rawText) {
  requireTab_(requireSession_(token), 'racesImport');    // '*' accounts only
  if (!rawText || typeof rawText !== 'string') {
    throw new Error("No text provided for import.");
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Race Log");
  
  var defaultHeaders = [
    "Race ID",        // Col A
    "Driver",         // Col B
    "Position",       // Col C
    "Points",         // Col D
    "Timestamp",      // Col E
    "Vehicle",        // Col F
    "Time",           // Col G
    "Details",        // Col H
    "Incremental #",  // Col I
    "Primary Race ID",// Col J
    "", "", "", "",   // Col K, L, M, N
    "Race IDs List"   // Col O (Column 15)
  ];

  if (!sheet) {
    sheet = ss.insertSheet("Race Log");
    sheet.appendRow(defaultHeaders);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(defaultHeaders);
  }

  const normName = (str) => String(str || "").replace(/^'/, '').trim().toLowerCase();

  // 1. EXTRACT TIMESTAMP
  let raceTimestamp = "";
  const timeStartedMatch = rawText.match(/Time\s+started:\s*([^\r\n]+)/i) || 
                           rawText.match(/(?:Started|Date):\s*([^\r\n]+)/i);

  if (timeStartedMatch && timeStartedMatch[1]) {
    raceTimestamp = timeStartedMatch[1].trim();
  } else {
    const now = new Date();
    raceTimestamp = Utilities.formatDate(now, ss.getSpreadsheetTimeZone(), "yyyy-MM-dd HH:mm:ss");
  }

  // 2. EXTRACT RACE ID & RACE NUMBER
  let raceId = "";
  const raceIdMatch = rawText.match(/(?:ID:\s*|Race\s*ID[:\s#]*|Race\s*#?)(\d+)/i);
  if (raceIdMatch && raceIdMatch[1]) {
    raceId = raceIdMatch[1].trim();
  } else {
    const fallbackMatch = rawText.match(/\b(19\d{6}|20\d{6})\b/);
    raceId = fallbackMatch ? fallbackMatch[1] : ("R-" + Date.now().toString().slice(-6));
  }

  let raceNumber = "Race #" + raceId;
  const titleMatch = rawText.match(/(?:Race\s+Name|Title):\s*([^\r\n]+)/i);
  if (titleMatch && titleMatch[1]) {
    raceNumber = titleMatch[1].trim();
  } else {
    const firstLines = rawText.split(/\r?\n/).slice(0, 5);
    for (let l of firstLines) {
      if (l && !l.includes("Time") && !l.includes("ID") && l.length < 40) {
        raceNumber = l.trim();
        break;
      }
    }
  }

  // 3. UNIFORM PARSER
  const lines = rawText.split(/\r?\n/).map(l => l.trim());
  const rawParsed = [];

  let startIndex = 0;
  for (let idx = 0; idx < lines.length; idx++) {
    if (lines[idx].toLowerCase().includes("race finished") || lines[idx].toLowerCase().includes("completion:")) {
      startIndex = idx + 1;
      break;
    }
  }
  if (startIndex === 0) startIndex = 15;

  const isTimeString = (str) => {
    return /^\d{2}:\d{2}\.\d{2}$/.test(str) || 
           /^\d{2}:\d{2}:\d{2}\.\d{2}$/.test(str) || 
           /^\d{2}:\d{2}:\d{2}$/.test(str);
  };

  const isValidPlayerName = (name) => {
    if (!name) return false;
    if (name.toLowerCase() === "x1") return false;
    if (isTimeString(name)) return false;
    if (name.includes(":")) return false;
    if (/^\d+$/.test(name)) return false; 
    
    return /^[a-zA-Z0-9_\-]+$/.test(name);
  };

  let i = startIndex;
  let nextExpectedPlace = 1;

  while (i < lines.length && rawParsed.length < 100) {
    let line = lines[i];
    if (!line) {
      i++;
      continue;
    }

    if (isTimeString(line)) {
      if (i > 0) {
        let candidateName = lines[i - 1];
        if (isValidPlayerName(candidateName)) {
          let candidateNorm = normName(candidateName);
          if (!rawParsed.some(p => normName(p.driverName) === candidateNorm)) {
            let safeName = candidateName.includes('-') && !candidateName.startsWith("'") ? "'" + candidateName : candidateName;
            rawParsed.push({
              place: nextExpectedPlace,
              driverName: safeName,
              vehicle: "",
              time: line,
              details: ""
            });
            nextExpectedPlace++;
          }
        }
      }
    } else if (/^\d+$/.test(line)) { 
      let placeNum = parseInt(line, 10);
      if (placeNum >= 1 && placeNum <= 100) {
        if (i + 1 < lines.length) {
          let driverName = lines[i + 1];
          if (isValidPlayerName(driverName)) {
            let driverNorm = normName(driverName);
            if (!rawParsed.some(p => p.place === placeNum || normName(p.driverName) === driverNorm)) {
              let safeName = driverName.includes('-') && !driverName.startsWith("'") ? "'" + driverName : driverName;
              rawParsed.push({
                place: placeNum,
                driverName: safeName,
                vehicle: "",
                time: "",
                details: ""
              });
              if (placeNum >= nextExpectedPlace) {
                nextExpectedPlace = placeNum + 1;
              }
            }
          }
        }
      }
    }
    i++;
  }

  if (rawParsed.length === 0) {
    throw new Error("Could not parse driver positions and names from the pasted log text.");
  }

  rawParsed.sort((a, b) => a.place - b.place);

  const parsedPositions = [];
  const seenNames = new Set();

  rawParsed.forEach((item) => {
    let nameKey = normName(item.driverName);
    if (!seenNames.has(nameKey)) {
      seenNames.add(nameKey);
      let newPlace = parsedPositions.length + 1;
      parsedPositions.push({
        place: newPlace,
        driverName: item.driverName,
        vehicle: item.vehicle || "",
        time: item.time || "",
        details: item.details || "",
        points: getPointsForPosition(newPlace)
      });
    }
  });

  return saveRaceToArchive_(parsedPositions, raceId, raceNumber, raceTimestamp);
  }

function saveRaceToArchive_(raceData, raceId, raceNumber, raceTimestamp) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Race Log");
  
  if (!sheet) {
    throw new Error("Sheet 'Race Log' does not exist.");
  }

  var lastRow = sheet.getLastRow();
  var nextIncNum = 1;

  if (lastRow > 1) {
    var colIndex = 9; // Column I (Incremental Race #)
    var fullColData = sheet.getRange(2, colIndex, lastRow - 1, 1).getDisplayValues();
    
    for (var r = fullColData.length - 1; r >= 0; r--) {
      var cellValue = fullColData[r][0];
      if (cellValue !== "" && cellValue !== null) {
        var match = String(cellValue).match(/\d+/);
        if (match) {
          var val = Number(match[0]);
          if (!isNaN(val)) {
            nextIncNum = val + 1;
            break;
          }
        }
      }
    }
  }

  var columnOData = sheet.getRange("O1:O" + (lastRow + 50)).getDisplayValues();
  var targetRowO = 1;
  for (var m = 0; m < columnOData.length; m++) {
    if (columnOData[m][0] === "" || columnOData[m][0] === null) {
      targetRowO = m + 1;
      break;
    }
  }

    if (!String(sheet.getRange(1, 20).getValue()).trim()) sheet.getRange(1, 20, 1, 3).setValues([['Car Class', 'Team', 'Bonus']]);
  for (var i = 0; i < raceData.length; i++) {
    var row = raceData[i];
    var colIVal = (i === 0) ? "Race " + nextIncNum : "";
    var colJVal = (i === 0) ? raceId : "";
    var line = [raceId, row.driverName, row.place, row.points, raceTimestamp, row.vehicle, row.time, row.details, colIVal, colJVal];
    while (line.length < 19) line.push('');            // K to S stay empty
    line.push(row.cls || '', row.team || '', row.bonus || '');   // T, U, V
    sheet.appendRow(line);
  }
  cacheBust_('racelb');
  return buildRacingLeaderboard_();
}

function getRacingLeaderboard(token) {
  requireTab_(requireSession_(token), 'races');
  var hit = cacheGetBig_('racelb');
  if (hit) return hit;
  var out = buildRacingLeaderboard_();
  cachePutBig_('racelb', out, 180);
  return out;
}

function buildRacingLeaderboard_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var logSheet = ss.getSheetByName("Race Log");

  if (!logSheet || logSheet.getLastRow() < 2) {
    return JSON.stringify({ leaderboard: [], raceArchives: [], totalRaces: 0, activeRoster: [] });
  }

  var lastRow = logSheet.getLastRow();

  // --- 1. FETCH ACTIVE ROSTER FROM COLUMN R (Column 18) ---
  var activeRoster = [];
  var activeRosterSet = new Set();

  var rosterValues = logSheet.getRange(2, 18, lastRow - 1, 1).getDisplayValues();

  rosterValues.forEach(function(row) {
    var rawRosterName = String(row[0] || "").trim();

    if (rawRosterName.startsWith("'")) {
      rawRosterName = rawRosterName.substring(1);
    }
    if (rawRosterName.includes("GMT") && (rawRosterName.includes("Mar 06") || rawRosterName.includes("Jun 03"))) {
      rawRosterName = "6-3";
    }

    var activeNameLower = rawRosterName.toLowerCase();

    if (activeNameLower !== "" && !activeRosterSet.has(activeNameLower)) {
      activeRosterSet.add(activeNameLower);
      activeRoster.push(rawRosterName);
    }
  });

   // --- 2. READ RACE LOG DATA (Columns A through V) ---
  var lastCol = Math.max(logSheet.getLastColumn(), 22);
  var data = logSheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
  
  var driverStats = {};
  var raceMap = {}; 
  var processedEntries = {};

  data.forEach(function(row) {
    var legacyId = String(row[0]).trim();
    var driverName = String(row[1]).trim();
    
    if (driverName.startsWith("'")) {
      driverName = driverName.substring(1);
    }
    if (driverName.includes("GMT") && (driverName.includes("Mar 06") || driverName.includes("Jun 03"))) {
      driverName = "6-3";
    }

    var position = Number(row[2]) || 0;

    if (!driverName || position <= 0) return;

    var racePoints = Number(row[3]);
    if (isNaN(racePoints) || row[3] === "") {
      racePoints = getPointsForPosition(position);
    }
    
    var rawTimestamp = String(row[4] || "").trim();

    var colRaceNumber = row[8] ? String(row[8]).trim() : "";
    var colRaceId = row[9] ? String(row[9]).trim() : "";

    var effectiveRaceId = colRaceId || legacyId;
    
    var effectiveRaceNumber = "";
    if (colRaceNumber) {
      var numOnly = colRaceNumber.replace(/^Race\s*#/i, '').replace(/^Race\s*/i, '').trim();
      effectiveRaceNumber = "Race #" + numOnly;
    } else {
      effectiveRaceNumber = "Race #" + effectiveRaceId;
    }

    if (!effectiveRaceId) return;

    var uniqueEntryKey = effectiveRaceId + "_" + driverName.toLowerCase();
    if (processedEntries[uniqueEntryKey]) return;
    processedEntries[uniqueEntryKey] = true;

    if (!driverStats[driverName]) {
      driverStats[driverName] = {
        driverName: driverName,
        racesRun: 0,
        totalPoints: 0,
        totalPositionPoints: 0,
        wins: 0,
        secondPlaces: 0,
        thirdPlaces: 0,
        podiums: 0
      };
    }

    driverStats[driverName].racesRun += 1;
    driverStats[driverName].totalPoints += racePoints;
    driverStats[driverName].totalPositionPoints += position;
    
    if (position === 1) driverStats[driverName].wins += 1;
    if (position === 2) driverStats[driverName].secondPlaces += 1;
    if (position === 3) driverStats[driverName].thirdPlaces += 1;
    if (position >= 1 && position <= 3) driverStats[driverName].podiums += 1;

    if (!raceMap[effectiveRaceId]) {
      var yearMatch = rawTimestamp.match(/\b(20\d{2}|19\d{2})\b/);
      var raceYear = yearMatch ? yearMatch[1] : String(new Date().getFullYear());

      raceMap[effectiveRaceId] = {
        raceId: effectiveRaceId,
        raceNumber: effectiveRaceNumber,
        timestamp: rawTimestamp || "N/A",
        year: raceYear,
        positions: []
      };
    }

        raceMap[effectiveRaceId].positions.push({
      place: position, driverName: driverName, points: racePoints,
      car: String(row[5] || ''), cls: String(row[19] || ''), team: String(row[20] || '')
    });
});

  var leaderboard = Object.keys(driverStats).map(function(key) {
    var stat = driverStats[key];
    stat.avgPosition = (stat.totalPositionPoints / stat.racesRun).toFixed(2);
    return stat;
  });

  leaderboard.sort(function(a, b) {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.podiums !== a.podiums) return b.podiums - a.podiums;
    return a.avgPosition - b.avgPosition;
  });

  var raceArchives = Object.keys(raceMap).map(function(rId) {
    var race = raceMap[rId];
    race.positions.sort(function(p1, p2) { return p1.place - p2.place; });
    return race;
  });

  raceArchives.reverse();

  return JSON.stringify({
    leaderboard: leaderboard,
    raceArchives: raceArchives,
    totalRaces: raceArchives.length,
    activeRoster: activeRoster
  });
}

function getRaceYearlyArchives(token) {
  requireTab_(requireSession_(token), 'races');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Race Log");
  
  if (!sheet) {
    return { error: "Sheet 'Race Log' not found." };
  }
  
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    return { data: [] }; 
  }
  
  const rows = data.slice(1);
  const yearlyMap = {};
  
  rows.forEach(row => {
    // row[1] = Driver Name (Col B)
    // row[2] = Finish Position (Col C)
    // row[3] = Points Earned (Col D)
    // row[4] = Timestamp (Col E)
    const driverName = row[1] ? escCell_(row[1].toString().trim()) : "";
    const rawTimestamp = row[4];
    
    if (!driverName || !rawTimestamp) return;
    
    // Extract 4-digit year from timestamp string (e.g., "2026-07-06...")
    let year = "Unknown";
    const tsStr = rawTimestamp.toString().trim();
    const match = tsStr.match(/^(\d{4})/);
    if (match) {
      year = match[1];
    } else {
      const d = new Date(rawTimestamp);
      if (!isNaN(d.getFullYear())) {
        year = d.getFullYear().toString();
      }
    }
    
    if (year === "Unknown") return;
    
    const finishPos = Number(row[2]) || 0;
    const pointsEarned = Number(row[3]) || 0;
    
    if (!yearlyMap[year]) {
      yearlyMap[year] = {
        year: year,
        drivers: {}
      };
    }
    
    if (!yearlyMap[year].drivers[driverName]) {
      yearlyMap[year].drivers[driverName] = {
        driverName: driverName,
        totalPoints: 0,
        racesRun: 0,
        wins: 0,
        second: 0,
        third: 0,
        podiums: 0,
        finishSum: 0
      };
    }
    
    const drv = yearlyMap[year].drivers[driverName];
    drv.racesRun += 1;
    drv.totalPoints += pointsEarned;
    drv.finishSum += finishPos;
    
    if (finishPos === 1) drv.wins += 1;
    if (finishPos === 2) drv.second += 1;
    if (finishPos === 3) drv.third += 1;
    if (finishPos >= 1 && finishPos <= 3) {
      drv.podiums += 1;
    }
  });
  
  const sortedYears = Object.keys(yearlyMap).sort((a, b) => b - a).map(year => {
    const driverArray = Object.values(yearlyMap[year].drivers).map(d => {
      return {
        ...d,
        avgFinish: d.racesRun > 0 ? (d.finishSum / d.racesRun).toFixed(2) : "0.00"
      };
    }).sort((a, b) => b.totalPoints - a.totalPoints);
    
    return {
      year: year,
      drivers: driverArray
    };
  });
  
  return { data: sortedYears };
}

// Races: look a race up by its Torn race ID and import it into the Race Log
function fmtRaceTime_(sec) {
  var n = Number(sec);
  if (!isFinite(n) || n <= 0) return '';
  var m = Math.floor(n / 60), s = n - m * 60;
  return ('0' + m).slice(-2) + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}

function raceImportedIds_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Race Log'), out = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) {
      var v = String(r[0]).replace(/^'/, '').trim();
      if (v) out[v] = true;
    });
  }
  return out;
}

function carClassSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('CarClasses');
  if (!sh) { sh = ss.insertSheet('CarClasses'); sh.appendRow(['Car', 'Class (A-E)']); }
  return sh;
}

function carClassMap_() {
  var sh = carClassSheet_(), m = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var n = String(r[0]).trim().toLowerCase(), c = String(r[1]).trim().toUpperCase().charAt(0);
    if (n && /^[A-E]$/.test(c)) m[n] = c;
  });
  return m;
}

function carClass_(x, car, cmap) {
  var c = String(x.car_class || x['class'] || '').trim().toUpperCase().charAt(0);
  if (!/^[A-E]$/.test(c)) c = cmap[String(car).toLowerCase()] || '';
  return c;
}

function noteUnknownCars_(rows) {
  var sh = carClassSheet_(), have = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { have[String(r[0]).trim().toLowerCase()] = true; });
  var add = [];
  rows.forEach(function (r) {
    var k = String(r.car || '').trim().toLowerCase();
    if (k && !r.cls && !have[k]) { have[k] = true; add.push([r.car, '']); }
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 2).setValues(add);
}

function raceBuild_(raceId) {
  var resp = UrlFetchApp.fetch('https://api.torn.com/v2/racing/' + raceId + '/race', { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true });
  var j = JSON.parse(resp.getContentText());
  if (j.error) throw new Error('Torn: ' + (j.error.error || 'error'));
  var race = j.race || j;
  var res = race.results;
  if (!Array.isArray(res) || !res.length) throw new Error('That race has no results yet. Is it finished?');
  var sched = race.schedule || {};
  var started = Number(sched.start) || Number(sched.end) || 0;
  var map = nameMap_(), members = memberIdSet_(), cmap = carClassMap_();
  var rows = res.map(function (x) {
    var id = String(x.driver_id != null ? x.driver_id : (x.id != null ? x.id : ''));
    var car = String(x.car_item_name || '');
    return {
      id: id, name: nameFor_(id, map), pos: Number(x.position) || 0, time: fmtRaceTime_(x.race_time),
      secs: Number(x.race_time) || 0, car: car, cls: carClass_(x, car, cmap),
      crashed: !!x.has_crashed, member: !!members[id]
    };
  });
  rows.sort(function (a, b) { return (a.pos || 999) - (b.pos || 999); });
  rows.forEach(function (r, i) { r.place = i + 1; });
  try { noteUnknownCars_(rows); } catch (e) {}
  return { raceId: String(race.id || raceId), title: String(race.title || ''), start: started, laps: race.laps || '', rows: rows };
}

function getRaceById(token, raceId) {
  requireTab_(requireSession_(token), 'racesImport');
  raceId = cleanId_(raceId);
  var r = raceBuild_(raceId);
  r.imported = !!raceImportedIds_()[r.raceId];
    r.is27 = !!(r.start && r.start * 1000 >= race27Start_()); !!(r.start && new Date(r.start * 1000).getUTCFullYear() >= 2027);
  try { r.s27 = slim27_(score27_(JSON.parse(JSON.stringify(r.rows)), avgFinishMap_(r.raceId))); } catch (e) { r.s27 = null; }
  return r;
}

function importRaceById(token, raceId) {
  requireTab_(requireSession_(token), 'racesImport');
  raceId = cleanId_(raceId);
  var r = raceBuild_(raceId);
  if (raceImportedIds_()[r.raceId]) throw new Error('Race ' + r.raceId + ' is already in the Race Log.');
  var ts = r.start ? Utilities.formatDate(new Date(r.start * 1000), 'UTC', 'yyyy-MM-dd HH:mm:ss')
                   : Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd HH:mm:ss');
  var q = function (n) { return (n.indexOf('-') > -1 && n.charAt(0) !== "'") ? "'" + n : n; };
    var is27 = !!(r.start && r.start * 1000 >= race27Start_()); r.start && new Date(r.start * 1000).getUTCFullYear() >= 2027;
  var data;
  if (is27) {
    var s = score27_(r.rows, avgFinishMap_(r.raceId));
    data = s.rows.map(function (x) {
      return {
        place: x.rank, points: x.points, driverName: q(x.name), vehicle: x.car, time: x.time,
        details: [x.crashed ? 'Crashed' : '', x.gk ? 'Giant Killer +' + x.gk : ''].filter(Boolean).join(', '),
        cls: x.cls, team: x.team, bonus: x.gk
      };
    });
  } else {
    data = r.rows.map(function (x) {
      return { place: x.place, points: getPointsForPosition(x.place), driverName: q(x.name), vehicle: x.car, time: x.time,
               details: x.crashed ? 'Crashed' : '', cls: x.cls };
    });
  }
  return saveRaceToArchive_(data, r.raceId, r.title || ('Race #' + r.raceId), ts);
}

function getRecentRaces(token, userKey) {
  var s = requireSession_(token);
  requireTab_(s, 'racesImport');
  var key = String(userKey || '').trim();
  if (!/^[A-Za-z0-9]{8,64}$/.test(key)) throw new Error('Missing API key. Log in again.');
  var resp = UrlFetchApp.fetch('https://api.torn.com/v2/user/races?limit=40&sort=desc',
    { headers: { Authorization: 'ApiKey ' + key }, muteHttpExceptions: true });
  var j = JSON.parse(resp.getContentText());
  if (j.error) throw new Error('Torn: ' + (j.error.error || 'error'));
  var list = j.races || j.data || [];
  if (!Array.isArray(list)) list = Object.keys(list).map(function (k) { return list[k]; });
  var done = raceImportedIds_(), now = Date.now() / 1000;
  var tf = String(rollProp_('RACE_TITLE_FILTER', '')).toLowerCase();   // optional: only titles containing this
  return list.map(function (x) {
    var p = x.participants;
    return {
      id: String(x.id), title: String(x.title || ''),
      start: Number(x.schedule && x.schedule.start) || Number(x.start) || 0,
      status: String(x.status || ''),
      drivers: Number(p && typeof p === 'object' ? (p.current != null ? p.current : p.count) : p) || 0,
      imported: !!done[String(x.id)]
    };
  }).filter(function (x) {
    return x.id && x.start && x.start <= now && (!tf || x.title.toLowerCase().indexOf(tf) > -1);
  });
}

function race27Start_() {
  var m = String(rollProp_('RACE27_START', '')).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : Date.UTC(2027, 0, 3);
}

function avgFinishMap_(excludeId) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Race Log'), acc = {}, out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues().forEach(function (r) {
    var id = String(r[0]).replace(/^'/, '').trim(), pos = Number(r[2]);
    if (!id || id === String(excludeId) || !(pos > 0)) return;
    var k = memberNameKey_(r[1]); if (!k) return;
    if (!acc[k]) acc[k] = [0, 0];
    acc[k][0] += pos; acc[k][1]++;
  });
  Object.keys(acc).forEach(function (k) { out[k] = acc[k][0] / acc[k][1]; });
  return out;
}

function score27_(rows, avg) {
  var pool = rows.filter(function (r) { return r.member; });
  if (!pool.length) pool = rows.slice();
  pool.sort(function (a, b) { return (a.pos || 999) - (b.pos || 999); });
  pool.forEach(function (r, i) { r.rank = i + 1; });
  var aCars = pool.filter(function (r) { return r.cls === 'A'; });
  pool.forEach(function (r) {
    var fin = r.secs > 0, rk = CLASS_RANK_[r.cls];
    var beaten = aCars.filter(function (a) { return a.rank > r.rank; }).length;
    r.base = fin ? (RACE27_POINTS_[r.rank - 1] || 0) : 0;
    r.gk = (fin && rk >= 1 && (r.rank <= GK_TOP_ || beaten >= GK_BEATS_A_)) ? GK_BONUS_ : 0;
    r.points = r.base + r.gk;
  });
  var cr = function (r) { var v = CLASS_RANK_[r.cls]; return v === undefined ? 9 : v; };
  var av = function (r) { var v = avg[memberNameKey_(r.name)]; return v === undefined ? 999 : v; };
  var seeds = pool.slice().sort(function (a, b) {
    return (cr(a) - cr(b)) || (av(a) - av(b)) || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
  });
  seeds.forEach(function (r, i) { r.seed = i + 1; r.avg = av(r) === 999 ? null : av(r); });

  var rest = seeds.slice(), groups = [], trio = null;
  if (rest.length % 2 && rest.length >= 3) trio = rest.splice(rest.length - 3, 3);
  for (var i = 0, j = rest.length - 1; i < j; i++, j--) groups.push([rest[i], rest[j]]);
  if (rest.length === 1) groups.push(rest);
  if (trio) groups.push(trio);

  var teams = groups.map(function (g, k) {
    g.forEach(function (m) { m.team = 'T' + (k + 1); });
    var pts = g.map(function (m) { return m.points; }).sort(function (a, b) { return b - a; });
    return {
      id: 'T' + (k + 1), members: g, points: pts.slice(0, 2).reduce(function (a, b) { return a + b; }, 0),
      best: Math.min.apply(null, g.map(function (m) { return m.rank; })),
      time: g.reduce(function (a, m) { return a + (m.secs || 999999); }, 0)
    };
  });
  teams.sort(function (a, b) { return (b.points - a.points) || (a.best - b.best) || (a.time - b.time); });
  if (teams.length) teams[0].winner = true;
  return { rows: pool, seeds: seeds, teams: teams };
}

function slim27_(s) {
  return {
    teams: s.teams.map(function (t) {
      return {
        id: t.id, points: t.points, winner: !!t.winner,
        members: t.members.map(function (m) {
          return { name: m.name, cls: m.cls, rank: m.rank, seed: m.seed, base: m.base, gk: m.gk, points: m.points };
        })
      };
    })
  };
}

// =====================================================================
// 11. FACTION -> HALLOWEEN
// =====================================================================

function getHalloweenEventData(token) {
  requireTab_(requireSession_(token), 'halloween');
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("Halloween");
    
    if (!sheet) {
      return { error: "Sheet 'Halloween' not found. Please create a tab named 'Halloween'." };
    }
    
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    var targetMaxRow = Math.min(lastRow, 102);
    
    if (targetMaxRow <= 1 || lastCol === 0) {
      return { 
        headers: [], rows: [], 
        stats: { totalHits: 0, totalRespect: "0.00", topHitter: "None" },
        rules: [], rewards: [], keys: [], totals: [], lastUpdated: "Not set"
      };
    }

    // 1. Get Attack Data (Columns A through L, up to row 102)
    var maxAttackCol = Math.min(12, lastCol);
    var data = sheet.getRange(1, 1, targetMaxRow, maxAttackCol).getDisplayValues();
    var headers = escGrid_([data.shift()])[0];
    
    var validRows = data.filter(function(row) {
      var memberName = row[2] ? row[2].trim() : ""; 
      var rankNo = row[0] ? row[0].trim() : "";     
      return memberName !== "" && rankNo !== ""; 
    });

    var totalHits = 0;
    var totalRespect = 0;
    
    validRows.forEach(function(row) {
      var hits = parseInt(String(row[3]).replace(/[^0-9.-]+/g, "")) || 0; 
      var respect = parseFloat(String(row[4]).replace(/[^0-9.-]+/g, "")) || 0; 
      totalHits += hits;
      totalRespect += respect;
    });
    
    validRows.sort(function(a, b) {
      var hitsA = parseInt(String(a[3]).replace(/[^0-9.-]+/g, "")) || 0;
      var hitsB = parseInt(String(b[3]).replace(/[^0-9.-]+/g, "")) || 0;
      return hitsB - hitsA;
    });

    var topHitter = "None";
    if (validRows.length > 0) {
      var topName = validRows[0][2].trim(); 
      var topHits = parseInt(String(validRows[0][3]).replace(/[^0-9.-]+/g, "")) || 0; 
      topHitter = topName + " (" + topHits + " hits)";
    }

    // 2. Parse Rules, Rewards, Keys, and Totals from Columns N & O
    var rules = [];
    var rewards = [];
    var keysData = [];
    var totalsData = [];
    
    try {
      // Extended the row check down to 40 to ensure we capture all your totals
      var noValues = sheet.getRange(1, 14, Math.min(targetMaxRow, 40), 2).getDisplayValues();
      var currentMode = "rules";
      
      noValues.forEach(function(r) {
        var label = r[0] ? r[0].trim() : "";
        var val = r[1] ? r[1].trim() : "";
        var lower = label.toLowerCase();
        
        // Mode switchers (Triggers when the cell has a label but no value next to it)
        if (lower === "rules" && val === "") { currentMode = "rules"; return; }
        if ((lower === "rewards" || lower === "prizes") && val === "") { currentMode = "rewards"; return; }
        if (lower === "keys" && val === "") { currentMode = "keys"; return; }
        if (lower === "totals" && val === "") { currentMode = "totals"; return; }
        
        // Failsafe: Always force minimum hit into rules, regardless of where it is in the sheet
        if (lower.includes("mimimum") || lower.includes("minimum")) {
            currentMode = "rules";
        }
        
        // Push actual items to their respective arrays
        if ((label !== "" || val !== "") && !lower.includes("last updated")) {
          var itemObj = { label: label, value: val };
          if (currentMode === "rules") rules.push(itemObj);
          else if (currentMode === "rewards") rewards.push(itemObj);
          else if (currentMode === "keys") keysData.push(itemObj);
          else if (currentMode === "totals") totalsData.push(itemObj);
        }
      });
    } catch (e) {
      // Fallback
    }

    // 3. Fetch Last Updated strictly from cell O21
    var lastUpdated = "Not set";
    try {
      var o21 = sheet.getRange("O21").getDisplayValue();
      if (o21 && o21.trim() !== "") {
        lastUpdated = o21.trim();
      }
    } catch (e) {}

    return { 
      headers: escGrid_([headers])[0],
      rows: escGrid_(validRows),
      stats: {
        totalHits: totalHits,
        totalRespect: totalRespect.toFixed(2),
        topHitter: topHitter
      },
      rules: escItems_(rules),
      rewards: escItems_(rewards),
      keys: escItems_(keysData),
      totals: escItems_(totalsData),
      lastUpdated: lastUpdated
    };
  } catch (e) {
    return { error: e.message };
  }
}

// =====================================================================
// 12. LEADERS -> FACTION STOCKS
// =====================================================================

var STOCKM_SHEET_ = 'StockMonthly';

// Faction Stocks: add / remove a stock from the website
// FS_SHIFT (Script Property) = how many rows the table has grown (+) or shrunk (-) from the
// original layout (data rows 3 to 16, totals row 17, projections from row 40).
// If you ever insert or delete rows in that table by hand, change FS_SHIFT by the same amount.
function fsShift_() { return Number(rollProp_('FS_SHIFT', '0')) || 0; }

function fsNorm_(v) { return String(v == null ? '' : v).replace(/^'/, '').replace(/\s+/g, ' ').trim().toLowerCase(); }

function fsNum_(v, label, required) {
  var s = String(v == null ? '' : v).replace(/[$,\s]/g, '');
  if (s === '') { if (required) throw new Error('Enter ' + label + '.'); return ''; }
  var n = Number(s);
  if (!isFinite(n) || n < 0) throw new Error(label + ' must be a number, zero or more.');
  return n;
}

function getFactionStocksData(token) {
  requireTab_(requireSession_(token), 'factionStocks');
    try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("FactionStocks");

    if (!sheet) {
      throw new Error("Sheet 'FactionStocks' not found.");
    }

    const fsh = fsShift_();
    const mainRange = sheet.getRange(3, 1, 14 + fsh, 19);
        const mainValues = mainRange.getValues();

    const rows = [];
    for (let i = 0; i < mainValues.length; i++) {
      const row = mainValues[i];
      if (!row[1] && !row[2]) continue;
      if (String(row[1]).toLowerCase().includes("total investment")) continue;

      rows.push({
        row: 3 + i,
        member: escCell_(row[0]),
        stock: escCell_(row[1]),
        shares: row[2],
        tier: row[3],
        cost: row[4],
        soldPrice: row[5],
        days: row[6],
        reward: escCell_(row[7]),
        market: row[8],
        totalPayout: row[15],
        profit: row[17],
        liqProfit: row[18]
      });
    }

    const startProjRow = 40 + fsh;
    const numProjRows = 20;
    const projRange = sheet.getRange(startProjRow, 1, numProjRows, 7);
    const projValues = projRange.getValues();

    const secondaryRows = [];
    for (let j = 0; j < projValues.length; j++) {
      const pRow = projValues[j];
      if (!pRow[0]) continue;

      secondaryRows.push({
        year: pRow[0],
        stocksInvested: pRow[1],
        projectionAmount: pRow[2],
        actualEarnings: pRow[3],
        expenses: pRow[4],
        remaining: pRow[5],
        stockFactionOwned: pRow[6]
      });
    }

    const thisYear = new Date().getUTCFullYear();
    let best = null;
    secondaryRows.forEach(r => {
      const y = Number(String(r.year).trim());
      if (isFinite(y) && y <= thisYear && (!best || y > best.y)) best = { y: y, v: toNum_(r.projectionAmount) };
    });

    const totals = {
      investment: sheet.getRange("E" + (17 + fsh)).getValue() || 0,
      yearly: (best && best.v) ? best.v : (sheet.getRange("C" + (41 + fsh)).getValue() || 0)
    };

    return {
      rows: rows,
      secondaryRows: secondaryRows,
      totals: totals
    };

  } catch (err) {
    console.error("Error in getFactionStocksData: " + err.message);
    throw new Error("Could not retrieve data: " + err.message);
  }
}

function fetchFactionStockGrowthRecords(token) {
  requireTab_(requireSession_(token), 'factionStocks');
    try {
    const activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    // Checks both spelling variations of the growth sheet safely
    let growthSheet = activeSpreadsheet.getSheetByName("FactionStocks.Growth");
    if (!growthSheet) {
      growthSheet = activeSpreadsheet.getSheetByName("FactionStock.Growth");
    }
    
    if (!growthSheet) {
      throw new Error("Sheet 'FactionStocks.Growth' not found.");
    }
    
    const finalRowIndex = growthSheet.getLastRow();
    if (finalRowIndex < 2) return [];
    
    // Reads columns A through F starting from row 2
    const dataRange = growthSheet.getRange(2, 1, finalRowIndex - 1, 6);
    const rawValues = dataRange.getValues();
    
    const parsedGrowthRows = [];
    for (let k = 0; k < rawValues.length; k++) {
      const rowItem = rawValues[k];
      if (!rowItem[0]) continue; // Skip blank rows
      
      parsedGrowthRows.push({
        yearVal: escCell_(rowItem[0]),
        stocksInvVal: escCell_(rowItem[1]),
        projAmtVal: rowItem[2],
        actEarnVal: rowItem[3],
        expVal: rowItem[4],
        remVal: rowItem[5]
      });
    }
    
    return parsedGrowthRows;
  } catch (err) {
    console.error("Error in fetchFactionStockGrowthRecords: " + err.message);
    throw new Error("Could not load growth data: " + err.message);
  }
}

function addFactionStock(token, v) {
  var s = ledgerAuth_(token);
  v = v || {};
  var member = String(v.member || '').trim().slice(0, 40);
  var stock = String(v.stock || '').trim().slice(0, 60);
  if (!member) throw new Error('Enter the member.');
  if (!stock) throw new Error('Enter the stock.');
  var shares = fsNum_(v.shares, 'Shares', true), cost = fsNum_(v.cost, 'Cost', true);
  var tier = String(v.tier || '').trim().slice(0, 20);
  var sold = fsNum_(v.sold, 'Sold price', false), days = fsNum_(v.days, 'Days', false), market = fsNum_(v.market, 'Market', false);
  var reward = String(v.reward || '').trim().slice(0, 100);
  var vals = { 1: member, 2: stock, 3: shares, 4: tier, 5: cost, 6: sold, 7: days, 8: reward, 9: market };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('FactionStocks');
    if (!sh) throw new Error("Sheet 'FactionStocks' not found.");
    var props = PropertiesService.getScriptProperties(), shift = fsShift_();
    var first = 3, lastData = 16 + shift, n = lastData - first + 1;
    var ab = sh.getRange(first, 1, n, 2).getValues(), blank = 0, tpl = 0;
    for (var i = 0; i < n; i++) {
      var empty = !String(ab[i][0]).trim() && !String(ab[i][1]).trim();
      if (empty && !blank) blank = first + i;
      if (!empty) tpl = first + i;                      // last filled row = formula template
    }
    if (!tpl) throw new Error('There is no existing stock row to copy the formulas from. Add the first stock by hand in the sheet.');

    var target = blank, inserted = false;
    if (!target) {
      sh.insertRowBefore(lastData);                     // inside the table, so the SUM totals grow with it
      target = lastData;
      if (tpl >= lastData) tpl++;                       // the old last row moved down by one
      props.setProperty('FS_SHIFT', String(shift + 1));
      inserted = true;
      sh.getRange(tpl, 1, 1, 19).copyTo(sh.getRange(target, 1, 1, 19), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    }

    var tf = sh.getRange(tpl, 1, 1, 19).getFormulasR1C1()[0];
    var tgtF = sh.getRange(target, 1, 1, 19).getFormulasR1C1()[0];
    for (var c = 1; c <= 19; c++) {
      var f = tf[c - 1], isF = typeof f === 'string' && f.charAt(0) === '=';
      var cell = sh.getRange(target, c);
      if (isF) { cell.setFormulaR1C1(f); }                                   // formula columns follow the template
      else if (vals[c] !== undefined && vals[c] !== '') { cell.setValue(vals[c]); }
      else if (c <= 9 && String(tgtF[c - 1]).charAt(0) !== '=') { cell.clearContent(); }
    }
    SpreadsheetApp.flush();
    logWebsite_('📦 **Faction stock added** by ' + (s.name || s.id) + ': ' + stock + ' for ' + member + ' (' + shares + ' shares, cost $' + Number(cost).toLocaleString() + ') in row ' + target + (inserted ? ' (new row inserted)' : ''));
    return { row: target, inserted: inserted };
  } finally { lock.releaseLock(); }
}

function removeFactionStock(token, row, member, stock) {
  var s = ledgerAuth_(token);
  row = Number(row);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('FactionStocks');
    if (!sh) throw new Error("Sheet 'FactionStocks' not found.");
    var shift = fsShift_(), first = 3, lastData = 16 + shift;
    if (!(row >= first && row <= lastData)) throw new Error('That row is not part of the stocks table.');
    var cur = sh.getRange(row, 1, 1, 2).getDisplayValues()[0];
    if (fsNorm_(cur[0]) !== fsNorm_(member) || fsNorm_(cur[1]) !== fsNorm_(stock)) {
      throw new Error('The sheet has changed since you loaded it. Refresh the page and try again.');
    }
    if (lastData - first + 1 <= 1) throw new Error('The last row of the table cannot be removed. Clear it in the sheet instead.');
    sh.deleteRow(row);                                  // totals shrink with the table
    PropertiesService.getScriptProperties().setProperty('FS_SHIFT', String(shift - 1));
    SpreadsheetApp.flush();
    logWebsite_('📦 **Faction stock removed** by ' + (s.name || s.id) + ': ' + String(cur[1]) + ' for ' + String(cur[0]) + ' (was row ' + row + ')');
    return true;
  } finally { lock.releaseLock(); }
}

function stockMonthSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(STOCKM_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(STOCKM_SHEET_);
    sh.getRange('A:B').setNumberFormat('@');
    sh.getRange(1, 1, 1, 6).setValues([['Year', 'Month', 'Amount', 'Note', 'By', 'Updated (UTC)']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function stockMonthRead_() {
  var sh = stockMonthSheet_(), n = sh.getLastRow() - 1, out = [];
  if (n < 1) return out;
  sh.getRange(2, 1, n, 5).getValues().forEach(function (r, i) {
    var y = Number(String(r[0]).trim()), m = Number(String(r[1]).trim());
    if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12)) return;
    out.push({ row: i + 2, year: y, month: m, amount: Number(r[2]) || 0, note: String(r[3] || ''), by: String(r[4] || '') });
  });
  return out;
}

// yearly projection from FactionStocks A40:G59 (column C)
function stockYearTarget_(year) {
  var fs = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('FactionStocks'), t = 0;
  if (!fs) return 0;
  fs.getRange(40 + fsShift_(), 1, 20, 7).getValues().forEach(function (r) {
    if (Number(String(r[0]).trim()) === year) t = toNum_(r[2]);
  });
  return t;
}

function getStockMonthly(token, year) {
  requireTab_(requireSession_(token), 'factionStocks');
  var nowY = new Date().getUTCFullYear(), rows = stockMonthRead_(), ys = {};
  year = Number(year) || nowY;
  ys[nowY] = true; ys[year] = true;
  rows.forEach(function (x) { ys[x.year] = true; });
  var months = [], total = 0, m;
  for (m = 1; m <= 12; m++) months.push({ m: m, amount: null, note: '', by: '' });
  rows.forEach(function (x) {
    if (x.year === year) months[x.month - 1] = { m: x.month, amount: x.amount, note: x.note, by: x.by };
  });
  months.forEach(function (x) { if (x.amount != null) total += x.amount; });
  var target = stockYearTarget_(year);
  return {
    year: year, years: Object.keys(ys).map(Number).sort(function (a, b) { return b - a; }),
    months: months, total: Math.round(total), target: Math.round(target), monthlyTarget: Math.round(target / 12)
  };
}

function saveStockMonth(token, v) {
  var s = requireSession_(token);
  requireTab_(s, 'factionStocks');
  v = v || {};
  var y = Number(v.year), m = Number(v.month);
  if (!(y >= 2000 && y <= 2100) || !(m >= 1 && m <= 12)) throw new Error('Pick a valid month.');
  var blank = String(v.amount == null ? '' : v.amount).trim() === '';
  var amt = Math.round(Number(v.amount));
  if (!blank && !isFinite(amt)) throw new Error('Enter a number.');
  var note = String(v.note || '').trim().slice(0, 200);

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = stockMonthSheet_();
    var hit = stockMonthRead_().filter(function (x) { return x.year === y && x.month === m; })[0];
    if (blank) {
      if (hit) sh.deleteRow(hit.row);
    } else {
      var row = hit ? hit.row : sh.getLastRow() + 1;
      sh.getRange(row, 1, 1, 6).setValues([[String(y), String(m), amt, note, String(s.name || s.id), new Date().toISOString()]]);
    }
  } finally { lock.releaseLock(); }

  try { syncLedger_(); } catch (e) { Logger.log('ledger sync after stock save: ' + e.message); }
  logWebsite_('📦 **Stock earnings** ' + MONTH_NAMES[m - 1] + ' ' + y + ' ' + (blank ? 'cleared' : 'set to $' + amt.toLocaleString()) +
    ' by ' + (s.name || s.id) + (note ? ' (' + note + ')' : ''));
  return getStockMonthly(token, y);
}

// =====================================================================
// 13. LEADERS -> MEMBER ACTIVITY & ROLE REVIEW
// =====================================================================

var MA_LIST_LAST_ = 110;     // last row that can hold the member list

var MA_NOTLIST_ROW_ = 113;   // first row where missing members are written (row 112 is the heading)

function memberNameKey_(v) {
  var s = String(v == null ? '' : v).replace(/^'/, '').trim();
  if (s.indexOf('GMT') > -1 && (s.indexOf('Mar 06') > -1 || s.indexOf('Jun 03') > -1)) s = '6-3';
  return s.toLowerCase();
}

// Torn ID -> name, from the MemberActivity list and the live faction roster, cached 5 minutes
function nameMap_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('name_map');
  if (hit) return JSON.parse(hit);
  var map = {};
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
    if (sh && sh.getLastRow() > 1) {
      var last = Math.min(sh.getLastRow(), MA_LIST_LAST_);
      sh.getRange(2, 2, last - 1, 2).getDisplayValues().forEach(function (r) {
        var id = String(r[0]).replace(/^'/, '').trim(), nm = String(r[1]).replace(/^'/, '').trim();
        if (/^\d+$/.test(id) && nm) map[id] = nm;
      });
    }
  } catch (e) {}
  try {
    var resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true });
    var j = JSON.parse(resp.getContentText());
    if (!j.error && j.members) Object.keys(j.members).forEach(function (id) { if (j.members[id].name) map[id] = String(j.members[id].name); });
  } catch (e) {}
  cache.put('name_map', JSON.stringify(map), 300);
  return map;
}

function nameFor_(id, map) {
  id = String(id);
  if (map[id]) return map[id];
  var cache = CacheService.getScriptCache(), ck = 'nm_' + id, hit = cache.get(ck);
  if (hit) { map[id] = hit; return hit; }
  try {
    var resp = UrlFetchApp.fetch('https://api.torn.com/user/' + encodeURIComponent(id) + '?selections=basic&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true });
    var j = JSON.parse(resp.getContentText());
    if (j && j.name) { cache.put(ck, String(j.name), 21600); map[id] = String(j.name); return map[id]; }
  } catch (e) {}
  return 'Player ' + id;
}

function memberIdSet_() {
  var out = {};
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
    if (sh && sh.getLastRow() > 1) {
      var last = Math.min(sh.getLastRow(), MA_LIST_LAST_);
      sh.getRange(2, 2, last - 1, 1).getDisplayValues().forEach(function (r) {
        var id = String(r[0]).replace(/^'/, '').trim();
        if (/^\d+$/.test(id)) out[id] = true;
      });
    }
  } catch (e) {}
  return out;
}

function memberRoster_() {
  var out = { byKey: {}, list: [] };
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (!sh || sh.getLastRow() < 2) return out;
  var last = Math.min(sh.getLastRow(), MA_LIST_LAST_);
  sh.getRange(2, 2, last - 1, 2).getDisplayValues().forEach(function (r) {
    var id = String(r[0]).replace(/^'/, '').trim();
    if (!/^\d+$/.test(id)) return;
    var key = memberNameKey_(r[1]);
    if (!key) return;
    var nm = key === '6-3' ? '6-3' : String(r[1]).replace(/^'/, '').trim();
    var m = { id: id, name: nm, key: key };
    out.byKey[key] = m;
    out.list.push(m);
  });
  return out;
}

// Compares the live faction roster with columns B (Torn ID) and C (name) of MemberActivity
function findMembersNotInList_() {
  var key = PropertiesService.getScriptProperties().getProperty('TORN_API_KEY');
  var resp = UrlFetchApp.fetch(
    'https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(key),
    { muteHttpExceptions: true }
  );
  var j = JSON.parse(resp.getContentText());
  if (j.error) throw new Error('Torn: ' + (j.error.error || 'error'));

  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (!sheet) throw new Error("Sheet 'MemberActivity' not found.");

  var ids = {}, names = {};
  var last = Math.min(sheet.getLastRow(), MA_LIST_LAST_);
  if (last >= 2) {
    sheet.getRange(2, 2, last - 1, 2).getDisplayValues().forEach(function (r) {
      var id = String(r[0]).replace(/^'/, '').trim();
      var nm = memberNameKey_(r[1]);
      if (id) ids[id] = true;
      if (nm) names[nm] = true;
    });
  }

  var members = j.members || {};
  var missing = [];
  Object.keys(members).forEach(function (id) {
    var m = members[id];
    if (!ids[id] && !names[memberNameKey_(m.name)]) {
      missing.push({ id: id, name: String(m.name || ''), position: String(m.position || '') });
    }
  });
  missing.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });

  return {
    total: Object.keys(members).length,
    missing: missing,
    at: Utilities.formatDate(new Date(), 'UTC', 'd MMM HH:mm') + ' UTC'
  };
}

function bustRosterCaches_() {
  var c = CacheService.getScriptCache();
  c.remove('name_map');
  c.remove('notinlist');
  cacheBust_('mayear_' + new Date().getUTCFullYear());
}

function autoAddMembers_(dryRun) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  var res = findMembersNotInList_(), out = { added: [], full: false };
  if (!sh || !res.missing.length) return out;
  var vals = sh.getRange(2, 2, MA_LIST_LAST_ - 1, 2).getDisplayValues(), tpl = 0;
  for (var i = 0; i < vals.length; i++) {
    if (/^\d+$/.test(String(vals[i][0]).replace(/^'/, '').trim())) tpl = i + 2;
  }
  if (!tpl) throw new Error('No member row found to copy.');
  var blank = function (r) { var v = vals[r - 2]; return !String(v[0]).trim() && !String(v[1]).trim(); };
  var lastCol = Math.min(sh.getLastColumn(), VAULT_COL);
  var f = sh.getRange(tpl, 1, 1, lastCol).getFormulasR1C1()[0];
  var row = tpl + 1;
  for (var k = 0; k < res.missing.length; k++) {
    while (row <= MA_LIST_LAST_ && !blank(row)) row++;
    if (row > MA_LIST_LAST_) { out.full = true; break; }
    var m = res.missing[k];
    if (!dryRun) {
      var line = f.slice();
      line[1] = '';
      line[2] = '';
      if (line.length >= VAULT_COL) line[VAULT_COL - 1] = '';
      sh.getRange(row, 1, 1, lastCol).setFormulasR1C1([line]);
      sh.getRange(row, 2, 1, 2).setNumberFormat('@').setValues([[String(m.id), String(m.name)]]);
    }
    out.added.push(m.name + ' [' + m.id + '] row ' + row);
    row++;
  }
  if (!dryRun && out.added.length) { SpreadsheetApp.flush(); bustRosterCaches_(); }
  return out;
}

function syncMembersNotInList() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    if (String(props.getProperty('ROSTER_AUTOADD') || '').toLowerCase() === 'yes') {
      try {
        var a = autoAddMembers_(false);
        if (a.added.length) logWebsite_('👥 Added to the MemberActivity list:\n' + a.added.join('\n'));
        if (a.full) logWebsite_('⚠️ The MemberActivity list is full (rows 2 to ' + MA_LIST_LAST_ + '). Some members could not be added.');
      } catch (e) {
        Logger.log('autoAddMembers_ failed: ' + e.message);
        logWebsite_('⚠️ Adding new members to the list failed: ' + e.message);
      }
    }
    try { syncCrimeTypes(); } catch (e) { Logger.log('syncCrimeTypes failed: ' + e.message); }

    var res = findMembersNotInList_();
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
    var headRow = MA_NOTLIST_ROW_ - 1;
    var need = MA_NOTLIST_ROW_ + Math.max(res.missing.length, 1);
    if (sheet.getMaxRows() < need) sheet.insertRowsAfter(sheet.getMaxRows(), need - sheet.getMaxRows());

    var area = sheet.getRange(headRow, 2, sheet.getMaxRows() - headRow + 1, 3);
    area.clearContent();
    area.setNumberFormat('@');

    var out = [['Not on list: Torn ID', 'Name', 'Position']];
    if (res.missing.length) {
      res.missing.forEach(function (m) { out.push([String(m.id), String(m.name), String(m.position)]); });
    } else {
      out.push(['All ' + res.total + ' faction members are on the list', '', '']);
    }
    sheet.getRange(headRow, 2, out.length, 3).setValues(out);
    sheet.getRange(headRow, 2, 1, 3).setFontWeight('bold');

    props.setProperty('NOTLIST_LAST_SYNC', new Date().toISOString());
    return res;
  } finally {
    lock.releaseLock();
  }
}

function createNotInListTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncMembersNotInList') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncMembersNotInList').timeBased().everyDays(1).atHour(0).create();
}

function getMembersNotInList(token) {
  requireTab_(requireSession_(token), 'memberActivity');
  var cache = CacheService.getScriptCache();
  var hit = cache.get('notinlist');
  if (hit) return JSON.parse(hit);
  var res = findMembersNotInList_();
  cache.put('notinlist', JSON.stringify(res), 120);
  return res;
}

function refreshMembersNotInList(token) {
  requireTab_(requireSession_(token), 'memberActivity');
  var res = syncMembersNotInList();
  CacheService.getScriptCache().put('notinlist', JSON.stringify(res), 120);
  return res;
}

// Compares the MemberActivity list (columns B and C, rows 2 to MA_LIST_LAST_)
// with the live faction roster, in both directions.
function getRosterCheck(token, force) {
  requireTab_(requireSession_(token), 'memberActivity');
  var cache = CacheService.getScriptCache();
  if (!force) {
    var hit = cache.get('rostercheck');
    if (hit) return JSON.parse(hit);
  }

  var resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true });
  var j = JSON.parse(resp.getContentText());
  if (j.error) throw new Error('Torn: ' + (j.error.error || 'error'));

  var members = j.members || {}, rosterIds = {}, rosterNames = {};
  Object.keys(members).forEach(function (id) {
    rosterIds[id] = true;
    var k = memberNameKey_(members[id].name);
    if (k) rosterNames[k] = true;
  });

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (!sh) throw new Error("Sheet 'MemberActivity' not found.");

  var last = Math.min(sh.getLastRow(), MA_LIST_LAST_);
  var listedIds = {}, listedNames = {}, left = [], onSheet = 0;
  if (last >= 2) {
    sh.getRange(2, 2, last - 1, 2).getDisplayValues().forEach(function (r, i) {
      var id = String(r[0]).replace(/^'/, '').trim();
      var nm = String(r[1]).replace(/^'/, '').trim();
      if (!id && !nm) return;
      onSheet++;
      var key = memberNameKey_(nm);
      if (id) listedIds[id] = true;
      if (key) listedNames[key] = true;
      // with an ID, the ID decides; without one, fall back to the name
      var inFaction = id ? !!rosterIds[id] : (key ? !!rosterNames[key] : true);
      if (!inFaction) left.push({ row: i + 2, id: id, name: nm });
    });
  }

  var missing = [];
  Object.keys(members).forEach(function (id) {
    var m = members[id];
    if (!listedIds[id] && !listedNames[memberNameKey_(m.name)]) {
      missing.push({ id: id, name: String(m.name || ''), position: String(m.position || '') });
    }
  });
  missing.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });

  var out = {
    total: Object.keys(members).length,
    onSheet: onSheet,
    missing: missing,
    left: left,
    at: Utilities.formatDate(new Date(), 'UTC', 'd MMM HH:mm') + ' UTC'
  };
  cache.put('rostercheck', JSON.stringify(out), 120);
  return out;
}

function buildMemberYear_(year) {
  var now = new Date();
  var cur = now.getUTCFullYear() === year ? now.getUTCMonth() + 1 : 0;
  var arch = readArchive_(year), roster = memberRoster_(), live = null;
  var months = [], members = {};
  var z = function () { var a = []; for (var i = 0; i < 12; i++) a.push([0, 0, 0]); return a; };
  var ensure = function (id, name) {
    if (!members[id]) members[id] = { id: id, name: name, d: z() };
    return members[id];
  };
  roster.list.forEach(function (p) { ensure(p.id, p.name); });
  for (var m = 1; m <= 12; m++) {
    if (arch.byMonth[m]) {
      months.push({ m: m, source: 'archive' });
      Object.keys(arch.byMonth[m]).forEach(function (id) {
        var x = arch.byMonth[m][id];
        ensure(id, x.name).d[m - 1] = [x.h, round2_(x.r), round2_(x.l)];
      });
    } else if (cur && m <= cur) {
      if (!live) live = attackYearTotals_(year);
      var t = live[m] || {}, any = false;
      Object.keys(t).forEach(function (key) {
        var p = roster.byKey[key];
        if (!p) return;
        any = true;
        ensure(p.id, p.name).d[m - 1] = [t[key].h, round2_(t[key].r), round2_(t[key].l)];
      });
      months.push({ m: m, source: any ? 'live' : 'none' });
    } else {
      months.push({ m: m, source: 'none' });
    }
  }
  return {
    year: year, curMonth: cur, months: months,
    members: Object.keys(members).map(function (id) { return members[id]; }),
    updated: Utilities.formatDate(now, 'UTC', 'd MMM HH:mm') + ' UTC'
  };
}

function getMemberActivityYear(token, force) {
  requireTab_(requireSession_(token), 'memberActivity');
  var year = new Date().getUTCFullYear(), ck = 'mayear_' + year;
  if (!force) {
    var hit = cacheGetBig_(ck);
    if (hit) return JSON.parse(hit);
  }
  var out = buildMemberYear_(year);
  cachePutBig_(ck, JSON.stringify(out), 120);
  return out;
}

// Role review + end of year rewards (leaders only, tab key 'roleReview')
// Script Property (optional): EOY_XANAX_PRICE  (default 850000, same as your sheet)
var EOY_SHEET_ = 'EOYRewards';

var EOY_MODES_ = ['Split', 'All Xanax', 'All Cash'];

var ROLE_TIERS_ = ['F', 'Firewall', 'Attackers', 'Security', 'Hackers', 'CyberPunks', 'CyberControl']; // low to high

// Ranks that are not decided by hits. Add Support, Specialist, Masks etc. here if they are not hit based.
var ROLE_EXEMPT_ = ['leader', 'co-leader', 'co-lead3r', 'council', 'council-committee', 'operations'];

var ROLE_NEW_DAYS_ = 30;   // members newer than this get a NEW badge (their average is built from few days)

var ROLE_CC_DAYS_ = 365;   // days in the faction needed for CyberControl

// Torn ID -> { name, days, pos } from the live faction roster (cached 5 minutes)
function roleDaysMap_(force) {
  var cache = CacheService.getScriptCache(), ck = 'role_live_v3';
  if (!force) {
    var hit = cache.get(ck);
    if (hit) return JSON.parse(hit);
  }
  var resp = UrlFetchApp.fetch(
    'https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(tornKey_()),
    { muteHttpExceptions: true }
  );
  var j = JSON.parse(resp.getContentText());
  if (j.error || !j.members) {
    throw new Error('Could not load live faction members from Torn: ' + ((j.error && j.error.error) || 'empty response'));
  }
  var map = {};
  Object.keys(j.members).forEach(function (id) {
    var m = j.members[id];
    var d = Number(m.days_in_faction);
    map[id] = {
      name: String(m.name || '').trim(),
      days: isFinite(d) ? d : 0,
      pos: String(m.position || '').trim()
    };
  });
  if (Object.keys(map).length) cache.put(ck, JSON.stringify(map), 300);
  return map;
}

// Same rule as your sheet formula in column G
function roleFromAvg_(q) {
  return q > 5 ? 'CyberControl' : q > 4.5 ? 'CyberPunks' : q > 2 ? 'Hackers' : q > 1 ? 'Security' : q > 0.25 ? 'Attackers' : q > 0 ? 'Firewall' : 'F';
}

function eoyPrice_() {
  var p = Number(rollProp_('EOY_XANAX_PRICE', '850000'));
  return p > 0 ? p : 850000;
}

function eoySheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(EOY_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(EOY_SHEET_);
    sh.getRange('A:D').setNumberFormat('@');
    sh.getRange(1, 1, 1, 6).setValues([['Torn ID', 'Name', 'Mode', 'Paid', 'Updated (UTC)', 'By']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function eoyRead_() {
  var sh = eoySheet_(), out = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues().forEach(function (r, i) {
      var id = String(r[0]).replace(/^'/, '').trim();
      if (!id) return;
      out[id] = { row: i + 2, mode: EOY_MODES_.indexOf(r[2]) > -1 ? r[2] : 'Split', paid: String(r[3]).toLowerCase() === 'yes' };
    });
  }
  return out;
}

function eoyPayout_(xan, cash, mode, price) {
  var total = xan * price + cash;
  if (mode === 'All Xanax') return { xan: round2_(total / price), cash: 0, total: total };
  if (mode === 'All Cash') return { xan: 0, cash: Math.round(total), total: total };
  return { xan: round2_(xan), cash: Math.round(cash), total: total };
}

// Columns used on MemberActivity: B id, C name, F rank, G rank from hits, K days, L hits, Q avg hits/day, S EOY xanax, U EOY respect cash
// Roster, current rank, and days come live from Torn.
// Stats/payouts looked up from MemberActivity by Torn ID: B id, L hits, Q avg hits/day, S EOY xanax, U EOY respect cash.
function roleReviewBuild_(force) {
  var liveMap = roleDaysMap_(force); // live Torn members only
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (!sh) throw new Error("Sheet 'MemberActivity' not found.");

  var last = Math.min(sh.getLastRow(), MA_LIST_LAST_), price = eoyPrice_(), saved = eoyRead_();
  var tier = {};
  ROLE_TIERS_.forEach(function (t, i) { tier[t.toLowerCase()] = i; });

  // Index MemberActivity stats by Torn ID (ignores sheet ranks in F and formula text in G)
  var byId = {};
  if (last >= 3) {
    var n = last - 2;
    var ids = sh.getRange(3, 2, n, 1).getDisplayValues();   // B: Torn ID
    var num = sh.getRange(3, 11, n, 11).getValues();        // K to U
    for (var i = 0; i < n; i++) {
      var sid = String(ids[i][0]).replace(/^'/, '').trim();
      if (!/^\d+$/.test(sid)) continue;
      byId[sid] = {
        order: i,
        hits: toNum_(num[i][1]),
        avg: toNum_(num[i][6]),
        xan: toNum_(num[i][8]),
        cash: toNum_(num[i][10])
      };
    }
  }

  var members = Object.keys(liveMap).map(function (id) {
    var live = liveMap[id];
    var st = byId[id];
    var hasSheet = !!st;
    var avg = hasSheet ? st.avg : 0;
    var hits = hasSheet ? st.hits : 0;
    var xan = hasSheet ? st.xan : 0;
    var cash = hasSheet ? st.cash : 0;

    var rank = live.pos;                       // live from Torn
    var tenure = live.days;                    // live from Torn
    var should = roleFromAvg_(avg);            // formula calculated directly in code
    var capped = false;
    if (should.toLowerCase() === 'cybercontrol' && tenure < ROLE_CC_DAYS_) {
      should = 'CyberPunks';
      capped = true;
    }

    var rk = rank.toLowerCase(), sk = should.toLowerCase(), action;
    if (ROLE_EXEMPT_.indexOf(rk) > -1) action = 'leader';
    else if (!hasSheet || tier[rk] === undefined || tier[sk] === undefined) action = 'check';
    else if (tier[sk] > tier[rk]) action = 'promote';
    else if (tier[sk] < tier[rk]) action = 'demote';
    else action = 'ok';

    var sv = saved[id], mode = sv ? sv.mode : 'Split', pay = eoyPayout_(xan, cash, mode, price);
    return {
      _order: hasSheet ? st.order : 999999,
      id: id, name: live.name, rank: rank, should: action === 'leader' ? '—' : should, action: action,
      avg: avg, hits: hits, days: tenure, capped: capped,
      daysLeft: capped ? Math.max(0, ROLE_CC_DAYS_ - tenure) : 0,
      xan: round2_(xan), cash: Math.round(cash), total: Math.round(pay.total),
      mode: mode, paid: sv ? sv.paid : false, payXan: pay.xan, payCash: pay.cash
    };
  });

  members.sort(function (a, b) {
    if (a._order !== b._order) return a._order - b._order;
    return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
  });
  members.forEach(function (m) { delete m._order; });

  var count = function (a) { return members.filter(function (m) { return m.action === a; }).length; };
  return {
    members: members, price: price, newDays: ROLE_NEW_DAYS_,
    counts: { promote: count('promote'), demote: count('demote'), check: count('check') },
    updated: Utilities.formatDate(new Date(), 'UTC', 'd MMM HH:mm') + ' UTC'
  };
}

function getRoleReview(token, force) {
  requireTab_(requireSession_(token), 'roleReview');
  return roleReviewBuild_(!!force);
}

function eoyUpsert_(token, id, patch) {
  var s = requireSession_(token);
  requireTab_(s, 'roleReview');
  id = cleanId_(id);
  var who = memberRoster_().list.filter(function (m) { return m.id === id; })[0];
  if (!who) throw new Error('Member not found on the roster.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = eoySheet_(), cur = eoyRead_()[id];
    var mode = patch.mode !== undefined ? patch.mode : (cur ? cur.mode : 'Split');
    var paid = patch.paid !== undefined ? patch.paid : (cur ? cur.paid : false);
    var row = cur ? cur.row : sh.getLastRow() + 1;
    var rng = sh.getRange(row, 1, 1, 6);
    rng.setNumberFormat('@');
    rng.setValues([[id, who.name, mode, paid ? 'Yes' : '', new Date().toISOString(), String(s.name || s.id)]]);
  } finally { lock.releaseLock(); }
}

function setEoyMode(token, id, mode) {
  if (EOY_MODES_.indexOf(mode) === -1) throw new Error('Pick Split, All Xanax or All Cash.');
  eoyUpsert_(token, id, { mode: mode });
  return true;
}

function setEoyPaid(token, id, paid) {
  eoyUpsert_(token, id, { paid: !!paid });
  return true;
}

// Sends the promote / demote list to the leaders Discord channel
function postRoleChanges(token) {
  var s = requireSession_(token);
  requireTab_(s, 'roleReview');
  var r = roleReviewBuild_(true);
  var pick = function (a) { return r.members.filter(function (m) { return m.action === a; }).sort(function (x, y) { return y.avg - x.avg; }); };
  var up = pick('promote'), dn = pick('demote'), ck = pick('check');
  if (!up.length && !dn.length && !ck.length) return { ok: false, reason: 'No role changes needed.' };
  var line = function (m) { return '• ' + m.name + ': ' + m.rank + ' → ' + m.should + ' (' + m.avg.toFixed(2) + ' hits/day' + (m.capped ? ', CyberControl hits but ' + m.daysLeft + ' days short of 1 year' : '') + (m.days < ROLE_NEW_DAYS_ ? ', new' : '') + ')'; };
  var lines = ['📋 **Role changes needed** (sent by ' + (s.name || s.id) + ')'];
  if (up.length) { lines.push('', '⬆️ **Promote**'); up.forEach(function (m) { lines.push(line(m)); }); }
  if (dn.length) { lines.push('', '⬇️ **Demote**'); dn.forEach(function (m) { lines.push(line(m)); }); }
  if (ck.length) { lines.push('', '⚠️ **Check rank** (not in the hit tiers)'); ck.forEach(function (m) { lines.push(m.name + ': ' + (m.rank || 'blank')); }); }
  var msgs = [], cur = '';
  lines.forEach(function (l) {
    if ((cur + '\n' + l).length > 1800) { msgs.push(cur); cur = l; } else cur = cur ? cur + '\n' + l : l;
  });
  if (cur) msgs.push(cur);
  var bad = null;
  msgs.forEach(function (m) { var x = logWebsite_(m); if (!x.ok && !bad) bad = x.reason; });
    return bad ? { ok: false, reason: bad } : { ok: true, sent: msgs.length };
}

// =====================================================================
// 14. LEADERS -> ORGANISED CRIMES
// =====================================================================

const CRIMES_SHEET = 'Crimes';

const CRIME_ITEMS_SHEET = 'CrimeItems';

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// 0-based column indexes (A = 0)
const COL = {
  ID: 0, NAME: 1, STATUS: 2, INITIATED: 3, EXECUTED: 4,
  RESPECT: 5, MONEY: 6, ITEMS: 7,
  SLOT_START: 8,          // Slot 1 ID; each slot = ID, Name, PassRate (3 cols)
  LEVEL: 26,              // AA
  PAID_OUT: 27,           // AB
  AVG_CSR: 28,            // AC
  RESPECT_DAY: 29,        // AD
  TEAM_COUNT: 30,         // AE
  TEAM_SHARE: 31,         // AF
  INDIVIDUAL_PAY: 32,     // AG
  FACTION_SHARE: 33,      // AH
  EQUIP_COST: 34,         // AI
  EQUIP_AFTER_CUT: 35,    // AJ
  PCT_FACTION: 36         // AK
};

// CrimeData layout (from the lookups in Crimes): B name, C level, H materials text, I equipment cost.
// If your columns differ, change the two numbers below.
var CD_MAT_COL_ = 8;            // H

var CD_COST_COL_ = 9;           // I

var CD_COUNT_REUSABLE_ = false; // false = only items that get used up count as materials

// Normalises names: collapses any whitespace (including non-breaking spaces), trims, lowercases
function itemKey_(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
}

// Parses "2x Ruby, Sapphire" (or "Item #123") and sums the prices from the price map
function getMaterialCost_(materialText, itemPriceMap) {
  if (!materialText || materialText === 'None') return 0;
  let totalCost = 0;
  String(materialText).split(/[,:]/).forEach(part => {
    part = part.trim();
    if (!part) return;
    const qtyMatch = part.match(/^(\d+)\s*x\s*/i);
    const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : 1;
    const key = itemKey_(part.replace(/^\d+\s*x\s*/i, ''));
    totalCost += (itemPriceMap[key] || 0) * qty;
  });
  return totalCost;
}

function parseDate_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return v;
  const s = String(v || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function getCrimeDate_(row) {
  return parseDate_(row[COL.EXECUTED]) || parseDate_(row[COL.INITIATED]);
}

function isFailure_(status) {
  const s = String(status || '').toLowerCase();
  return s.includes('fail') || s.includes('critical') || s.includes('loss');
}

function normRate_(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(String(v).replace('%', ''));
  if (isNaN(n)) return null;
  return n > 1 ? n / 100 : n;
}

function getSlots_(row) {
  const slots = [];
  for (let s = 0; s < 6; s++) {
    const base = COL.SLOT_START + (s * 3);
    const name = String(row[base + 1] || '').trim();
    if (!name) continue;
    slots.push({
      slot: s + 1,
      id: row[base],
      name: name,
      rate: normRate_(row[base + 2])
    });
  }
  return slots;
}

function getCrimeRows_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CRIMES_SHEET);
  if (!sheet) return null;
  const data = sheet.getDataRange().getValues();
  return data.slice(1).filter(r => String(r[COL.NAME] || '').trim() !== '');
}

// Reads only the Crimes columns the dashboard needs (A to H, AH, AI) instead of all ~37 columns.
// Rows come back with the same indexes as getCrimeRows_(), so COL.* still works.
function getCrimeLite_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CRIMES_SHEET);
  if (!sh) return null;
  var last = sh.getLastRow();
  if (last < 2) return [];
  var n = last - 1;
  var a = sh.getRange(2, 1, n, 8).getValues();
  var b = sh.getRange(2, 34, n, 2).getValues();     // AH faction share, AI equipment cost
  var out = [];
  for (var i = 0; i < n; i++) {
    if (String(a[i][COL.NAME] || '').trim() === '') continue;
    var row = new Array(37);
    for (var j = 0; j < 8; j++) row[j] = a[i][j];
    row[COL.FACTION_SHARE] = b[i][0];
    row[COL.EQUIP_COST] = b[i][1];
    out.push(row);
  }
  return out;
}

// Item name -> price, and also "item #ID" -> price, so unresolved "Item #123" rewards still get priced
function getItemPriceMap_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('CrimeItems');
  const priceMap = {};
  if (!sheet || sheet.getLastRow() < 2) return priceMap;

  const cols = Math.max(3, Math.min(5, sheet.getLastColumn()));
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, cols).getValues();
  data.forEach(row => {
    const id = String(row[0] == null ? '' : row[0]).trim();
    const name = itemKey_(row[1]);
    if (!name) return;
    const used = parseFloat(row[2]) || 0;
    const market = parseFloat(row[3]) || 0;
    const npc = parseFloat(row[4]) || 0;
    const price = used > 0 ? used : (market > 0 ? market : npc);
    if (!(name in priceMap) || price > priceMap[name]) priceMap[name] = price;
    if (id) priceMap['item #' + id] = price;
  });
  return priceMap;
}

// Reward item prices: market value, but NPC sell price when market value is over 25m
function getRewardPriceMap_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CrimeItems');
  const map = {};
  if (!sheet || sheet.getLastRow() < 2) return map;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues().forEach(row => {
    const id = String(row[0] == null ? '' : row[0]).trim();
    const name = itemKey_(row[1]);
    if (!name) return;
    const mv = parseFloat(row[3]) || 0;
    const npc = parseFloat(row[4]) || 0;
    let price = mv;
    if (mv > 25000000 || mv <= 0) price = npc > 0 ? npc : mv;
    if (!(name in map) || price > map[name]) map[name] = price;
    if (id) map['item #' + id] = price;
  });
  return map;
}

function itemNameById_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CRIME_ITEMS_SHEET), m = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
      var id = String(r[0]).trim(), nm = String(r[1]).trim();
      if (id && nm) m[id] = nm;
    });
  }
  return m;
}

// "2x Name, Name" from the item each slot of the crime needs
function crimeMaterialText_(c, names) {
  var slots = Array.isArray(c.slots) ? c.slots : Object.values(c.slots || {}), count = {};
  slots.forEach(function (s) {
    var r = s && (s.item_requirement || s.itemRequirement);
    if (!r) return;
    var id = String(typeof r === 'object' ? (r.id != null ? r.id : r.item_id) : r).trim();
    if (!/^\d+$/.test(id)) return;
    if (typeof r === 'object' && r.is_reusable && !CD_COUNT_REUSABLE_) return;
    var nm = names[id];
    if (!nm) return;
    count[nm] = (count[nm] || 0) + 1;
  });
  return Object.keys(count).sort().map(function (n) { return count[n] > 1 ? count[n] + 'x ' + n : n; }).join(', ');
}

function importAllTornItems() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const TORN_API_KEY = scriptProperties.getProperty("TORN_API_KEY");
  if (!TORN_API_KEY) { Logger.log("CRITICAL ERROR: TORN_API_KEY is missing from Script Properties."); return; }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CRIME_ITEMS_SHEET);
  if (!sheet) sheet = ss.insertSheet(CRIME_ITEMS_SHEET);

  const url = `https://api.torn.com/torn/?selections=items&key=${TORN_API_KEY}`;
  try {
    const json = JSON.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
    if (json.error) { Logger.log("Torn API Error: " + JSON.stringify(json.error)); return; }
    const items = json.items;
    if (!items) return;

    let rows = [];
    for (let id in items) {
      const mv = Number(items[id].market_value) || 0;
      const sp = Number(items[id].sell_price) || 0;
      // column C is what everything else reads: market value, or the NPC sell price when the market value is 0
      rows.push([id, items[id].name || "Unknown", mv > 0 ? mv : sp, mv, sp]);
    }
    rows.sort((a, b) => parseInt(a[0]) - parseInt(b[0]));

    sheet.clear();
    sheet.getRange("A1:E1").setValues([["Item ID", "Item Name", "Value used", "Market Value", "NPC Sell Price"]]);
    if (rows.length > 0) {
      sheet.getRange(2, 1, rows.length, 5).setValues(rows);
      Logger.log(`Synced ${rows.length} items into CrimeItems (market value, else NPC sell price).`);
    }
  } catch (error) {
    Logger.log("Error importing items: " + error.toString());
  }
}

function syncCrimeTypes() {
  var cd = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CrimeData');
  if (!cd) return [];
  var width = Math.max(CD_MAT_COL_, CD_COST_COL_), known = {};
  if (cd.getLastRow() > 1) {
    cd.getRange(2, 1, cd.getLastRow() - 1, width).getValues().forEach(function (r, i) {
      var n = String(r[1]).trim().toLowerCase();
      if (n) known[n] = { row: i + 2, mat: String(r[CD_MAT_COL_ - 1] || '').trim(), cost: r[CD_COST_COL_ - 1] };
    });
  }
  var names = itemNameById_(), prices = getItemPriceMap_();
  var opts = { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true };
  var found = {};
  ['active', 'completed'].forEach(function (cat) {
    try {
      var j = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/v2/faction/crimes?cat=' + cat, opts).getContentText());
      var list = j.crimes || j.data || [];
      if (!Array.isArray(list)) list = Object.keys(list).map(function (k) { return list[k]; });
      list.forEach(function (c) {
        var n = String(c.name || c.title || '').trim();
        if (!n) return;
        var k = n.toLowerCase(), mat = crimeMaterialText_(c, names);
        if (!found[k]) found[k] = { name: n, level: Number(c.difficulty) || '', mat: mat };
        else if (!found[k].mat && mat) found[k].mat = mat;
      });
    } catch (e) { Logger.log('syncCrimeTypes ' + cat + ': ' + e.message); }
  });

  var notes = [];
  Object.keys(found).forEach(function (k) {
    var f = found[k], kn = known[k], cost = f.mat ? getMaterialCost_(f.mat, prices) : 0;
    if (!kn) {
      var row = cd.getLastRow() + 1;
      cd.getRange(row, 2, 1, 2).setValues([[f.name, f.level]]);
      if (f.mat) cd.getRange(row, CD_MAT_COL_).setValue(f.mat);
      if (cost > 0) cd.getRange(row, CD_COST_COL_).setValue(cost);
      notes.push('🆕 **' + f.name + '**' + (f.level ? ' (level ' + f.level + ')' : '') + ': ' +
        (f.mat ? 'materials ' + f.mat + ', est. cost $' + Math.round(cost).toLocaleString() : 'no consumable materials found'));
    } else if (f.mat && (!kn.mat || kn.mat.toLowerCase() === 'none')) {
      cd.getRange(kn.row, CD_MAT_COL_).setValue(f.mat);
      if ((kn.cost === '' || kn.cost == null) && cost > 0) cd.getRange(kn.row, CD_COST_COL_).setValue(cost);
      notes.push('🧰 Materials filled for **' + f.name + '**: ' + f.mat);
    }
  });
  if (notes.length) logWebsite_('Organised crime types updated in CrimeData:\n' + notes.join('\n'));
  return notes;
}

function fetchFactionCrimes() {
  importAllTornItems();
  try { syncCrimeTypes(); } catch (e) { Logger.log('syncCrimeTypes: ' + e.message); }

  const scriptProperties = PropertiesService.getScriptProperties();
  const TORN_API_KEY = scriptProperties.getProperty("TORN_API_KEY");
  
  if (!TORN_API_KEY) {
    Logger.log("CRITICAL ERROR: TORN_API_KEY is missing from Script Properties.");
    return;
  }
  
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const crimesSheet = ss.getSheetByName(CRIMES_SHEET);
  if (!crimesSheet) return;
  
  const itemNameMap = {};
  const crimeItemsSheet = ss.getSheetByName(CRIME_ITEMS_SHEET);
  if (crimeItemsSheet && crimeItemsSheet.getLastRow() > 1) {
    const itemData = crimeItemsSheet.getRange(2, 1, crimeItemsSheet.getLastRow() - 1, 2).getValues();
    itemData.forEach(row => {
      const id = row[0] ? row[0].toString().trim() : "";
      const name = row[1] ? row[1].toString().trim() : "";
      if (id && name) itemNameMap[id] = name;
    });
  }
  
  let passRateCache = {};
  try {
    const savedCache = scriptProperties.getProperty("OC_PASSRATE_CACHE");
    if (savedCache) passRateCache = JSON.parse(savedCache);
  } catch (e) {}
  
  const options = {
    method: "get",
    headers: { "Authorization": "ApiKey " + TORN_API_KEY },
    muteHttpExceptions: true
  };
  
  try {
    const activeUrl = `https://api.torn.com/v2/faction/crimes?cat=active`;
    const activeResp = UrlFetchApp.fetch(activeUrl, options);
    const activeJson = JSON.parse(activeResp.getContentText());
    
    if (!activeJson.error) {
      const activeCrimes = activeJson.crimes || activeJson.data || activeJson;
      const activeList = Array.isArray(activeCrimes) ? activeCrimes : Object.keys(activeCrimes).map(k => activeCrimes[k]);
      
      activeList.forEach(crime => {
        const cId = (crime.id || "").toString().trim();
        if (cId && crime.slots) {
          const slots = Array.isArray(crime.slots) ? crime.slots : Object.values(crime.slots);
          slots.forEach(slot => {
            let uId = slot.user_id || slot.id || (slot.user && slot.user.id) || slot.user || "";
            uId = uId.toString().trim();
            
            let rate = slot.pass_rate !== undefined ? slot.pass_rate :
                       slot.success_rate !== undefined ? slot.success_rate :
                       slot.chance !== undefined ? slot.chance :
                       slot.cpr !== undefined ? slot.cpr : slot.progress;
            
            if (cId && uId && rate !== undefined) {
              passRateCache[`${cId}_${uId}`] = rate;
            }
          });
        }
      });
      scriptProperties.setProperty("OC_PASSRATE_CACHE", JSON.stringify(passRateCache));
    }
  } catch (e) {}
  
  const memberMap = new Map();
  const memberSheet = ss.getSheetByName("MemberActivity");
  if (memberSheet && memberSheet.getLastRow() > 1) {
    const memberData = memberSheet.getRange(2, 1, memberSheet.getLastRow() - 1, 3).getValues();
    memberData.forEach(row => {
      const id = row[1] ? row[1].toString().trim() : "";
      const name = row[2] ? row[2].toString().trim() : "";
      if (id && name) memberMap.set(id, name);
    });
  }
  
  let existingIds = new Set();
  const lastRow = crimesSheet.getLastRow();
  if (lastRow >= 3) {
    const ids = crimesSheet.getRange(3, 1, lastRow - 2, 1).getValues();
    ids.forEach(row => {
      if (row[0]) existingIds.add(row[0].toString().trim());
    });
  }
  
  const completedUrl = `https://api.torn.com/v2/faction/crimes?cat=completed`;
  try {
    const response = UrlFetchApp.fetch(completedUrl, options);
    const json = JSON.parse(response.getContentText());
    if (json.error) return;
    
    const crimes = json.crimes || json.data || json;
    if (!crimes) return;
    
    let rawRows = [];
    const MAX_SLOTS = 6;
    const crimeList = Array.isArray(crimes) ? crimes : Object.keys(crimes).map(k => crimes[k]);
    
    crimeList.forEach(crime => {
      const crimeId = (crime.id || "").toString().trim();
      if (crimeId && !existingIds.has(crimeId)) {
        let respect = crime.rewards?.respect || 0;
        let money = crime.rewards?.money || crime.rewards?.cash || 0;
        let itemsList = [];
        
        if (crime.rewards?.items && Array.isArray(crime.rewards.items)) {
          itemsList = crime.rewards.items.map(item => {
            const qty = item.quantity || item.amount || item.qty || 1;
            const rawId = (item.id || item.item_id || item.numeric_id || "").toString().trim();
            const resolvedItemName = item.name || item.title || (item.item && (item.item.name || item.item.title)) || itemNameMap[rawId] || `Item #${rawId || 'Unknown'}`;
            return qty > 1 ? `${qty}x ${resolvedItemName}` : resolvedItemName;
          });
        }
        
        let slotColumns = [];
        if (crime.slots) {
          const slotsArray = Array.isArray(crime.slots) ? crime.slots : Object.values(crime.slots);
          slotsArray.forEach(slot => {
            let id = slot.user_id || slot.id || (slot.user && slot.user.id) || (typeof slot.user !== "object" ? slot.user : "") || "";
            id = id.toString().trim();
            let apiName = (typeof slot.user === "object" ? slot.user.name || slot.user.username : "") || slot.name || "";
            
            let passRate = passRateCache[`${crimeId}_${id}`] ?? slot.pass_rate ?? slot.success_rate ?? slot.chance ?? slot.cpr ?? slot.progress ?? "";
            let resolvedName = memberMap.get(id) || apiName || "Unknown";
            
            slotColumns.push(id ? "'" + id : "", resolvedName ? "'" + resolvedName : "", passRate);
          });
        }
        
        while (slotColumns.length < MAX_SLOTS * 3) {
          slotColumns.push("", "", "");
        }
        if (slotColumns.length > MAX_SLOTS * 3) {
          slotColumns = slotColumns.slice(0, MAX_SLOTS * 3);
        }
        
        let baseRow = [
          crimeId,
          crime.name || crime.title || "Unknown Crime",
          crime.status || crime.state || "Unknown",
          parseUTCDate(crime.initiated_at || crime.created_at),
          parseUTCDate(crime.executed_at || crime.ready_at),
          respect,
          money,
          itemsList.join(", ") || "None"
        ];
        
        rawRows.push(baseRow.concat(slotColumns));
      }
    });
    
if (rawRows.length > 0) {
      rawRows.sort((a, b) => new Date(b[4]).getTime() - new Date(a[4]).getTime());

            const rewardPrices = getRewardPriceMap_();

      let newRows = rawRows.map((baseWithSlots, i) => {
        const r = 3 + i;
        const itemVal = Math.round(getMaterialCost_(String(baseWithSlots[7] || ''), rewardPrices));
        if (itemVal > 0) baseWithSlots[6] = (Number(baseWithSlots[6]) || 0) + itemVal;   // column G
        const colAA = `=vlookup(B${r},CrimeData!$B:$D,2,0)`;
        const colAB = `=IF(UPPER(TRIM(C${r}))="FAILURE", "No", IF(AND(UPPER(TRIM(C${r}))="SUCCESSFUL", G${r}>1), "Yes", IF(AND(UPPER(TRIM(C${r}))="SUCCESSFUL", G${r}=0, H${r}<>"", UPPER(TRIM(H${r}))<>"NONE"), "Action", IF(AND(UPPER(TRIM(C${r}))="SUCCESSFUL", G${r}=0, OR(H${r}="", UPPER(TRIM(H${r}))="NONE")), "Ongoing", ""))))`;
        const colAC = "";
        const colAD = `=F${r}/AE${r}`;
        const colAE = `=COUNTA(UNIQUE(FILTER(I${r}:T${r}, ISTEXT(I${r}:T${r})), TRUE))/2`;
        const colAF = `=sum(G${r}-AH${r})`;
        const colAG = `=sum(AF${r}/AE${r})`;
        const colAH = `=G${r}*0.25`;
        const colAI = `=IFERROR(vlookup(B${r},CrimeData!$B:$I,8,0),)`;
        const colAJ = `=sum(AH${r}-AI${r})`;
        const colAK = "";

        return baseWithSlots.concat([colAA, colAB, colAC, colAD, colAE, colAF, colAG, colAH, colAI, colAJ, colAK]);
      });

      crimesSheet.insertRows(3, newRows.length);
      crimesSheet.getRange(3, 1, newRows.length, newRows[0].length).setValues(newRows);
      Logger.log(`Successfully inserted ${newRows.length} completed OC rows directly from API.`);
    } else {
      Logger.log('No new completed OC rows to add.');
    }
      } catch (error) {
    Logger.log("Error in fetchFactionCrimes: " + error.toString());
  }
}

function getDashboardData(token, selectedSelection) {
  requireTab_(requireSession_(token), 'organisedCrimes');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const crimeDataSheet = ss.getSheetByName('CrimeData');
  const itemPriceMap = getItemPriceMap_();

  const selection = String(selectedSelection || '').trim();
  let targetMonthIdx = null;

    const yMatch = selection.match(/\b(20\d{2})\b/);
  const YEAR = yMatch ? Number(yMatch[1]) : new Date().getFullYear();

  if (!(/^\d{4}$/.test(selection) || selection.toLowerCase() === 'ytd' || selection === '')) {
    const matched = MONTH_NAMES.findIndex(m => selection.toLowerCase().includes(m.toLowerCase()));
    targetMonthIdx = matched >= 0 ? matched : new Date().getMonth();
  }

  const crimeRaw = crimeDataSheet ? crimeDataSheet.getDataRange().getValues() : [];
  const crimeConfigMap = {};
  for (let i = 1; i < crimeRaw.length; i++) {
    const name = String(crimeRaw[i][1] || '').trim();
    if (name) {
      crimeConfigMap[name.toLowerCase()] = {
        materialsText: String(crimeRaw[i][7] || 'None').trim()
      };
    }
  }

  const rows = getCrimeRows_() || [];

  let totalRespect = 0, memberTotal = 0, factionTotal = 0;
  let equipmentCost = 0, equipmentCostAfterCut = 0;

  const counts = {}, successCounts = {}, failureCounts = {};
  const cashRewards = {}, costs = {}, levelsMap = {};
  const materialTotals = {};
  const weeklyMaterialTotals = { "Week 1": {}, "Week 2": {}, "Week 3": {}, "Week 4": {}, "Week 5": {} };

  rows.forEach(row => {
    const d = getCrimeDate_(row);
    if (!d || d.getFullYear() !== YEAR) return;
    if (targetMonthIdx !== null && d.getMonth() !== targetMonthIdx) return;

    const crime = String(row[COL.NAME]).trim();
    const failed = isFailure_(row[COL.STATUS]);

    counts[crime] = (counts[crime] || 0) + 1;
    if (failed) failureCounts[crime] = (failureCounts[crime] || 0) + 1;
    else successCounts[crime] = (successCounts[crime] || 0) + 1;

    cashRewards[crime] = (cashRewards[crime] || 0) + toNum_(row[COL.MONEY]);
    costs[crime] = (costs[crime] || 0) + toNum_(row[COL.EQUIP_COST]);

    const lvl = String(row[COL.LEVEL] || '').trim();
    if (lvl) levelsMap[crime.toLowerCase()] = lvl;

    totalRespect += toNum_(row[COL.RESPECT]);
    memberTotal += toNum_(row[COL.TEAM_SHARE]);
    factionTotal += toNum_(row[COL.FACTION_SHARE]);
    equipmentCost += toNum_(row[COL.EQUIP_COST]);
    equipmentCostAfterCut += toNum_(row[COL.EQUIP_AFTER_CUT]);

    const material = (crimeConfigMap[crime.toLowerCase()] || {}).materialsText;
    if (material && material !== 'None') {
      const weekKey = `Week ${Math.min(Math.ceil(d.getDate() / 7), 5)}`;
      materialTotals[material] = (materialTotals[material] || 0) + 1;
      weeklyMaterialTotals[weekKey][material] = (weeklyMaterialTotals[weekKey][material] || 0) + 1;
    }
  });

  let totalDaysInTarget;
  if (targetMonthIdx !== null) {
    totalDaysInTarget = new Date(YEAR, targetMonthIdx + 1, 0).getDate();
  } else {
    const now = new Date();
    const end = now.getFullYear() === YEAR ? now : new Date(YEAR, 11, 31);
    totalDaysInTarget = Math.max(1, Math.ceil((end - new Date(YEAR, 0, 1)) / 86400000) + 1);
  }
  const respectPerDay = totalDaysInTarget > 0 ? totalRespect / totalDaysInTarget : 0;

  let grandTotalCount = 0, grandTotalCash = 0, grandTotalCost = 0;

  const breakdown = Object.keys(counts).map(crime => {
    const count = counts[crime];
    const failures = failureCounts[crime] || 0;
    const successes = successCounts[crime] || 0;
    const lvl = levelsMap[crime.toLowerCase()];

    grandTotalCount += count;
    grandTotalCash += cashRewards[crime] || 0;
    grandTotalCost += costs[crime] || 0;

    return {
      crimeName: escH_(crime) + (lvl ? ` (Level ${escH_(lvl)})` : ''),
      count: count,
      successRate: ((successes / count) * 100).toFixed(1),
      failRate: ((failures / count) * 100).toFixed(1),
      cashReward: cashRewards[crime] || 0,
      cost: costs[crime] || 0
    };
  });

  const restockList = Object.keys(materialTotals).map(mat => {
    const qty = materialTotals[mat];
    const costPerUnit = getMaterialCost_(mat, itemPriceMap);
    return {
      material: escH_(mat),
      totalNeeded: qty,
      unitPrice: costPerUnit,
      totalEstCost: qty * costPerUnit
    };
  });

  const weeklyRestockList = [];
  Object.keys(weeklyMaterialTotals).forEach(week => {
    Object.keys(weeklyMaterialTotals[week]).forEach(mat => {
      const qty = weeklyMaterialTotals[week][mat];
      const costPerUnit = getMaterialCost_(mat, itemPriceMap);
      weeklyRestockList.push({ 
        week: week, 
        material: mat, 
        totalNeeded: qty,
        unitPrice: costPerUnit,
        totalEstCost: qty * costPerUnit 
      });
    });
  });

  return {
    totalCrime: grandTotalCount,
    totalRespect: totalRespect,
    memberTotal: memberTotal,
    factionTotal: factionTotal,
    equipmentCost: equipmentCost,
    equipmentCostAfterCut: equipmentCostAfterCut,
    respectPerDay: respectPerDay.toFixed(2),
    breakdown: breakdown,
    totals: { count: grandTotalCount, cashReward: grandTotalCash, cost: grandTotalCost },
    restockList: restockList,
    weeklyRestockList: weeklyRestockList
  };
}

function getMemberCrimeFitData(token) {
  requireTab_(requireSession_(token), 'organisedCrimes');
  const rows = getCrimeRows_();
  if (rows === null) return { error: "Sheet 'Crimes' not found." };

  const members = [];
  rows.forEach(row => {
    const level = parseInt(row[COL.LEVEL]) || 0;
    if (level < 7 || level > 10) return;

    const d = getCrimeDate_(row);
    const dateText = d ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd/MM/yyyy') : '';

    const players = getSlots_(row).map(s => {
      const rate = s.rate !== null ? (s.rate * 100).toFixed(0) + '%' : 'N/A';
      return `(${rate} / <b>${escH_(s.name)}</b> / Slot ${s.slot})`;
    });

    members.push({
      name: `Level ${level}`,
      level: escH_(String(row[COL.NAME]).trim()),
      role: escH_(String(row[COL.STATUS] || '').trim()),
      recommendation: players.length ? players.join("<br>") : "No players assigned",
      status: `Date: ${dateText}<br>Respect: ${escH_(row[COL.RESPECT])}`
    });
  });

  return { members: members };
}

function getOptimalLevel8Teams(token) {
  requireTab_(requireSession_(token), 'organisedCrimes');
  const rows = getCrimeRows_();
  if (rows === null) return { error: "Sheet 'Crimes' not found." };

  const stats = {};

  rows.forEach(row => {
    const level = parseInt(row[COL.LEVEL]) || 0;
    if (level < 7 || level > 10) return;

    const key = `${escH_(String(row[COL.NAME]).trim())} (Lvl ${level})`;
    if (!stats[key]) stats[key] = { slots: {} };

    getSlots_(row).forEach(s => {
      if (s.rate === null) return;
      const slotKey = `Slot ${s.slot}`;
      if (!stats[key].slots[slotKey]) stats[key].slots[slotKey] = {};
      if (!stats[key].slots[slotKey][s.name]) stats[key].slots[slotKey][s.name] = [];
      stats[key].slots[slotKey][s.name].push(s.rate);
    });
  });

  const optimalTeams = [];

  Object.keys(stats).forEach(crime => {
    const slotKeys = Object.keys(stats[crime].slots).sort();

    const sorted = {};
    slotKeys.forEach(sk => {
      sorted[sk] = Object.keys(stats[crime].slots[sk]).map(player => {
        const rates = stats[crime].slots[sk][player];
        return { player: player, avg: rates.reduce((a, b) => a + b, 0) / rates.length };
      }).sort((a, b) => b.avg - a.avg);
    });

    for (let scenario = 1; scenario <= 4; scenario++) {
      const picked = new Set();
      const shift = scenario - 1;
      const out = [];

      slotKeys.forEach(sk => {
        const cands = sorted[sk];
        if (!cands.length) { out.push(`<b>${sk}</b>: No data available`); return; }

        let chosen = null;
        for (let c = 0; c < cands.length; c++) {
          const cand = cands[(c + shift) % cands.length];
          if (!picked.has(cand.player)) { chosen = cand; break; }
        }
        if (chosen) picked.add(chosen.player);
        else chosen = cands[0];

        out.push(`<b>${sk}</b>: ${escH_(chosen.player)} (${(chosen.avg * 100).toFixed(1)}%)`);
      });

      optimalTeams.push({
        crimeName: `${crime} — Scenario ${scenario}`,
        recommendedTeam: out.length ? out.join("<br>") : "Insufficient data to build a team"
      });
    }
  });

  return { optimalTeams: optimalTeams };
}

// =====================================================================
// 15. LEADERS -> PAST YEARS & AUTOMATED ROLLOVER
// =====================================================================

var ROLL_ARCHIVE_ = 'MonthlyArchive';

var ROLL_FORMULAS_ = 'MonthFormulas';

var ROLL_SUMMARY_ = 'YearSummary';

var ARCHIVE_HEAD_ = ['Year', 'Month', 'Torn ID', 'Name', 'Hits', 'Respect gained', 'Respect lost', 'Respect (no bonus)', 'Archived (UTC)'];

var SUMMARY_HEAD_ = ['Year', 'Respect at start', 'Respect at end', 'Respect gained', 'Hits', 'Hit respect', 'Respect lost',
  'OC crimes', 'OC failed', 'OC respect', 'Chains', 'Chain hits', 'Chain respect', 'Races', 'Top contributors (JSON)', 'Written (UTC)'];

function getFactionOverviewYearsData(token, selectedFilter) {
  requireTab_(requireSession_(token), 'pastYears');
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("FactionOverview.Years");
  if (!sheet) return { error: "Sheet 'FactionOverview.Years' not found" };

  var rows = sheet.getDataRange().getValues();
  if (rows.length === 0) return { headers: [], rows: [] };

  var headers = rows[0];
  var dataRows = rows.slice(1);

  if (selectedFilter && selectedFilter !== "All") {
    dataRows = dataRows.filter(function(row) {
      return row[0] == selectedFilter;
    });
  }

  return {
    headers: escGrid_([headers])[0],
    rows: escGrid_(dataRows)
  };
}

function getMemberActivityOverviewYearsData(token) {
  requireTab_(requireSession_(token), 'pastYears');
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    // Double check your sheet tab name matches one of these two exactly
    var sheet = ss.getSheetByName("MemberActivity.Year") || ss.getSheetByName("MemberActivity.Year");
    
    if (!sheet) {
      return { error: "Sheet 'MemberActivityYears' or 'MemberActivity' not found." };
    }
    
    // getDisplayValues prevents formatting/date conversion bugs
    var rows = sheet.getDataRange().getDisplayValues();
    return { rows: escGrid_(rows) };
  } catch (e) {
    return { error: e.message };
  }
}

function getOrganisedCrimeYearsData(token) {
  requireTab_(requireSession_(token), 'pastYears');
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    // Checks for 'OrganisedCrimeYears' or falls back to 'Organised Crime'
    var sheet = ss.getSheetByName("OrganisedCrime.Year") || ss.getSheetByName("Organised Crime") || ss.getSheetByName("OC");
    
    if (!sheet) {
      return { error: "Sheet 'OrganisedCrimeYears' not found." };
    }
    
    var rows = sheet.getDataRange().getDisplayValues();
    return { rows: escGrid_(rows) };
  } catch (e) {
    return { error: e.message };
  }
}

function getYearSummaries(token) {
  requireTab_(requireSession_(token), 'pastYears');
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ROLL_SUMMARY_);
  if (!sh || sh.getLastRow() < 2) return { rows: [] };
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 16).getValues().map(function (r) {
    var top = [];
    try { top = JSON.parse(String(r[14] || '[]')); } catch (e) { top = []; }
    var n = function (v) { return v === '' || v === null ? null : Number(v); };
    return {
      year: String(r[0]), start: n(r[1]), end: n(r[2]), gained: n(r[3]), hits: n(r[4]), hitResp: n(r[5]), lost: n(r[6]),
      ocN: n(r[7]), ocFailed: n(r[8]), ocResp: n(r[9]), chains: n(r[10]), chainHits: n(r[11]), chainResp: n(r[12]),
      races: n(r[13]), top: top
    };
  }).filter(function (x) { return x.year; });
  rows.sort(function (a, b) { return Number(b.year) - Number(a.year); });
  return { rows: rows };
}

function rollSheet_(name, header, hidden, textRange) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (textRange) sh.getRange(textRange).setNumberFormat('@');
    sh.getRange(1, 1, 1, header.length).setValues([header]);
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold');
    if (hidden) { try { sh.hideSheet(); } catch (e) {} }
  }
  return sh;
}

function archiveSheet_() {
  var sh = rollSheet_(ROLL_ARCHIVE_, ARCHIVE_HEAD_, false, 'A:D');
  if (String(sh.getRange(1, 8).getValue()).indexOf('Archived') === 0) {
    sh.insertColumnBefore(8);
    sh.getRange(1, 8).setValue(ARCHIVE_HEAD_[7]);
    var n = sh.getLastRow() - 1;
    if (n > 0) sh.getRange(2, 8, n, 1).setValues(sh.getRange(2, 6, n, 1).getValues());
  }
  return sh;
}

function archiveHas_(year, month) {
  var sh = archiveSheet_();
  if (sh.getLastRow() < 2) return false;
  var seen = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues();
  for (var i = 0; i < seen.length; i++) {
    if (Number(seen[i][0]) === year && Number(seen[i][1]) === month) return true;
  }
  return false;
}

function writeArchive_(year, month, rows) {
  if (!rows.length) return 0;
  var sh = archiveSheet_(), stamp = new Date().toISOString();
  var out = rows.map(function (x) {
    return [String(year), String(month), String(x.id), x.name, x.h, x.r, x.l, x.nb, stamp];
  });
  var r0 = sh.getLastRow() + 1, need = r0 + out.length - 1;
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  sh.getRange(r0, 1, out.length, 9).setValues(out);
  sh.getRange(r0, 5, out.length, 4).setNumberFormat('#,##0.##');
  return out.length;
}

function readArchive_(year) {
  var out = { byMonth: {} };
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ROLL_ARCHIVE_);
  if (!sh || sh.getLastRow() < 2 || sh.getLastColumn() < 8) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().forEach(function (r) {
    if (Number(r[0]) !== year) return;
    var m = Number(r[1]);
    if (!(m >= 1 && m <= 12)) return;
    var id = String(r[2]).replace(/^'/, '').trim();
    if (!id) return;
    if (!out.byMonth[m]) out.byMonth[m] = {};
    out.byMonth[m][id] = {
      name: String(r[3]).replace(/^'/, '').trim(),
      h: Number(r[4]) || 0, r: Number(r[5]) || 0, l: Number(r[6]) || 0, nb: Number(r[7]) || 0
    };
  });
  return out;
}

function attackYearTotals_(year) {
  var out = {};
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Attacks');
  if (!sh || sh.getLastRow() < 2) return out;
  var roster = memberRoster_().byKey;
  sh.getRange(2, 1, sh.getLastRow() - 1, 13).getValues().forEach(function (r) {
    var ended = normDate_(r[2]), ref = ended.s ? ended : normDate_(r[1]);
    var ym = String(ref.s).match(/^(\d{4})-(\d{2})/);
    if (!ym || Number(ym[1]) !== year) return;
    var resp = toRespect_(r[12]);
    if (!isFinite(resp)) return;
    var att = memberNameKey_(r[4]), def = memberNameKey_(r[8]), mo = Number(ym[2]);
    var bucket = function (key) {
      if (!out[mo]) out[mo] = {};
      if (!out[mo][key]) out[mo][key] = { h: 0, r: 0, l: 0, nb: 0 };
      return out[mo][key];
    };
    if (roster[att] && resp >= 0.01) {
      var b = bucket(att);
      b.h++;
      b.r += resp;
      if (!isBonusRespect_(resp)) b.nb += resp;
    } else if (!roster[att] && roster[def]) {
      bucket(def).l += Math.abs(resp);
    }
  });
  return out;
}

function archiveMonthFromAttacks_(year, month) {
  if (archiveHas_(year, month)) return { skipped: true, rows: 0 };
  var tot = attackYearTotals_(year)[month] || {};
  var rows = memberRoster_().list.map(function (m) {
    var t = tot[m.key] || { h: 0, r: 0, l: 0, nb: 0 };
    return { id: m.id, name: m.name, h: t.h, r: round2_(t.r), l: round2_(t.l), nb: round2_(t.nb) };
  });
  return { skipped: false, rows: writeArchive_(year, month, rows) };
}

function monthBlock_(sheet, month) {
  var lastCol = sheet.getLastColumn();
  var row1 = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  for (var c = 0; c < row1.length - 1; c++) {
    if (String(row1[c]).trim() === String(month) && String(row1[c + 1]).toLowerCase().indexOf('respect') > -1) return c + 1;
  }
  return 0;
}

function backupMonthFormulas_(tag, rng) {
  var f = rng.getFormulasR1C1();
  var has = f.some(function (r) { return r.some(function (x) { return x !== ''; }); });
  if (!has) return;
  var sh = rollSheet_(ROLL_FORMULAS_, ['Month', 'Formulas R1C1 (JSON)'], true, 'A:A');
  var row = 0;
  if (sh.getLastRow() > 1) {
    var m = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues();
    for (var i = 0; i < m.length; i++) { if (String(m[i][0]).trim() === tag) { row = i + 2; break; } }
  }
  if (!row) row = sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 2).setValues([[tag, JSON.stringify(f)]]);
}

function freezeMonth_(year, month) {
  var ma = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  var start = monthBlock_(ma, month);
  if (!start) throw new Error('No column block for month ' + month + ' in row 1 of MemberActivity.');
  var last = Math.min(ma.getLastRow(), MA_LIST_LAST_);
  var rng = ma.getRange(2, start, last - 1, 3);
  backupMonthFormulas_(year + '-' + ('0' + month).slice(-2), rng);
  rng.setValues(rng.getValues());
  return { rows: last - 1 };
}

function attackLinesForMonth_(year, month) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Attacks');
  var lines = [];
  if (!sh || sh.getLastRow() < 2) return lines;
  sh.getRange(2, 1, sh.getLastRow() - 1, 15).getValues().forEach(function (r) {
    if (!cleanCell_(r[4]) && !cleanCell_(r[8])) return;
    var ended = normDate_(r[2]), ref = ended.s ? ended : normDate_(r[1]);
    var ym = String(ref.s).match(/^(\d{4})-(\d{2})/);
    if (!ym || Number(ym[1]) !== year || Number(ym[2]) !== month) return;
    lines.push(r.map(function (v, j) {
      return (j === 1 || j === 2) ? normDate_(v).s : String(v == null ? '' : v);
    }).join('\t'));
  });
  return lines;
}

function moveMonthHits_(year, month) {
  var lines = attackLinesForMonth_(year, month);
  if (!lines.length) return { error: 'No attacks found for ' + year + '-' + month };
  var res = importPlayerHitsCore_(lines.join('\n'));
  res.lines = lines.length;
  return res;
}

function pruneAttacks_(year, month) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Attacks');
  if (!sh || sh.getLastRow() < 2) return 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var n = sh.getLastRow() - 1;
    var keep = Number(rollProp_('ATTACKS_KEEP_DAYS', '60')) || 60;
    var cutoff = Date.now() - keep * 86400000, limit = year * 12 + month;
    var v = sh.getRange(2, 2, n, 2).getValues(), rows = [];
    for (var i = 0; i < n; i++) {
      var ref = normDate_(v[i][1]);
      if (!ref.s) ref = normDate_(v[i][0]);
      var m = String(ref.s).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!m) continue;
      if (Date.UTC(+m[1], +m[2] - 1, +m[3]) < cutoff && (+m[1]) * 12 + (+m[2]) <= limit) rows.push(i + 2);
    }
    var removed = 0, j = rows.length - 1;
    while (j >= 0) {
      var end = rows[j], count = 1;
      while (j - count >= 0 && rows[j - count] === end - count) count++;
      sh.deleteRows(end - count + 1, count);
      removed += count;
      j -= count;
    }
    return removed;
  } finally {
    lock.releaseLock();
  }
}

function monthlyRollover() {
  var now = new Date();
  if (now.getUTCDate() !== 1) {
    Logger.log('monthlyRollover only runs on the 1st (UTC). To repeat a finished month, set Script Property ROLLOVER_RERUN to YYYY-MM and run rolloverRerun.');
    return;
  }
  var d = new Date(now.getTime() - 86400000);
  try {
    rolloverMonth_(d.getUTCFullYear(), d.getUTCMonth() + 1, false);
  } catch (e) {
    Logger.log('Rollover failed: ' + e.message);
    logWebsite_('⚠️ Month rollover failed: ' + e.message);
  }
}

function rolloverRerun() {
  var props = PropertiesService.getScriptProperties();
  var tag = String(props.getProperty('ROLLOVER_RERUN') || '').trim();
  var m = tag.match(/^(\d{4})-(\d{2})$/);
  if (!m) { Logger.log('Set Script Property ROLLOVER_RERUN to a finished month such as 2026-12, then run this again.'); return; }
  var y = Number(m[1]), mo = Number(m[2]), now = new Date();
  if (mo < 1 || mo > 12 || y * 12 + mo >= now.getUTCFullYear() * 12 + now.getUTCMonth() + 1) {
    Logger.log(tag + ' is not a finished month, nothing done.');
    return;
  }
  try {
    rolloverMonth_(y, mo, true);
    props.deleteProperty('ROLLOVER_RERUN');
  } catch (e) {
    Logger.log('Rerun failed: ' + e.message);
    logWebsite_('⚠️ Month rollover rerun failed: ' + e.message);
  }
}

function rolloverMonth_(year, month, force) {
  var props = PropertiesService.getScriptProperties();
  var tag = year + '-' + ('0' + month).slice(-2);
  if (!force && props.getProperty('ROLLOVER_DONE') === tag) { Logger.log('Already done for ' + tag); return; }
  fetchFactionAttacks();
  SpreadsheetApp.flush();
  var a = archiveMonthFromAttacks_(year, month);
  var notes = [], freezeOn = rollProp_('ROLLOVER_FREEZE', 'yes') !== 'no', f = null, h, pruned = null;
  if (freezeOn) {
    try { f = freezeMonth_(year, month); } catch (e) { notes.push('Freeze failed: ' + e.message); }
  }
  try { h = moveMonthHits_(year, month); } catch (e) { h = { error: e.message }; }
  var hitsFailed = !!(h.error && !/No attacks found/.test(h.error));
  if (freezeOn && f && !hitsFailed) {
    try { pruned = pruneAttacks_(year, month); } catch (e) { notes.push('Prune failed: ' + e.message); }
  }
  var clean = !notes.length && !hitsFailed && (!freezeOn || !!f);
  if (clean) props.setProperty('ROLLOVER_DONE', tag);
  var msg = (clean ? '📅 **Month rollover ' : '⚠️ **Month rollover needs attention ') + tag + '**\nArchived ' + a.rows + ' members' + (a.skipped ? ' (already archived)' : '') +
    '\n' + (f ? 'Froze ' + f.rows + ' rows of monthly figures' : (freezeOn ? 'Freeze skipped' : 'Freeze switched off')) +
    '\nPlayer Hits: ' + (h.error ? h.error : ('added ' + h.added + ', replaced ' + h.replaced + ', duplicates skipped ' + h.duplicates + ', inbound skipped ' + h.inbound)) +
    '\nAttacks rows removed: ' + (pruned === null ? 'none (skipped)' : pruned) +
    (notes.length ? '\n' + notes.join('\n') : '') +
    (clean ? '' : '\nSet ROLLOVER_RERUN to ' + tag + ' and run rolloverRerun once the cause is fixed.');
  Logger.log(msg);
  logWebsite_(msg);
}

function createMonthlyRolloverTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'monthlyRollover') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('monthlyRollover').timeBased().onMonthDay(1).atHour(1).create();
}

function buildYearSummary(year) {
  year = year || (new Date().getUTCFullYear() - 1);
  var arch = readArchive_(year), hits = 0, resp = 0, lost = 0, per = {};
  Object.keys(arch.byMonth).forEach(function (m) {
    Object.keys(arch.byMonth[m]).forEach(function (id) {
      var x = arch.byMonth[m][id];
      hits += x.h; resp += x.r; lost += x.l;
      if (!per[id]) per[id] = { name: x.name, h: 0, r: 0 };
      per[id].h += x.h;
      per[id].r += x.r;
    });
  });
  var top = Object.keys(per).map(function (id) { return per[id]; })
    .sort(function (a, b) { return b.r - a.r; }).slice(0, 10)
    .map(function (x) { return [x.name, x.h, round2_(x.r)]; });

  var snaps = readSnaps_();
  var pick = function (maxDate) {
    var v = null;
    for (var i = 0; i < snaps.length; i++) { if (snaps[i][0] <= maxDate) v = snaps[i]; else break; }
    return v;
  };
  var start = null, over = rollProp_('RESPECT_START_' + year, '');
  if (over !== '' && isFinite(Number(over))) start = Number(over);
  if (start === null) {
    var p = pick((year - 1) + '-12-31');
    if (p && p[0] >= (year - 1) + '-12-25') start = p[1];
  }
  if (start === null) {
    for (var s = 0; s < snaps.length; s++) {
      if (snaps[s][0] >= year + '-01-01') { if (snaps[s][0] <= year + '-01-04') start = snaps[s][1]; break; }
    }
  }
  var endR = pick(year + '-12-31');
  var end = (endR && endR[0] >= year + '-12-25') ? endR[1] : null;
  var gained = (start !== null && end !== null) ? end - start : '';

  var oc = { n: 0, failed: 0, resp: 0 };
  (getCrimeRows_() || []).forEach(function (row) {
    var d = getCrimeDate_(row);
    if (d && d.getFullYear() === year) {
      oc.n++;
      if (isFailure_(row[COL.STATUS])) oc.failed++;
      oc.resp += toNum_(row[COL.RESPECT]);
    }
  });

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ch = { n: 0, hits: 0, resp: 0 }, seen = {}, cl = ss.getSheetByName('Chain Log');
  if (cl && cl.getLastRow() > 1) {
    cl.getRange(2, 1, cl.getLastRow() - 1, 17).getDisplayValues().forEach(function (r) {
      var id = String(r[0]).trim();
      if (!id || String(r[16]).trim() !== String(year)) return;
      if (!seen[id]) { seen[id] = 1; ch.n++; }
      ch.hits += Number(String(r[6]).replace(/,/g, '')) || 0;
      ch.resp += Number(String(r[7]).replace(/,/g, '')) || 0;
    });
  }

  var races = 0, seenR = {}, rl = ss.getSheetByName('Race Log');
  if (rl && rl.getLastRow() > 1) {
    rl.getRange(2, 1, rl.getLastRow() - 1, 5).getDisplayValues().forEach(function (r) {
      var id = String(r[0]).replace(/^'/, '').trim();
      var ym = String(r[4]).match(/\b(20\d{2})\b/);
      if (!id || !ym || ym[1] !== String(year) || seenR[id]) return;
      seenR[id] = 1;
      races++;
    });
  }

  var sh = rollSheet_(ROLL_SUMMARY_, SUMMARY_HEAD_, false, 'A:A');
  var row = [String(year), start === null ? '' : start, end === null ? '' : end, gained, hits, round2_(resp), round2_(lost),
    oc.n, oc.failed, round2_(oc.resp), ch.n, ch.hits, round2_(ch.resp), races, JSON.stringify(top), new Date().toISOString()];
  var target = 0;
  if (sh.getLastRow() > 1) {
    var ys = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues();
    for (var i = 0; i < ys.length; i++) { if (String(ys[i][0]).trim() === String(year)) { target = i + 2; break; } }
  }
  if (!target) target = sh.getLastRow() + 1;
  sh.getRange(target, 1, 1, row.length).setValues([row]);
  Logger.log('Year summary written for ' + year);
}

function yearlySummaryJob() {
  var now = new Date();
  if (now.getUTCMonth() !== 0) return;
  try {
    buildYearSummary(now.getUTCFullYear() - 1);
    logWebsite_('🗓️ Year summary for ' + (now.getUTCFullYear() - 1) + ' has been written.');
  } catch (e) {
    Logger.log('Year summary failed: ' + e.message);
    logWebsite_('⚠️ Year summary failed: ' + e.message);
  }
}

function createYearlySummaryTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'yearlySummaryJob') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('yearlySummaryJob').timeBased().onMonthDay(1).atHour(3).create();
}

// =====================================================================
// 16. LEADERS -> FACTION LEDGER
// =====================================================================

var LEDGER_SHEET_ = 'FactionLedger';

var LEDGER_CFG_ = 'LedgerConfig';

var LEDGER_HEAD_ = ['ID', 'Date (UTC)', 'Year', 'Type', 'Description', 'Item', 'Qty', 'Unit price', 'Amount', 'Source', 'Ref', 'By', 'Added (UTC)'];

var LEDGER_IN_ = ['Stock payout', 'OC faction cut', 'Other income'];

var LEDGER_OUT_ = ['Chain payout', 'Race payout', 'Class payout', 'Halloween payout', 'OC equipment', 'Other expense'];

var LEDGER_OPEN_ = 'Opening balance';

// Weekly team prizes. Amounts are PER TEAM MEMBER. Change here if they should be per team.
var RACE_TEAM_PRIZES_ = [['Xanax', 2], ['Xanax', 1], ['Box of Medical Supplies', 1]];

var RACE_TEAM_LAST_ = ['Lollipop', 1];

var CLASS_LIST_ = ['A', 'B', 'C', 'D', 'E'];

function ledgerAuth_(token) {
  var s = requireSession_(token);
  if (!canViewAllBalances_(s)) throw new Error('Not allowed.');   // leader and co-leader only
  return s;
}

function ledgerSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(LEDGER_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(LEDGER_SHEET_);
    sh.getRange('A:F').setNumberFormat('@');
    sh.getRange('K:M').setNumberFormat('@');
    sh.getRange(1, 1, 1, LEDGER_HEAD_.length).setValues([LEDGER_HEAD_]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function ledgerCfg_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(LEDGER_CFG_);
  if (!sh) {
    sh = ss.insertSheet(LEDGER_CFG_);
    sh.getRange(1, 1, 5, 3).setValues([
      ['Item', 'Unit price ($)', 'Note'],
      ['Xanax', '', 'Blank = use the Torn market value from CrimeItems'],
      ['Medical Booster', '', 'Old race prize. Not a Torn item name, so enter a price'],
      ['Medical Item', '', 'Cycle prize (class leaderboards). Enter a price'],
      ['Lollipop', '', 'Blank = use the Torn market value']
    ]);
    sh.getRange(1, 1, 1, 3).setFontWeight('bold');
  }
  var m = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
      var k = String(r[0]).trim().toLowerCase(), p = Number(r[1]);
      if (k && p > 0) m[k] = p;
    });
  }
  return m;
}

function ledgerPrice_(item) {
  var k = String(item || '').trim().toLowerCase();
  if (!k) return 0;
  var cfg = ledgerCfg_();
  if (cfg[k] > 0) return cfg[k];
  return getItemPriceMap_()[k] || 0;
}

function ledgerDate_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return Utilities.formatDate(v, 'UTC', 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim().slice(0, 10);
}

function ledgerRead_() {
  var sh = ledgerSheet_(), n = sh.getLastRow() - 1, out = [];
  if (n < 1) return out;
  sh.getRange(2, 1, n, 13).getValues().forEach(function (r, i) {
    if (!r[0]) return;
    var d = ledgerDate_(r[1]);
    out.push({
      row: i + 2, id: String(r[0]), date: d, year: Number(d.slice(0, 4)), type: String(r[3]), desc: String(r[4]),
      item: String(r[5]), qty: Number(r[6]) || 0, unit: Number(r[7]) || 0, amount: Number(r[8]) || 0,
      source: String(r[9]), ref: String(r[10]), by: String(r[11])
    });
  });
  return out;
}

function ledgerAppend_(rows) {
  if (!rows.length) return;
  var sh = ledgerSheet_(), r0 = sh.getLastRow() + 1;
  if (sh.getMaxRows() < r0 + rows.length) sh.insertRowsAfter(sh.getMaxRows(), r0 + rows.length - sh.getMaxRows());
  sh.getRange(r0, 1, rows.length, 6).setNumberFormat('@');
  sh.getRange(r0, 11, rows.length, 3).setNumberFormat('@');
  sh.getRange(r0, 1, rows.length, 13).setValues(rows);
}

// Game xanax paid for a chain, by hits (same rule as the Chain Event Logs page)
function chainXanax_(hits) {
  var base = hits >= 25 ? hits / 10 : 0, extra = 0;
  if (hits > 100) extra = 7; else if (hits > 64.9) extra = 5; else if (hits > 44.9) extra = 4; else if (hits > 24.9) extra = 1;
  return base + extra;
}

// Teams of one race, best first: team points = best two drivers, ties go to the best finishing place
function raceTeamRanks_(rows) {
  var m = {};
  rows.forEach(function (p) { if (p.team) (m[p.team] = m[p.team] || []).push(p); });
  var list = Object.keys(m).map(function (id) {
    var ms = m[id], pts = ms.map(function (p) { return p.points; }).sort(function (a, b) { return b - a; });
    return { id: id, count: ms.length, points: (pts[0] || 0) + (pts[1] || 0), best: Math.min.apply(null, ms.map(function (p) { return p.place || 99; })) };
  });
  list.sort(function (a, b) { return (b.points - a.points) || (a.best - b.best); });
  return list;
}

// { cycle: { A: { driverKey: { name, w:[wk1..wk4] } } } } built from the Race Log (car class is column T)
function classData_() {
  var START = race27Start_(), WK = 604800000, out = {}, seen = {};
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Race Log');
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 21).getDisplayValues().forEach(function (r) {
    var id = String(r[0]).replace(/^'/, '').trim(), name = String(r[1]).replace(/^'/, '').trim();
    var c = String(r[19]).trim().toUpperCase().charAt(0);
    var m = String(r[4]).match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!id || !name || !m || CLASS_LIST_.indexOf(c) < 0) return;
    var idx = Math.floor((Date.UTC(+m[1], +m[2] - 1, +m[3]) - START) / WK);
    if (idx < 0 || idx >= 52) return;
    var key = memberNameKey_(name), sk = id + '|' + key;
    if (seen[sk]) return;
    seen[sk] = 1;
    var cyc = Math.floor(idx / 4) + 1;
    var cl = (out[cyc] = out[cyc] || {}), cc = (cl[c] = cl[c] || {});
    var d = (cc[key] = cc[key] || { name: name, w: [null, null, null, null] });
    var w = idx % 4;
    d.w[w] = (d.w[w] || 0) + (Number(r[3]) || 0);
  });
  return out;
}

function rankClass_(cc, cls) {
  var list = Object.keys(cc || {}).map(function (k) {
    var d = cc[k], ps = d.w.filter(function (v) { return v !== null; }).sort(function (a, b) { return b - a; });
    return { name: d.name, w: d.w, entries: ps.length, best: ps[0] || 0,
             total: ps.reduce(function (a, b) { return a + b; }, 0) };
  });
  list.sort(function (a, b) { return (b.total - a.total) || (b.best - a.best) || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1); });
  var pz = CLASS_PRIZES_[cls] || [];
  var elig = list.filter(function (d) { return d.entries >= CLASS_MIN_RACES_; });
  list.forEach(function (d, i) { d.rank = i + 1; d.prize = ''; });
  elig.forEach(function (d, i) { if (i < pz.length) d.prize = pz[i]; });
  if (elig.length >= 2) {
    var last = elig[elig.length - 1];
    last.prize = last.prize ? last.prize + ' + ' + CLASS_LAST_PRIZE_ : CLASS_LAST_PRIZE_;
  }
  return list;
}

// "2x Xanax + 4x Medical Items" -> [{item:'Xanax',qty:2},{item:'Medical Item',qty:4}]
function prizeItems_(text) {
  var out = [];
  String(text || '').split('+').forEach(function (p) {
    var m = p.trim().match(/^(\d+)x\s+(.+)$/i);
    if (m) out.push({ item: m[2].trim().replace(/Medical Items$/i, 'Medical Item'), qty: Number(m[1]) });
  });
  return out;
}

// Adds anything new from the Chain Log, Race Log, Crimes and FactionStocks sheets. Safe to run again and again.
function syncLedger_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var start = String(rollProp_('LEDGER_START', '2026-01-01')).trim();

    // remove the old "Medical Item" team rows from the first version of the rules
    var removed = 0;
    ledgerRead_().filter(function (x) { return x.source === 'auto' && /^race:[^:]+:Medical Item$/.test(x.ref); })
      .map(function (x) { return x.row; }).sort(function (a, b) { return b - a; })
      .forEach(function (r) { ledgerSheet_().deleteRow(r); removed++; });

    // stock rows: monthly entries replace the yearly figure for that year; cleared months disappear
    var smRows = stockMonthRead_(), smYears = {}, smKeys = {};
    smRows.forEach(function (x) {
      if (x.amount) { smYears[x.year] = true; smKeys[x.year + '-' + ('0' + x.month).slice(-2)] = true; }
    });
    ledgerRead_().filter(function (x) {
      if (x.source !== 'auto') return false;
      var m = x.ref.match(/^stock:(\d{4})$/);
      if (m && smYears[m[1]]) return true;
      m = x.ref.match(/^stockm:(\d{4}-\d{2})$/);
      return !!(m && !smKeys[m[1]]);
    }).map(function (x) { return x.row; }).sort(function (a, b) { return b - a; })
      .forEach(function (r) { ledgerSheet_().deleteRow(r); removed++; });

    var existing = {};
    ledgerRead_().forEach(function (x) { if (x.ref) existing[x.ref] = x; });
    var cfg = ledgerCfg_(), prices = getItemPriceMap_();
    var price = function (item) { var k = String(item).toLowerCase(); return cfg[k] > 0 ? cfg[k] : (prices[k] || 0); };
    var add = [], upd = [], now = new Date().toISOString();
    var pad = function (n) { return ('0' + n).slice(-2); };
    var uid = function () { return 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); };
    var todayStr = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'), nowY = Number(todayStr.slice(0, 4));
    var push = function (ref, date, type, desc, item, qty, unit, amount) {
      if (start && date < start) return;
      if (existing[ref]) return;
      add.push([uid(), date, date.slice(0, 4), type, desc, item, qty, unit, amount, 'auto', ref, 'system', now]);
    };
    // one row per ref whose amount can change as the sheets change
    var upsert = function (ref, date, type, desc, amount, keepDate) {
      var ex = existing[ref];
      if (ex) { if (Math.abs(ex.amount - amount) > 0.5) upd.push({ row: ex.row, date: keepDate ? ex.date : date, amount: amount }); return; }
      push(ref, date, type, desc, '', 0, 0, amount);
    };

    // ---- chains: xanax paid out ----
    var cl = ss.getSheetByName('Chain Log');
    if (cl && cl.getLastRow() > 1) {
      var chains = {};
      cl.getRange(2, 1, cl.getLastRow() - 1, 17).getDisplayValues().forEach(function (r) {
        var cid = String(r[0]).replace(/^'/, '').trim();
        if (!cid) return;
        var o = chains[cid] = chains[cid] || { date: '', num: String(r[15]).trim(), hits: 0, x: 0 };
        var m = String(r[1]).match(/(\d{4})[\/-](\d{2})[\/-](\d{2})/);
        if (m && !o.date) o.date = m[1] + '-' + m[2] + '-' + m[3];
        var h = Number(String(r[6]).replace(/,/g, '')) || 0;
        o.hits += h; o.x += chainXanax_(h);
      });
      var xp = price('Xanax');
      Object.keys(chains).forEach(function (cid) {
        var o = chains[cid];
        if (!o.date) return;
        var qty = Math.round(o.x * 100) / 100;
        push('chain:' + cid, o.date, 'Chain payout', 'Chain #' + (o.num || cid) + ' (' + o.hits + ' hits)', 'Xanax', qty, xp, -Math.round(qty * xp));
      });
    }

    // ---- races: weekly prizes ----
    var rl = ss.getSheetByName('Race Log');
    if (rl && rl.getLastRow() > 1) {
      var races = {};
      rl.getRange(2, 1, rl.getLastRow() - 1, 21).getDisplayValues().forEach(function (r) {
        var rid = String(r[0]).replace(/^'/, '').trim();
        var place = Number(r[2]) || 0;
        if (!rid || place <= 0) return;
        var o = races[rid] = races[rid] || { date: '', rows: [] };
        var m = String(r[4]).match(/(\d{4})-(\d{2})-(\d{2})/);
        if (m && !o.date) o.date = m[1] + '-' + m[2] + '-' + m[3];
        o.rows.push({ place: place, points: Number(r[3]) || 0, team: String(r[20] || '').trim() });
      });
      Object.keys(races).forEach(function (rid) {
        var o = races[rid];
        if (!o.date) return;
        var prizes = {}, add1 = function (item, q) { prizes[item] = (prizes[item] || 0) + q; };
        var hasTeams = o.rows.some(function (p) { return p.team; });
        if (hasTeams) {
          // teams: 1st, 2nd, 3rd team get xanax, the last team gets a lollipop each (per member)
          var ranks = raceTeamRanks_(o.rows);
          ranks.forEach(function (t, i) {
            var pz = i < RACE_TEAM_PRIZES_.length ? RACE_TEAM_PRIZES_[i] : null;
            if (!pz && ranks.length >= 4 && i === ranks.length - 1) pz = RACE_TEAM_LAST_;
            if (pz) add1(pz[0], pz[1] * t.count);
          });
        } else {
          // old individual format
          var maxPlace = Math.max.apply(null, o.rows.map(function (p) { return p.place; }));
          o.rows.forEach(function (p) {
            if (maxPlace > 5 && p.place === maxPlace) { add1('Lollipop', 1); return; }
            if (p.place === 1) add1('Xanax', 3);
            else if (p.place === 2) add1('Xanax', 2);
            else if (p.place === 3) add1('Xanax', 1);
            else if (p.place === 4) add1('Medical Booster', 2);
            else if (p.place === 5) add1('Medical Booster', 1);
          });
        }
        Object.keys(prizes).forEach(function (item) {
          var unit = price(item), qty = prizes[item];
          push('race:' + rid + ':' + item, o.date, 'Race payout', 'Race ' + rid + ' prizes: ' + qty + 'x ' + item, item, qty, unit, -Math.round(qty * unit));
        });
      });
    }

    // ---- class leaderboards: paid when a 4-week cycle has finished ----
    var START = race27Start_(), WK = 604800000, all = classData_();
    Object.keys(all).forEach(function (cyc) {
      cyc = Number(cyc);
      var endMs = START + cyc * 4 * WK;
      if (Date.now() < endMs) return;
      var date = Utilities.formatDate(new Date(endMs - 86400000), 'UTC', 'yyyy-MM-dd');
      CLASS_LIST_.forEach(function (c) {
        rankClass_(all[cyc][c], c).forEach(function (d) {
          prizeItems_(d.prize).forEach(function (pi) {
            var unit = price(pi.item);
            push('cls:' + cyc + ':' + c + ':' + d.rank + ':' + pi.item, date, 'Class payout',
              'Cycle ' + cyc + ' class ' + c + ' #' + d.rank + ' ' + d.name + ': ' + d.prize, pi.item, pi.qty, unit, -Math.round(pi.qty * unit));
          });
        });
      });
    });

    // ---- faction stocks: monthly entries first, yearly sheet figure only for years with no monthly entries ----
    smRows.forEach(function (x) {
      if (!x.amount) return;
      var date = x.year + '-' + pad(x.month) + '-' + pad(new Date(Date.UTC(x.year, x.month, 0)).getUTCDate());
      if (date > todayStr) date = todayStr;
      upsert('stockm:' + x.year + '-' + pad(x.month), date, 'Stock payout',
        'Faction stocks ' + MONTH_NAMES[x.month - 1] + ' ' + x.year + (x.note ? ': ' + x.note : ''), Math.round(x.amount), false);
    });
    var fs = ss.getSheetByName('FactionStocks');
    if (fs && rollProp_('LEDGER_STOCK_AUTO', 'yes') !== 'no') {
      var stockExp = rollProp_('LEDGER_STOCK_EXPENSES', 'no') === 'yes';
      fs.getRange(40 + fsShift_(), 1, 20, 7).getValues().forEach(function (r) {
        var y = Number(String(r[0]).trim());
        if (!(y >= 2000 && y <= nowY)) return;
        var date = y < nowY ? y + '-12-31' : todayStr;
        if (!smYears[y]) {
          var earn = Math.round(toNum_(r[3]));
          if (earn) upsert('stock:' + y, date, 'Stock payout', 'Faction stocks actual earnings ' + y + ' (from the Faction Stocks sheet)', earn, true);
        }
        var exp = Math.round(toNum_(r[4]));
        if (stockExp && exp) upsert('stockexp:' + y, date, 'Other expense', 'Faction stocks expenses ' + y + ' (from the Faction Stocks sheet)', -exp, true);
      });
    }

    // ---- organised crimes: ONLY the faction share (column AH) and equipment, one row per month ----
    var oc = {};
    (getCrimeLite_() || []).forEach(function (row) {
      var d = getCrimeDate_(row);
      if (!d) return;
      var key = d.getFullYear() + '-' + pad(d.getMonth() + 1);
      var o = oc[key] = oc[key] || { share: 0, cost: 0 };
      o.share += toNum_(row[COL.FACTION_SHARE]);
      o.cost += toNum_(row[COL.EQUIP_COST]);
    });
    var equipOn = rollProp_('LEDGER_OC_EQUIP', 'yes') !== 'no';
    Object.keys(oc).forEach(function (key) {
      var y = Number(key.slice(0, 4)), mo = Number(key.slice(5, 7));
      var date = y + '-' + pad(mo) + '-' + pad(new Date(Date.UTC(y, mo, 0)).getUTCDate());
      if (date > todayStr) date = todayStr;
      var share = Math.round(oc[key].share);
      if (share) upsert('oc:' + key, date, 'OC faction cut', 'OC faction share ' + key, share, false);
      if (equipOn) { var cost = Math.round(oc[key].cost); if (cost) upsert('ocequip:' + key, date, 'OC equipment', 'OC equipment cost ' + key, -cost, false); }
    });

    ledgerAppend_(add);
    if (upd.length) {
      var sh = ledgerSheet_();
      upd.forEach(function (u) {
        sh.getRange(u.row, 2).setValue(u.date);
        sh.getRange(u.row, 9).setValue(u.amount);
      });
    }
    return { added: add.length, updated: upd.length, removed: removed };
  } finally {
    lock.releaseLock();
  }
}

function syncLedger() { Logger.log(JSON.stringify(syncLedger_())); }   // for a trigger or the editor

function createLedgerTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'syncLedger') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncLedger').timeBased().everyHours(1).create();
}

function runLedgerSync(token) {
  ledgerAuth_(token);
  return syncLedger_();
}

function getLedger(token, year) {
  ledgerAuth_(token);
  var rows = ledgerRead_(), now = new Date(), nowY = now.getUTCFullYear(), nowM = now.getUTCMonth() + 1;
  var yset = {}; yset[nowY] = true;
  rows.forEach(function (r) { if (r.year >= 2000 && r.year <= 2100) yset[r.year] = true; });
  var ys = Object.keys(yset).map(Number).sort(function (a, b) { return a - b; });
  var sum = {};
  ys.forEach(function (y) { sum[y] = { year: y, openEntry: 0, income: 0, expense: 0, opening: 0, net: 0, closing: 0 }; });
  rows.forEach(function (r) {
    var s = sum[r.year]; if (!s) return;
    if (r.type === LEDGER_OPEN_) s.openEntry += r.amount;
    else if (r.amount >= 0) s.income += r.amount; else s.expense += -r.amount;
  });
  var carry = 0;
  ys.forEach(function (y) {
    var s = sum[y];
    s.opening = carry + s.openEntry;
    s.net = s.income - s.expense;
    s.closing = s.opening + s.net;
    carry = s.closing;
    ['openEntry', 'income', 'expense', 'opening', 'net', 'closing'].forEach(function (k) { s[k] = Math.round(s[k]); });
  });
  year = Number(year) || nowY;
  if (!sum[year]) year = nowY;
  var cur = sum[year], months = [], run = cur.opening, byType = {}, entries = [], unpriced = 0;
  for (var m = 1; m <= 12; m++) months.push({ m: m, income: 0, expense: 0, net: 0, running: null });
  rows.forEach(function (r) {
    if (r.year !== year) return;
    if (r.item && r.qty > 0 && !r.unit) unpriced++;
    entries.push(r);
    var mo = Number(r.date.slice(5, 7));
    if (r.type === LEDGER_OPEN_) return;
    var bt = byType[r.type] = byType[r.type] || { income: 0, expense: 0 };
    if (r.amount >= 0) bt.income += r.amount; else bt.expense += -r.amount;
    if (mo >= 1 && mo <= 12) {
      if (r.amount >= 0) months[mo - 1].income += r.amount; else months[mo - 1].expense += -r.amount;
    }
  });
  months.forEach(function (x) {
    x.income = Math.round(x.income); x.expense = Math.round(x.expense); x.net = x.income - x.expense;
    run += x.net;
    x.running = (year < nowY || (year === nowY && x.m <= nowM)) ? Math.round(run) : null;
  });
  Object.keys(byType).forEach(function (k) { byType[k].income = Math.round(byType[k].income); byType[k].expense = Math.round(byType[k].expense); });
  entries.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : b.row - a.row); });
  var elapsed = year === nowY ? nowM : (year < nowY ? 12 : 0);
  var projection = (year === nowY && elapsed > 0) ? Math.round(cur.opening + cur.net + (cur.net / elapsed) * (12 - elapsed)) : null;
  return {
    years: ys.map(function (y) { return sum[y]; }), year: year, s: cur, months: months, byType: byType,
    entries: entries.slice(0, 600).map(function (r) {
      return { id: r.id, date: r.date, type: r.type, desc: r.desc, item: r.item, qty: r.qty, unit: r.unit, amount: r.amount, source: r.source, by: r.by };
    }),
    totalEntries: entries.length, unpriced: unpriced, projection: projection,
    types: { income: LEDGER_IN_, expense: LEDGER_OUT_, open: LEDGER_OPEN_ },
    updated: Utilities.formatDate(now, 'UTC', 'd MMM HH:mm') + ' UTC'
  };
}

function addLedgerEntry(token, e) {
  var s = ledgerAuth_(token);
  e = e || {};
  var date = String(e.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Pick a date.');
  var type = String(e.type || '');
  if (LEDGER_IN_.concat(LEDGER_OUT_, [LEDGER_OPEN_]).indexOf(type) === -1) throw new Error('Pick a type.');
  var sign = e.dir === 'in' ? 1 : -1;
  if (LEDGER_IN_.indexOf(type) > -1) sign = 1;
  if (LEDGER_OUT_.indexOf(type) > -1) sign = -1;
  var item = String(e.item || '').trim().slice(0, 40), qty = Number(e.qty) || 0, unit = Number(e.unit) || 0, amount = Number(e.amount) || 0;
  if (!(amount > 0) && item && qty > 0) {
    if (!unit) unit = ledgerPrice_(item);
    amount = Math.round(qty * unit);
  }
  if (!(amount > 0)) throw new Error('Enter an amount, or an item with a quantity and a price.');
  var desc = String(e.desc || '').trim().slice(0, 200) || type;
  var id = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  ledgerAppend_([[id, date, date.slice(0, 4), type, desc, item, qty, unit, sign * amount, 'manual', 'manual', String(s.name || s.id), new Date().toISOString()]]);
  logWebsite_('📒 **Ledger entry** by ' + (s.name || s.id) + ': ' + type + ' ' + (sign > 0 ? '+' : '-') + '$' + amount.toLocaleString() + ' (' + desc + ') dated ' + date);
  return true;
}

function deleteLedgerEntry(token, id) {
  var s = ledgerAuth_(token);
  var hit = ledgerRead_().filter(function (r) { return r.id === String(id); })[0];
  if (!hit) throw new Error('Entry not found.');
  if (hit.source !== 'manual') throw new Error('Only entries added by hand can be deleted here. Edit automatic ones in the FactionLedger sheet.');
  ledgerSheet_().deleteRow(hit.row);
  logWebsite_('📒 **Ledger entry deleted** by ' + (s.name || s.id) + ': ' + hit.type + ' $' + Math.abs(hit.amount).toLocaleString() + ' (' + hit.desc + ')');
  return true;
}

// =====================================================================
// 17. BACKGROUND JOBS & HEALTH CHECK
// =====================================================================

// 1. FETCH FACTION ATTACKS -> Attacks (UTC Time, Inserts at Top, Faction Details Included)
function fetchFactionAttacks() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const TORN_API_KEY = scriptProperties.getProperty("TORN_API_KEY");
  
  if (!TORN_API_KEY) {
    Logger.log("CRITICAL ERROR: TORN_API_KEY is missing from Script Properties.");
    return;
  }
  
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Attacks");
  if (!sheet) {
    Logger.log("Error: Sheet tab named 'Attacks' was not found.");
    return;
  }
  
  // Load existing Attack IDs from Column A to prevent duplicates
  let existingIds = new Set();
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    ids.forEach(row => {
      if (row[0]) existingIds.add(row[0].toString().trim());
    });
  }
  
  const url = `https://api.torn.com/faction/${FACTION_ID}?selections=attacks&key=${TORN_API_KEY}`;
  
  try {
    const response = UrlFetchApp.fetch(url);
    const json = JSON.parse(response.getContentText());
    
    if (json.error) {
      Logger.log("Torn API Error: " + JSON.stringify(json.error));
      return;
    }
    
    const attacks = json.attacks;
    if (!attacks || Object.keys(attacks).length === 0) {
      Logger.log("No attacks found.");
      return;
    }
    
    let newRows = [];
    let formulaRows = [];
    
    Object.keys(attacks).forEach(id => {
      if (!existingIds.has(id.toString().trim())) {
        const attack = attacks[id];
        
        let direction = "Unknown";
        if (attack.attacker_faction == FACTION_ID) direction = "Outbound";
        if (attack.defender_faction == FACTION_ID) direction = "Inbound";
        
        // Base data columns A through O (15 columns)
        newRows.push([
          id,
          parseUTCDate(attack.timestamp_started),
          parseUTCDate(attack.timestamp_ended),
          attack.attacker_id ? "'" + attack.attacker_id : "",
          attack.attacker_name ? "'" + attack.attacker_name : "",
          attack.attacker_faction ? "'" + attack.attacker_faction : "",
          attack.attacker_factionname ? "'" + attack.attacker_factionname : "",
          attack.defender_id ? "'" + attack.defender_id : "",
          attack.defender_name ? "'" + attack.defender_name : "",
          attack.defender_faction ? "'" + attack.defender_faction : "",
          attack.defender_factionname ? "'" + attack.defender_factionname : "",
          attack.result,
          attack.respect,
          attack.chain,
          direction
        ]);
      }
    });
    
    if (newRows.length > 0) {
      // Sort descending by start time so the newest appears at the top
      newRows.sort((a, b) => {
        return new Date(b[1]).getTime() - new Date(a[1]).getTime();
      });
      
      const numNewRows = newRows.length;
      
      // Build dynamic formulas for Columns P through W for each inserted row
      for (let i = 0; i < numNewRows; i++) {
        let r = 2 + i; // Calculated row number (2, 3, 4...)
        
        formulaRows.push([
          `=VLOOKUP(E${r},MemberActivity!C:C,1,FALSE)`,       // Column P
          `=L${r}`,                                           // Column Q
          `=I${r}`,                                           // Column R
          `=IF(ISNUMBER(MATCH(P${r},MemberActivity!C:C,0)),M${r},-M${r})`, // Column S
          `=IF(S${r}<0.01,"Loss","Gain")`,                     // Column T
          `=MONTH(C${r})`,                                     // Column U
          `=IF(T${r}="Gain",E${r}&"."&U${r},"")`,              // Column V
          `=IF(T${r}="Loss",I${r}&"."&U${r}&W1,"")`            // Column W (Keeps fixed W1 reference)
        ]);
      }
      
      // Insert new rows at Row 2
      sheet.insertRows(2, numNewRows);
      
      // Write base data to Columns A through O
      sheet.getRange(2, 1, numNewRows, newRows[0].length).setValues(newRows);
      
      // Write formulas to Columns P through W
      sheet.getRange(2, 16, numNewRows, formulaRows[0].length).setFormulas(formulaRows);
      
      Logger.log(`Successfully inserted ${numNewRows} new UTC attacks with dynamic formulas (Col P-W) at the top.`);
    } else {
      Logger.log("No new unique attacks to add.");
    }
    
  } catch (error) {
    Logger.log("Error fetching or parsing attack data: " + error.toString());
  }
}

function healthCheck() {
  var props = PropertiesService.getScriptProperties(), ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date(), nowMs = now.getTime(), issues = {};
  var pad = function (n) { return ('0' + n).slice(-2); };
  var hoursSince = function (v) {
    var t = v instanceof Date ? v.getTime() : Date.parse(String(v));
    return isFinite(t) ? (nowMs - t) / 3600000 : null;
  };

  var have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { have[t.getHandlerFunction()] = true; });
  ['fetchFactionAttacks', 'fetchFactionCrimes', 'syncVaultBalances', 'snapshotFactionRespect', 'chainAlertCheck', 'syncMembersNotInList', 'monthlyRollover', 'yearlySummaryJob'].forEach(function (f) {
    if (!have[f]) issues['trigger ' + f] = 'The trigger for ' + f + ' is missing.';
  });

  var vh = hoursSince(props.getProperty('VAULT_LAST_SYNC'));
  if (vh !== null && vh > 3) issues['vault sync'] = 'Vault balances have not synced for ' + Math.round(vh) + ' hours.';

  var nh = hoursSince(props.getProperty('NOTLIST_LAST_SYNC'));
  if (nh !== null && nh > 13) issues['member list check'] = 'The member list check has not run for ' + Math.round(nh) + ' hours.';

  var fr = ss.getSheetByName('FactionRespect');
  if (fr && fr.getLastRow() > 1) {
    var rh = hoursSince(fr.getRange(fr.getLastRow(), 3).getValue());
    if (rh !== null && rh > 3) issues['respect readings'] = 'No faction respect reading for ' + Math.round(rh) + ' hours.';
  }

  var at = ss.getSheetByName('Attacks');
  if (at && at.getLastRow() > 1) {
    var av = at.getRange(2, 3).getValue();
    var ah = av instanceof Date ? hoursSince(av) : hoursSince(String(normDate_(av).s).replace(' ', 'T') + 'Z');
    if (ah !== null && ah > 24) issues['attacks'] = 'No new attacks have arrived for ' + Math.round(ah) + ' hours. The attack fetch may be failing.';
  }

  try {
    var j = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true }).getContentText());
    if (j.error) issues['torn key'] = 'Torn rejected the server API key: ' + (j.error.error || 'error') + ' (code ' + j.error.code + ').';
  } catch (e) {
    issues['torn key'] = 'Could not reach Torn: ' + e.message;
  }

  var y = now.getUTCFullYear(), mo = now.getUTCMonth(), day = now.getUTCDate(), hr = now.getUTCHours();
  if (day <= 3 && !(day === 1 && hr < 5)) {
    var tag = (mo === 0 ? y - 1 : y) + '-' + pad(mo === 0 ? 12 : mo);
    if (String(props.getProperty('ROLLOVER_DONE') || '') < tag) {
      issues['month rollover'] = 'The month rollover for ' + tag + ' has not completed cleanly. Set ROLLOVER_RERUN to ' + tag + ' and run rolloverRerun once the cause is fixed.';
    }
  }
  if (mo === 0 && day <= 10 && !(day === 1 && hr < 5)) {
    var ys = ss.getSheetByName(ROLL_SUMMARY_), has = false;
    if (ys && ys.getLastRow() > 1) {
      ys.getRange(2, 1, ys.getLastRow() - 1, 1).getDisplayValues().forEach(function (r) { if (String(r[0]).trim() === String(y - 1)) has = true; });
    }
    if (!has) issues['year summary'] = 'The ' + (y - 1) + ' year summary has not been written. Run buildYearSummary for ' + (y - 1) + ' by hand.';
  }

  var open = {};
  try { open = JSON.parse(props.getProperty('HEALTH_OPEN') || '{}'); } catch (e) { open = {}; }
  var lines = [];
  Object.keys(issues).forEach(function (k) {
    var seen = open[k] ? Date.parse(open[k]) : 0;
    if (!seen || nowMs - seen > 86400000) { lines.push('🚨 ' + issues[k]); open[k] = now.toISOString(); }
  });
  Object.keys(open).forEach(function (k) {
    if (!issues[k]) { lines.push('✅ Back to normal: ' + k); delete open[k]; }
  });
  props.setProperty('HEALTH_OPEN', JSON.stringify(open));
  if (lines.length) logWebsite_('**Website health check**\n' + lines.join('\n'));
  return issues;
}

function createHealthCheckTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'healthCheck') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('healthCheck').timeBased().everyHours(1).create();
}

// =====================================================================
// 18. ONE-OFF / LEGACY UTILITIES (SAFE TO DELETE IF UNUSED)
// =====================================================================

function migrateVaultColumn() {
  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ma = ss.getSheetByName('MemberActivity');
  var oldCol = VAULT_COL;
  var s11 = monthBlock_(ma, 11), s12 = monthBlock_(ma, 12);
  if (!s11 || !s12) throw new Error('The month 11 and month 12 blocks must be in row 1 of MemberActivity.');
  if (s12 + 2 !== oldCol) {
    Logger.log('No clash: the vault column (' + oldCol + ') is not the month 12 RespectLoss column (' + (s12 + 2) + ').');
    return;
  }

  var bk = ss.getSheetByName(ROLL_FORMULAS_);
  if (!bk || bk.getLastRow() < 2) throw new Error('No formula backup found. Run freezeFinishedMonths first.');
  var tpl = null, tag = '';
  bk.getRange(2, 1, bk.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var t = String(r[0]).trim();
    if (!/^\d{4}-\d{2}$/.test(t) || t <= tag) return;
    try {
      var f = JSON.parse(r[1]);
      if (Array.isArray(f) && f.length && f[0].length === 3) { tpl = f; tag = t; }
    } catch (e) {}
  });
  if (!tpl) throw new Error('No usable month formula backup found.');

  var last = Math.min(ma.getLastRow(), MA_LIST_LAST_), n = last - 1;
  var newCol = Math.max(ma.getLastColumn() + 2, oldCol + 2);
  if (ma.getMaxColumns() < newCol) ma.insertColumnsAfter(ma.getMaxColumns(), newCol - ma.getMaxColumns());

  var oldVals = ma.getRange(2, oldCol, n, 1).getValues();
  var dest = ma.getRange(2, newCol, n, 1);
  dest.setNumberFormat('@');
  dest.setValues(oldVals);
  ma.getRange(1, newCol).setValue('Vault Balance');
  props.setProperty('VAULT_COL', String(newCol));

  var lost = ma.getRange(2, oldCol, n, 1);
  ma.getRange(2, s11 + 2, n, 1).copyTo(lost, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  var rows = [];
  for (var i = 0; i < n; i++) rows.push([(tpl[i] || tpl[tpl.length - 1])[2]]);
  lost.setFormulasR1C1(rows);

  var letter = ma.getRange(1, newCol).getA1Notation().replace(/\d+/g, '');
  Logger.log('Vault balances moved to column ' + letter + ' (' + newCol + '). The month 12 RespectLoss formulas are back in column ' + ma.getRange(1, oldCol).getA1Notation().replace(/\d+/g, '') + '. Formula template taken from ' + tag + '.');
}

function rotateVaultKey() {
  var props = PropertiesService.getScriptProperties();
  var old = props.getProperty('VAULT_KEY');
  var before = props.getProperty('VAULT_LAST_SYNC');
  var fresh = (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  props.setProperty('VAULT_KEY', fresh);
  var ok = false;
  try {
    syncVaultBalances();
    ok = props.getProperty('VAULT_LAST_SYNC') !== before;
  } catch (e) {
    Logger.log('Sync error: ' + e.message);
  }
  if (!ok) {
    if (old) props.setProperty('VAULT_KEY', old); else props.deleteProperty('VAULT_KEY');
    Logger.log('Rotation cancelled and the old key restored, because the balances could not be re-encrypted. Try again in a few minutes.');
    return;
  }
  testVaultCrypto();
  Logger.log('VAULT_KEY rotated and every balance re-encrypted with the new key.');
}

function resetChainAlertState() {
  PropertiesService.getScriptProperties().deleteProperty('CHAIN_ALERT_STATE');
  Logger.log('Chain alert state cleared');
}

function clearLedgerBefore2026() {
  var sh = ledgerSheet_();
  var rows = ledgerRead_().filter(function (x) { return x.date && x.date < '2026-01-01'; })
    .map(function (x) { return x.row; }).sort(function (a, b) { return b - a; });
  rows.forEach(function (r) { sh.deleteRow(r); });
  Logger.log('Removed ' + rows.length + ' ledger rows dated before 2026.');
}

function clearArchiveMonth(year, month) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ROLL_ARCHIVE_);
  if (!sh || sh.getLastRow() < 2) return;
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues();
  for (var i = v.length - 1; i >= 0; i--) {
    if (Number(v[i][0]) === year && Number(v[i][1]) === month) sh.deleteRow(i + 2);
  }
  Logger.log('Cleared ' + year + '-' + month);
}

function archiveMonthFromSheet_(year, month) {
  if (archiveHas_(year, month)) return { skipped: true, rows: 0 };
  var ma = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  if (!ma) throw new Error("Sheet 'MemberActivity' not found.");
  var start = monthBlock_(ma, month);
  if (!start) throw new Error('No column block for month ' + month + ' in row 1 of MemberActivity.');
  var last = Math.min(ma.getLastRow(), MA_LIST_LAST_);
  var who = ma.getRange(2, 2, last - 1, 2).getDisplayValues();
  var vals = ma.getRange(2, start, last - 1, 3).getValues();
  var rows = [];
  for (var k = 0; k < who.length; k++) {
    var id = String(who[k][0]).replace(/^'/, '').trim();
    if (!/^\d+$/.test(id)) continue;
    var key = memberNameKey_(who[k][1]);
    var nm = key === '6-3' ? '6-3' : String(who[k][1]).replace(/^'/, '').trim();
    var r = round2_(vals[k][1]);
    rows.push({ id: id, name: nm, h: Number(vals[k][0]) || 0, r: r, l: round2_(vals[k][2]), nb: r });
  }
  return { skipped: false, rows: writeArchive_(year, month, rows) };
}

function backfillArchive(year, throughMonth) {
  var now = new Date();
  year = year || now.getUTCFullYear();
  var through = throughMonth || (year === now.getUTCFullYear() ? now.getUTCMonth() : 12);
  for (var m = 1; m <= through; m++) {
    try {
      var r = archiveMonthFromSheet_(year, m);
      Logger.log(year + '-' + m + ': ' + (r.skipped ? 'already archived' : r.rows + ' members archived'));
    } catch (e) {
      Logger.log(year + '-' + m + ': ' + e.message);
    }
  }
}

function freezeFinishedMonths(year) {
  var now = new Date();
  year = year || now.getUTCFullYear();
  var through = year === now.getUTCFullYear() ? now.getUTCMonth() : 12;
  for (var m = 1; m <= through; m++) {
    try {
      var f = freezeMonth_(year, m);
      Logger.log(year + '-' + m + ': froze ' + f.rows + ' rows');
    } catch (e) {
      Logger.log(year + '-' + m + ': ' + e.message);
    }
  }
}

function restoreMonthFormulas(year, month) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(ROLL_FORMULAS_);
  if (!sh) throw new Error('No formula backup exists yet.');
  var tag = year + '-' + ('0' + month).slice(-2);
  var data = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 2).getValues(), json = null;
  for (var i = 0; i < data.length; i++) { if (String(data[i][0]).trim() === tag) json = data[i][1]; }
  if (!json) throw new Error('No backup for ' + tag + '.');
  var f = JSON.parse(json), ma = ss.getSheetByName('MemberActivity'), start = monthBlock_(ma, month);
  if (!start) throw new Error('No column block for month ' + month + '.');
  ma.getRange(2, start, f.length, 3).setFormulasR1C1(f);
  Logger.log('Formulas restored for ' + tag);
}

// Best 3 of 4 Sundays per cycle, built from the Race Log
function getCycleStandings(token, cycle) {
  requireTab_(requireSession_(token), 'races');
  var START = race27Start_();
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Race Log');
  var curIdx = Math.floor((Date.now() - START) / 604800000);
  var cur = Math.max(1, Math.min(13, Math.floor(curIdx / 4) + 1));
  cycle = Math.max(1, Math.min(13, Number(cycle) || cur));
  var weeks = [0, 1, 2, 3].map(function (w) {
    return Utilities.formatDate(new Date(START + ((cycle - 1) * 4 + w) * 604800000), 'UTC', 'd MMM');
  });
  var drivers = {}, seen = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 5).getDisplayValues().forEach(function (r) {
      var id = String(r[0]).replace(/^'/, '').trim(), name = String(r[1]).replace(/^'/, '').trim();
      var m = String(r[4]).match(/(\d{4})-(\d{2})-(\d{2})/);
      if (!id || !name || !m) return;
      var idx = Math.floor((Date.UTC(+m[1], +m[2] - 1, +m[3]) - START) / 604800000);
      if (idx < 0 || idx >= 52 || Math.floor(idx / 4) + 1 !== cycle) return;
      var key = memberNameKey_(name), sk = id + '|' + key;
      if (seen[sk]) return; seen[sk] = 1;
      if (!drivers[key]) drivers[key] = { name: name, w: [null, null, null, null] };
      var w = idx % 4;
      drivers[key].w[w] = (drivers[key].w[w] || 0) + (Number(r[3]) || 0);
    });
  }
  var list = Object.keys(drivers).map(function (k) {
    var d = drivers[k], ps = d.w.filter(function (v) { return v !== null; }).sort(function (a, b) { return b - a; });
    return { name: d.name, w: d.w, entries: ps.length, best: ps[0] || 0, total: ps.slice(0, 3).reduce(function (a, b) { return a + b; }, 0) };
  }).sort(function (a, b) { return (b.total - a.total) || (b.best - a.best) || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1); });
  list.forEach(function (d, i) { d.rank = i + 1; d.prize = CYCLE_PRIZES_[i] || ''; });
  var elig = list.filter(function (d) { return d.entries >= 4; });
  if (elig.length > 5) elig[elig.length - 1].prize = '1x Lollipop + cycle title (Wooden Spoon)';
  return { cycle: cycle, weeks: weeks, drivers: list };
}

