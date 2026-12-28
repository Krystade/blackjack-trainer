/**
 * The UI soak: a bot that taps through Play and every drill on a phone-sized
 * page, headless and muted, and checks what the SCREEN says after every step
 * against its own arithmetic (oracle.ts, which imports nothing from the app).
 *
 *   npx vite preview --port 4787 --strictPort     (a build of this tree)
 *   node scripts/soak/ui.mjs <outDir> [n=100] [only=play:bots,flash,...]
 *
 * Time is faked, so 100 rounds take seconds. Math.random is seeded, so a
 * failure replays: SOAK_SEED=<seed printed with it>. Writes <outDir>/finds.json
 * and one screenshot per kind of finding.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tag, total, natural, payout, oracleTc, playEvs, slot } from './oracle.ts';

const [, , OUT = 'soak-out', N_ARG = '100', ONLY = ''] = process.argv;
const N = Number(N_ARG);
const SEED = Number(process.env.SOAK_SEED ?? 1);
const URL = process.env.SOAK_URL ?? 'http://localhost:4787';
mkdirSync(OUT, { recursive: true });

const num = (s) => Number(String(s).replace(/[−–]/g, '-').replace('+', ''));
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const toCard = (s) => ({ rank: s.slice(0, -1), suit: s.slice(-1) });
const SPREAD = [[-99, 1], [1, 2], [2, 4], [3, 8], [4, 10], [5, 12]];
const rung = (tc) => SPREAD.filter(([m]) => tc >= m).at(-1)[1];

/* ---- in the page ---- */
function pageKit() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
  const kit = {
    q: (s) => [...document.querySelectorAll(s)].filter(vis),
    /** Tap where a thumb would: returns why it could not, or ''. */
    tap(sel, text) {
      const want = kit.q(sel).filter((e) => text === undefined || (e.textContent || '').trim() === text || e.getAttribute('data-action') === text);
      const e = want[0];
      if (!e) return `no ${sel} ${text ?? ''}`;
      if (e.disabled) return `disabled ${sel} ${text ?? ''}`;
      let r = e.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) { e.scrollIntoView({ block: 'nearest' }); r = e.getBoundingClientRect(); }
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!at || !(e.contains(at) || at.contains(e))) return `covered ${sel} ${text ?? name(e)} by ${at?.className ?? 'nothing'}`;
      e.click();
      return '';
    },
    async pad(v) {
      const s = String(Math.abs(v));
      const press = (t) => kit.q('.numpad-btn').find((b) => b.textContent.trim() === t)?.click();
      // One tap at a time: the app draws between a person's taps.
      for (const c of s) { press(c); await new Promise((ok) => queueMicrotask(ok)); await null; }
      if (v < 0) kit.q('.numpad-btn').find((b) => /Plus or minus/.test(b.getAttribute('aria-label') ?? ''))?.click();
    },
    text: (s) => (s ? kit.q(s).map((e) => e.innerText.replace(/\s*\n\s*/g, ' ').trim()) : document.querySelector('#root').innerText.replace(/\s*\n\s*/g, ' / ')),
    /** Not only the visible ones: a card in flight (animations run in real time here) is on the felt already. */
    cards: (s) => [...document.querySelectorAll(`${s} .card`)].map((e) => e.getAttribute('data-card') ?? '##'),
    table() {
      const t = document.querySelector('.table-screen');
      if (!t) return null;
      return {
        phase: t.dataset.phase,
        top: kit.text('.topbar-stat'),
        dealer: kit.cards('.dealer-area'),
        bots: kit.cards('.bot-seats-row'),
        hands: kit.q('.player-hand').map((h) => ({ cards: [...h.querySelectorAll('.card')].map((c) => c.getAttribute('data-card')), bet: h.querySelector('.hand-bet')?.textContent ?? '' })),
        banners: kit.q('.round-banner').map((b) => ({ net: Number(b.dataset.net), text: b.textContent })),
        strip: kit.text('.message-strip > *'),
        shuffle: kit.q('.message-shuffle').length > 0, cut: kit.q('.message-cut-card').length > 0,
        sheet: kit.text('.bottom-sheet')[0] ?? null, overlay: kit.q('.wrong-play-sheet').length > 0,
        advice: document.querySelector('.action-bar[data-advice]')?.dataset.advice ?? null,
        legal: kit.q('.action-bar-actions .action-btn').filter((b) => !b.disabled).map((b) => b.textContent.trim().toLowerCase()),
        deal: kit.q('.deal-btn').some((b) => !b.disabled), skip: kit.q('.fast-forward-btn').length > 0,
      };
    },
    /** Layout faults on the screen as it stands. */
    faults() {
      const out = [];
      if (document.documentElement.scrollWidth > 375) out.push(`page wider than the phone: ${document.documentElement.scrollWidth}px, ${[...document.querySelectorAll('#root *')].filter((e) => e.getBoundingClientRect().right > 375 + 1).slice(0, 4).map((e) => `${e.className}@${Math.round(e.getBoundingClientRect().right)}`).join(' ')}; inner ${innerWidth}`);
      const texty = 'button,.message-strip>*,.result-detail,.hand-result,.topbar-stat,[role=status],.speed-question,.bet-working,.tc-strip-wrap';
      for (const e of kit.q(texty)) {
        const r = e.getBoundingClientRect();
        let p = e.parentElement; let scroller = false;
        while (p) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) scroller = true; p = p.parentElement; }
        if (!scroller && (r.left < -1 || r.right > 375 + 1)) out.push(`off the side: ${e.className} "${name(e)}"`);
        if (e.tagName === 'BUTTON' && !e.matches('.term') && e.scrollWidth > e.clientWidth + 1) out.push(`text cut off: ${e.className} "${name(e)}"`);
      }
      if (/\bNaN\b|undefined|\[object|Infinity/.test(document.querySelector('#root').innerText)) out.push('NaN/undefined on screen');
      if (!document.querySelector('#root').innerText.trim()) out.push('blank screen');
      return [...new Set(out)];
    },
    barTop: () => { const b = kit.q('.action-bar,.numpad')[0]; return b ? Math.round(b.getBoundingClientRect().bottom + scrollY) : null; },
  };
  window.__soak = kit;
}

