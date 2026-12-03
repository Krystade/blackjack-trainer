/**
 * Owner 2026-11-30 (note 4): the nightly streak reminder. On, the phone gets a
 * notification at the chosen time (9 pm by default) when the day's goal is not
 * met. The push comes from the worker (worker/reminder.js); this side keeps the
 * setting, subscribes, and tells the worker whether today is done -- at most
 * once a minute, and right away when the goal is met. The service worker words
 * the notification from the state left in Cache Storage (REMINDER_STATE_URL).
 */
import { addDays, computeStreak, effectiveToday, type ProgressState } from '../habits/progress';

export const REMINDER_KEY = 'bjtrainer.reminder.v1';
export const REMINDER_API = 'https://blackjack-reminder.krystade.workers.dev';
export const VAPID_PUBLIC = 'BO1s7j8qjFQf3lqZj2qKYwdD-AsZe1mahk4HZei-poRM0JznrvWCytCXnKRVF_r6d-53WUcuL90hMAk7in6cvCs';
export const DEFAULT_REMINDER_AT = '21:00';
/** Cache Storage entry the service worker reads to word the notification. */
export const REMINDER_CACHE = 'bjtrainer-reminder';
export const REMINDER_STATE_URL = 'reminder-state.json';
const SYNC_EVERY_MS = 60_000;

export interface ReminderSettings {
  enabled: boolean;
  /** Local "HH:MM". */
  at: string;
  /** This phone's id at the worker. */
  id?: string;
  /** The last met day of a lost streak whose prompt was answered. */
  promptSeenFor?: string;
}

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadReminder(): ReminderSettings {
  try {
    const raw = JSON.parse(store()?.getItem(REMINDER_KEY) ?? 'null') as Partial<ReminderSettings> | null;
    return {
      enabled: raw?.enabled === true,
      at: typeof raw?.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.at) ? raw.at : DEFAULT_REMINDER_AT,
      ...(typeof raw?.id === 'string' ? { id: raw.id } : {}),
      ...(typeof raw?.promptSeenFor === 'string' ? { promptSeenFor: raw.promptSeenFor } : {}),
    };
  } catch {
    return { enabled: false, at: DEFAULT_REMINDER_AT };
  }
}

export function saveReminder(r: ReminderSettings): void {
  try {
    store()?.setItem(REMINDER_KEY, JSON.stringify(r));
  } catch {
    /* ignore */
  }
  listeners.forEach((fn) => fn(r));
}

const listeners = new Set<(r: ReminderSettings) => void>();
export function onReminderChange(fn: (r: ReminderSettings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** "21:00" -> "9:00 PM". */
export function timeLabel(at: string): string {
  const [h, m] = at.split(':').map(Number) as [number, number];
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * The lost streak to offer the reminder for: the last met day of a streak of
 * 2+ days that has since broken (a day after it missed with no freeze). Null
 * when the streak is alive or nothing was lost.
 */
export function lostStreakKey(days: ProgressState['days'], today: string): string | null {
  const s = computeStreak(days, today);
  const live = s.todayMet ? s.current > 1 : s.current > 0;
  if (live) return null;
  const before = Object.keys(days).filter((k) => days[k]!.met && k < today).sort();
  const last = before[before.length - 1];
  if (!last || last >= addDays(today, -1)) return null;
  const s2 = computeStreak(days, last);
  return s2.current >= 2 ? last : null;
}

export function supportsReminder(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlB64ToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const newId = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-bj`).replace(/[^A-Za-z0-9-]/g, '');

async function post(path: string, body: unknown): Promise<boolean> {
  try {
    const r = await fetch(`${REMINDER_API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * Turn the reminder on at `at`: asks for notification permission (call from a
 * tap), subscribes and registers with the worker. Resolves to an error line
 * for the user, or null when it is on.
 */
export async function enableReminder(at: string): Promise<string | null> {
  if (!supportsReminder()) {
    return 'This browser has no notifications. On iPhone, add the app to the Home Screen and open it from there.';
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'Notifications are off for this app. Allow them in Settings > Notifications.';
  const base = (import.meta.env.BASE_URL as string | undefined) ?? '/';
  const reg = (await navigator.serviceWorker.getRegistration(base)) ?? (await navigator.serviceWorker.register(`${base}sw.js`, { scope: base }));
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(VAPID_PUBLIC) as BufferSource });
  }
  const prev = loadReminder();
  const id = prev.id ?? newId();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
  const ok = await post('/reminder', { id, enabled: true, at, tz, sub: sub.toJSON() });
  if (!ok) return 'Could not reach the reminder server. Check the connection and try again.';
  saveReminder({ ...prev, enabled: true, at, id });
  lastSync = { day: '', met: false, at: 0 };
  return null;
}

export async function disableReminder(): Promise<void> {
  const prev = loadReminder();
  saveReminder({ ...prev, enabled: false });
  if (prev.id) await post('/reminder', { id: prev.id, enabled: false });
}

let lastSync = { day: '', met: false, at: 0 };

/**
 * After each progress save: leave the streak for the service worker's words,
 * and tell the worker whether today is met (now when it changes, else at most
 * once a minute).
 */
export function syncReminder(p: ProgressState, nowMs = Date.now()): void {
  const r = loadReminder();
  if (!r.enabled || !r.id) return;
  const today = effectiveToday(p.days, nowMs);
  const s = computeStreak(p.days, today);
  const state = { day: today, met: s.todayMet, streak: s.current, freezes: s.freezes };
  if (typeof caches !== 'undefined') {
    void caches
      .open(REMINDER_CACHE)
      .then((c) => c.put(REMINDER_STATE_URL, new Response(JSON.stringify(state), { headers: { 'Content-Type': 'application/json' } })))
      .catch(() => {});
  }
  const changed = today !== lastSync.day || s.todayMet !== lastSync.met;
  if (!changed && nowMs - lastSync.at < SYNC_EVERY_MS) return;
  lastSync = { day: today, met: s.todayMet, at: nowMs };
  void post('/progress', { id: r.id, day: today, met: s.todayMet });
}
