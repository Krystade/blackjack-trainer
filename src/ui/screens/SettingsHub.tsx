import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Screen } from '../App';
import type { Profile, Settings as SettingsData } from '../../store/types';
import { saveSettings } from '../../store/persist';
import { useTabSettings } from '../tabSettingsContext';
import { cleanProfilePatch } from '../profileOptions';
import {
  HUB_GROUPS,
  HUB_SECTION_TITLES,
  groupSummary,
  hubGroup,
  takeHubLaunch,
  type HubGroupId,
  type HubSection,
  type HubTone,
} from '../hubGroups';
import { filterHub } from '../hubSearch';
import { AdvancedGroup, CarGroup, LookGroup, ShotClockControl, SoundGroup, type AppGroupProps } from './Settings';
import { ProfileGroup } from './ProfileGroups';
import { CountWeighting } from './drills/CountWeighting';
import { buildLabel, formatBuiltAt, runningBuildId, runningBuiltAt } from '../../updateCheck';
import { HubCard } from '../components/HubCard';
import { Term } from '../glossary';
import './settingsHub.css';

/**
 * Owner 2026-12-11: "consolidate all our settings and have it easier to get".
 * One Settings screen: a grouped list (the active profile, its blackjack
 * settings, the app's), a group page of the real controls, and a search that
 * shows matching controls from every group at once. Profile settings write
 * the ACTIVE profile as they change -- there is no draft and no Save.
 */
interface SettingsHubProps {
  settings: SettingsData;
  onNavigate: (screen: Screen) => void;
  onSettingsChange: (settings: SettingsData) => void;
  /** D3: the screen Settings was opened from, when it was not Home. */
  backTo?: { screen: Screen; label: string };
}

const SECTIONS: readonly HubSection[] = ['profile', 'app', 'advanced'];

