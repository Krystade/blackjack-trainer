import { useState } from 'react';
import type { Screen } from '../App';
import type { Profile } from '../../store/types';
import {
  loadProfiles,
  saveProfiles,
  getActiveProfile,
  setActiveProfile,
  makeDefaultProfile,
  makeId,
} from '../../store/profiles';

interface ProfileEditorProps {
  onNavigate: (screen: Screen) => void;
  /** Where Back goes: Settings when opened from it, else where it was opened from. */
  backTo?: { screen: Screen; label: string };
}

/**
 * The profiles: switch, copy, add or delete one. Owner 2026-12-11 (settings
 * hub): the edit form is retired -- Edit makes the profile active and opens
 * Settings, whose Blackjack groups edit the active profile as they change.
 */
export function ProfileEditor({ onNavigate, backTo }: ProfileEditorProps) {
  const [profiles, setProfiles] = useState<Profile[]>(() => loadProfiles());
  const [activeId, setActiveId] = useState<string>(() => getActiveProfile().id);

  const selectActive = (id: string) => {
    setActiveProfile(id);
    setActiveId(id);
  };

  const edit = (profile: Profile) => {
    selectActive(profile.id);
    onNavigate('settings');
  };

  // A NEW PROFILE IS THE ONE YOU MEANT TO USE (s08): it is made active, and
  // opens in Settings to be set up.
  const startNew = () => {
    const profile = makeDefaultProfile();
    profile.name = 'New profile';
    const next = [...profiles, profile];
    saveProfiles(next);
    setProfiles(next);
    edit(profile);
  };

  const duplicateProfile = (profile: Profile) => {
    const copy = structuredClone(profile);
    copy.id = makeId();
    copy.name = `${profile.name} (copy)`;
    const next = [...profiles, copy];
    saveProfiles(next);
    setProfiles(next);
  };

  const deleteProfile = (id: string) => {
    if (profiles.length <= 1) return;
    if (!window.confirm('Delete this profile? This cannot be undone.')) return;
    const next = profiles.filter((p) => p.id !== id);
    saveProfiles(next);
    setProfiles(next);
    if (id === activeId) selectActive(next[0]!.id);
  };

  return (
    <div className="profile-editor-screen">
      <div className="settings-topbar">
        <button type="button" className="settings-back-btn" onClick={() => onNavigate(backTo?.screen ?? 'home')}>
          Back to {backTo?.label ?? 'Home'}
        </button>
        <div className="settings-heading">Profiles</div>
      </div>

      <section className="settings-section">
        <div className="profile-list">
          {profiles.map((p) => (
            <div key={p.id} className={`profile-row${p.id === activeId ? ' profile-row-active' : ''}`}>
              <button type="button" className="profile-row-select" onClick={() => selectActive(p.id)}>
                <span className="profile-row-name">{p.name}</span>
                {p.id === activeId && <span className="profile-row-badge">Active</span>}
              </button>
              <div className="profile-row-actions">
                <button type="button" className="profile-action-btn" onClick={() => edit(p)}>
                  Edit
                </button>
                <button type="button" className="profile-action-btn" onClick={() => duplicateProfile(p)}>
                  Duplicate
                </button>
                <button
                  type="button"
                  className="profile-action-btn profile-delete-btn"
                  aria-label={`Delete ${p.name}`}
                  onClick={() => deleteProfile(p.id)}
                  disabled={profiles.length <= 1}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="profile-new-btn" onClick={startNew}>
          New profile
        </button>
        <p className="stats-detail">Edit opens Settings on that profile; its changes save as you make them.</p>
      </section>
    </div>
  );
}
