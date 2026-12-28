import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  subscribeToExternalWrites,
  externalWriteVersion,
  OWNED_KEYS,
  _resetCrossTabForTest,
} from './crossTab';
import { persistedStorageKeys } from './storageKeyScan';

/**
 * There is no DOM under this repo's `environment: 'node'` vitest config, so
 * these specs stand in a minimal window that records its listeners and lets
 * the test fire synthetic `storage` events.
 */

type Handler = (event: unknown) => void;

let handlers: Map<string, Set<Handler>>;
const originalWindow = (globalThis as { window?: unknown }).window;

function setWindow(value: unknown): void {
  Object.defineProperty(globalThis, 'window', { value, configurable: true, writable: true });
}

function fire(event: { key: string | null; oldValue?: string | null; newValue?: string | null }): void {
  for (const h of handlers.get('storage') ?? []) h(event);
}

beforeEach(() => {
  _resetCrossTabForTest();
  handlers = new Map();
  setWindow({
    addEventListener: (type: string, h: Handler) => {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(h);
    },
    removeEventListener: (type: string, h: Handler) => {
      handlers.get(type)?.delete(h);
    },
  });
});

afterEach(() => {
  setWindow(originalWindow);
  _resetCrossTabForTest();
});

describe('subscribeToExternalWrites', () => {
  it('reports a write to a watched key', () => {
    const seen: string[] = [];
    subscribeToExternalWrites(['bjtrainer.settings.v1'], (w) => seen.push(w.key));

    fire({ key: 'bjtrainer.settings.v1', oldValue: 'a', newValue: 'b' });
    expect(seen).toEqual(['bjtrainer.settings.v1']);
  });

  it('ignores keys it was not asked to watch', () => {
    const seen: string[] = [];
    subscribeToExternalWrites(['bjtrainer.settings.v1'], (w) => seen.push(w.key));

    fire({ key: 'bjtrainer.stats.v1', oldValue: 'a', newValue: 'b' });
    fire({ key: 'someone-elses-app', oldValue: 'a', newValue: 'b' });
    expect(seen).toEqual([]);
  });

  // Some browsers fire for a write that did not change anything; re-reading
  // the store would be pure churn, and in React a needless state swap.
  it('ignores a write that did not change the value', () => {
    const seen: string[] = [];
    subscribeToExternalWrites(['bjtrainer.stats.v1'], (w) => seen.push(w.key));

    fire({ key: 'bjtrainer.stats.v1', oldValue: 'same', newValue: 'same' });
    expect(seen).toEqual([]);
  });

  // storage.clear() fires once with a null key and wipes everything we own,
  // so it is the one case that must NOT be filtered out by the key check.
  it('treats a whole-store clear as affecting everything', () => {
    let calls = 0;
    subscribeToExternalWrites(['bjtrainer.settings.v1'], () => (calls += 1));

    fire({ key: null, oldValue: null, newValue: null });
    expect(calls).toBe(1);
  });

  it('reports a key being deleted', () => {
    const seen: (string | null)[] = [];
    subscribeToExternalWrites(['bjtrainer.stats.v1'], (w) => seen.push(w.newValue));

    fire({ key: 'bjtrainer.stats.v1', oldValue: '{}', newValue: null });
    expect(seen).toEqual([null]);
  });

  it('stops reporting after unsubscribe', () => {
    let calls = 0;
    const off = subscribeToExternalWrites(['bjtrainer.stats.v1'], () => (calls += 1));

    fire({ key: 'bjtrainer.stats.v1', oldValue: 'a', newValue: 'b' });
    off();
    fire({ key: 'bjtrainer.stats.v1', oldValue: 'b', newValue: 'c' });
    expect(calls).toBe(1);
  });

  it('supports several independent subscribers', () => {
    let a = 0;
    let b = 0;
    subscribeToExternalWrites(['bjtrainer.stats.v1'], () => (a += 1));
    subscribeToExternalWrites(['bjtrainer.settings.v1'], () => (b += 1));

    fire({ key: 'bjtrainer.stats.v1', oldValue: '1', newValue: '2' });
    expect([a, b]).toEqual([1, 0]);
  });

  it('is inert without a window rather than throwing', () => {
    setWindow(undefined);
    expect(() => subscribeToExternalWrites(['bjtrainer.stats.v1'], () => {})()).not.toThrow();
  });
});

