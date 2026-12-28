import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { shot, withSettings, withProfile, resolveInsurance, openHubGroup, openSettingsScreen, type HubGroup } from './helpers';

/**
 * Local (spec-only) helper: read back the persisted profiles array from
 * localStorage (`bjtrainer.profiles.v1`, the same key store/profiles.ts
 * writes via saveProfiles), so these specs assert the SAVED rules / ramp /
 * cvcx value rather than just trusting the on-screen control.
 */
async function readPersistedProfiles(page: Page): Promise<Array<Record<string, any>>> {
  return page.evaluate(() => {
    const json = window.localStorage.getItem('bjtrainer.profiles.v1');
    return json ? (JSON.parse(json) as Array<Record<string, any>>) : [];
  });
}

/**
 * Owner 2026-12-11 (settings hub): the edit form is gone. The active
 * profile's settings are the hub's groups, and each change saves as it is
 * made -- no Save, so every spec below reads the blob straight after the
 * change. Never reload: withProfile's addInitScript would re-seed.
 */
async function openGroup(page: Page, group: HubGroup) {
  await page.goto('/?e2e=1');
  await openSettingsScreen(page, group);
  return page.locator('.hub-page');
}

test('profile create + switch: New profile becomes active, its S17 saves as set, and the list switches back', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await expect(page.locator('.settings-heading')).toHaveText('Profiles');
  await shot(page, '26-profiles-list-initial');

  // New profile: made, made active, and its settings open.
  await page.getByRole('button', { name: 'New profile', exact: true }).click();
  await expect(page.getByTestId('hub-row-profile')).toContainText('New profile');
  const rules = await openHubGroup(page, 'rules');
  await shot(page, '27-profile-hub-new');

  const s17Row = rules.locator('.settings-row', { hasText: 'Dealer soft 17' });
  await s17Row.getByRole('button', { name: 'S17', exact: true }).click();
  await expect(s17Row.getByRole('button', { name: 'S17', exact: true })).toHaveClass(/segmented-btn-active/);
  await shot(page, '28-profile-hub-new-s17-set');
  const made = (await readPersistedProfiles(page)).find((p) => p.name === 'New profile');
  expect(made?.rules.s17).toBe(true);

  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await page.getByTestId('hub-row-profile').click();
  const newRow = page.locator('.profile-row', { hasText: 'New profile' });
  await expect(newRow).toHaveClass(/profile-row-active/);
  await expect(newRow.locator('.profile-row-badge')).toHaveText('Active');
  await shot(page, '29-profiles-list-after-new');

  const defaultRow = page.locator('.profile-row', { hasText: 'Default (6D H17)' });
  await defaultRow.locator('.profile-row-select').click();
  await expect(defaultRow).toHaveClass(/profile-row-active/);

  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
  await expect(page.locator('.home-title')).toBeVisible();
  await expect(page.locator('.home-profile-chip')).toHaveText('Default (6D H17)');
  await shot(page, '30-home-chip-active-profile');
});

