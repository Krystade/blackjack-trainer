# Settings hub — one place for every setting (approved 2026-12-11)

Owner: "consolidate all our settings and have it easier to get, I didn't even know we were
hiding so many settings in the profile." Approved with every recommendation (D1–D6 A, C1–C2).
Mockup (left = hub, right = search) was rendered on the phone sim; the shape below is it.

## What ships

**One Settings screen** (route `settings`, opened from Home's gear and every tab's
"All settings"). iOS-style grouped list:

- Sticky top bar: title "Settings", Back on the left (existing back behaviour), search field
  under it ("Search settings").
- **Profile** group: one row, the active profile's name, sub "Switch, copy or add a profile"
  → the existing profile LIST (switch / duplicate / new / delete stay there).
- **Blackjack · this profile** group (edits the ACTIVE profile, saved immediately, no draft,
  no Save button):
  - Counting — TC rounding, Fab 4, BJA extras, deck estimation in Play (playDepth),
    grade with deviations.
  - Betting & bankroll — vary bets, ramp (spread), cover bets, bankroll, $/unit, show chips,
    wong in/out, start shoe out, CVCX/sim figures.
  - Table rules — name, decks, S17, DAS, LS, RSA, 6:5, hole card, hot shoe.
  - Seats & dealer — hands, players, bot mistakes, seat, cut card / vary, dealer pace,
    dealer mistakes mode, deal speed, feedback mode, losing shoe.
  - What Play checks — playChecks.*, tableChecks.*, play distraction freq/difficulty/kind,
    count check every / ask.
- **The app** group:
  - Sound & voice — audio on, volume, chime, rate, voice, clip voice, verbosity, answer pause.
  - Car & wheel — wheel buttons, routes, dim zones.
  - Drills — shot clock, count weighting (drill-wide items), plus a note that each drill's
    own Options stay inside the drill.
  - Look & feel — theme, handedness, habits goal / reminder.
- **Advanced** group (last): Tests, Teach it your words, Diagnostic log, Offline, backup,
  test kit link.

Each group row shows an icon tile, its name, and a one-line summary of current values
(e.g. "Truncate · Fab 4 on · deck estimation ½"). Tapping opens the group page, which shows
the real existing controls for that group.

**Search:** typing filters to matching settings across every group; each match is the REAL
control (change it right there) with "Group · profile name" under it; matched text
highlighted in the accent colour; "N matches"; empty query shows the group list again.

**Tab gears:** keep their mid-session controls; their "All settings" opens the hub AT the
matching group (Play → What Play checks, Drills → Drills, Charts → Table rules). Play's
"Edit profile and bet ramp" opens Betting & bankroll.

**Profile editor:** the edit FORM is retired — "Edit" on a profile row makes that profile
active and opens the hub. The list screen stays.

## Rules
- Every setting in `src/ui/settingsRegistry.ts` gets a hub group; a unit test fails if one
  has none (C1). Registry `home` values may be remapped to the new groups.
- Reuse the existing control JSX/components; do not redraw controls. Labels stay identical.
- Profile edits in the hub save immediately (saveProfiles + active profile refresh, the same
  path the old Save used, incl. syncPenetration / sortSpread).
- Phone: 375×812, native iOS look, spacing as the mockup; no motion added.
- Public repo: no personal data or the owner's name in code, comments or commits.

## TODO
- [x] 1. Hub home list + group pages + immediate-save profile groups
- [x] 2. Search with live controls
- [x] 3. Tab gears open the hub at their group; Play's profile button → Betting
- [x] 4. Retire the profile edit form (Edit → activate + hub); update/remove its specs
- [x] 5. Registry test: every setting has a hub group
- [x] 6. Phone renders checked, full suite green, deployed