describe('externalWriteVersion', () => {
  it('advances only on writes that are actually reported', () => {
    subscribeToExternalWrites(['bjtrainer.stats.v1'], () => {});
    const start = externalWriteVersion();

    fire({ key: 'bjtrainer.stats.v1', oldValue: 'a', newValue: 'b' });
    expect(externalWriteVersion()).toBe(start + 1);

    // Filtered out: unwatched key, and a no-op write.
    fire({ key: 'unrelated', oldValue: 'a', newValue: 'b' });
    fire({ key: 'bjtrainer.stats.v1', oldValue: 'same', newValue: 'same' });
    expect(externalWriteVersion()).toBe(start + 1);
  });
});

describe('OWNED_KEYS', () => {
  /**
   * Keys that are deliberately NOT synced across tabs, each with the reason.
   *
   * Every entry here is a claim that last-writer-wins is harmless for that
   * key, so the reason is part of the data: a future reader has to be able to
   * check the claim rather than assume the omission was considered.
   */
  const NOT_SYNCED: Record<string, string> = {
    'bjtrainer.pretrip.v1': 'append-only: each finished check re-reads the stored list before adding itself, so no tab writes a stale copy',
    'bjtrainer.reminder.v1': 'the nightly reminder switch: written only from a tap in Settings or the streak card, and the worker holds the live state',
    // Append-only diagnostic buffers. Each tab logs its own page load under
    // its own session id, and the export is explicitly a merge of buffer and
    // stored, so a tab overwriting the other's tail loses nothing that tab
    // can see -- and re-reading would splice a foreign session into a
    // per-load elapsed clock.
    'bjtrainer.diagnostics.v1': 'append-only, per page load',
    'bjtrainer.testkit.progress.v1': 'test kit resume point across its own reload; one page, ten minutes',
    'bjtrainer.testkit.startedAt.v1': 'when the current test kit run began, to scope its log copy',
    // The running total of entries those buffers discarded, written beside
    // them on every flush so the count survives the reload the entries already
    // survive. Same reasoning as the buffer itself: a tab folding in its own
    // drops is additive, and re-reading another tab's total mid-flush would
    // double-count rather than correct anything.
    'bjtrainer.diagnostics.dropped.v1': 'append-only counter, follows the buffer',
    // Per-device caches of what the speech engine offered THIS tab. Voices
    // are enumerated per document; another tab's list is not evidence about
    // this one.
    'bjtrainer.voiceHistory.v1': 'per-document voice enumeration',
    'bjtrainer.mediaSessionLog.v1': 'retired; deleted on load by dropRetiredKeys',
    'bjtrainer.voiceProbe.v1': 'retired; deleted on load by dropRetiredKeys',
    'bjtrainer.voiceLocal.v1': 'retired; deleted on load by dropRetiredKeys',
    'bjtrainer.voiceLocalProbe.v1': 'retired; deleted on load by dropRetiredKeys',
    // Written and deleted inside one run of the device check, purely to find
    // out whether this browser can store anything at all
    // (diag/deviceChecks.ts). It never holds state, and by the time any other
    // tab could react to it, it is already gone.
    'bjtrainer.devicecheck.probe': 'write-read-delete probe, gone before it lands',
    // A sentinel the update check writes immediately before reloading ITSELF.
    // Reacting to it in another tab is how you get two tabs reloading each
    // other.
    'bjtrainer.reloadedFor': 'reload sentinel, reacting to it would loop',
    // A view preference on one screen, written on drag-end. The loser of a
    // race loses a column order, and re-reading mid-drag would yank the
    // columns out from under the finger doing the dragging.
    'bjtrainer.chartOrder.v1': 'view preference, re-reading mid-drag is worse',
    // B7: a one-shot "seen" flag read once when Flashcards mounts. Another
    // tab setting it changes nothing on a screen already past the intro.
    'bjtrainer.chartIntro.v1': 'one-shot seen flag, read once on mount',
    // T2-2B: the worked examples' seen flags, the same kind of flag.
    'bjtrainer.intro.truecount.v1': 'one-shot seen flag, read once on mount',
    'bjtrainer.intro.deckest.v1': 'one-shot seen flag, read once on mount',
    'bjtrainer.intro.producetc.v1': 'one-shot seen flag, read once on mount',
    'bjtrainer.hiLoIntro.v1': 'one-shot seen flag, read once on mount',
    // Bounded to one challenge in one tab and cleared when it ends.
    'bjtrainer.masteryrun.v1': 'single in-flight challenge, cleared on finish',
    // Track 3: the open Play table, written at each round boundary and read
    // once when Play mounts. A table belongs to the tab dealing it; another
    // tab's write must not move this one's shoe.
    'bjtrainer.tableResume.v1': 'one open table, read once on Play mount',
    'bjtrainer.tableRound.v1': 'the round in flight, burned on resume',
    // A half-typed note, written on every keystroke so a reload or an iOS
    // kill cannot eat it. NOT one box in one tab -- the run itself is synced,
    // so two tabs can sit on the same step with a box each. It is excluded
    // because a keystroke is not a fact to agree on: syncing it would make
    // every character a storage event in the other tab, and the last writer
    // would win a half-typed line rather than either box being right.
    'bjtrainer.fieldTestDraft.v1': 'in-flight keystrokes, last writer wins a half line',
    // Wave K: two per-device conveniences of the casino ranking, read once
    // when it opens. Another tab's choice changing under this one would only
    // re-sort a list the user is looking at.
    'bjtrainer.casinoUseLocation.v1': 'per-device toggle, read when the ranking opens',
    'bjtrainer.casinoRankSort.v1': 'per-device sort choice, read when the ranking opens',
    'bjtrainer.casinoDirSort.v1': 'per-device order of the casino directory, read when it opens',
    // Wave L: the variant being studied (read when Charts or the drill opens)
    // and that drill's right/wrong tally, a scoreboard on one screen.
    'bjtrainer.variant.v1': 'view preference, read when Charts or the variant drill opens',
    'bjtrainer.variantTally.v1': 'one drill screen scoreboard, last writer wins a count',
    // Wave W: which half of the You tab (Progress | Stats) opens next, read
    // on the tap. Another tab's choice would only change where the next tap lands.
    'bjtrainer.youView.v1': 'per-device view preference, read on the tab tap',
    'bjtrainer.quarantineSeen.v1': 'per-device dismissal of the Stats set-aside notice; read when Stats renders',
    'bjtrainer.importUndo.v1': 'sessionStorage, not localStorage: the undo for an import in this tab only',
    'bjtrainer.lastBackup.v1': 'per-device date of the last backup handed over; read when Home or Stats renders',
    'bjtrainer.backupSnooze.v1': 'per-device: the backup reminder rests until this time after a download (R9); read when Home renders',
    // Wave L (lane v): read-modify-written from storage at every segment and
    // on finishing (never cached whole), and one guided session runs in one tab.
    'bjtrainer.guided.v1': 'read fresh at each write; a guided session belongs to the tab running it',
    // T1-1B: each tab runs the migration at boot; the second is a no-op once the first has written.
    'bjtrainer.migrations.v1': 'a boot-time migration marker, read once before React mounts',
    // Track 3 (3B): re-read from storage on every ladder build (never cached),
    // and written only by Home as the deterministic advance of the same stats,
    // so two tabs write the same document.
    'bjtrainer.learn.v1': 'read fresh at each use and read-modify-written; never cached',
    'bjtrainer.rust.v1': 'read fresh on every ladder build; Home writes the advance of shared stats',
  };

  /**
   * Every `'bjtrainer.…'` literal in the source.
   *
   * SCANNED, not listed -- see `storageKeyScan.ts`, which holds the scan so
   * this test and the backup's key inventory cannot disagree about the set of
   * keys they are each classifying.
   */

  it('accounts for every key the app persists', () => {
    const unaccounted = persistedStorageKeys().filter(
      (k) => !(OWNED_KEYS as readonly string[]).includes(k) && !(k in NOT_SYNCED),
    );
    expect(
      unaccounted,
      'new persisted key: enrol it in OWNED_KEYS, or list it in NOT_SYNCED with the reason',
    ).toEqual([]);
  });

  it('finds the keys it is supposed to be scanning', () => {
    // The scan is the whole instrument. A typo in the glob or the regex would
    // return [] and make the test above pass unconditionally.
    const found = persistedStorageKeys();
    expect(found).toContain('bjtrainer.settings.v1');
    expect(found).toContain('bjtrainer.fieldTestRun.v1');
    expect(found.length).toBeGreaterThan(10);
  });

  it('does not exempt a key it also claims to own', () => {
    for (const key of OWNED_KEYS) {
      expect(key in NOT_SYNCED, `${key} is both owned and exempt`).toBe(false);
    }
  });

  it('syncs the field-test run, which caches a whole blob per tab', () => {
    expect(OWNED_KEYS).toContain('bjtrainer.fieldTestRun.v1');
  });
});
