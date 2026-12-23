// =====================================================================
// Tests.gs — diagnostics, previews, and preflight checks moved out of Code.gs
// Not called by the live website or any automatic trigger.
// Safe to keep in a separate file in Apps Script for occasional checks,
// or delete completely once you no longer need them.
// =====================================================================
// (from Code.gs lines 3281-3285)
function previewRosterAdd() {
  var a = autoAddMembers_(true);
  Logger.log(a.added.length ? 'Would add:\n' + a.added.join('\n') : 'Nobody to add.');
  if (a.full) Logger.log('The list is full, some members would not fit.');
}

// (from Code.gs lines 3839-3854)
function diagChainAlert() {
  var props = PropertiesService.getScriptProperties(), L = [];
  L.push('Webhook set: ' + !!String(props.getProperty('CHAIN_WEBHOOK_URL') || '').trim());
  var role = String(props.getProperty('CHAIN_PING_ROLE_ID') || '').trim();
  L.push('Ping role: ' + (role ? (/^\d{17,20}$/.test(role) ? 'looks valid' : 'NOT a valid role ID (should be 17 to 20 digits only)') : 'not set'));
  var n = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'chainAlertCheck'; }).length;
  L.push('Triggers for chainAlertCheck: ' + n + (n === 1 ? '' : ' (should be exactly 1, run createChainAlertTrigger)'));
  L.push('Saved state: ' + (props.getProperty('CHAIN_ALERT_STATE') || '(none)'));
  try {
    var resp = UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=chain&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true });
    L.push('Torn chain reply: ' + resp.getContentText().slice(0, 500));
  } catch (e) { L.push('Torn fetch failed: ' + e.message); }
  L.push('Test message with ping sent: ' + chainDiscord_('🧪 Chain alert test (with role ping)', true));
  L.push('Test message without ping sent: ' + chainDiscord_('🧪 Chain alert test (plain)', false));
  Logger.log(L.join('\n'));
}

// (from Code.gs lines 4112-4118)
function diagCrimeItems() {
  var j = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/v2/faction/crimes?cat=active',
    { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true }).getContentText());
  var list = j.crimes || j.data || [];
  if (!Array.isArray(list)) list = Object.keys(list).map(function (k) { return list[k]; });
  Logger.log(JSON.stringify(list[0] || j).slice(0, 1800));
}

// (from Code.gs lines 4497-4500)
function diagRaceList() {
  var resp = UrlFetchApp.fetch('https://api.torn.com/v2/racing/races?limit=3&sort=desc', { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true });
  Logger.log(resp.getContentText().slice(0, 1500));
}

// (from Code.gs lines 4799-4807)
function previewRollover() {
  var d = new Date(Date.now() - 86400000), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  var tot = attackYearTotals_(y)[m] || {}, hits = 0, resp = 0, lost = 0;
  Object.keys(tot).forEach(function (k) { hits += tot[k].h; resp += tot[k].r; lost += tot[k].l; });
  var ma = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  Logger.log('Month ' + y + '-' + m + ' | roster ' + memberRoster_().list.length + ' members | hits ' + hits +
    ' | respect ' + round2_(resp) + ' | lost ' + round2_(lost) + ' | sheet block column ' + monthBlock_(ma, m) +
    ' | already archived: ' + archiveHas_(y, m));
}

