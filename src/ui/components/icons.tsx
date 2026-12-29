import type { ReactNode } from 'react';
import './icons.css';

/**
 * G4 (L-6): the mute disc and the tab gear draw these instead of the emoji
 * they used to print (🔊/🔇 and ⚙). An emoji is a picture in the platform's
 * own colours -- iOS painted the speaker grey and blue whatever the theme --
 * and its size and baseline vary by font. These are drawn in `currentColor`,
 * so they take the button's ink in every theme (and the muted state's red),
 * and they size with the button's font-size.
 *
 * Decorative only: the button carries the accessible name, so every icon is
 * aria-hidden and unfocusable.
 */

const common = {
  className: 'ui-icon',
  viewBox: '0 0 24 24',
  'aria-hidden': true,
  focusable: false,
} as const;

const SPEAKER = 'M3 9h4l5-4.5v15L7 15H3z';

export function SpeakerIcon() {
  return (
    <svg {...common} data-icon="speaker">
      <path d={SPEAKER} fill="currentColor" />
      <path
        d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9.5 9.5 0 0 1 0 13"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SpeakerMutedIcon() {
  return (
    <svg {...common} data-icon="speaker-muted">
      <path d={SPEAKER} fill="currentColor" />
      <path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

const GEAR =
  'M9.77 4.32L9.87 1.72L14.13 1.72L14.23 4.32L15.85 4.99L17.76 3.22L20.78 6.24L19.01 8.15L19.68 9.77' +
  'L22.28 9.87L22.28 14.13L19.68 14.23L19.01 15.85L20.78 17.76L17.76 20.78L15.85 19.01L14.23 19.68' +
  'L14.13 22.28L9.87 22.28L9.77 19.68L8.15 19.01L6.24 20.78L3.22 17.76L4.99 15.85L4.32 14.23' +
  'L1.72 14.13L1.72 9.87L4.32 9.77L4.99 8.15L3.22 6.24L6.24 3.22L8.15 4.99Z' +
  // The hub, cut out (evenodd).
  'M15.2 12a3.2 3.2 0 1 0 -6.4 0a3.2 3.2 0 1 0 6.4 0Z';

export function GearIcon() {
  return (
    <svg {...common} data-icon="gear">
      <path d={GEAR} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/**
 * Owner 2026-12-28: the tab bar's icons, one set -- the same 24-box, the same
 * 1.75 stroke and round ends. They replaced six text glyphs that came from
 * different fonts at different weights.
 */
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export type TabIconName = 'home' | 'play' | 'drills' | 'charts' | 'you' | 'casino';

const TAB_ICONS: Record<TabIconName, ReactNode> = {
  home: <path d="M4 10.8 12 4l8 6.8V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />,
  // Two cards, a spade on the front one.
  play: (
    <>
      <path d="M6.2 17.6 4.1 7.4a1.8 1.8 0 0 1 1.4-2.1l6.9-1.4" />
      <rect x="8.5" y="6.5" width="11.5" height="14" rx="2" />
      <path
        d="M14.25 10c1.5 1.6 2.6 2.4 2.6 3.7a1.35 1.35 0 0 1-2.2 1.05l.4 1.75h-1.6l.4-1.75a1.35 1.35 0 0 1-2.2-1.05c0-1.3 1.1-2.1 2.6-3.7z"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  drills: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.6" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  charts: (
    <>
      <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="2.5" />
      <path d="M3.75 9.25h16.5M9.25 3.75v16.5M9.25 14.75h11M14.75 9.25v11" />
    </>
  ),
  you: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20c.6-3.9 3.6-5.8 7.5-5.8s6.9 1.9 7.5 5.8" />
    </>
  ),
  // A die, showing five.
  casino: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" strokeWidth={2.6} />
    </>
  ),
};

export function TabIcon({ name }: { name: TabIconName }) {
  return (
    <svg {...common} {...line} data-icon={`tab-${name}`}>
      {TAB_ICONS[name]}
    </svg>
  );
}
