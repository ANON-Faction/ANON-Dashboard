/**
 * ApiRouter.gs — Drop-in JSON API router for the standalone ANON Dashboard frontend.
 *
 * HOW TO INSTALL:
 * 1. Open your existing Google Apps Script project.
 * 2. Delete or comment out the old `doPost(e)` function in Code.gs (around line 2312).
 * 3. Create a new script file named `ApiRouter.gs` and paste this entire file.
 * 4. Click Deploy -> Manage deployments -> Edit -> New version -> Deploy.
 *    (Execute as: Me | Who has access: Anyone)
 * 5. Copy the Web App URL (ending in `/exec`) into your frontend's `VITE_APPS_SCRIPT_URL`
 *    or GitHub repository Variable, then redeploy GitHub Pages.
 *
 * SECURITY NOTES:
 * - Preserves your existing Discord bot webhook endpoint (requires BOT_SECRET).
 * - Only explicitly allowlisted frontend functions can be called via `doPost`.
 * - Admin triggers, migrations, vault key rotation, and diagnostics are NOT exposed.
 * - All secrets (TORN_API_KEY, VAULT_KEY, BOT_SECRET, webhooks) stay in Script Properties.
 * - Session tokens are verified server-side on every protected action.
 */

var API_ALLOWLIST_ = {
  // Auth
  loginWithApiKey: function (args) { return loginWithApiKey(String(args[0] || '')); },
  logoutSession: function (args, token) { return logoutSession(token); },

  // Navigation & links
  getBackendLinks: function (args, token) { return getBackendLinks(token); },

  // Player Live
  getLiveStatus: function (args, token) { return getLiveStatus(token, args[0]); },
  getLiveProfile: function (args, token) { return getLiveProfile(token, args[0]); },
  getLiveSection: function (args, token) { return getLiveSection(token, args[0], args[1]); },
  getLiveSeries: function (args, token) { return getLiveSeries(token, args[0], args[1], args[2]); },
  getLiveOverviewExtra: function (args, token) { return getLiveOverviewExtra(token, args[0]); },
  getLiveGym: function (args, token) { return getLiveGym(token, args[0]); },
  getLiveJobFac: function (args, token) { return getLiveJobFac(token, args[0]); },
  getLiveAwards: function (args, token) { return getLiveAwards(token, args[0]); },
  getLiveReport: function (args, token) { return getLiveReport(token, args[0], args[1]); },
  getCompanyData: function (args, token) { return getCompanyData(token, args[0], args[1]); },
  saveCompanyDay: function (args, token) { return saveCompanyDay(token, args[0]); },
  getRecentRaces: function (args, token) { return getRecentRaces(token, args[0]); },

  // Presence & Chat
  pingPresence: function (args, token) { return pingPresence(token); },
  getChat: function (args, token) { return getChat(token, args[0]); },
  sendChat: function (args, token) { return sendChat(token, args[0]); },
  deleteChat: function (args, token) { return deleteChat(token, args[0]); },

  // Player Crimes & Hits
  getMemberCrimes: function (args, token) { return getMemberCrimes(token, args[0]); },
  getPlayerHits: function (args, token) { return getPlayerHits(token); },
  importPlayerHits: function (args, token) { return importPlayerHits(token, args[0]); },

  // Vault / Treasury
  getMemberList: function (args, token) { return getMemberList(token); },
  handleMemberRequest: function (args, token) {
    var payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
    payload.token = token;
    return handleMemberRequest(payload);
  },

  // Faction Overview & Live
  getFactionOverviewData: function (args, token) { return getFactionOverviewData(token); },
  getRespectGoalData: function (args, token) { return getRespectGoalData(token); },
  getFactionOnline: function (args, token) { return getFactionOnline(token); },
  getFactionLive: function (args, token) { return getFactionLive(token, args[0]); },
  getFactionGoal: function (args, token) { return getFactionGoal(token); },

  // Chain Watch
  getChainWatch: function (args, token) { return getChainWatch(token); },
  joinChainWatch: function (args, token) { return joinChainWatch(token, args[0]); },
  assignChainWatch: function (args, token) { return assignChainWatch(token, args[0], args[1]); },
  leaveChainWatch: function (args, token) { return leaveChainWatch(token, args[0]); },

  // Chains
  getChainDataOverview: function (args, token) { return getChainDataOverview(token); },
  getChainYearlyArchives: function (args, token) { return getChainYearlyArchives(token); },
  getFactionChains: function (args, token) { return getFactionChains(token); },
  getChainReport: function (args, token) { return getChainReport(token, args[0]); },
  importFactionChain: function (args, token) { return importFactionChain(token, args[0]); },
  getChainAlertSetting: function (args, token) { return getChainAlertSetting(token); },
  setChainAlertSetting: function (args, token) { return setChainAlertSetting(token, args[0]); },
  getChainHourly: function (args, token) { return getChainHourly(token, args[0], args[1]); },

  // Races
  getRacingLeaderboard: function (args, token) { return getRacingLeaderboard(token); },
  getRaceYearlyArchives: function (args, token) { return getRaceYearlyArchives(token); },
  getRaceById: function (args, token) { return getRaceById(token, args[0]); },
  importRaceById: function (args, token) { return importRaceById(token, args[0]); },
  parseAndImportRaceText: function (args, token) { return parseAndImportRaceText(token, args[0]); },

  // Halloween
  getHalloweenEventData: function (args, token) { return getHalloweenEventData(token); },

  // Faction Stocks
  getFactionStocksData: function (args, token) { return getFactionStocksData(token); },
  fetchFactionStockGrowthRecords: function (args, token) { return fetchFactionStockGrowthRecords(token); },
  addFactionStock: function (args, token) { return addFactionStock(token, args[0]); },
  removeFactionStock: function (args, token) { return removeFactionStock(token, args[0], args[1], args[2]); },
  getStockMonthly: function (args, token) { return getStockMonthly(token, args[0]); },
  saveStockMonth: function (args, token) { return saveStockMonth(token, args[0]); },

  // Organised Crimes
  getDashboardData: function (args, token) { return getDashboardData(token, args[0]); },
  getMemberCrimeFitData: function (args, token) { return getMemberCrimeFitData(token); },
  getOptimalLevel8Teams: function (args, token) { return getOptimalLevel8Teams(token); },
  getOrganisedCrimeYearsData: function (args, token) { return getOrganisedCrimeYearsData(token); },

  // Member Activity & Roster
  getMemberActivityYear: function (args, token) { return getMemberActivityYear(token, args[0]); },
  getMemberActivityOverviewYearsData: function (args, token) { return getMemberActivityOverviewYearsData(token); },
  getRosterCheck: function (args, token) { return getRosterCheck(token, args[0]); },
  getMembersNotInList: function (args, token) { return getMembersNotInList(token); },
  refreshMembersNotInList: function (args, token) { return refreshMembersNotInList(token); },

  // Ledger
  getLedger: function (args, token) { return getLedger(token, args[0]); },
  addLedgerEntry: function (args, token) { return addLedgerEntry(token, args[0]); },
  deleteLedgerEntry: function (args, token) { return deleteLedgerEntry(token, args[0]); },
  runLedgerSync: function (args, token) { return runLedgerSync(token); },

  // Role Review
  getRoleReview: function (args, token) { return getRoleReview(token, args[0]); },
  setEoyMode: function (args, token) { return setEoyMode(token, args[0], args[1]); },
  setEoyPaid: function (args, token) { return setEoyPaid(token, args[0], args[1]); },
  postRoleChanges: function (args, token) { return postRoleChanges(token); },

  // Past Years
  getYearSummaries: function (args, token) { return getYearSummaries(token); },
  getYearView: function (args, token) { return getYearView(token, args[0]); },
  getFactionOverviewYearsData: function (args, token) { return getFactionOverviewYearsData(token, args[0]); }
};