// (from Code.gs lines 4809-4829)
function compareMonthToSheet(month) {
  var now = new Date(), year = now.getUTCFullYear();
  month = month || (now.getUTCMonth() + 1);
  var ma = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('MemberActivity');
  var start = monthBlock_(ma, month);
  if (!start) throw new Error('No column block for month ' + month + '.');
  var last = Math.min(ma.getLastRow(), MA_LIST_LAST_);
  var who = ma.getRange(2, 3, last - 1, 1).getDisplayValues();
  var vals = ma.getRange(2, start, last - 1, 3).getValues();
  var tot = attackYearTotals_(year)[month] || {}, lines = [];
  for (var k = 0; k < who.length; k++) {
    var key = memberNameKey_(who[k][0]);
    if (!key) continue;
    var t = tot[key] || { h: 0, r: 0, l: 0 };
    var sh = Number(vals[k][0]) || 0, sr = Number(vals[k][1]) || 0, sl = Number(vals[k][2]) || 0;
    if (Math.abs(sh - t.h) > 0.5 || Math.abs(sr - t.r) > 0.5 || Math.abs(sl - t.l) > 0.5) {
      lines.push(who[k][0] + ' | sheet ' + sh + ' / ' + round2_(sr) + ' / ' + round2_(sl) + ' | counted ' + t.h + ' / ' + round2_(t.r) + ' / ' + round2_(t.l));
    }
  }
  Logger.log(lines.length ? 'Differences (hits / respect / lost):\n' + lines.join('\n') : 'All members match for month ' + month);
}

