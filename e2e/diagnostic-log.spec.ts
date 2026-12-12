import { test, expect, type Page } from '@playwright/test';
import { openHubGroup, openSettingsScreen, shot, readStoredDiagnostics } from './helpers';

/**
 * The diagnostic log, end to end.
 *
 * This exists because of a report that could not be acted on: "it rarely
 * understands me ... it also frequently doesn't hear me ... I get the request
 * to allow the mic and always accept it but it seems like the mic doesn't stay
 * active." Three different failures, identical from the driver's seat, and no
 * record of which one happened.
 *
 * So the log IS the feature here, and these tests are about the property that
 * makes it worth anything: that it is still there afterwards, with the right
 * things in it, for someone who has just stopped the car. A log that quietly
 * recorded nothing would look exactly like a drive where nothing went wrong.
 *
 * The microphone itself cannot be driven from here -- Chromium exposes the
 * whole SpeechRecognition surface and then fires no events, which is the
 * precise reason voiceControl.ts is built around an injected clock and tested
 * in node. What CAN be proven here is everything around it: that the log
 * starts itself, survives a reload, notices navigation and settings changes,
 * and can be marked, shown and cleared by someone at the side of the road.
 */

const DIAG = 'Diagnostic log';

function panel(page: Page) {
  return page
    .locator('details.settings-section')
    .filter({ has: page.locator('summary', { hasText: DIAG }) });
}

/** Owner 2026-12-11 (settings hub): the log is in Advanced. */
async function openSettings(page: Page) {
  await openSettingsScreen(page, 'advanced');
  await expect(panel(page)).toBeVisible();
}

/** The log text as the operator would read it, without going near storage. */
async function logText(page: Page): Promise<string> {
  const section = panel(page);
  const show = section.getByRole('button', { name: /^(Show|Hide)$/ });
  if ((await show.innerText()) === 'Show') await show.click();
  return section.locator('pre.car-log').innerText();
}

test('the log starts itself, before anything asks it to', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettings(page);

  const text = await logText(page);
  // What was this running on -- the first question asked of any pasted log.
  expect(text).toContain('page-load');
  expect(text).toContain('capabilities');
  expect(text).toMatch(/recognition=(standard|webkit|none)/);
  await shot(page, '98-diagnostic-log');
});

test('it records which screen the operator was on', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.getByRole('button', { name: 'Drills', exact: true }).click();
  await page.getByRole('button', { name: 'Home', exact: true }).first().click();
  await openSettings(page);

  const text = await logText(page);
  expect(text).toContain('to=drills');
  expect(text).toContain('to=settings');
});

/**
 * The one that answers "it worked yesterday". A setting changed three screens
 * ago is the usual explanation, and nothing recorded it until now.
 */
test('it records what a settings change actually changed, not that one happened', async ({
  page,
}) => {
  await page.goto('/?e2e=1');
  await openSettingsScreen(page, 'look');

  const themes = page.locator('button[data-theme-id]');
  const before = await themes.first().getAttribute('data-theme-id');
  // Pick a theme that is not the current one, so the write is a real change.
  const other = page.locator(`button[data-theme-id]:not([data-theme-id="${before}"])`).first();
  const otherId = await other.getAttribute('data-theme-id');
  await other.click();

  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await openHubGroup(page, 'advanced');
  const text = await logText(page);
  expect(text).toContain('settings');
  // The PATH and the VALUES, which is the whole point of a diff over a dump.
  expect(text).toContain(`theme:`);
  expect(text).toContain(`-> ${otherId}`);
});

test('a change that changes nothing is not logged, so the log stays readable', async ({
  page,
}) => {
  await page.goto('/?e2e=1');
  await openSettingsScreen(page, 'look');

  const current = page.locator('button[data-theme-id][aria-pressed="true"]').first();
  await current.click();
  await current.click();

  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await openHubGroup(page, 'advanced');
  const text = await logText(page);
  // Vacuity guard: this assertion is only meaningful because the test above
  // proves a real change IS recorded.
  expect(text).not.toContain('-> (unset)');
  expect((text.match(/set {2,}settings/g) ?? []).length).toBe(0);
});

/**
 * Mark is the control the workflow depends on: a fifteen-minute drive is a
 * long log, and "the bit where it stopped hearing me" cannot be found by
 * timestamp afterwards.
 */
test('Mark brackets an attempt so the interesting part can be pointed at', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettings(page);

  await panel(page).getByRole('button', { name: 'Mark' }).click();
  await panel(page).getByRole('button', { name: 'Mark' }).click();

  const text = await logText(page);
  expect((text.match(/operator-mark/g) ?? []).length).toBe(2);
});

