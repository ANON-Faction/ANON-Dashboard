export type TabKey =
  | 'tornLive'
  | 'playerCrimes'
  | 'playerHits'
  | 'treasury'
  | 'factionLive'
  | 'chains'
  | 'races'
  | 'halloween'
  | 'factionStocks'
  | 'memberActivity'
  | 'organisedCrimes'
  | 'ledger'
  | 'roleReview'
  | 'pastYears'
  | 'backendSetup';

export interface UserSession {
  token: string;
  userKey: string;
  id: string;
  name: string;
  role: 'leader' | 'member';
  position: string;
  tabs: string[];
}

export interface LoginResponse {
  success: boolean;
  message?: string;
  token?: string;
  role?: 'leader' | 'member';
  name?: string;
  id?: string;
  position?: string;
  tabs?: string[];
}

export interface NavItemConfig {
  key: TabKey;
  label: string;
  group: 'Player' | 'Faction' | 'Leadership' | 'Setup';
  requiresTab?: string;
  publicAccessible?: boolean;
}

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
  expired?: boolean;
}

export interface ChatMessage {
  id: number;
  t: number;
  src: string;
  uid: string;
  name: string;
  text: string;
  d?: string;
}

export interface ChatPayload {
  same?: boolean;
  ver: number;
  msgs?: ChatMessage[];
  mod?: boolean;
}

export interface FactionOnlineMember {
  id: string;
  name: string;
  status: string;
  relative: string;
  state: string;
}

export interface FactionOnlineData {
  online: number;
  idle: number;
  offline: number;
  total: number;
  members: FactionOnlineMember[];
  error?: string;
}

export interface VaultMember {
  id: string;
  name: string;
}