// (from Code.gs lines 5038-5182)
function preflight(sendTest) {
  var out = [], bad = 0, warn = 0;
  var ok = function (t) { out.push('✅ ' + t); };
  var no = function (t) { bad++; out.push('❌ ' + t); };
  var wn = function (t) { warn++; out.push('⚠️ ' + t); };
  var info = function (t) { out.push('ℹ️ ' + t); };
  var step = function (name, fn) {
    out.push('', '— ' + name);
    try { fn(); } catch (e) { no(name + ' check crashed: ' + e.message); }
  };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var props = PropertiesService.getScriptProperties();
  var now = new Date(), y = now.getUTCFullYear(), cm = now.getUTCMonth() + 1;
  var gmt = /^(GMT|UTC|Etc\/GMT|Etc\/UTC)$/;

  step('Time zones', function () {
    var a = Session.getScriptTimeZone(), b = ss.getSpreadsheetTimeZone();
    (gmt.test(a) ? ok : wn)('Project time zone: ' + a + (gmt.test(a) ? '' : ' (set it to GMT in Project Settings)'));
    (gmt.test(b) ? ok : wn)('Spreadsheet time zone: ' + b + (gmt.test(b) ? '' : ' (set it to GMT in File > Settings)'));
  });

  step('Script properties', function () {
    [['TORN_API_KEY', 1], ['FACTION_ID', 1], ['LEADER_WEBHOOK_URL', 1], ['VAULT_KEY', 0], ['CHAIN_WEBHOOK_URL', 0],
     ['CHAT_WEBHOOK_URL', 0], ['BOT_SECRET', 0], ['SHEET_URL_MAIN', 0]].forEach(function (p) {
      if (String(props.getProperty(p[0]) || '').trim()) ok(p[0] + ' is set');
      else if (p[1]) no(p[0] + ' is missing');
      else wn(p[0] + ' is missing' + (p[0] === 'BOT_SECRET' ? ' (every Discord bot and chat bridge call is rejected without it)' : ''));
    });
    ['GOAL_YEAR', 'GOAL_RESPECT', 'ROLLOVER_FREEZE', 'ATTACKS_KEEP_DAYS', 'ROLLOVER_DONE'].forEach(function (k) {
      info(k + ' = ' + (props.getProperty(k) || '(not set)'));
    });
    var gy = goalYear_();
    if (gy !== y && gy !== y + 1) wn('GOAL_YEAR is ' + gy + ', which is neither this year nor next');
    var gb = props.getProperty('GOAL_BASELINE');
    if (gb) wn('GOAL_BASELINE is set to ' + gb + '. It overrides the 31 December reading, so delete it once FactionRespect holds that reading.');
    if (rollProp_('ROLLOVER_FREEZE', 'yes') === 'no') wn('ROLLOVER_FREEZE is no, so freezing and pruning are skipped');
    var mem = String(props.getProperty('MEMBER_IDS') || '').split(',').filter(function (s) { return s.trim(); }).length;
    info('MEMBER_IDS holds ' + mem + ' ids' + (mem ? '' : ' (empty means every faction member can log in)'));
  });

  step('Triggers', function () {
    var have = {};
    ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); have[h] = (have[h] || 0) + 1; });
    [['monthlyRollover', 1], ['yearlySummaryJob', 1], ['fetchFactionAttacks', 1], ['snapshotFactionRespect', 1],
     ['syncVaultBalances', 0], ['chainAlertCheck', 0], ['syncMembersNotInList', 0], ['fetchFactionCrimes', 0]].forEach(function (p) {
      var n = have[p[0]] || 0;
      if (!n) (p[1] ? no : wn)('No trigger for ' + p[0]);
      else if (n > 1) wn(n + ' triggers for ' + p[0] + ' (duplicates, delete the extras)');
      else ok('Trigger for ' + p[0]);
    });
  });

  step('Sheets', function () {
    ['Attacks', 'MemberActivity', 'PlayerHits', 'Chain Log', 'Race Log', 'Crimes', 'CrimeData', 'CrimeItems',
     'FactionRespect', 'FactionStocks', 'MonthlyArchive', 'YearSummary'].forEach(function (n) {
      if (ss.getSheetByName(n)) ok(n); else no('Sheet missing: ' + n);
    });
    ['Halloween', 'MonthFormulas'].forEach(function (n) {
      if (!ss.getSheetByName(n)) wn('Sheet not found: ' + n);
    });
  });

  step('Monthly archive', function () {
    var roster = memberRoster_().list.length, arch = readArchive_(y);
    info('Roster has ' + roster + ' members');
    if (cm === 1) { info('January: nothing to check yet'); return; }
    for (var m = 1; m < cm; m++) {
      var rows = arch.byMonth[m] ? Object.keys(arch.byMonth[m]).length : 0;
      if (!rows) no(y + '-' + m + ' is not in the archive');
      else if (rows < roster) wn(y + '-' + m + ' archived ' + rows + ' rows, roster is ' + roster + ' (members who joined later are expected)');
      else ok(y + '-' + m + ' archived (' + rows + ' rows)');
    }
  });

  step('MemberActivity month columns', function () {
    var ma = ss.getSheetByName('MemberActivity');
    var last = Math.min(ma.getLastRow(), MA_LIST_LAST_);
    for (var m = 1; m <= 12; m++) {
      var s = monthBlock_(ma, m);
      if (!s) { no('No column block for month ' + m + ' in row 1'); continue; }
      if (m < cm) {
        var f = ma.getRange(2, s, last - 1, 3).getFormulas();
        var has = f.some(function (r) { return r.some(function (x) { return x !== ''; }); });
        (has ? wn : ok)('Month ' + m + (has ? ' still holds formulas, run freezeFinishedMonths' : ' is frozen'));
      } else {
        ok('Month ' + m + ' block found');
      }
    }
  });

  step('Attacks sheet', function () {
    var sh = ss.getSheetByName('Attacks'), n = sh.getLastRow() - 1;
    if (n < 1) { no('Attacks is empty'); return; }
    var top = sh.getRange(2, 3, Math.min(n, 300), 1).getValues(), newest = 0;
    top.forEach(function (r) {
      var v = r[0], t = v instanceof Date ? v.getTime() : Date.parse(String(normDate_(v).s).replace(' ', 'T') + 'Z');
      if (isFinite(t) && t > newest) newest = t;
    });
    var hrs = newest ? (Date.now() - newest) / 3600000 : null;
    info(n + ' rows in Attacks');
    if (hrs === null) wn('Could not read the newest attack time');
    else if (hrs > 48) no('Newest attack is ' + Math.round(hrs) + ' hours old: fetchFactionAttacks looks stuck');
    else if (hrs > 6) wn('Newest attack is ' + Math.round(hrs) + ' hours old (fine if the faction was quiet)');
    else ok('Newest attack is ' + hrs.toFixed(1) + ' hours old');
  });

  step('Faction respect readings', function () {
    var snaps = readSnaps_();
    if (!snaps.length) { no('FactionRespect has no readings'); return; }
    var yest = Utilities.formatDate(new Date(Date.now() - 86400000), 'UTC', 'yyyy-MM-dd');
    var lastD = snaps[snaps.length - 1][0];
    (lastD >= yest ? ok : no)('Latest reading is from ' + lastD);
    info('First reading is from ' + snaps[0][0] + ', ' + snaps.length + ' readings in total');
    if (snaps[0][0] > y + '-01-01') wn('Readings start after 1 January ' + y + ', so the ' + y + ' summary will have no start respect. Fill it in YearSummary by hand after it is written.');
  });

  step('Prune safety (next rollover)', function () {
    var keep = Number(rollProp_('ATTACKS_KEEP_DAYS', '60')) || 60;
    var r = preflightPrune_(y, cm, keep);
    info('The rollover on 1st of next month will remove ' + r.prunable + ' Attacks rows');
    if (r.missing) {
      no(r.missing + ' of those rows are hits from earlier months with no matching PlayerHits entry. Examples: ' + r.sample.join(' | '));
    } else {
      ok('Every earlier-month hit about to be removed is already in PlayerHits');
    }
  });

  step('Next rollover', function () {
    info('The next monthly rollover will process ' + y + '-' + ('0' + cm).slice(-2));
    info('Last completed: ' + (props.getProperty('ROLLOVER_DONE') || 'none yet'));
  });

  if (sendTest) {
    step('Discord test messages', function () {
      var a = notifyLeaders_('✅ Preflight test: leaders webhook works.');
      (a.ok ? ok : no)('Leaders webhook ' + (a.ok ? 'sent' : 'failed: ' + a.reason));
      var b = chainDiscord_('✅ Preflight test: chain webhook works.', false);
      (b ? ok : wn)('Chain webhook ' + (b ? 'sent' : 'failed'));
    });
  }

  var text = out.join('\n') + '\n\n' + bad + ' problems, ' + warn + ' warnings';
  Logger.log(text);
  return text;
}