test('the log survives a reload, which is what iOS does to a backgrounded app', async ({
  page,
}) => {
  await page.goto('/?e2e=1');
  await openSettings(page);
  await panel(page).getByRole('button', { name: 'Mark' }).click();

  await page.reload();
  await openSettings(page);

  const text = await logText(page);
  expect(text).toContain('operator-mark');
  // Two page loads, which is exactly the boundary the session id exists to show.
  expect(text).toMatch(/# \d+ entries, 2 page load\(s\)/);
});

test('Clear empties it, because it is a recording of an open microphone', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettings(page);
  await panel(page).getByRole('button', { name: 'Mark' }).click();

  const section = panel(page);
  await expect(section.getByText(/\d+ entries/)).toBeVisible();

  // A18: one tap only arms it -- a slip from Copy must not delete a drive.
  await section.getByRole('button', { name: 'Clear' }).click();
  await expect(section.getByTestId('diag-clear-armed')).toContainText('Not copied yet');
  await expect(section.getByText(/^[0-9]+ entries$/)).toBeVisible();
  // It LOOKS armed: not the colours of its neighbour Copy.
  const look = (name: string) =>
    section.getByRole('button', { name }).evaluate((b) => {
      const c = getComputedStyle(b);
      return `${c.backgroundColor}|${c.color}|${c.borderTopColor}`;
    });
  expect(await look('Delete?')).not.toBe(await look('Copy'));
  await section.getByRole('button', { name: 'Delete?' }).click();
  await expect(section.getByText('nothing yet')).toBeVisible();

  // And it really is gone, not merely hidden behind a collapsed panel.
  // Every segment of it (G5), not just the legacy key.
  const stored = await readStoredDiagnostics(page);
  expect(stored).toBeNull();
});

test('the panel counts what is in the log rather than guessing', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettings(page);
  const section = panel(page);

  const readCount = async (): Promise<number> => {
    const text = await section.getByText(/\d+ entries|nothing yet/).innerText();
    return Number(text.replace(/\D/g, '') || 0);
  };

  const before = await readCount();
  await section.getByRole('button', { name: 'Mark' }).click();
  expect(await readCount()).toBeGreaterThan(before);
});

/**
 * A profile edit changes what "correct" means -- every grading, payout and
 * dealer-behaviour surface reads the ACTIVE PROFILE rather than Settings -- so
 * a log that recorded settings but not profiles would explain half of what it
 * was asked to.
 */
test('a profile edit is logged by name, with the rule that changed', async ({ page }) => {
  await page.goto('/?e2e=1');
  await page.locator('.home-profile-chip').click();
  await page.getByRole('button', { name: 'Edit' }).first().click();
  await openHubGroup(page, 'rules');

  // Any rule toggle will do; DAS is the one every other profile spec uses.
  // It saves as it changes (settings hub).
  await page
    .locator('.settings-toggle-row', { hasText: 'Double after split (DAS)' })
    .locator('input.settings-toggle')
    .click();

  await page.getByRole('button', { name: 'Back to Settings', exact: true }).click();
  await openHubGroup(page, 'advanced');
  const text = await logText(page);
  expect(text).toContain('profiles');
  // The profile NAME and the rule PATH, which is the whole point of keying the
  // diff rather than comparing the raw array -- that reported a change with
  // nothing in it.
  expect(text).toMatch(/profiles .*\.rules\.das: (true|false) -> (true|false)/);
  expect(text).not.toContain('changed="(no change)"');
});

/**
 * What the panel shows and what Copy produces have to be the same log.
 *
 * Nothing tells this tab when ANOTHER one writes an entry, and the app is
 * deliberately usable as both an installed PWA and a Safari tab on the same
 * phone — both flushing to the same storage key. The panel held whatever it
 * had read when it mounted and advanced only on an event logged HERE, while
 * Copy read storage fresh. So the operator could read the log on screen,
 * paste it to somebody, and be sending a different and longer file than the
 * one they checked.
 */
test('Show reads the log again rather than trusting what it read on mount', async ({ page }) => {
  await page.goto('/?e2e=1');
  await openSettings(page);

  // What the other tab did. Written straight into storage because that is
  // precisely what reaches this tab: a storage write with no notification.
  await page.evaluate(() => {
    const KEY = 'bjtrainer.diagnostics.v1';
    const raw = localStorage.getItem(KEY);
    const entries = raw ? (JSON.parse(raw) as unknown[]) : [];
    entries.push({
      at: new Date().toISOString(),
      ms: 1,
      session: 'other-tab',
      category: 'nav',
      event: 'written-by-the-other-tab',
    });
    localStorage.setItem(KEY, JSON.stringify(entries));
  });

  const section = panel(page);
  const show = section.getByRole('button', { name: /^(Show|Hide)$/ });
  if ((await show.innerText()) === 'Hide') await show.click();
  await show.click();

  await expect(
    section.locator('pre.car-log'),
    'the panel is showing a log older than the one Copy would send',
  ).toContainText('written-by-the-other-tab');
});

test('A18: an armed Clear disarms by itself, and the log is kept', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?e2e=1');
  await openSettings(page);
  const section = panel(page);
  await section.getByRole('button', { name: 'Mark' }).click();
  await section.getByRole('button', { name: 'Clear' }).click();
  await expect(section.getByTestId('diag-clear-armed')).toBeVisible();
  await page.clock.runFor(5_500);
  await expect(section.getByTestId('diag-clear-armed')).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Clear' })).toBeVisible();
  await expect(section.getByText('nothing yet')).toHaveCount(0);
});