const finds = [];
class Bot {
  constructor(page, job, seed) { this.p = page; this.job = job; this.seed = seed; this.r = rng(seed * 7919 + 13); this.n = 0; this.checks = 0; this.wrongs = 0; this.log = []; this.shots = new Map(); }
  ev(f, a) { return this.p.evaluate(f, a); }
  text(s) { return this.ev((x) => window.__soak.text(x), s); }
  wait(ms) { return this.p.clock.runFor(ms); }
  async find(kind, detail) {
    const c = (this.shots.get(kind) ?? 0) + 1;
    this.shots.set(kind, c);
    const f = { job: this.job, seed: this.seed, step: this.n, kind, detail };
    if (c === 1) { f.trail = this.log.slice(-6); f.shot = `${this.job.replace(/\W/g, '_')}-${kind.replace(/\W+/g, '_')}.png`; await this.p.screenshot({ path: `${OUT}/${f.shot}` }).catch(() => {}); }
    if (c <= 5) finds.push(f); else finds.find((x) => x.job === this.job && x.kind === kind).more = c;
  }
  async check(ok, kind, detail) { this.checks++; if (!ok) await this.find(kind, typeof detail === 'function' ? detail() : detail); }
  async tap(sel, text) {
    const why = await this.ev(([s, t]) => window.__soak.tap(s, t), [sel, text]);
    if (why) await this.find(why.split(' ')[0] === 'covered' ? 'covered button' : 'cannot tap', why);
    return !why;
  }
  async pad(v) { await this.ev((x) => window.__soak.pad(x), v); await this.wait(60); return this.tap('.numpad-ok'); }
  async layout() { for (const f of await this.ev(() => window.__soak.faults())) await this.find(`layout: ${f.split(':')[0]}`, f); this.checks++; }
  wrong(p = 0.25) { const w = this.r() < p; if (w) this.wrongs++; return w; }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
}