// (from Code.gs lines 5184-5217)
function preflightPrune_(y, m, keep) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var att = ss.getSheetByName('Attacks'), ph = ss.getSheetByName('PlayerHits');
  var res = { prunable: 0, missing: 0, sample: [] };
  if (!att || att.getLastRow() < 2) return res;
  var roster = memberRoster_().byKey, best = {};
  if (ph && ph.getLastRow() > 1) {
    ph.getRange(2, 1, ph.getLastRow() - 1, 15).getValues().forEach(function (r) {
      var resp = toRespect_(r[12]);
      if (!isFinite(resp)) return;
      var k = pairKey_(r);
      if (best[k] === undefined || resp > best[k]) best[k] = resp;
    });
  }
  var cutoff = Date.UTC(y, m, 1) - keep * 86400000, limit = y * 12 + m;
  att.getRange(2, 1, att.getLastRow() - 1, 15).getValues().forEach(function (r) {
    var ref = normDate_(r[2]);
    if (!ref.s) ref = normDate_(r[1]);
    var d = String(ref.s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!d) return;
    var ts = Date.UTC(+d[1], +d[2] - 1, +d[3]), ym = (+d[1]) * 12 + (+d[2]);
    if (!(ts < cutoff && ym <= limit)) return;
    res.prunable++;
    if (ym >= limit) return;
    var resp = toRespect_(r[12]);
    if (!isFinite(resp) || resp <= 0 || isBonusRespect_(resp) || !roster[memberNameKey_(r[4])]) return;
    var k = pairKey_(r);
    if (best[k] === undefined || best[k] < resp - 0.0001) {
      res.missing++;
      if (res.sample.length < 5) res.sample.push(cleanCell_(r[4]) + '>' + cleanCell_(r[8]) + ' ' + ref.s.slice(0, 10) + ' ' + resp);
    }
  });
  return res;
}