var API_PUBLIC_ACTIONS_ = {
  loginWithApiKey: true
};

function apiJson_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Replaces the previous doPost(e) in Code.gs.
 * Supports:
 *   1) Discord bot calls authenticated via `BOT_SECRET` (payload includes `secret`).
 *   2) Frontend RPC calls sent as `Content-Type: text/plain` JSON:
 *      { action: "getFactionOnline", token: "...", args: [] }
 */
function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);

    // 1. Existing Discord bot path (unchanged)
    if (data && typeof data.secret === 'string') {
      var secret = PropertiesService.getScriptProperties().getProperty('BOT_SECRET');
      if (!secret || data.secret !== secret) {
        return apiJson_({ ok: false, success: false, message: 'Unauthorized' });
      }
      var botReply = (data.type === 'chat') ? chatFromDiscord_(data) : handleDiscordRequest_(data);
      return apiJson_(botReply);
    }

    // 2. Standalone web frontend RPC path
    var action = String((data && data.action) || '').trim();
    if (!action || !Object.prototype.hasOwnProperty.call(API_ALLOWLIST_, action)) {
      return apiJson_({ ok: false, error: 'Action not allowed.' });
    }

    var token = String((data && data.token) || '').trim();
    if (!API_PUBLIC_ACTIONS_[action]) {
      var sess = getSession_(token);
      if (!sess) {
        return apiJson_({ ok: false, expired: true, error: 'Session expired. Please sign in again.' });
      }
    }

    var args = (data && Array.isArray(data.args)) ? data.args : [];
    var result = API_ALLOWLIST_[action](args, token);
    return apiJson_({ ok: true, data: result });
  } catch (err) {
    var msg = (err && err.message) ? String(err.message) : 'Request failed.';
    if (/expired/i.test(msg)) {
      return apiJson_({ ok: false, expired: true, error: 'Session expired. Please sign in again.' });
    }
    if (/not allowed/i.test(msg)) {
      return apiJson_({ ok: false, error: 'You do not have access to this section.' });
    }
    Logger.log('ApiRouter error: ' + msg);
    return apiJson_({ ok: false, error: msg.slice(0, 220) });
  }
}