/* ---- Play ---- */
async function play(b, cfg) {
  const { p } = b;
  const table = () => b.ev(() => window.__soak.table());
  const rules = { decks: 6, s17: false, das: true, ls: true, rsa: false, bj65: false, ...cfg.rules };
  let rc = 0; let seen = 0; let bank = null; let round = 0; let known = true; let cutLast = false; let wasOut = false; let afterDeal = null;
  const bankOf = (t) => num(t.top[0].match(/Bankroll:\s*([−\d.,-]+)/)?.[1] ?? NaN);
  const heldCheck = async () => {
    for (let i = 0; i < 6; i++) {
      const t = await table();
      if (!t?.sheet) return;
      if (/Running count\?|True count\?/.test(t.sheet)) {
        const isRc = /Running count\?/.test(t.sheet);
        const right = isRc ? rc : oracleTc(rc, (rules.decks * 52 - seen) / 52, cfg.rounding ?? 'floor');
        const w = b.wrong(0.2); const said = w ? right + b.pick([-9, 9, 11]) : right;
        b.log.push(`count check ${isRc ? 'RC' : 'TC'}: says ${said}, mine ${right}`);
        await b.pad(said); await b.wait(120);
        const tx = (await b.text()).slice(0, 900);
        const part = tx.match(isRc ? /(?:^|[^e] )Count ([✓✗])[^/]*/ : /True count ([✓✗])[^/]*/);
        if (part && known) await b.check((part[1] === '✓') === !w, `${isRc ? 'running' : 'true'} count graded wrongly`, `${part[0]} — I said ${said}, my count ${right} (rc ${rc}, seen ${seen})`);
        continue;
      }
      if (/Count check/.test(t.sheet)) { await b.tap('.count-held-deal'); await b.wait(100); continue; }
      return;
    }
  };
  await p.locator('.tab-bar').getByRole('button', { name: 'Play', exact: true }).click();
  await p.locator('.deal-btn').waitFor();
  for (; b.n < N; b.n++) {
    const before = await table();
    if (bank === null) bank = bankOf(before);
    cutLast = before.cut; let bet = null;
    if (cfg.bets) {
      if (before.cut) { rc = 0; seen = 0; }
      const left = (rules.decks * 52 - seen) / 52; const tcs = [left, Math.round(left * 2) / 2, Math.ceil(left * 2) / 2, Math.floor(left * 2) / 2].map((d) => oracleTc(rc, d, 'floor'));
      const wants = [...new Set(tcs.map((x) => (x <= -2 || (wasOut && x < 0) ? 0 : rung(x))))];
      bet = { wants, tcs, units: b.wrong() ? b.pick([0, 1, 2, 4, 8, 12]) : wants[0] };
      wasOut = bet.units === 0; // out, the way back in is the entry point (0), not the exit point (-2)
      await b.tap('.in-out-btn', bet.units ? 'In' : 'Out'); await b.wait(60);
      if (bet.units) await b.tap('.chip-btn', String(bet.units)); await b.wait(60);
      b.log.push(`rc ${rc} seen ${seen} tc ${tcs[0]}: bets ${bet.units}, wants ${wants}`);
    }
    if (!(await b.tap('.deal-btn'))) { await b.wait(3000); if (!(await b.tap('.deal-btn'))) return b.find('stuck', JSON.stringify(before).slice(0, 600)); }
    await b.wait(60);
    await heldCheck();
    await b.wait(100);
    if (cfg.bets) { // counted at the cut card: the deal waits for a bet made knowing the count is 0
      const h = await table();
      if (h.cut && h.deal && num(h.top[1].replace(/\D/g, '')) === round) continue;
    }
    round++;
    let t = await table(); afterDeal = t; let ins = null; let guard = 0;
    if (t.shuffle) { rc = 0; seen = 0; known = true; }
    const cueHeld = b.log.at(-1)?.startsWith('count check'); // by design: no cue over a count check
    await b.check(!cutLast || t.shuffle, 'cut card shown but no shuffle announced', JSON.stringify(t.strip));
    await b.check(!(t.shuffle && !cutLast && round > 1) || cfg.outrun || cueHeld, 'shuffled with no cut card cue', JSON.stringify(t.strip));
    if (b.n % 3 === 0) await b.wait(b.pick([200, 900, 1600])); // sometimes watch the deal, sometimes skip it
    while (guard++ < 60) {
      t = await table();
      if (!t) return b.find('left the table', await b.text());
      if (t.overlay) { await b.layout(); await b.tap('.overlay-continue-btn'); await b.wait(80); continue; }
      if (t.sheet && /Insurance\?/.test(t.sheet)) {
        await b.check(t.dealer[0]?.[0] === 'A', 'insurance offered without an ace', t.dealer.join());
        ins = b.r() < 0.4; await b.tap('.bottom-sheet button', ins ? 'Take' : 'Decline'); await b.wait(80); continue;
      }
      if (t.phase === 'player' && t.advice && t.legal.length) {
        await b.check(t.legal.includes(t.advice), 'advice is not a legal button', `${t.advice} of ${t.legal}`);
        const others = t.legal.filter((x) => x !== t.advice);
        const a = b.wrong(0.15) && others.length ? b.pick(others) : t.advice;
        b.log.push(`${t.hands.map((h) => h.cards.join('')).join('|')} v ${t.dealer[0]}: ${a}${a === t.advice ? '' : ` (advice ${t.advice})`}`);
        await b.tap('.action-bar-actions .action-btn', a[0].toUpperCase() + a.slice(1)); await b.wait(60);
        if (a !== t.advice && cfg.mode === 'training') {
          const o = await table(); await b.check(o.overlay, 'wrong play not called out', `${a} for ${t.advice}`);
        }
        continue;
      }
      if (t.phase === 'settled' && !t.skip) break;
      if (t.skip) { await b.tap('.fast-forward-btn'); await b.wait(60); continue; }
      await b.wait(400);
    }
    if (guard >= 60) return b.find('round never settled', JSON.stringify(t).slice(0, 900));
    if (bet && !cueHeld) {
      t = await table(); const said = (await b.text('.bet-miss')).join(' ');
      if (t.hands.length) await b.check(t.hands.length > 1 || bet.units === num(t.hands[0].bet.replace(/\D*([\d.]+).*/, '$1')) || t.hands[0].cards.length === 3, 'bet on the felt is not the bet made', `${bet.units}: ${t.hands[0].bet}`);
      if (bet.wants.length === 1 && known) await b.check((said !== '') === (bet.units !== bet.wants[0]), 'bet graded wrongly', `rc ${rc} seen ${seen} (before the round) tcs ${bet.tcs}: bet ${bet.units}, wants ${bet.wants}: "${said}"`);
    }
    await b.wait(2500); // every passing message has had its moment
    t = await table();
    b.log.push(`R${round} dealer ${t.dealer.join(' ')} hands ${t.hands.map((h) => h.cards.join('')).join(' | ')} ${t.banners.map((x) => x.text).join(' ; ')}`);
    await b.check(!t.shuffle, 'Shuffling… still up', JSON.stringify(t.strip));
    await b.layout();
    // The count: every card face up on the felt.
    const all = [...t.dealer, ...t.bots, ...t.hands.flatMap((h) => h.cards)].filter((c) => c && c !== '##');
    const hidden = t.dealer.includes('##');
    rc += all.reduce((s, c) => s + tag(toCard(c).rank), 0); seen += all.length + (hidden ? 1 : 0);
    if (hidden) b.hiddenHole = (b.hiddenHole ?? 0) + 1;
    await b.check(all.every((c) => /^(10|[2-9JQKA])[shdc]$/.test(c)), 'strange card', all.join());
    // The money: banners, bankroll and my own reckoning.
    if (!hidden && t.hands.length && t.banners.length === t.hands.length && !cfg.mistakes) {
      const d = t.dealer.map(toCard); const split = t.hands.length > (cfg.hands ?? 1);
      const order = [...t.hands].reverse();
      for (let i = 0; i < order.length; i++) {
        const h = order[i]; const cs = h.cards.map(toCard); const x = t.banners[i]; const bet = num(h.bet.replace(/\D*([\d.]+).*/, '$1'));
        const words = x.text;
        const sur = /Surrender/.test(words);
        const g = { cards: cs, doubled: false, surrendered: sur, fromSplit: split };
        // `bet` already carries the double. With several starting hands a natural may or may not be a split hand's: take what is said.
        if (split && (cfg.hands ?? 1) > 1 && natural(cs)) continue;
        const mine = payout(g, d, rules) * bet;
        const doubledV = natural(d) && !natural(cs) ? mine : mine;
        await b.check(Math.abs(doubledV - x.net) < 1e-9, 'paid wrongly', `${words} net ${x.net}, mine ${mine}; bet ${bet}, ${h.cards} v ${t.dealer}`);
        const y = total(cs).t; const said = words.match(/You (\d+)/)?.[1];
        if (said) await b.check(Number(said) === y, 'player total wrong', `${words} for ${h.cards}`);
        const ds = words.match(/Dealer (\d+)/)?.[1];
        if (ds) await b.check(Number(ds) === total(d).t, 'dealer total wrong', `${words} for ${t.dealer}`);
      }
    }
    const insNet = t.strip.map((s) => s.match(/^Insurance ([+−\d.]+)/)?.[1]).filter(Boolean).map(num)[0] ?? 0;
    if (ins) { const base = 0.5; await b.check(insNet === (natural(t.dealer.map(toCard)) ? 1 : -1) * Math.abs(insNet) && Math.abs(insNet) >= base, 'insurance paid wrongly', `${insNet} v ${t.dealer}`); }
    const net = t.banners.reduce((s, x) => s + x.net, 0) + insNet;
    const now = bankOf(t);
    if (!cfg.mistakes) await b.check(Math.abs(now - bank - net) < 1e-6, 'bankroll does not add up', `was ${bank}, net ${net}, now ${now}`);
    bank = now;
    await b.check(num(t.top[1].replace(/\D/g, '')) === round, 'round number wrong', `${t.top[1]}, mine ${round}`);
    await b.check(t.deal, 'no Deal button after a settled round', JSON.stringify(t).slice(0, 500));
    // Leaving and coming back keeps the table.
    if (cfg.leave && b.n % 9 === 8) {
      await b.p.reload(); await b.wait(300); // the app is killed and opened again
      await b.p.locator('.tab-bar').getByRole('button', { name: 'Play', exact: true }).click(); await b.p.locator('.table-screen').waitFor(); await b.wait(700);
      const back = await table();
      await b.check(back && bankOf(back) === bank && back.top[1] === t.top[1], 'table lost on leaving', `${JSON.stringify(back?.top)} was ${JSON.stringify(t.top)}`);
      await b.check(back && !back.shuffle, 'Shuffling… back after returning', JSON.stringify(back?.strip));
    }
  }
  if (afterDeal === null) await b.find('no rounds', '');
}