// (from Code.gs lines 5246-5250)
function diagRecentRaces() {
  var r = UrlFetchApp.fetch('https://api.torn.com/v2/user/races?limit=3&sort=desc',
    { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true });
  Logger.log(r.getContentText().slice(0, 1500));
}

// (from Code.gs lines 5649-5660)
function diagLiveShapes() {
  var key = PropertiesService.getScriptProperties().getProperty('DIAG_KEY');
  if (!key) { Logger.log('Set Script Property DIAG_KEY to your Torn key first, then delete it afterwards.'); return; }
  var L = [];
  [['hof', lv1_('hof', key)], ['property', lv2_('user/property', key)], ['equipment', lv2_('user/equipment', key)],
   ['job', lv2_('user/job', key)], ['merits', lv1_('merits', key)], ['honors', lv1_('honors', key)],
   ['stats', lv2_('user/personalstats?stat=xantaken,strength,manuallabor&timestamp=' + (Math.floor(Date.now() / 1000) - 86400 * 7), key)],
   ['company', lv1_('profile,detailed,stock', key, 'company')]].forEach(function (x) {
    L.push('--- ' + x[0] + '\n' + UrlFetchApp.fetch(x[1].url, x[1]).getContentText().slice(0, 900));
  });
  Logger.log(L.join('\n'));
}

// (from Code.gs lines 5756-5765)
function warmLeaderPages_() {
  try {
    var y = new Date().getUTCFullYear();
    var full = yearViewBuild_(y, true);
    cachePutBig_('yv_' + y + 'L', JSON.stringify(full), 3700);
    var m = JSON.parse(JSON.stringify(full)); m.members = null;
    cachePutBig_('yv_' + y + 'M', JSON.stringify(m), 3700);
  } catch (e) { Logger.log('warm year view failed: ' + e.message); }
  try { syncLedger_(); } catch (e) { Logger.log('ledger sync failed: ' + e.message); }
}

// (from Code.gs lines 5768-5795)
function diagSlowPages() {
  var L = [], ss = SpreadsheetApp.getActiveSpreadsheet(), y = goalYear_();
  ['Attacks', 'Crimes', 'Chain Log', 'Race Log', 'MemberActivity', 'Faction Overview', 'FactionRespect', 'MonthlyArchive'].forEach(function (n) {
    var sh = ss.getSheetByName(n);
    L.push('Sheet ' + n + ': ' + (sh ? sh.getLastRow() + ' rows x ' + sh.getLastColumn() + ' cols' : 'MISSING'));
  });
  var t = function (name, fn) {
    var s = Date.now(), r;
    try { r = fn(); } catch (e) { r = 'ERROR ' + e.message; }
    L.push(name + ': ' + (Date.now() - s) + ' ms' + (typeof r === 'string' ? ' (' + r + ')' : ''));
  };
  CacheService.getScriptCache().remove('goal_now');
  t('Torn call: faction respect', function () { return factionRespectNow_(); });
  t('readSnaps_', function () { return readSnaps_(); });
  t('getCrimeRows_ (all columns)', function () { return getCrimeRows_(); });
  t('getCrimeLite_ (needed columns)', function () { return getCrimeLite_(); });
  t('memberRoster_', function () { return memberRoster_(); });
  t('readArchive_', function () { return readArchive_(y); });
  t('attackYearTotals_ (reads Attacks)', function () { return attackYearTotals_(y); });
  t('Faction Overview J2:U16', function () { return ss.getSheetByName('Faction Overview').getRange('J2:U16').getDisplayValues(); });
  t('yearViewBuild_ (Overview page)', function () { return yearViewBuild_(new Date().getUTCFullYear(), true); });
  cacheBust_('goalhits_' + y);
  t('goalHits_ (uncached)', function () { return goalHits_(y); });
  t('buildFactionGoal_ (Goal page)', function () { return buildFactionGoal_(); });
  warmGoalCaches_(); warmGoalFull_(); warmLeaderPages_();
  L.push('Caches re-warmed.');
  Logger.log(L.join('\n'));
}

