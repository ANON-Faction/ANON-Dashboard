import apiRouterSource from '../../apps-script/ApiRouter.gs?raw';

export const API_ROUTER_GS = apiRouterSource;

export const ENV_EXAMPLE_TEXT = `# Public Google Apps Script Web App URL (ending in /exec).
# This URL is not a secret; all API keys, webhooks, and secrets stay in Apps Script Properties.
VITE_APPS_SCRIPT_URL=""

# Optional base path when deploying to GitHub Pages project subpath, e.g. /anon-dashboard/
VITE_BASE_PATH="/"
`;

export const GITHUB_PAGES_WORKFLOW = `name: Deploy ANON Dashboard to GitHub Pages

on:
  push:
    branches: ["main"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Install dependencies
        run: npm install --legacy-peer-deps --no-audit --no-fund

      - name: Build static frontend
        env:
          VITE_APPS_SCRIPT_URL: \${{ vars.VITE_APPS_SCRIPT_URL }}
          VITE_BASE_PATH: /\${{ github.event.repository.name }}/
        run: npm run build

      - name: Upload GitHub Pages artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: ./dist

  deploy:
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
`;

export interface ScriptPropertyItem {
  name: string;
  category: 'Secret' | 'Config' | 'Runtime State';
  note: string;
}

export const SCRIPT_PROPERTIES_CHECKLIST: ScriptPropertyItem[] = [
  { name: 'TORN_API_KEY', category: 'Secret', note: 'Faction API key used by scheduled feeders. Keep only in Apps Script.' },
  { name: 'VAULT_KEY', category: 'Secret', note: 'Encryption key for member vault balances. Never commit to Git.' },
  { name: 'BOT_SECRET', category: 'Secret', note: 'Shared secret authenticating incoming Discord bot doPost requests.' },
  { name: 'CHAIN_WEBHOOK_URL', category: 'Secret', note: 'Discord webhook URL for chain alert notifications.' },
  { name: 'CHAT_WEBHOOK_URL', category: 'Secret', note: 'Discord webhook URL bridging dashboard chat.' },
  { name: 'LEADER_WEBHOOK_URL', category: 'Secret', note: 'Discord webhook URL for vault requests and leader alerts.' },
  { name: 'WEBSITE_LOG_WEBHOOK_URL', category: 'Secret', note: 'Discord webhook URL for website activity logs.' },
  { name: 'FACTION_ID', category: 'Config', note: 'Numeric Torn faction ID allowed to sign in.' },
  { name: 'SHEET_URL_MAIN', category: 'Config', note: 'URL of the Google Sheet backing this dashboard.' },
  { name: 'LEADER_POSITIONS', category: 'Config', note: 'Comma-separated faction positions granted leader access.' },
  { name: 'GOAL_YEAR', category: 'Config', note: 'Active goal tracking year.' },
  { name: 'RACE27_START', category: 'Config', note: 'Start timestamp/date for the 2027 racing cycle.' },
  { name: 'VAULT_COL', category: 'Config', note: 'Column reference for encrypted vault balances.' },
  { name: 'CHAIN_ALERTS', category: 'Runtime State', note: 'Managed automatically by Apps Script triggers.' },
  { name: 'CHAIN_ALERTS_AT', category: 'Runtime State', note: 'Managed automatically by Apps Script triggers.' },
  { name: 'CHAIN_ALERTS_BY', category: 'Runtime State', note: 'Managed automatically by Apps Script triggers.' },
  { name: 'CHAIN_ALERT_STATE', category: 'Runtime State', note: 'Managed automatically by Apps Script triggers.' },
  { name: 'CHAT_SEQ', category: 'Runtime State', note: 'Auto-incremented chat version counter.' },
  { name: 'HEALTH_OPEN', category: 'Runtime State', note: 'Open health check alert state.' },
  { name: 'NOTLIST_LAST_SYNC', category: 'Runtime State', note: 'Timestamp of last roster sync.' },
  { name: 'OC_PASSRATE_CACHE', category: 'Runtime State', note: 'Cached OC pass-rate lookup.' },
  { name: 'PH_CATCHUP', category: 'Runtime State', note: 'Player hits backfill cursor.' },
];

export const TRIGGER_HEALTH_NOTES = [
  { name: 'snapshotFactionRespect', errorRate: '27.45%', note: 'Check Executions log for Torn API timeouts or rate limits.' },
  { name: 'fetchFactionCrimes', errorRate: '14.29%', note: 'Check Executions log for response errors or missing sheets.' },
  { name: 'syncVaultBalances', errorRate: '0.66%', note: 'Running normally; occasional transient fetch errors.' },
  { name: 'fetchFactionAttacks', errorRate: '0.11%', note: 'Running normally.' },
  { name: 'chainAlertCheck', errorRate: '0.04%', note: 'Running normally.' },
  { name: 'healthCheck', errorRate: '0%', note: 'Healthy.' },
  { name: 'syncMembersNotInList', errorRate: '0%', note: 'Healthy.' },
  { name: 'monthlyRollover', errorRate: 'Scheduled', note: 'Runs monthly.' },
  { name: 'yearlySummaryJob', errorRate: 'Scheduled', note: 'Runs yearly.' },
];