test('S17 profile: the dealer stands on a two-card soft 17 (seed-hunt for an A,6 dealer hand)', async ({ page }) => {
  // A specific two-card up+hole combo (A,6 in either order) out of a 6-deck
  // shoe is a ~1.2% draw (engine/cards.ts's Shoe always builds 6 decks
  // regardless of the profile's rules.decks — see report concerns), so a
  // seed-hunt over 1..60 (as used elsewhere in this suite for a much-more-
  // common ten-value pair) is not reliable here: it can come up empty ~50%
  // of the time. Offline-verified via a standalone replay of the exact
  // mulberry32+Fisher-Yates algorithm in cards.ts: the first hit is
  // deterministically at seed=244 (dealer up=6, hole=A), no earlier seed
  // matches.
  //
  // The hunt therefore STARTS at the known hit rather than walking up to it.
  // Playing 243 losing rounds to reach it took ~60s alone and blew the 120s
  // budget under a full-suite run — a flake with no diagnostic value, since the
  // seed is deterministic. The window is kept a few seeds wide so a genuine
  // engine change fails loudly here ("no A,6 dealer hand"), which is the signal
  // to re-derive the seed offline and widen this range again.
  const FIRST_SEED = 244;
  const LAST_SEED = 250;
  test.setTimeout(60_000);
  // feedbackMode 'test' (not the default 'training') so a deliberately
  // sub-optimal Stand doesn't pop the training wrong-play overlay — this
  // test only cares about the dealer's own hit/stand behavior.
  await withSettings(page, { feedbackMode: 'test', dealSpeedMs: 0 });
  await withProfile(page, { name: 'S17 Test Profile', rules: { s17: true } });

  let foundSeed: number | null = null;
  for (let seed = FIRST_SEED; seed <= LAST_SEED && foundSeed === null; seed++) {
    await page.goto(`/?seed=${seed}&e2e=1`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.getByRole('button', { name: 'Deal', exact: true }).click();
    await resolveInsurance(page, false);

    const bar = page.locator('.action-bar[data-advice]');
    if (!(await bar.isVisible().catch(() => false))) continue; // player natural blackjack settled the round immediately

    await bar.getByRole('button', { name: 'Stand', exact: true }).click();

    const dealerCards = page.locator('.dealer-area .card[data-card]');
    const count = await dealerCards.count();
    if (count < 2) continue; // hole never got revealed on this path

    const [c0, c1] = await Promise.all([dealerCards.nth(0).getAttribute('data-card'), dealerCards.nth(1).getAttribute('data-card')]);
    if (!c0 || !c1) continue;
    const r0 = c0.slice(0, -1);
    const r1 = c1.slice(0, -1);
    const isSoftSeventeen = (r0 === 'A' && r1 === '6') || (r0 === '6' && r1 === 'A');
    if (isSoftSeventeen) {
      foundSeed = seed;
    }
  }

  expect(
    foundSeed,
    `expected a dealer A,6 two-card hand in seeds ${FIRST_SEED}..${LAST_SEED} — if the shoe algorithm changed, re-derive the first hitting seed offline and move this window`,
  ).not.toBeNull();
  console.log(`[s17-seed-hunt] found dealer A,6 at seed=${foundSeed}`);

  // S17 is on: the dealer must stand on this soft 17 rather than hitting a third card.
  await expect(page.locator('.dealer-area .card[data-card]')).toHaveCount(2);
  await expect(page.locator('.message-strip .message-result').first()).toBeVisible();
  await shot(page, '31-table-dealer-soft17-stand');
});

test('migration: a v1-only settings blob (no profiles keys) migrates to "Default (6D H17)"', async ({ page }) => {
  // Deliberately use withSettings only — no withProfile call — so the
  // profiles/activeProfile keys are entirely absent on first load, matching
  // the true first-run migration path in store/profiles.ts.
  await withSettings(page, { betSpreadOn: true, bankrollStart: 250, countCheckEvery: 3, penetration: 0.6 });
  await page.goto('/?e2e=1');

  await expect(page.locator('.home-profile-chip')).toHaveText('Default (6D H17)');
  await shot(page, '32-home-chip-migrated-default');
});


// ---------------------------------------------------------------------------
// T0 gap-closing specs (docs/research/2026-07-26-test-coverage-matrix.md §6):
// every profile rule/ramp/cvcx control DRIVEN through the real UI and
// asserted against the persisted blob (and, for CVCX, the Stats header).
// ---------------------------------------------------------------------------

test('profile rules: DAS/LS/RSA/bj65 toggles, decks segmented, and cut card stepper all flip + persist', async ({ page }) => {
  // Seed a profile with KNOWN starting rules so each flip is unambiguous:
  // das/ls true -> we turn them OFF; rsa/bj65 false -> we turn them ON;
  // decks 6 -> set to 2; cut card (#39) derived from 75% -> step up a quarter deck.
  await withProfile(page, {
    name: 'Rules Profile',
    rules: { decks: 6, s17: false, das: true, ls: true, rsa: false, bj65: false },
    penetration: 0.75,
  });
  const rules = await openGroup(page, 'rules');

  const decksRow = rules.locator('.settings-row', { hasText: 'Decks' });
  await decksRow.getByRole('button', { name: '2', exact: true }).click();
  await expect(decksRow.getByRole('button', { name: '2', exact: true })).toHaveClass(/segmented-btn-active/);

  // Rule toggles (checkbox inputs inside .settings-toggle-row labels).
  const dasToggle = rules.locator('.settings-toggle-row', { hasText: 'Double after split (DAS)' }).locator('input.settings-toggle');
  const lsToggle = rules.locator('.settings-toggle-row', { hasText: 'Late surrender (LS)' }).locator('input.settings-toggle');
  const rsaToggle = rules.locator('.settings-toggle-row', { hasText: 'Resplit aces (RSA)' }).locator('input.settings-toggle');
  const bj65Toggle = rules.locator('.settings-toggle-row', { hasText: '6:5 blackjack payout' }).locator('input.settings-toggle');

  await expect(dasToggle).toBeChecked();
  await expect(lsToggle).toBeChecked();
  await expect(rsaToggle).not.toBeChecked();
  await expect(bj65Toggle).not.toBeChecked();

  await dasToggle.click();
  await lsToggle.click();
  await rsaToggle.click();
  await bj65Toggle.click();

  await expect(dasToggle).not.toBeChecked();
  await expect(lsToggle).not.toBeChecked();
  await expect(rsaToggle).toBeChecked();
  await expect(bj65Toggle).toBeChecked();
  await shot(page, '33-profile-rules-flipped');

  // #39: the cut card, in decks, under Seats & dealer. 75% of the now-2-deck
  // shoe leaves 0.5 decks behind; step it up a quarter deck ('−' is U+2212).
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  const seats = await openHubGroup(page, 'seats');
  const cutRow = seats.locator('.settings-row', { hasText: 'Cut card' });
  await expect(cutRow.locator('.stepper-value')).toHaveText('0.5 decks behind');
  await cutRow.getByRole('button', { name: '+', exact: true }).click();
  await expect(cutRow.locator('.stepper-value')).toHaveText('0.75 decks behind');
  // Half a 2-deck shoe is the most there is.
  await cutRow.getByRole('button', { name: '+', exact: true }).click();
  await expect(cutRow.locator('.stepper-value')).toHaveText('1 deck behind');
  await expect(cutRow.getByRole('button', { name: '+', exact: true })).toBeDisabled();
  await cutRow.getByRole('button', { name: '−', exact: true }).click();
  await expect(cutRow.locator('.stepper-value')).toHaveText('0.75 decks behind');

  const [saved] = await readPersistedProfiles(page);
  expect(saved.rules.decks).toBe(2);
  expect(saved.rules.das).toBe(false);
  expect(saved.rules.ls).toBe(false);
  expect(saved.rules.rsa).toBe(true);
  expect(saved.rules.bj65).toBe(true);
  expect(saved.cutDecks).toBe(0.75);
  // Penetration follows the cut, for whatever still reads it.
  expect(saved.penetration).toBeCloseTo(1 - 0.75 / 2, 5);
});

test('profile bet ramp: manual add-row / edit minTc & units / remove-row persists (independent of CVCX paste)', async ({ page }) => {
  await withProfile(page, {
    name: 'Ramp Profile',
    betSpreadOn: true,
    spread: [
      { minTc: -99, units: 1 },
      { minTc: 5, units: 8 },
    ],
  });
  const betting = await openGroup(page, 'betting');

  const ramp = betting.getByTestId('profile-ramp');
  await expect(ramp.locator('.spread-row')).toHaveCount(2);

  // Add a row -> appends { minTc: 0, units: 1 } as the 3rd (last) row.
  await ramp.getByRole('button', { name: 'Add row', exact: true }).click();
  await expect(ramp.locator('.spread-row')).toHaveCount(3);

  const newRow = ramp.locator('.spread-row').last();
  const tcField = newRow.locator('.spread-field').nth(0); // "TC ≥"
  const unitsField = newRow.locator('.spread-field').nth(1); // "Units"
  await expect(tcField.locator('.stepper-value')).toHaveText('0');
  await expect(unitsField.locator('.stepper-value')).toHaveText('1');

  // Edit minTc 0 -> 3 (+ three times) and units 1 -> 3 (+ twice). The row
  // stays where it is while it is being edited.
  const tcPlus = tcField.getByRole('button', { name: '+', exact: true });
  await tcPlus.click();
  await tcPlus.click();
  await tcPlus.click();
  await expect(tcField.locator('.stepper-value')).toHaveText('3');

  const unitsPlus = unitsField.getByRole('button', { name: '+', exact: true });
  await unitsPlus.click();
  await unitsPlus.click();
  await expect(unitsField.locator('.stepper-value')).toHaveText('3');

  // Remove the first row (minTc -99). Rows left: { 5, 8 } and { 3, 3 }.
  await ramp.locator('.spread-row').first().getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(ramp.locator('.spread-row')).toHaveCount(2);
  await shot(page, '34-profile-ramp-edited');

  // Saved as it changed, sorted by minTc ascending.
  const [saved] = await readPersistedProfiles(page);
  expect(saved.spread).toEqual([
    { minTc: 3, units: 3 },
    { minTc: 5, units: 8 },
  ]);
});

test('profile CVCX: score/EV/ROR/simNote entered, saved, and surfaced on the Stats profile header', async ({ page }) => {
  await withProfile(page, { name: 'CVCX Profile' });
  const betting = await openGroup(page, 'betting');

  const cvcx = betting.locator('[data-hub-item="CVCX"]');
  await cvcx.locator('.settings-row', { hasText: 'Score' }).locator('input.profile-number-input').fill('55');
  await cvcx.locator('.settings-row', { hasText: 'EV per hour' }).locator('input.profile-number-input').fill('12');
  await cvcx.locator('.settings-row', { hasText: 'Risk of ruin' }).locator('input.profile-number-input').fill('5');
  await cvcx.locator('.settings-row', { hasText: 'Sim note' }).locator('input.profile-text-input').fill('N0 400M sim');
  await shot(page, '35-profile-cvcx-entered');

  const [saved] = await readPersistedProfiles(page);
  expect(saved.cvcx).toMatchObject({ score: 55, evPerHour: 12, riskOfRuin: 5, simNote: 'N0 400M sim' });

  // The numbers surface on the Stats header for the active profile. No reload
  // (withProfile's addInitScript would re-seed).
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
  await expect(page.locator('.home-title')).toBeVisible();
  await page.locator('.home-stats-link').click();
  await expect(page.getByTestId('you-seg-stats')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.mistake-row', { hasText: 'CVCX score' })).toContainText('55');
  await expect(page.locator('.mistake-row', { hasText: 'CVCX EV per hour' })).toContainText('+12');
  await expect(page.locator('.mistake-row', { hasText: 'CVCX risk of ruin' })).toContainText('5%');
  await expect(page.locator('.mistake-row', { hasText: 'CVCX sim note' })).toContainText('N0 400M sim');
  await shot(page, '36-stats-header-cvcx');
});

test('profiles: Duplicate creates a "(copy)" of a profile', async ({ page }) => {
  await withProfile(page, { name: 'Dupe Source' });
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await expect(page.locator('.settings-heading')).toHaveText('Profiles');
  await expect(page.locator('.profile-row')).toHaveCount(1);

  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();

  await expect(page.locator('.profile-row')).toHaveCount(2);
  await expect(page.locator('.profile-row-name', { hasText: 'Dupe Source (copy)' })).toBeVisible();
  await shot(page, '37-profiles-after-duplicate');

  const profiles = await readPersistedProfiles(page);
  expect(profiles).toHaveLength(2);
  expect(profiles.map((p) => p.name)).toContain('Dupe Source (copy)');
  // Copy has a distinct id (makeId), not a clone of the source id.
  expect(profiles[0].id).not.toBe(profiles[1].id);
});

test('profiles: Delete respects the canDelete guard (disabled at 1 profile, removes at >=2)', async ({ page }) => {
  await withProfile(page, { name: 'Keep Me' });
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await expect(page.locator('.settings-heading')).toHaveText('Profiles');

  // With a single profile, its Delete is disabled (canDelete=false).
  await expect(page.getByRole('button', { name: 'Delete Keep Me', exact: true })).toBeDisabled();

  // Create a 2nd profile via Duplicate so delete becomes allowed.
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('.profile-row')).toHaveCount(2);

  // Delete the copy (accept the confirm() dialog).
  const deleteBtn = page.getByRole('button', { name: 'Delete Keep Me (copy)', exact: true });
  await expect(deleteBtn).toBeEnabled();
  page.once('dialog', (d) => d.accept());
  await deleteBtn.click();

  await expect(page.locator('.profile-row')).toHaveCount(1);
  await shot(page, '38-profiles-after-delete');

  const profiles = await readPersistedProfiles(page);
  expect(profiles).toHaveLength(1);
  expect(profiles.map((p) => p.name)).toEqual(['Keep Me']);
});

/**
 * The old Cancel had something to discard; the hub saves as you type, so
 * what is left to test is the clean-up Save used to do: a name saves as
 * typed, and an emptied name saves as "Unnamed profile", never blank.
 */
test('profile name: saves as typed, and an emptied name saves as "Unnamed profile"', async ({ page }) => {
  await withProfile(page, { name: 'Rename Me' });
  const rules = await openGroup(page, 'rules');

  const name = rules.locator('.settings-row', { hasText: 'Profile name' }).locator('input.profile-text-input');
  await name.fill('Downtown 6D');
  await expect(name).toHaveValue('Downtown 6D');
  expect((await readPersistedProfiles(page))[0]!.name).toBe('Downtown 6D');

  await name.fill('');
  expect((await readPersistedProfiles(page))[0]!.name).toBe('Unnamed profile');
  await shot(page, '39-profile-name-cleared');
});

/* ------------------------------------------------------------------------ */
/* The last uncovered rows of the profile controls (coverage matrix 2026-07-26) */
/* ------------------------------------------------------------------------ */

/** A Stepper renders as a labelled row with -/+ buttons around its value. */
function stepper(page: Page, label: string) {
  return page.locator('.hub-page .settings-row', { hasText: label }).locator('.stepper');
}

async function bump(page: Page, label: string, times: number): Promise<void> {
  const s = stepper(page, label);
  for (let i = 0; i < times; i += 1) {
    await s.getByRole('button', { name: '+' }).click();
  }
}

/**
 * "Your seat" is the only stepper whose RANGE depends on another control:
 * you cannot sit in a seat that does not exist, so its max follows the bot
 * count. A stepper clamped to a sibling can silently let you save a seat the
 * table cannot deal.
 */
test('profile seats: "Your seat" is clamped to the bot count and persists', async ({ page }) => {
  await withProfile(page, { name: 'Seat Position Profile' });
  await openGroup(page, 'seats');

  // With no bots there is one seat, so the stepper cannot move at all.
  const seat = stepper(page, 'Your seat');
  await expect(seat.locator('.stepper-value')).toHaveText('Seat 1 of 1');
  await expect(seat.getByRole('button', { name: '+' })).toBeDisabled();

  await bump(page, 'Players with you', 2);
  await expect(stepper(page, 'Players with you').locator('.stepper-value')).toHaveText('2');

  // Bot mistakes reads as a word at zero and a percentage above it.
  const mistakes = stepper(page, 'Bot mistakes');
  await expect(mistakes.locator('.stepper-value')).toHaveText('Perfect');
  await bump(page, 'Bot mistakes', 3);
  await expect(mistakes.locator('.stepper-value')).toHaveText('3%');

  // Now three seats exist, and the third is reachable.
  await bump(page, 'Your seat', 2);
  await expect(seat.locator('.stepper-value')).toHaveText('Seat 3 of 3');
  await expect(seat.getByRole('button', { name: '+' })).toBeDisabled();

  const saved = (await readPersistedProfiles(page))[0]!;
  expect(saved.seats).toMatchObject({ bots: 2, playerPosition: 2, botMistakePct: 3 });
});

/**
 * The bankroll block. `$ per unit` is OPTIONAL, so it has an empty state that
 * must persist as absent rather than as zero -- a zero would make every
 * dollar figure in Stats read $0.
 */
test('profile bankroll: starting bankroll, $ per unit and count-check cadence all persist', async ({ page }) => {
  await withProfile(page, { name: 'Bankroll Profile' });
  await openGroup(page, 'betting');

  await bump(page, 'Starting bankroll', 2); // 100 -> 150, in 25s
  await expect(stepper(page, 'Starting bankroll').locator('.stepper-value')).toHaveText('150');

  const perUnit = page.locator('.hub-page .settings-row', { hasText: '$ per unit' }).first().locator('.profile-number-input');
  await expect(perUnit).toHaveValue('');
  await perUnit.fill('25');

  // The count-check cadence lives with the other checks.
  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await openHubGroup(page, 'checks');
  await bump(page, 'Count check every', 3);
  await expect(stepper(page, 'Count check every').locator('.stepper-value')).toHaveText('3 rounds');

  const saved = (await readPersistedProfiles(page))[0]!;
  expect(saved.bankrollStart).toBe(150);
  expect(saved.unitDollars).toBe(25);
  expect(saved.countCheckEvery).toBe(3);
});

/** And the empty state of the same field, which is a different value. */
test('profile bankroll: clearing $ per unit saves no value, not zero', async ({ page }) => {
  await withProfile(page, { name: 'Per Unit Clear Profile', unitDollars: 10 });
  await openGroup(page, 'betting');

  const perUnit = page.locator('.hub-page .settings-row', { hasText: '$ per unit' }).first().locator('.profile-number-input');
  await expect(perUnit).toHaveValue('10');
  await perUnit.fill('');

  const saved = (await readPersistedProfiles(page))[0]!;
  expect(saved.unitDollars).toBeUndefined();
});