export function SettingsHub({ settings, onNavigate, onSettingsChange, backTo }: SettingsHubProps) {
  const ctx = useTabSettings();
  const [launch] = useState(takeHubLaunch);
  const [open, setOpen] = useState<HubGroupId | null>(launch?.group ?? null);
  const [query, setQuery] = useState('');
  const homeScroll = useRef(0);

  // A group opens at its top; the list comes back where it was left.
  useLayoutEffect(() => {
    window.scrollTo(0, open ? 0 : homeScroll.current);
  }, [open]);

  // Outside the app shell there is no active profile to edit.
  if (!ctx) return null;
  const profile: Profile = ctx.activeProfile;

  const commit = (next: SettingsData) => {
    saveSettings(next);
    onSettingsChange(next);
  };
  const updateSettings = (patch: Partial<SettingsData>) => commit({ ...settings, ...patch });
  // The save the profile editor's Save made, per change, then the shell's copy refreshed.
  const editProfile = (patch: Partial<Profile>) => ctx.applyProfile(cleanProfilePatch(patch));

  const exit = () => onNavigate(backTo?.screen ?? 'home');
  const exitLabel = `Back to ${backTo?.label ?? 'Home'}`;

  const appProps: AppGroupProps = { settings, commit, onNavigate };
  const groupBody = (id: HubGroupId): ReactNode => {
    switch (id) {
      case 'sound':
        return <SoundGroup {...appProps} />;
      case 'car':
        return <CarGroup {...appProps} />;
      case 'drills':
        return <DrillsGroup {...appProps} />;
      case 'look':
        return <LookGroup {...appProps} />;
      case 'advanced':
        return <AdvancedGroup {...appProps} />;
      default:
        return (
          <ProfileGroup
            group={id}
            profile={profile}
            onChange={editProfile}
            settings={settings}
            updateSettings={updateSettings}
            onReference={() => onNavigate('sidebets')}
          />
        );
    }
  };

  const openGroup = (id: HubGroupId) => {
    homeScroll.current = window.scrollY;
    setOpen(id);
  };

  const group = open ? hubGroup(open) : null;
  const searching = !group && query.trim() !== '';

  return (
    <div className="settings-screen hub-screen" data-hub-view={group ? 'group' : searching ? 'search' : 'home'}>
      <div className="settings-topbar hub-topbar">
        <button
          type="button"
          className="settings-back-btn"
          onClick={group ? () => setOpen(null) : exit}
        >
          {group ? 'Back to Settings' : exitLabel}
        </button>
        <div className="settings-heading">
          {/* Owner 2026-12-12: the page title's circled "i" says what the whole group is for. */}
          {group ? (
            <Term id={`hub-${group.id}`}>
              {group.name}
            </Term>
          ) : (
            'Settings'
          )}
        </div>
        {!group && (
          <div className="hub-search">
            <svg className="hub-search-icon" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="6.5" cy="6.5" r="4.75" />
              <path d="M10 10l4 4" />
            </svg>
            <input
              type="search"
              className="hub-search-input"
              placeholder="Search settings"
              aria-label="Search settings"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}
      </div>

      {group ? (
        <div className="hub-page" data-hub-group={group.id}>
          {group.section === 'profile' && (
            <p className="hub-page-note" data-testid="hub-profile-note">
              Changes save to <strong>{profile.name}</strong> as you make them.
            </p>
          )}
          {groupBody(group.id)}
        </div>
      ) : searching ? (
        <HubSearchResults
          query={query}
          where={(id) => {
            const g = hubGroup(id);
            return g.section === 'profile' ? `${g.name} · ${profile.name}` : g.name;
          }}
          groupBody={groupBody}
        />
      ) : (
        <div className="hub-home">
          <HubList title="Profile">
            <HubRow
              id="profile"
              icon={'♠︎'}
              tone="accent"
              name={profile.name}
              sub="Switch, copy or add a profile"
              onClick={() => onNavigate('profiles')}
            />
          </HubList>
          {SECTIONS.map((section) => (
            <HubList key={section} title={HUB_SECTION_TITLES[section]}>
              {HUB_GROUPS.filter((g) => g.section === section).map((g) => (
                <HubRow
                  key={g.id}
                  id={g.id}
                  icon={g.icon}
                  tone={g.tone}
                  name={g.name}
                  sub={groupSummary(g.id, profile, settings)}
                  onClick={() => openGroup(g.id)}
                />
              ))}
              {/* Owner 2026-12-28: one tap here, from Home's old link; Advanced keeps it behind a fold. */}
              {section === 'advanced' && (
                <HubRow
                  id="testkit"
                  icon={'✓'}
                  tone="surrender"
                  name="Test kit"
                  sub="Speaker, mic and car checks"
                  onClick={() => onNavigate('testkit')}
                />
              )}
            </HubList>
          ))}
          {/* Owner 2026-12-28: the build line, from the foot of Home. */}
          <p className="home-build" data-build={runningBuildId() ?? ''} data-built-at={runningBuiltAt() ?? ''}>
            build {buildLabel()}
            {formatBuiltAt() && <span className="home-build-at">{formatBuiltAt()}</span>}
          </p>
        </div>
      )}
    </div>
  );
}

function HubList({ title, children }: { title: string | null; children: ReactNode }) {
  return (
    <section className="hub-list-section">
      {title && <h2 className="hub-section-title">{title}</h2>}
      <div className="hub-list">{children}</div>
    </section>
  );
}

function HubRow({
  id,
  icon,
  tone,
  name,
  sub,
  onClick,
}: {
  id: string;
  icon: string;
  tone: HubTone;
  name: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="hub-row" data-testid={`hub-row-${id}`} onClick={onClick}>
      <span className="hub-icon" data-tone={tone} aria-hidden="true">
        {icon}
      </span>
      <span className="hub-row-text">
        <span className="hub-row-name">{name}</span>
        <span className="hub-row-sub" data-testid={`hub-summary-${id}`}>
          {sub}
        </span>
      </span>
      <span className="hub-chev" aria-hidden="true">
        &rsaquo;
      </span>
    </button>
  );
}

/** The drill-wide settings; each drill's own choices stay in its Options. */
function DrillsGroup({ settings, commit }: AppGroupProps) {
  return (
    <>
      <HubCard>
        <ShotClockControl settings={settings} commit={commit} />
      </HubCard>
      {/* Owner 2026-11-06: one weighting for the Count, True count and Produce the true count drills. */}
      <HubCard title="Count drills">
        <CountWeighting settings={settings} onSettingsChange={commit} />
      </HubCard>
      <p className="hub-page-note">
        Each drill&rsquo;s own choices &mdash; which hands, how fast, how long &mdash; stay in that drill, under
        Options.
      </p>
    </>
  );
}

/**
 * Every group's controls at once, filtered to the query by hubSearch.ts.
 * Re-filtered whenever the rendered controls change (a fold opening, a row
 * appearing), so a match never goes stale while it is being changed.
 */
function HubSearchResults({
  query,
  where,
  groupBody,
}: {
  query: string;
  where: (id: HubGroupId) => string;
  groupBody: (id: HubGroupId) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const highlights = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null;
    const run = () => {
      const found = filterHub(root, query);
      setCount(found.count);
      if (highlights && typeof Highlight === 'function') highlights.set('hub-match', new Highlight(...found.ranges));
    };
    run();
    // Attributes are what the filter writes, so they are not watched.
    const watch = new MutationObserver(run);
    watch.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      highlights?.delete('hub-match');
    };
  }, [query]);

  return (
    <div className="hub-results">
      <p className="hub-match-count" role="status" data-testid="hub-match-count">
        {count === 0 ? 'No matches' : `${count} ${count === 1 ? 'match' : 'matches'}`}
      </p>
      <div ref={ref}>
        {HUB_GROUPS.map((g) => (
          <div key={g.id} className="hub-result-group" data-hub-where-group={where(g.id)}>
            {groupBody(g.id)}
          </div>
        ))}
      </div>
      {count > 0 && <p className="hub-page-note">Each match is the real control: change it here.</p>}
    </div>
  );
}
