import type { NavItemConfig, UserSession } from './types';

export const NAV_ITEMS: NavItemConfig[] = [
  // Player
  { key: 'tornLive', label: 'Player Live', group: 'Player', requiresTab: 'tornLive' },
  { key: 'playerCrimes', label: 'Player Crimes', group: 'Player', requiresTab: 'playerCrimes' },
  { key: 'playerHits', label: 'Player Hits', group: 'Player', requiresTab: 'playerHits' },
  { key: 'treasury', label: 'Vault', group: 'Player', requiresTab: 'treasury' },

  // Faction
  { key: 'factionLive', label: 'Faction Live', group: 'Faction', requiresTab: 'factionLive' },
  { key: 'chains', label: 'Chains', group: 'Faction', requiresTab: 'chains' },
  { key: 'races', label: 'Races', group: 'Faction', requiresTab: 'races' },
  { key: 'halloween', label: 'Halloween', group: 'Faction', requiresTab: 'halloween' },

  // Leadership
  { key: 'factionStocks', label: 'Faction Stocks', group: 'Leadership', requiresTab: 'factionStocks' },
  { key: 'memberActivity', label: 'Member Activity', group: 'Leadership', requiresTab: 'memberActivity' },
  { key: 'organisedCrimes', label: 'Organised Crimes', group: 'Leadership', requiresTab: 'organisedCrimes' },
  { key: 'ledger', label: 'Ledger', group: 'Leadership', requiresTab: 'ledger' },
  { key: 'roleReview', label: 'Role Review', group: 'Leadership', requiresTab: 'roleReview' },
  { key: 'pastYears', label: 'Past Years', group: 'Leadership', requiresTab: 'pastYears' },

  // Setup
  { key: 'backendSetup', label: 'Backend Setup', group: 'Setup', publicAccessible: true },
];

export function canAccessTab(session: UserSession | null, item: NavItemConfig): boolean {
  if (item.publicAccessible) return true;
  if (!session) return false;
  if (session.tabs.includes('*')) return true;
  if (!item.requiresTab) return true;
  return session.tabs.includes(item.requiresTab);
}

export function canAccessChat(session: UserSession | null): boolean {
  if (!session) return false;
  return session.tabs.includes('*') || session.tabs.includes('chat');
}

export function isLeaderSession(session: UserSession | null): boolean {
  if (!session) return false;
  return session.role === 'leader' || session.tabs.includes('*');
}
