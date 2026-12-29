import { useEffect, useState } from 'react';
import type { Screen } from '../App';
import { loadCasinoLog, runningSession, subscribeCasinoLog } from '../../store/casinoLog';
import { isYouScreen, lastYouView } from '../youView';
import { TabIcon, type TabIconName } from './icons';
import './tabLive.css';

/**
 * Persistent bottom navigation (C4).
 *
 * Replaces a Home screen of five big buttons plus a "Back to Home" control on
 * every destination — an IA where every move between two sections cost two
 * taps and a full-screen detour. The five tabs are the places you actually
 * move between while training.
 *
 * Wave J: a sixth tab, Casino, for real play (screens/casino).
 *
 * #32 (spec 2026-10-13): Stats has a tab and Settings does not. The settings
 * that get changed mid-session now sit behind a gear on the tab they belong
 * to (TabSettingsButton), so the global Settings screen is reached from Home
 * and from each gear sheet's "All settings".
 *
 * Wave W: Stats became You -- Progress (streaks, calendar, achievements) and
 * Stats behind one tab, with a switch at the top of both (youView.ts says
 * why a seventh tab was not added). Lit on either screen; opens the last.
 *
 * The bar hides itself in the immersive modes (see app.css) rather than
 * taking a prop for it: the table and a running drill own the bottom edge
 * with their ActionBar/ZonePad, and on a 320px screen two stacked bottom bars
 * eat the hand.
 */

const TABS: { screen: Screen; label: string; icon: TabIconName }[] = [
  { screen: 'home', label: 'Home', icon: 'home' },
  { screen: 'table', label: 'Play', icon: 'play' },
  { screen: 'drills', label: 'Drills', icon: 'drills' },
  { screen: 'charts', label: 'Charts', icon: 'charts' },
  // Wave W: 'stats' stands for both of You's
  // screens (see `isActive`), and a tap opens whichever was open last.
  { screen: 'stats', label: 'You', icon: 'you' },
  // Wave J: real play, after everything that is practice.
  { screen: 'casino', label: 'Casino', icon: 'casino' },
];

/**
 * Is a real casino session on the clock? The Casino tab carries a dot while
 * one is, so a session left running is seen from every tab -- its hours keep
 * counting until it is ended.
 */
function useCasinoLive(): boolean {
  const read = () => {
    try {
      return runningSession(loadCasinoLog()) !== null;
    } catch {
      return false;
    }
  };
  const [live, setLive] = useState(read);
  useEffect(() => subscribeCasinoLog(() => setLive(read())), []);
  return live;
}

export function TabBar({
  current,
  onNavigate,
}: {
  current: Screen;
  onNavigate: (screen: Screen) => void;
}) {
  const casinoLive = useCasinoLive();
  return (
    <nav className="tab-bar" aria-label="Main">
      {TABS.map((tab) => {
        const you = tab.screen === 'stats';
        const active = you ? isYouScreen(current) : current === tab.screen;
        return (
          <button
            key={tab.screen}
            type="button"
            className={`tab-btn${active ? ' tab-btn-active' : ''}`}
            aria-label={tab.label}
            // The name stays "Casino" (specs and voice control find it by
            // that); the running session is its description instead.
            aria-describedby={tab.screen === 'casino' && casinoLive ? 'casino-tab-live-desc' : undefined}
            aria-current={active ? 'page' : undefined}
            onClick={() => onNavigate(you ? lastYouView() : tab.screen)}
          >
            <span className="tab-glyph" aria-hidden="true"><TabIcon name={tab.icon} /></span>
            {tab.screen === 'casino' && casinoLive && (
              <>
                <span className="tab-live-dot" data-testid="casino-tab-live" aria-hidden="true" />
                <span id="casino-tab-live-desc" className="u-sr-only">
                  Session running
                </span>
              </>
            )}
            <span className="tab-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