// (from Code.gs lines 6360-6387)
function sheetInventory() {
  var used = {
    'Attacks': 'live: attack fetch, rolled into PlayerHits then pruned monthly',
    'PlayerHits': 'live: Player Hits page and import',
    'MemberActivity': 'live: roster, vault balances, Discord IDs, old month columns',
    'MonthlyArchive': 'live: yearly member totals',
    'MonthFormulas': 'backup of month formulas (restore only)',
    'YearSummary': 'live: yearly summaries',
    'FactionRespect': 'live: hourly respect readings',
    'Chain Log': 'live', 'Race Log': 'live', 'Crimes': 'live', 'CrimeData': 'live', 'CrimeItems': 'live (Torn item prices)',
    'CarClasses': 'live (car to class)', 'FactionStocks': 'live', 'StockMonthly': 'live (new)',
    'FactionLedger': 'live', 'LedgerConfig': 'live (item prices)',
    'Chat': 'live', 'BattleLog': 'live', 'CompanyLog': 'live', 'FundRequests': 'live (requests list)',
    'Halloween': 'seasonal',
    'Faction Overview': 'LEGACY?: only the "old table" panels on Faction Live',
    'FactionOverview.Years': 'LEGACY?: Past Years tab, covered by Yearly Overview / Summaries',
    'MemberActivity.Year': 'LEGACY?: Past Years tab, covered by MonthlyArchive',
    'OrganisedCrime.Year': 'LEGACY?: Past Years tab',
    'FactionStocks.Growth': 'LEGACY?: Past Years tab, covered by StockMonthly + Ledger',
    'FactionStock.Growth': 'LEGACY?: same as above (alternate spelling)'
  };
  var L = [];
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (sh) {
    var n = sh.getName();
    L.push(n + ' | ' + sh.getLastRow() + ' rows x ' + sh.getLastColumn() + ' cols' + (sh.isSheetHidden() ? ' | hidden' : '') + ' | ' + (used[n] || 'NOT USED BY THE CODE'));
  });
  Logger.log(L.join('\n'));
}

// (from Code.gs lines 6391-6413)
function findSheetDependencies() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var cand = ['Anonymous', 'Old-Members', 'FactionHitsYATA', 'DiscordLinks', 'Live-HW.25', 'HW.25.Data.Only',
    'Faction Overview', 'FactionOverview.Years', 'MemberActivity.Year', 'OrganisedCrime.Year', 'FactionStocks.Growth'];
  var hits = {};
  ss.getSheets().forEach(function (sh) {
    var r = Math.min(sh.getLastRow(), 150), c = Math.min(sh.getLastColumn(), 120);
    if (r < 1 || c < 1) return;
    var seen = {};
    sh.getRange(1, 1, r, c).getFormulas().forEach(function (row) {
      row.forEach(function (x) {
        if (!x) return;
        cand.forEach(function (n) {
          if (n !== sh.getName() && x.indexOf(n + '!') > -1) seen[n] = (seen[n] || 0) + 1;
        });
      });
    });
    Object.keys(seen).forEach(function (n) { (hits[n] = hits[n] || []).push(sh.getName() + ' (' + seen[n] + ' formulas)'); });
  });
  Logger.log(cand.map(function (n) {
    return n + ' <- ' + (hits[n] ? hits[n].join(', ') : 'nothing points at it');
  }).join('\n'));
}

// (from Code.gs lines 6442-6459)
function diagItemPrice(name) {
  name = String(name || 'Ruby').trim();
  var L = [], lower = name.toLowerCase();
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CRIME_ITEMS_SHEET);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(3, Math.min(5, sh.getLastColumn()))).getValues().forEach(function (r) {
      if (String(r[1]).trim().toLowerCase() === lower) L.push('CrimeItems row: id ' + r[0] + ' | value used ' + r[2] + ' | market ' + r[3] + ' | npc ' + r[4]);
    });
  }
  if (!L.length) L.push('CrimeItems has no row named ' + name);
  var j = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/torn/?selections=items&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true }).getContentText());
  Object.keys(j.items || {}).forEach(function (id) {
    var it = j.items[id];
    if (String(it.name).trim().toLowerCase() === lower) L.push('Torn API: id ' + id + ' | market_value ' + it.market_value + ' | sell_price ' + it.sell_price);
  });
  L.push('Price the code will use: ' + (getItemPriceMap_()[lower] || 0));
  Logger.log(L.join('\n'));
}

