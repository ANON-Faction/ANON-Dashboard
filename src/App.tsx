import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Crosshair,
  Flame,
  History,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Radio,
  Scale,
  ShieldAlert,
  Sun,
  TrendingUp,
  Trophy,
  Users,
  Vault,
  Wrench,
  X,
  BookOpen,
  UserCheck,
  Activity,
} from 'lucide-react';
import { callGasApi, getEnvApiUrl } from './lib/api';
import { canAccessChat, canAccessTab, NAV_ITEMS } from './lib/nav';
import type { NavItemConfig, TabKey, UserSession } from './lib/types';
import { BrandLogo } from './components/ui/Primitives';
import { LoginScreen } from './components/LoginScreen';
import { ChatDrawer } from './components/ChatDrawer';
import { PlayerLiveView } from './components/views/PlayerLiveView';
import { PlayerCrimesView } from './components/views/PlayerCrimesView';
import { PlayerHitsView } from './components/views/PlayerHitsView';
import { VaultView } from './components/views/VaultView';
import { FactionLiveView } from './components/views/FactionLiveView';
import { ChainsView } from './components/views/ChainsView';
import { RacesView } from './components/views/RacesView';
import { HalloweenView } from './components/views/HalloweenView';
import { FactionStocksView } from './components/views/FactionStocksView';
import { MemberActivityView } from './components/views/MemberActivityView';
import { OrganisedCrimesView } from './components/views/OrganisedCrimesView';
import { LedgerView } from './components/views/LedgerView';
import { RoleReviewView } from './components/views/RoleReviewView';
import { PastYearsView } from './components/views/PastYearsView';
import { BackendSetupView } from './components/views/BackendSetupView';

const NAV_ICONS: Record<TabKey, React.ComponentType<{ className?: string }>> = {
  tornLive: Radio,
  playerCrimes: ShieldAlert,
  playerHits: Crosshair,
  treasury: Vault,
  factionLive: Activity,
  chains: Flame,
  races: Trophy,
  halloween: CalendarClock,
  factionStocks: TrendingUp,
  memberActivity: Users,
  organisedCrimes: Scale,
  ledger: BookOpen,
  roleReview: UserCheck,
  pastYears: History,
  backendSetup: Wrench,
};

const GROUPS: NavItemConfig['group'][] = ['Player', 'Faction', 'Leadership', 'Setup'];

export default function App() {
  const [apiUrl, setApiUrl] = useState<string>(() => getEnvApiUrl());
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('tornLive');
  const [showPublicSetup, setShowPublicSetup] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const handleSessionExpired = useCallback(() => {
    setSession(null);
    setChatOpen(false);
  }, []);

  const handleSignOut = async () => {
    if (session && apiUrl) {
      try {
        await callGasApi(apiUrl, 'logoutSession', [], session.token);
      } catch {
        // Clear local memory session regardless
      }
    }
    setSession(null);
    setChatOpen(false);
    setMobileNavOpen(false);
    setActiveTab('tornLive');
  };

  const handleSignedIn = (nextSession: UserSession) => {
    setSession(nextSession);
    setShowPublicSetup(false);
    const firstAllowed = NAV_ITEMS.find((item) => !item.publicAccessible && canAccessTab(nextSession, item));
    setActiveTab(firstAllowed ? firstAllowed.key : 'backendSetup');
  };

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => canAccessTab(session, item)),
    [session]
  );

  // Public Backend Setup view before login
  if (!session && showPublicSetup) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <button
              type="button"
              onClick={() => setShowPublicSetup(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </button>
            <span className="font-display text-sm font-semibold">ANON Dashboard</span>
          </div>
          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            aria-label="Toggle color theme"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-8">
          <BackendSetupView />
        </main>
      </div>
    );
  }

  // Unauthenticated Sign-In screen
  if (!session) {
    return (
      <LoginScreen
        apiUrl={apiUrl}
        onApiUrlChange={setApiUrl}
        onSignedIn={handleSignedIn}
        onOpenSetup={() => setShowPublicSetup(true)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />
    );
  }

  const activeNavItem = NAV_ITEMS.find((i) => i.key === activeTab) || visibleNav[0];
  const chatAllowed = canAccessChat(session);

  const renderView = () => {
    const props = { apiUrl, session, onExpired: handleSessionExpired };
    switch (activeTab) {
      case 'tornLive':
        return <PlayerLiveView {...props} />;
      case 'playerCrimes':
        return <PlayerCrimesView {...props} />;
      case 'playerHits':
        return <PlayerHitsView {...props} />;
      case 'treasury':
        return <VaultView {...props} />;
      case 'factionLive':
        return <FactionLiveView {...props} />;
      case 'chains':
        return <ChainsView {...props} />;
      case 'races':
        return <RacesView {...props} />;
      case 'halloween':
        return <HalloweenView {...props} />;
      case 'factionStocks':
        return <FactionStocksView {...props} />;
      case 'memberActivity':
        return <MemberActivityView {...props} />;
      case 'organisedCrimes':
        return <OrganisedCrimesView {...props} />;
      case 'ledger':
        return <LedgerView {...props} />;
      case 'roleReview':
        return <RoleReviewView {...props} />;
      case 'pastYears':
        return <PastYearsView {...props} />;
      case 'backendSetup':
        return <BackendSetupView />;
      default:
        return <PlayerLiveView {...props} />;
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
        <div className="flex items-center gap-2.5 whitespace-nowrap">
          <BrandLogo size={20} />
          <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            ANON Dashboard
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Dashboard sections">
        {GROUPS.map((group) => {
          const items = visibleNav.filter((i) => i.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {group}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = NAV_ICONS[item.key];
                  const isActive = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.key);
                        setMobileNavOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4 dark:border-slate-800">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
            {session.name}
          </div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            {session.position} · ID {session.id}
          </div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="mt-3 flex h-8 w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:block dark:border-slate-800 dark:bg-slate-900">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="absolute inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative h-full w-64 max-w-[80vw] border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-sm whitespace-nowrap">
              <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
                {activeNavItem?.group || 'Dashboard'}
              </span>
              <span className="hidden text-slate-400 sm:inline dark:text-slate-600">/</span>
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {activeNavItem?.label || 'Player Live'}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {chatAllowed && (
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Chat
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label="Toggle color theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {renderView()}
        </main>
      </div>

      {chatAllowed && (
        <ChatDrawer
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          apiUrl={apiUrl}
          session={session}
          onExpired={handleSessionExpired}
        />
      )}
    </div>
  );
}