/* ---- drills ---- */
/** Flashcards, Mastery, Mixed, Deviation quiz: one hand, one bar, one strip. */
async function handDrill(b) {
  let lastId = null; let undo = 0;
  for (; b.n < N; b.n++) {
    let s = await b.ev(() => { const k = window.__soak; const root = document.querySelector('[data-correct]:not(.play-distraction-verdict)'); return { adv: document.querySelector('.action-bar[data-advice]')?.dataset.advice ?? root?.dataset.correct ?? null, legal: k.q('.action-bar .action-btn').filter((x) => !x.disabled).map((x) => x.textContent.trim()), cards: k.cards('.drill-screen'), text: k.text() }; });
    if (!s.legal.length) {
      const moved = await b.ev(() => window.__soak.tap('button.drill-primary-btn,.review-done button,.flash-goal-met button'));
      if (moved) { await b.find('stuck', s.text.slice(0, 500)); return; }
      await b.wait(700); continue;
    }
    let right = s.legal.find((x) => x.toLowerCase().replace(' ', '-') === String(s.adv).toLowerCase());
    if (b.job === 'mastery') { // no answer in the page: work it out
      const [up, ...hand] = s.cards.map((c) => slot(toCard(c).rank));
      const has = (x) => s.legal.includes(x);
      const ev = Object.entries(playEvs(hand, up, RULES, 0, { canDouble: has('Double'), canSplit: has('Split'), canSurrender: has('Surrender') })).sort((x, y) => y[1] - x[1]);
      if (ev[0][1] - ev[1][1] < 0.02) ev.close = true;
      s.close = ev.close; right = ev[0][0][0].toUpperCase() + ev[0][0].slice(1);
    }
    await b.check(!!right, 'right answer has no button', `${s.adv} of ${s.legal}: ${s.text.slice(0, 300)}`);
    if (!right) { await b.tap('.action-bar .action-btn:not([disabled])'); await b.wait(700); continue; }
    const w = b.wrong(); const a = w ? b.pick(s.legal.filter((x) => x !== right)) : right;
    b.log.push(`${s.cards.join(' ')}: ${a}${w ? ` (right ${right})` : ''}`);
    if (!(await b.tap('.action-bar .action-btn', a))) return;
    await b.wait(450);
    const res = await b.ev(() => { const e = document.querySelector('.hand-result'); return e ? { id: e.dataset.resultId, ok: !!e.querySelector('.hand-result-ok'), taken: e.querySelector('[data-testid=hand-result-taken]')?.textContent, exp: e.querySelector('[data-testid=hand-result-expected]')?.textContent, text: e.innerText.replace(/\s*\n\s*/g, ' / ') } : null; });
    await b.check(!!res && res.id !== lastId, 'no result for this answer', res?.text ?? 'no strip');
    if (res) {
      if (!s.close) await b.check(res.ok === !w, 'graded wrongly', `${a}, right ${right}: ${res.text}`);
      if (w && !res.ok && !s.close) await b.check(res.taken?.toLowerCase().startsWith(a.toLowerCase()) && res.exp?.toLowerCase().startsWith(right.toLowerCase()), 'result names the wrong plays', `${a}/${right}: ${res.text}`);
      lastId = res.id;
    }
    if (b.n % 4 === 0) await b.layout();
    if (b.n % 17 === 16 && (await b.ev(() => window.__soak.q('.hand-result-wrongtap').length))) {
      undo++; await b.tap('.hand-result-wrongtap'); await b.wait(400);
      await b.check(await b.ev(() => window.__soak.q('[data-testid=hand-result-undone]').length > 0), 'undo did nothing', (await b.text()).slice(0, 300));
    }
    await b.wait(400);
  }
}
/** Eyes-free: no keypad, the player owns up. The verdict must be the one claimed. */
async function eyesFree(b) {
  await b.ev(() => [...document.querySelectorAll('label')].find((l) => /^Eyes-free audio/.test(l.textContent.trim()))?.querySelector('input')?.click()); await b.wait(400);
  await b.tap('button.drill-primary-btn', 'Start'); let idle = 0;
  while (b.n < Math.ceil(N / 3)) {
    const s = await b.ev(() => window.__soak.q('.drill-screen button').filter((e) => !e.disabled).map((e) => e.textContent.trim()));
    const yes = s.includes('I had it'); const next = ['Next', 'New run'].find((x) => s.includes(x));
    if (yes) {
      const had = b.r() < 0.6; b.log.push(had ? 'I had it' : 'I missed it'); if (!had) b.wrongs++; await b.wait(700); await b.layout();
      if (!(await b.tap('.drill-screen button', had ? 'I had it' : 'I missed it'))) return; await b.wait(60); idle = 0; b.n++;
      const t = await b.text(); const v = t.match(/\/ (Correct!|Wrong) \//)?.[1];
      if (v) { await b.check((v === 'Correct!') === had, 'graded wrongly', `${had}: ${t.slice(0, 260)}`); await b.check((t.match(/NEXT RUN/gi) ?? []).length <= 1, 'panel drawn twice', t.slice(0, 500)); }
    } else if (next && idle > 3) { await b.wait(500); await b.ev((x) => window.__soak.tap('.drill-screen button', x), next); idle = 0; } // it may have moved on by itself
    else { idle++; await b.wait(400); if (idle > 600) return b.find('stuck', (await b.text()).slice(0, 500)); }
  }
}
async function indexTest(b) {
  await b.tap('.segmented-btn', 'Index test'); await b.wait(700);
  for (; b.n < N; b.n++) {
    const opts = await b.ev(() => window.__soak.q('.action-bar button,.numpad-btn').filter((x) => !x.disabled).map((x) => x.textContent.trim()));
    if (!opts.length) { if (await b.ev(() => window.__soak.tap('button.drill-primary-btn'))) return b.find('stuck', (await b.text()).slice(0, 500)); await b.wait(700); continue; }
    const id = await b.ev(() => document.querySelector('[data-testid=index-test-prompt]')?.dataset.deviationId);
    const guess = Math.floor(b.r() * 9) - 3; b.log.push(`${id}: ${guess}`);
    if (await b.ev(() => window.__soak.q('.numpad').length)) await b.pad(guess); else await b.tap('.action-bar button:not([disabled])');
    await b.wait(500);
    const r = await b.ev(() => ({ line: window.__soak.text('[data-testid=index-test-right-index]')[0], all: window.__soak.text('[data-testid=index-test-result]')[0] }));
    await b.check(!!r.all, 'no result for this answer', (await b.text()).slice(0, 300));
    if (r.all && r.line) { const n = r.line.match(/[+−-]?\d+/); if (n) { const ok = !/Wrong/.test(r.all); await b.check(ok === (num(n[0]) === guess), 'graded wrongly', `said ${guess}: ${r.all}`); if (!ok) b.wrongs++; } }
    if (b.n % 4 === 0) await b.layout();
    await b.wait(500);
  }
}
async function speed(b, { mode }) {
  if (mode !== 'surrender') { await b.tap(`[data-testid=speed-mode-${mode}]`); await b.wait(400); }
  const start = (await b.text('[data-testid=speed-score]'))[0].split('/').map(Number); let ok = start[0]; let all = start[1];
  for (; b.n < N; b.n++) {
    const yes = b.r() < 0.5; b.log.push(`${await b.text('[data-testid=speed-question]')}: ${yes}`);
    if (!(await b.tap(yes ? '[data-testid=speed-yes]' : '[data-testid=speed-no]'))) return;
    await b.wait(700);
    const r = (await b.text('[data-testid=speed-result]'))[0] ?? ''; const right = /Correct!/.test(r);
    all++; if (right) ok++; else b.wrongs++;
    const chart = r.match(/Chart: (\w+)/)?.[1];
    await b.check(!!r, 'no result for this answer', (await b.text()).slice(0, 300));
    if (chart && mode !== 'deviation') await b.check((chart.toLowerCase() === mode) === (right ? yes : !yes), 'graded wrongly', `${yes ? 'Yes' : 'No'} to ${mode}: ${r}`);
    const sc = (await b.text('[data-testid=speed-score]'))[0]; await b.check(sc === `${ok}/${all}`, 'score wrong', `${sc}, mine ${ok}/${all}`);
    if (b.n % 4 === 0) await b.layout();
  }
}
async function paircancel(b) {
  for (; b.n < N; b.n++) {
    const cs = await b.ev(() => window.__soak.cards('.drill-screen')); const v = cs.reduce((s, c) => s + tag(toCard(c).rank), 0);
    const said = b.wrong() ? b.pick([-2, -1, 0, 1, 2].filter((x) => x !== v)) : v; b.log.push(`${cs}: ${said}`);
    if (!(await b.tap('.action-btn', said === 0 ? '0' : said > 0 ? `+${said}` : `−${-said}`))) return;
    await b.wait(500);
    const r = (await b.text('[data-testid=pair-result]'))[0] ?? ''; const no = r.match(/✗ was ([+−\d]+)/);
    await b.check(said === v ? !no && !!r : no && num(no[1]) === v, 'graded wrongly', `${cs} said ${said}, mine ${v}: ${r}`);
    if (b.n % 4 === 0) await b.layout();
    await b.wait(400);
  }
}
const parseTc = (x) => { const m = x.match(/([+−-]?\d+) ÷ ([\d.]+)/); return m && { rc: num(m[1]), d: Number(m[2]) }; };
async function truecount(b, { rounding }) {
  await b.tap('button.drill-primary-btn', 'Start'); await b.wait(600);
  for (; b.n < N; b.n++) {
    const x = await b.text(); const m = x.match(/Running count ([+−-]?\d+) \/ Decks remaining ([\d.]+)/);
    if (!m) return b.find('stuck', x.slice(0, 500));
    const rc = num(m[1]); const d = Number(m[2]); const v = oracleTc(rc, d, rounding); const w = b.wrong(); const said = w ? v + b.pick([-3, -2, 2, 3]) : v;
    b.log.push(`${rc} / ${d}: ${said}`); await b.pad(said); await b.wait(700);
    const r = (await b.text('[data-testid=tc-strip-text]'))[0] ?? '';
    await b.check(/Correct!/.test(r) === !w && !!r, 'graded wrongly', `${rc}/${d} said ${said}, mine ${v}: ${r}`);
    const q = parseTc(r); await b.check(q && q.rc === rc && q.d === d, 'result is for another question', `${rc}/${d}: ${r}`);
    if (b.n % 4 === 0) await b.layout();
  }
}
async function producetc(b, { rounding }) {
  await b.tap('button.drill-primary-btn', 'Start'); await b.wait(60);
  for (; b.n < N; b.n++) {
    let rc = 0; let shown = 0; let guard = 0; let last = '';
    while (guard++ < 1500) {
      const s = await b.ev(() => ({ pad: window.__soak.q('.numpad').length, at: window.__soak.text('.count-flash-progress')[0], cards: window.__soak.cards('.count-flash-cards') }));
      if (s.pad) break;
      if (s.at && s.at !== last && s.cards.length) { b.cards = (b.cards ?? 0) + 1; const i = Number(s.at.match(/^(\d+)/)?.[1]); if (i !== shown + 1) await b.find('a card was skipped', `${last} then ${s.at}`); shown = i; rc += s.cards.reduce((a, c) => a + tag(toCard(c).rank), 0); last = s.at; }
      await b.wait(390);
    }
    if (guard >= 1500) return b.find('stuck', (await b.text()).slice(0, 400));
    const fill = await b.ev(() => parseFloat(document.querySelector('.table-discard-fill').style.width)); const decks = Number((await b.text()).match(/(\d+)-deck shoe/)?.[1]);
    const d = Math.round(decks * (1 - fill / 100) * 2) / 2; const v = oracleTc(rc, d, rounding); const w = b.wrong(); const said = w ? v + b.pick([-25, 25]) : v;
    b.log.push(`rc ${rc} over ${shown}, tray ${fill}% → ${d}: ${said}`); await b.pad(said); await b.wait(700);
    const r = await b.text(); const q = parseTc(r); const good = /Correct/.test(r);
    await b.check(good === !w, 'graded wrongly', `rc ${rc} / ${d} said ${said}: ${r.slice(0, 300)}`);
    if (q) await b.check(q.rc === rc, 'running count disagrees with the cards shown', `mine ${rc}: ${r.slice(0, 300)}`);
    await b.layout(); await b.tap('button.drill-primary-btn', 'Next'); await b.wait(60);
  }
}
async function deckest(b) {
  await b.tap('button.drill-primary-btn', 'Start'); await b.wait(500);
  for (; b.n < N; b.n++) {
    // The answers wait for the photo, which loads in real time.
    if (!(await b.p.waitForFunction(() => document.querySelector('.deck-guess-btn:not([disabled])'), null, { timeout: 8000, polling: 20 }).catch(() => null))) return b.find('stuck', (await b.text()).slice(0, 300));
    const s = await b.ev(() => ({ dealt: Number([...document.querySelectorAll('.drill-screen img')].map((i) => i.src.match(/tray\/(\d+)/)?.[1]).find(Boolean)), h: parseFloat(document.querySelector('.deck-tray-fill')?.style.height), o: window.__soak.q('.deck-guess-btn').map((x) => x.textContent.trim()), t: window.__soak.text() }));
    const decks = Number(s.t.match(/(\d+)-deck shoe/)?.[1]); const left = s.dealt >= 0 ? decks - s.dealt / 52 : decks * (1 - s.h / 100);
    const near = [...s.o].sort((x, y) => Math.abs(x - left) - Math.abs(y - left)); const w = b.wrong(); const said = w ? near.at(-1) : near[0];
    b.log.push(`${left.toFixed(2)} left: ${said}`); if (!(await b.tap('.deck-guess-btn', said))) return; await b.wait(900);
    const r = await b.text(); const m = r.match(/You guessed ([\d.]+) decks; ([\d.]+) were left \((?:([\d.]+) too (many|few)|exact)\)/); const c = r.match(/(\d+) of (\d+) cards dealt/);
    await b.check(/Correct!/.test(r) === !w, 'graded wrongly', `${left.toFixed(2)} said ${said}: ${r.slice(0, 260)}`);
    const off = m ? Math.round((m[1] - m[2]) * 100) / 100 : NaN; // + is too many
    const says = !m ? NaN : m[4] === 'many' ? Number(m[3]) : m[4] === 'few' ? -m[3] : 0;
    await b.check(m && c && Number(m[1]) === Number(said) && Math.abs(m[2] - (c[2] - c[1]) / 52) < 0.006 && Math.abs(off - says) < 0.011 && (!(s.dealt >= 0) || Number(c[1]) === s.dealt), 'result figures disagree', r.slice(0, 300));
    await b.layout(); await b.tap('button.drill-primary-btn', 'Next'); await b.wait(500);
  }
}
async function betsizing(b, { rounding }) {
  let ok = 0; let all = 0;
  for (; b.n < N; b.n++) {
    const s = await b.ev(() => { const e = document.querySelector('.bet-sizing-snapshot'); return { rc: Number(e.dataset.rc), dealt: Number(e.dataset.cardsDealt), decks: Number(e.dataset.decks), t: window.__soak.text() }; });
    const d = Math.max(0.5, Math.round(((s.decks * 52 - s.dealt) / 52) * 2) / 2); const tc = oracleTc(s.rc, d, rounding);
    const label = tc <= -2 ? 'Sit' : `${rung(tc)}u`; const w = b.wrong(); const opts = ['Sit', '1u', '2u', '4u', '8u', '10u', '12u'];
    const said = w ? b.pick(opts.filter((x) => x !== label)) : label; b.log.push(`${JSON.stringify([s.rc, s.dealt, d, tc])}: ${said}`);
    if (!(await b.tap('.bet-sizing-btn', said))) return; await b.wait(700); all++;
    const work = (await b.text('.bet-working'))[0] ?? ''; const v = (await b.text('.bet-verdict'))[0] ?? ''; const good = /Correct/.test(v); if (good) ok++;
    await b.check(good === !w, 'graded wrongly', `${s.rc}/${d} → ${tc}, said ${said}, mine ${label}: ${v} ${work}`);
    const q = parseTc(work.replace('RC ', '')); await b.check(q?.rc === s.rc && num(work.match(/TC ([+−-]?\d+)/)?.[1]) === tc, 'working disagrees', `${JSON.stringify(s).slice(0, 80)} ${work}, mine ${tc}`);
    if (b.n % 4 === 0) await b.layout(); await b.tap('button.drill-primary-btn', 'Next'); await b.wait(500);
  }
}
async function variant(b, { game }) {
  if (game) { await b.tap('.speed-mode-chip', game); await b.wait(500); }
  let ok = 0; let all = 0;
  for (; b.n < N; b.n++) {
    const s = await b.ev(() => ({ exp: document.querySelector('[data-expected]')?.dataset.expected, legal: window.__soak.q('.action-bar .action-btn').filter((x) => !x.disabled).map((x) => x.textContent.trim()), cards: window.__soak.cards('.variant-drill-hand') }));
    const right = s.legal.find((x) => x.toLowerCase() === s.exp); await b.check(!!right, 'right answer has no button', `${s.exp} of ${s.legal}, ${s.cards}`); if (!right) return;
    const w = b.wrong(); const a = w ? b.pick(s.legal.filter((x) => x !== right)) : right; b.log.push(`${s.cards}: ${a} (${right})`);
    if (!(await b.tap('.action-bar .action-btn', a))) return; await b.wait(500); all++; if (!w) ok++;
    const r = (await b.text('[data-testid=variant-result]'))[0] ?? ''; await b.check(/^Correct/.test(r) === !w && !!r, 'graded wrongly', `${a}, right ${right}: ${r}`);
    const sc = (await b.text('[data-testid=variant-drill-score]'))[0]; await b.check(sc === `${ok}/${all}`, 'score wrong', `${sc}, mine ${ok}/${all}`);
    if (b.n % 4 === 0) await b.layout(); await b.tap('.drill-screen button', 'Next'); await b.wait(500);
  }
}
async function rulesdiff(b, { tab }) {
  if (tab) { await b.ev((t) => window.__soak.q('.segmented-btn').find((x) => x.textContent.startsWith(t))?.click(), tab); await b.wait(500); }
  if (!(await b.tap('button.drill-primary-btn', 'Start'))) return; await b.wait(500);
  for (; b.n < N; b.n++) {
    const s = await b.ev(() => { const e = document.querySelector('.rules-diff-question'); return { d: { ...e?.dataset }, o: window.__soak.q('.rules-diff-answers button').map((x) => x.textContent.trim()), pad: window.__soak.q('.numpad').length, t: window.__soak.text().slice(0, 200) }; });
    b.log.push(JSON.stringify(s.d)); let said = '';
    if (s.pad) { said = Math.floor(b.r() * 7) - 3; await b.pad(said); } else { if (!s.o.length) return b.find('stuck', s.t); said = b.pick(s.o); await b.tap('.rules-diff-answers button', said); }
    await b.wait(700); const v = (await b.text('.rules-verdict'))[0] ?? ''; await b.check(!!v, 'no result for this answer', s.t);
    if (!/Correct/.test(v)) b.wrongs++;
    const m = v.match(/You played (.+?) · Right play (.+)$/); if (m) await b.check(m[1].startsWith(String(said)) && m[1] !== m[2] && s.o.some((x) => x === m[2]), 'result names the wrong plays', `${said}: ${v} of ${s.o}`);
    if (b.n % 4 === 0) await b.layout(); await b.tap('button.drill-primary-btn', 'Next'); await b.wait(500);
  }
}
async function count(b, { manual, tableDeal }) {
  const runs = Math.ceil(N / 5); // a run is a whole deck
  if (tableDeal) { await b.tap('.segmented-btn', 'Table'); await b.wait(300); }
  await b.tap('button.drill-primary-btn', 'Start');
  for (; b.n < runs; b.n++) {
    let rc = 0; let last = ''; let guard = 0; let shown = 0;
    while (guard++ < 3000) {
      const s = await b.ev(() => { const k = window.__soak; const t = document.querySelector('[data-testid=count-table]'); return { pad: k.q('.numpad').length, at: (k.text('.count-flash-progress')[0] ?? k.text('.manual-tap-hint')[0] ?? '').match(/(\d+) ?\/ ?(\d+)/)?.[0] ?? '', stage: t?.dataset.stage, cards: t ? k.cards('[data-testid=count-table]') : k.cards('.count-flash-cards') }; });
      if (s.pad) break;
      if (s.stage) { if (s.stage === 'payout' && s.at !== last) { rc += s.cards.filter((c) => c !== '##').reduce((a, c) => a + tag(toCard(c).rank), 0); last = s.at; shown++; } }
      else if (s.at && s.at !== last && s.cards.length) { const i = parseInt(s.at, 10); if (i !== shown + 1) await b.find('a card was skipped', `${last} then ${s.at}`); shown = i; rc += s.cards.reduce((a, c) => a + tag(toCard(c).rank), 0); last = s.at; }
      if (manual && s.at) { await b.tap('.manual-tap-zone'); await b.wait(90); } else await b.wait(390);
    }
    if (guard >= 3000) return b.find('stuck', (await b.text()).slice(0, 400));
    await b.layout(); const w = b.wrong(); const said = w ? rc + b.pick([-1, 1, 4]) : rc; b.log.push(`rc ${rc} over ${shown}: ${said}`); await b.pad(said); await b.wait(900);
    const r = await b.text(); const m = r.match(/running count was ([+−-]?\d+)/);
    await b.check(/Correct!/.test(r) === !w && (!m || num(m[1]) === rc), 'graded wrongly', `said ${said}, mine ${rc} over ${shown}: ${r.slice(0, 260)}`);
    await b.layout(); await b.tap('button.drill-primary-btn', 'New run');
  }
}
async function sidecount(b) {
  await b.tap('[data-testid=side-drill-start]'); await b.wait(300);
  for (; b.n < Math.ceil(N / 5); b.n++) {
    let side = num((await b.text('[data-testid=side-drill-start-side]'))[0] ?? 0); let last = ''; let guard = 0; let shown = 0; let asked = 0; const said = [];
    await b.tap('[data-testid=side-drill-begin]'); await b.wait(60);
    while (guard++ < 2500) {
      const s = await b.ev(() => { const k = window.__soak; return { at: k.text('.side-drill-progress')[0] ?? '', cards: k.cards('.side-drill-flash'), kind: document.querySelector('[data-testid=side-drill-ask]')?.dataset.kind, q: k.text('[data-testid=side-drill-question]')[0], res: k.q('[data-testid=side-drill-result]').length }; });
      if (s.res) break;
      if (s.kind) {
        asked++; const w = b.wrong();
        if (await b.ev(() => window.__soak.q('.numpad').length)) { b.log.push(`${s.q} mine ${side}`); said.push({ side, w }); await b.pad(w ? side + 3 : side); }
        else { said.push(null); await b.tap(b.r() < 0.5 ? '[data-testid=side-drill-yes]' : '[data-testid=side-drill-no]'); }
        await b.wait(300); continue;
      }
      if (s.cards.length && s.at !== last) { last = s.at; shown++; for (const c of s.cards) { const v = total([toCard(c)]).t % 10 === 0 ? 10 : toCard(c).rank === 'A' ? 1 : Number(toCard(c).rank); side += v === 10 ? -2 : v === 1 ? 0 : 1; } }
      await b.wait(120);
    }
    if (guard >= 2500) return b.find('stuck', (await b.text()).slice(0, 400));
    const a = await b.ev(() => window.__soak.q('[data-testid=side-drill-answer]').map((e) => ({ ok: e.classList.contains('result-correct'), t: e.textContent })));
    await b.check(a.length === asked && asked > 0, 'answers missing from the result', `${a.length} of ${asked}`);
    for (let i = 0; i < said.length; i++) if (said[i] && a[i]) await b.check(a[i].ok === !said[i].w, 'graded wrongly', `side ${said[i].side}${said[i].w ? ', said +3' : ''}: ${a[i].t}`);
    await b.layout(); await b.tap('button.drill-primary-btn'); await b.wait(300);
  }
}
/** The Learn screens: answer anything, never get stuck, always move. */
async function learn(b) {
  let same = 0; let last = '';
  for (; b.n < N; b.n++) {
    const t = await b.text(); same = t === last ? same + 1 : 0; last = t;
    if (same > 12) return b.find('stuck', t.slice(0, 500));
    if (await b.ev(() => window.__soak.q('.numpad').length)) await b.pad(Math.floor(b.r() * 7) - 3);
    else {
      const opt = await b.ev(() => window.__soak.q('.drill-screen button').filter((e) => !e.disabled && !/drill-back|mute|term|repeat|toggle|segmented|u-btn/.test(e.className) && !/Back|Mute|Skip/.test(e.textContent)).map((e) => e.textContent.trim()));
      if (!opt.length) return b.find('stuck', t.slice(0, 500));
      const go = opt.find((x) => /^(Next|Start|Continue|Done|Go on|Again)/.test(x)); const a = go ?? b.pick(opt.slice(0, 5)); b.log.push(a);
      await b.ev((x) => window.__soak.q('.drill-screen button').find((e) => !e.disabled && e.textContent.trim() === x)?.click(), a);
    }
    await b.wait(1500); await b.layout();
  }
}

const PLAY_ALL = { countCheckEvery: 3, playChecks: { count: true, deviations: true, bets: false } };
const JOBS = {
  'play:solo': [play, { mode: 'training' }, { countCheckEvery: 0, playChecks: { count: false, deviations: false, bets: false } }],
  'play:count': [play, { mode: 'test', leave: true, rounding: 'floor' }, { ...PLAY_ALL, tcRounding: 'floor' }],
  'play:bots': [play, { mode: 'test', outrun: true }, { ...PLAY_ALL, tcRounding: 'floor', seats: { bots: 3, playerHands: 1, botMistakePct: 10, playerPosition: 1 } }],
  'play:full': [play, { mode: 'training', outrun: true, hands: 3 }, { countCheckEvery: 0, seats: { bots: 4, playerHands: 3, botMistakePct: 0, playerPosition: 4 } }],
  'play:2hands': [play, { mode: 'training', hands: 2, leave: true }, { ...PLAY_ALL, tcRounding: 'floor', seats: { bots: 0, playerHands: 2, botMistakePct: 0, playerPosition: 0 } }],
  'play:bets': [play, { mode: 'training', bets: true, rounding: 'floor' }, { countCheckEvery: 4, playChecks: { count: true, deviations: false, bets: true }, betSpreadOn: true, tcRounding: 'floor' }],
  'play:1deck65': [play, { mode: 'test', rules: { decks: 1, bj65: true }, outrun: true }, { countCheckEvery: 2, playChecks: { count: true, deviations: false, bets: false }, tcRounding: 'floor', penetration: 0.6 }],
  flash: [handDrill], mastery: [handDrill], mixed: [handDrill], quiz: [handDrill], 'quiz:index': [indexTest],
  'speed:surrender': [speed, { mode: 'surrender' }], 'speed:double': [speed, { mode: 'double' }], 'speed:split': [speed, { mode: 'split' }], 'speed:deviation': [speed, { mode: 'deviation' }],
  paircancel: [paircancel], truecount: [truecount, { rounding: 'truncate' }], producetc: [producetc, { rounding: 'truncate' }], deckest: [deckest], betsizing: [betsizing, { rounding: 'truncate' }],
  'variant:freebet': [variant, {}], 'variant:spanish': [variant, { game: 'Spanish 21' }], 'variant:switch': [variant, { game: 'Switch' }],
  'rulesdiff:s17': [rulesdiff, {}], 'rulesdiff:decks': [rulesdiff, { tab: '6' }], 'rulesdiff:other': [rulesdiff, { tab: 'Other' }],
  count: [count, {}], 'count:tap': [count, { manual: true }, {}, { drill: { countManual: true } }], 'count:table': [count, { tableDeal: true }],
  'truecount:eyes': [eyesFree], 'producetc:eyes': [eyesFree], 'count:eyes': [eyesFree, {}, {}, { drill: { countLengthCards: 13, countIntervalMs: 500 } }],
  sidecount: [sidecount], learndev: [learn], learncount: [learn], learntc: [learn],
};
const RULES = { decks: 6, s17: false, das: true, ls: true, rsa: false, bj65: false };
const browser = await chromium.launch({ args: ['--mute-audio'] });
async function run(job) {
  const [fn, cfg = {}, prof = {}, set = {}] = JOBS[job]; const t0 = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 375, height: 762 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000); const b = new Bot(page, job, SEED);
  page.on('pageerror', (e) => b.find('crash', e.stack?.slice(0, 500) ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) void b.find('console error', m.text().slice(0, 400)); });
  await page.clock.install({ time: new Date('2026-12-28T12:00:00') });
  const profile = { id: 'soak', name: 'Soak', penetration: 0.75, spread: SPREAD.map(([minTc, units]) => ({ minTc, units })), bankrollStart: 1000, countCheckEvery: 0, betSpreadOn: false, seats: { playerHands: 1, bots: 0, botMistakePct: 0, playerPosition: 0 }, ...prof, rules: { ...RULES, ...cfg.rules } };
  await page.addInitScript(([seed, profile, settings]) => {
    let s = seed; Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    if (localStorage.getItem('soak.seeded')) return; // a reload keeps what the app saved
    localStorage.setItem('soak.seeded', '1');
    localStorage.setItem('bjtrainer.migrations.v1', '{"beginnerPlay":1}'); localStorage.setItem('bjtrainer.settings.v1', JSON.stringify(settings));
    localStorage.setItem('bjtrainer.profiles.v1', JSON.stringify([profile])); localStorage.setItem('bjtrainer.activeProfile.v1', 'soak');
  }, [SEED * 1000 + 7, profile, { version: 1, feedbackMode: cfg.mode ?? 'training', ...set }]);
  await page.addInitScript(pageKit);
  try {
    await page.goto(`${URL}/?e2e=1`); // no ?seed=: that deals a fresh table on every load. Math.random is seeded instead.
    if (!job.startsWith('play')) {
      await page.locator('.tab-bar').getByRole('button', { name: 'Drills', exact: true }).click();
      await page.locator(`[data-drill="${job.split(':')[0]}"]`).click(); await page.locator('.drills-picker').waitFor({ state: 'detached' }); await b.wait(800);
    }
    // Stopped, or it also runs in real time and a busy PC skips cards.
    await page.clock.pauseAt(new Date('2026-12-28T13:00:00'));
    // The checks themselves: a wide button and a covered one must both be seen.
    const self = await b.ev(() => {
      const add = (css) => { const e = document.createElement('button'); e.className = 'soak-self'; e.textContent = 'self'; e.style.cssText = css; document.querySelector('#root').append(e); return e; };
      const wide = add('position:absolute;left:0;top:0;width:460px'); const f = window.__soak.faults().length; wide.remove();
      const under = add('position:fixed;left:9px;top:9px;width:50px;height:50px;z-index:9998'); const lid = document.createElement('div'); lid.style.cssText = 'position:fixed;inset:0;z-index:9999'; document.body.append(lid);
      const c = window.__soak.tap('.soak-self'); under.remove(); lid.remove(); return f > 0 && c.startsWith('covered');
    });
    if (!self) throw new Error('self-test: the layout checks see nothing');
    await fn(b, cfg);
  } catch (e) { await b.find('bot stopped', String(e.stack ?? e).slice(0, 500)); }
  await ctx.close();
  writeFileSync(`${OUT}/finds.json`, JSON.stringify(finds, null, 1));
  console.log(`${job.padEnd(18)} ${String(b.n).padStart(5)} done, ${String(b.wrongs).padStart(4)} wrong on purpose, ${String(b.checks).padStart(6)} checks, ${[...b.shots].map(([k, c]) => `${k} ×${c}`).join('; ') || 'clean'}  (${Math.round((Date.now() - t0) / 1000)}s)`);
}
const SLOW = ['count:table', 'producetc', 'count', 'sidecount']; // first, so they don't run on alone
const queue = Object.keys(JOBS).sort((a, b) => SLOW.includes(b) - SLOW.includes(a)).filter((j) => !ONLY || ONLY.split(',').some((o) => j === o || j.startsWith(`${o}:`)));
await Promise.all(Array.from({ length: Number(process.env.SOAK_WORKERS ?? 6) }, async () => { while (queue.length) await run(queue.shift()); }));
await browser.close();
writeFileSync(`${OUT}/finds.json`, JSON.stringify(finds, null, 1));