// (from Code.gs lines 6464-6555)
function preflight2() {
  var out = [], bad = 0, warn = 0;
  var ok = function (t) { out.push('✅ ' + t); };
  var no = function (t) { bad++; out.push('❌ ' + t); };
  var wn = function (t) { warn++; out.push('⚠️ ' + t); };
  var info = function (t) { out.push('ℹ️ ' + t); };
  var step = function (name, fn) {
    out.push('', '— ' + name);
    try { fn(); } catch (e) { no(name + ' check crashed: ' + e.message); }
  };
  var ss = SpreadsheetApp.getActiveSpreadsheet(), props = PropertiesService.getScriptProperties();
  var y = new Date().getUTCFullYear();

  step('Torn', function () {
    var j = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/faction/' + FACTION_ID + '?selections=basic&key=' + encodeURIComponent(tornKey_()), { muteHttpExceptions: true }).getContentText());
    if (j.error) no('Server key rejected: ' + (j.error.error || 'error')); else ok('Server key works, ' + Object.keys(j.members || {}).length + ' faction members');
    var c = JSON.parse(UrlFetchApp.fetch('https://api.torn.com/v2/faction/crimes?cat=active', { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true }).getContentText());
    if (c.error) no('Organised crimes call failed: ' + (c.error.error || 'error')); else ok('Organised crimes call works');
  });

  step('Vault', function () {
    var ma = ss.getSheetByName('MemberActivity'), s12 = monthBlock_(ma, 12);
    if (s12 && s12 + 2 === VAULT_COL) no('Month 12 RespectLoss column is also the vault column (' + VAULT_COL + '). Run migrateVaultColumn BEFORE 1 January or the rollover freeze will hit vault data.');
    else ok('Vault column ' + VAULT_COL + ' does not clash with month 12');
    var t = Date.parse(props.getProperty('VAULT_LAST_SYNC') || ''), hrs = isFinite(t) ? (Date.now() - t) / 3600000 : null;
    if (hrs === null) wn('Vault has never synced'); else (hrs > 3 ? wn : ok)('Vault last synced ' + hrs.toFixed(1) + ' hours ago');
  });

  step('Year end', function () {
    var ys = ss.getSheetByName(ROLL_SUMMARY_);
    if (!ys || String(ys.getRange(1, 1).getValue()).trim() !== 'Year') wn('YearSummary has no header row. Delete the empty sheet so it is recreated, or paste the header into row 1.');
    else ok('YearSummary has its header');
    var v = rollProp_('RESPECT_START_' + y, '');
    (v !== '' ? ok : wn)(v !== '' ? 'RESPECT_START_' + y + ' is set (' + v + ')' : 'RESPECT_START_' + y + ' is not set: the ' + y + ' summary will have no start respect');
    var rs = String(props.getProperty('RACE27_START') || '').trim();
    if (rs && rs < '2027-01-01') wn('RACE27_START is ' + rs + ' (a test value). Delete it, and the test race rows, before the 2027 season.');
    else ok('No test race start date left behind');
  });

  step('Triggers', function () {
    var have = {};
    ScriptApp.getProjectTriggers().forEach(function (t) { have[t.getHandlerFunction()] = 1; });
    if (have.healthCheck) ok('healthCheck trigger'); else wn('No healthCheck trigger (run createHealthCheckTrigger). Nothing will warn you if a job stops.');
    if (!have.syncLedger) info('No separate ledger trigger: the ledger syncs hourly with the respect reading');
  });

  step('Ledger', function () {
    var rows = ledgerRead_();
    var old = rows.filter(function (r) { return r.date && r.date < '2026-01-01'; }).length;
    var unpriced = rows.filter(function (r) { return r.item && r.qty > 0 && !r.unit; }).length;
    info(rows.length + ' ledger rows, start date ' + rollProp_('LEDGER_START', '2026-01-01'));
    (old ? wn : ok)(old ? old + ' rows are dated before 2026: run clearLedgerBefore2026()' : 'Nothing dated before 2026');
    (unpriced ? wn : ok)(unpriced ? unpriced + ' item rows have no price and count as $0' : 'Every item row has a price');
    ['Xanax', 'Lollipop', 'Box of Medical Supplies', 'Medical Item', 'Medical Booster'].forEach(function (n) {
      var p = ledgerPrice_(n);
      (p > 0 ? ok : wn)(n + ': ' + (p > 0 ? '$' + p.toLocaleString() : 'no price, enter it in LedgerConfig'));
    });
    var sm = ss.getSheetByName(STOCKM_SHEET_);
    info(sm ? 'StockMonthly has ' + Math.max(0, sm.getLastRow() - 1) + ' rows' : 'StockMonthly not created yet (it appears when the Stocks tab is first opened)');
    (stockYearTarget_(y) > 0 ? ok : wn)(stockYearTarget_(y) > 0 ? 'Stock target for ' + y + ' found' : 'No stock projection for ' + y + ' in FactionStocks A40:G59');
  });

  step('Organised crimes', function () {
    var cd = ss.getSheetByName('CrimeData'), cr = ss.getSheetByName(CRIMES_SHEET);
    var known = {}, blankLevel = 0;
    cd.getRange(2, 2, Math.max(cd.getLastRow() - 1, 1), 2).getValues().forEach(function (r) {
      var n = String(r[0]).trim().toLowerCase();
      if (!n) return;
      known[n] = true;
      if (r[1] === '' || r[1] == null) blankLevel++;
    });
    (blankLevel ? wn : ok)(blankLevel ? blankLevel + ' crime types in CrimeData have no level' : 'Every crime type in CrimeData has a level');
    var last = cr.getLastRow(), m = Math.min(400, last - 2);
    if (m < 1) { info('No crimes yet'); return; }
    var prices = getItemPriceMap_(), missing = {}, noVal = 0, errs = 0;
    cr.getRange(3, 1, m, Math.max(38, cr.getLastColumn())).getValues().forEach(function (r) {
      var n = String(r[1]).trim();
      if (n && !known[n.toLowerCase()]) missing[n] = true;
      if (String(r[26]).charAt(0) === '#') errs++;
      var items = String(r[7] || '').trim();
      if (items && items.toLowerCase() !== 'none' && (r[37] === '' || r[37] == null) && getMaterialCost_(items, prices) > 0) noVal++;
    });
    var mk = Object.keys(missing);
    (mk.length ? no : ok)(mk.length ? 'Crime types not in CrimeData: ' + mk.join(', ') + ' (run syncCrimeTypes)' : 'Every recent crime type is in CrimeData');
    (errs ? wn : ok)(errs ? errs + ' recent crime rows show an error in the level column' : 'No errors in the level column');
    (noVal ? wn : ok)(noVal ? noVal + ' recent item-reward crimes have no Item value: run backfillCrimeItemValues()' : 'Item values are filled on recent crimes');
  });

  var text = out.join('\n') + '\n\n' + bad + ' problems, ' + warn + ' warnings';
  Logger.log(text);
  return text;
}

// (from Code.gs lines 6906-6911)
function diagChainHourly() {
  var now = Math.floor(Date.now() / 1000);
  var r = UrlFetchApp.fetch('https://api.torn.com/v2/faction/attacks?limit=3&sort=desc&to=' + now,
    { headers: { Authorization: 'ApiKey ' + tornKey_() }, muteHttpExceptions: true });
  Logger.log(r.getContentText().slice(0, 1800));
}
