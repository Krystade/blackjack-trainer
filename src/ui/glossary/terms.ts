/**
 * T2-2B: the glossary. Every bit of jargon the app puts on screen, with a
 * plain definition of one to three sentences -- what a beginner needs to read
 * the screen, not a strategy lesson. A `Term` (Term.tsx) shows one of these in
 * a bottom sheet when its word is tapped.
 *
 * Plain on purpose: a definition never leans on another term's abbreviation
 * without spelling it out (terms.test.ts holds that), so no definition sends
 * you to a second one.
 */

export type TermId =
  | 'h17'
  | 's17'
  | 'das'
  | 'ls'
  | 'rsa'
  | 'surrender'
  | 'double'
  | 'split'
  | 'insurance'
  | 'six-five'
  | 'hole-card'
  | 'soft-hand'
  | 'hard-hand'
  | 'stiff'
  | 'bust-card'
  | 'shoe'
  | 'cut-card'
  | 'penetration'
  | 'discard-tray'
  | 'decks-remaining'
  | 'hi-lo'
  | 'rc'
  | 'tc'
  | 'tc-rounding'
  | 'resolution'
  | 'index'
  | 'deviation'
  | 'illustrious-18'
  | 'fab-4'
  | 'bja-extras'
  | 'phantom-deviation'
  | 'wong-in'
  | 'wong-out'
  | 'bet-ramp'
  | 'spread'
  | 'unit'
  | 'cover'
  | 'hot-shoe'
  | 'side-count'
  | 'countdown'
  | 'checkpoints'
  | 'pace-pressure'
  | 'count-distractions'
  | 'adaptive-difficulty'
  | 'stats-range'
  | 'ev'
  | 'risk-of-ruin'
  | 'score'
  | 'push'
  | 'natural'
  | 'basic-strategy'
  // Owner 2026-12-12: each settings-hub group page's title (hubGroups.ts).
  | 'hub-counting'
  | 'hub-betting'
  | 'hub-rules'
  | 'hub-seats'
  | 'hub-checks'
  | 'hub-sound'
  | 'hub-car'
  | 'hub-drills'
  | 'hub-look'
  | 'hub-advanced'
  // Owner 2026-12-12: settings a beginner may not follow, explained from the hub.
  | 'deck-estimation'
  | 'grade-deviations'
  | 'vary-bets'
  | 'cover-bets'
  | 'get-out-at'
  | 'get-in-at'
  | 'side-bet'
  | 'cvcx'
  | 'sim-note'
  | 'bot-mistakes'
  | 'your-seat'
  | 'cut-card-setting'
  | 'cut-vary'
  | 'feedback'
  | 'dealer-pace'
  | 'dealer-mistakes'
  | 'losing-shoe'
  | 'check-count'
  | 'check-deviations'
  | 'check-bets'
  | 'check-distractions'
  | 'count-checks-ask'
  | 'verbosity'
  | 'clip-voice'
  | 'answer-pause'
  | 'audio-route'
  | 'dim-screen'
  | 'shot-clock'
  | 'weighting';

export interface TermEntry {
  /** The word as the sheet titles it. */
  label: string;
  /** One to three plain sentences. */
  def: string;
  /** Other names for it ("Also called ..."). */
  aka?: string[];
  /**
   * The abbreviations this entry owns. Any other definition that uses one
   * must spell it out (terms.test.ts).
   */
  abbr?: string[];
}

export const TERMS: Record<TermId, TermEntry> = {
  h17: {
    label: 'H17 (dealer hits soft 17)',
    def: 'The dealer takes another card on a soft 17, a 17 that counts an ace as 11. It is slightly worse for you than a dealer who stands there.',
    abbr: ['H17'],
  },
  s17: {
    label: 'S17 (dealer stands on soft 17)',
    def: 'The dealer stops on every 17, including a soft 17 (one that counts an ace as 11). It is slightly better for you than a dealer who hits soft 17.',
    abbr: ['S17'],
  },
  das: {
    label: 'DAS (double after split)',
    def: 'After you split a pair, you may still double down on either new hand. Tables that allow it make splitting worth more, so the chart splits a little more often.',
    abbr: ['DAS'],
  },
  ls: {
    label: 'LS (late surrender)',
    def: 'You may give up your first two cards and get half your bet back, but only after the dealer has checked for blackjack.',
    abbr: ['LS'],
  },
  rsa: {
    label: 'RSA (resplit aces)',
    def: 'If you split aces and catch another ace, you may split again. Most tables do not allow it.',
    abbr: ['RSA'],
  },
  surrender: {
    label: 'Surrender',
    def: 'Give up the hand before playing it and get half your bet back. Worth it only where you would lose more than half the time by playing on.',
  },
  double: {
    label: 'Double',
    def: 'Double your bet and take exactly one more card. You do it when you are the favourite, to get more money out while it is good.',
    aka: ['Double down'],
  },
  split: {
    label: 'Split',
    def: 'Turn a pair into two hands, each with its own bet the size of the first. Each hand then gets a second card and is played on its own.',
  },
  insurance: {
    label: 'Insurance',
    def: 'A side bet, offered when the dealer shows an ace, that the dealer has blackjack. It pays 2 to 1 and loses money unless the remaining cards are rich in tens.',
  },
  'six-five': {
    label: '6:5 blackjack',
    def: 'A blackjack pays 6 for every 5 you bet instead of the usual 3 for 2. It costs you far more than any other common rule; avoid these tables.',
  },
  'hole-card': {
    label: 'Hole card',
    def: "The dealer's face-down card. With a 10 or an ace showing, the dealer peeks at it for blackjack before anyone plays.",
    aka: ['Peek'],
  },
  'soft-hand': {
    label: 'Soft hand',
    def: 'A hand with an ace counted as 11, such as ace-6, a soft 17. One more card can never bust it, because the ace can drop to 1.',
  },
  'hard-hand': {
    label: 'Hard hand',
    def: 'A hand with no ace, or with an ace that has to count as 1. A big enough card can bust it.',
  },
  stiff: {
    label: 'Stiff',
    def: 'A hard 12 to 16: too low to win often by standing, and one card from busting if you hit.',
  },
  'bust-card': {
    label: 'Bust card',
    def: "A dealer's 2 to 6 showing. The dealer must keep drawing to 17, so these cards bust most often, and you stand on more hands against them.",
  },
  shoe: {
    label: 'Shoe',
    def: 'The box the cards are dealt from, usually holding six or eight decks shuffled together.',
  },
  'cut-card': {
    label: 'Cut card',
    def: 'A plastic card placed in the shoe. When it comes out, the dealer finishes the round and shuffles.',
  },
  penetration: {
    label: 'Penetration',
    def: 'How far into the shoe the dealer goes before shuffling, as a share of the cards. Deeper is better for a counter: the count means more near the end.',
    aka: ['Pen'],
  },
  'discard-tray': {
    label: 'Discard tray',
    def: 'Where played cards go. You judge how many decks are left by how full it is.',
  },
  'decks-remaining': {
    label: 'Decks remaining',
    def: 'How many decks are still to be dealt: the shoe minus what is in the discard tray. You divide the running count by it.',
  },
  'hi-lo': {
    label: 'Hi-Lo',
    def: 'The counting system the app teaches: 2 to 6 are +1, 7 to 9 are 0, and 10s and aces are −1. Add up the cards as they come out.',
  },
  rc: {
    label: 'Running count (RC)',
    def: 'The sum of the Hi-Lo values of every card seen since the shuffle. A high positive count means many low cards are gone and the rest of the shoe is rich in tens and aces.',
    abbr: ['RC'],
  },
  tc: {
    label: 'True count (TC)',
    def: 'The running count divided by the decks still to be dealt. It says how rich the rest of the shoe is per deck, which is what your bets and plays follow.',
    abbr: ['TC'],
  },
  'tc-rounding': {
    label: 'True count rounding',
    def: 'How a fraction becomes a whole true count. Floor always rounds down (−1.5 is −2), truncate drops the fraction (−1.5 is −1), and round goes to the nearest.',
  },
  resolution: {
    label: 'Resolution',
    def: 'How finely you judge the decks left: to the nearest half deck, or to the nearest quarter.',
  },
  index: {
    label: 'Index',
    def: 'The true count at which a play changes. Stand on 16 against a 10 at true count 0 or higher, for example, though the chart says hit.',
    aka: ['Indices', 'Indexes', 'Index number'],
  },
  deviation: {
    label: 'Deviation',
    def: 'Playing differently from the basic strategy chart because the count says to. Each deviation has an index, the count where it starts.',
  },
  'illustrious-18': {
    label: 'Illustrious 18',
    def: 'The 18 count-based play changes that earn the most, from insurance to standing on 16 against a 10.',
    aka: ['I18'],
  },
  'fab-4': {
    label: 'Fab 4',
    def: 'Four surrender plays that change with the count, such as surrendering 15 against a 10 at a true count of 0 or higher.',
  },
  'bja-extras': {
    label: 'BJA H17 extras',
    def: 'A few more count-based plays from the Blackjack Apprenticeship chart for tables where the dealer hits soft 17.',
  },
  'phantom-deviation': {
    label: 'Phantom deviation',
    def: 'Changing your play for the count when the count did not call for it. It is a mistake, not a deviation.',
  },
  'wong-in': {
    label: 'Wong in',
    def: 'Join a table mid-shoe only once the count is good, after watching it from behind.',
  },
  'wong-out': {
    label: 'Wong out',
    def: 'Leave the table when the count drops low enough, rather than play on through a bad shoe.',
  },
  'bet-ramp': {
    label: 'Bet ramp',
    def: 'Your table of how much to bet at each true count: the minimum at low counts, more as the count rises.',
  },
  spread: {
    label: 'Bet spread',
    def: 'The range from your smallest bet to your biggest, such as 1 to 8 units.',
  },
  unit: {
    label: 'Unit',
    def: 'Your basic betting amount. Bets are written in units so the same ramp works at any stakes.',
  },
  cover: {
    label: 'Cover',
    def: 'Small departures from your bet ramp so the casino cannot spot you counting, such as one step off the ramp now and then.',
  },
  'hot-shoe': {
    label: 'Hot shoe',
    def: 'A practice shoe stacked to run high, so you get many big-count hands to practise your bets and plays on.',
  },
  'side-count': {
    label: 'Side count',
    def: 'A second count kept alongside the main one, usually of aces, for a few extra decisions.',
  },
  countdown: {
    label: 'Countdown',
    def: "A deck is dealt with one card held back. A full deck counts to 0, so the count you end on tells you the held-back card's Hi-Lo value.",
  },
  checkpoints: {
    label: 'Checkpoints',
    def: 'Stops mid-run to ask the count so far. You see how you did at the end, so two errors that cancelled still show. Off in a timed challenge.',
  },
  'pace-pressure': {
    label: 'Pace pressure',
    def: 'Sudden fast bursts of cards, like a rushing dealer. Get fluent at the plain count drill first. Needs Next card on Auto, and is off in a timed challenge.',
  },
  'count-distractions': {
    label: 'Count drill distractions',
    def: "Stops the cards at unpredictable moments for a quick question, then carries on, like table talk you can't time. Off in a timed challenge.",
  },
  'adaptive-difficulty': {
    label: 'Adaptive difficulty',
    def: 'Paces the run at the tier you have unlocked instead of your starting pace. It moves up a tier only once your accuracy holds there.',
  },
  'stats-range': {
    label: 'Time range',
    def: 'The range applies to results that have a date.',
  },
  ev: {
    label: 'EV (expected value)',
    def: 'What a bet or play wins or loses on average over many hands. A play with higher expected value is the better one.',
    abbr: ['EV'],
  },
  'risk-of-ruin': {
    label: 'Risk of ruin',
    def: 'The chance of losing your whole bankroll before you win what you are playing for.',
  },
  score: {
    label: 'SCORE',
    def: 'A single number for how good a game is for a counter: the win per hour at a standard bankroll and risk, so different tables can be compared.',
  },
  push: {
    label: 'Push',
    def: 'A tie with the dealer. You keep your bet and win nothing.',
  },
  natural: {
    label: 'Blackjack (natural)',
    def: 'An ace and a 10-value card as your first two cards. It usually pays 3 for 2.',
  },
  'basic-strategy': {
    label: 'Basic strategy',
    def: 'The best play for every hand against every dealer card, worked out by computer for the rules at your table. It is the chart, and everything else builds on it.',
  },

  // Owner 2026-12-12: what each settings-hub group is for, opened from its page title.
  'hub-counting': {
    label: 'Counting',
    def: 'How Play turns the cards into a true count, and which count-based plays it grades you on. Set these to match the book your counting system comes from.',
  },
  'hub-betting': {
    label: 'Betting & bankroll',
    def: 'Your money at the table: the bankroll you start with, what a unit is worth, and the bet ramp that says what to bet at each true count. Also a side bet, and the numbers from a simulator.',
  },
  'hub-rules': {
    label: 'Table rules',
    def: "The rules of the casino table you are practising for, and this profile's name. Rules change basic strategy and what the game is worth, so copy them from the table you will play.",
  },
  'hub-seats': {
    label: 'Seats & dealer',
    def: "Who sits at Play's table and how the dealer deals: how many other players, where you sit, where the cut card goes, and how fast and how carefully the dealer works.",
  },
  'hub-checks': {
    label: 'What Play checks',
    def: 'What Play grades you on while you play, and what it stops to ask you. Turn a check off to practise without it.',
  },
  'hub-sound': {
    label: 'Sound & voice',
    def: 'How loud the app is, how fast and how much it talks, and which voice it uses. The eyes-free drills lean on these most.',
  },
  'hub-car': {
    label: 'Car & wheel',
    def: 'For practising while you drive: what the steering-wheel buttons do, where sound and the microphone go, and dimming the screen.',
  },
  'hub-drills': {
    label: 'Drills',
    def: "Settings every drill shares: the answer time limit, and which counts the count drills deal. Each drill's own choices stay in that drill, under Options.",
  },
  'hub-look': {
    label: 'Look & feel',
    def: "The colour theme, which side of Play's action bar suits your thumb, and your daily practice goal.",
  },
  'hub-advanced': {
    label: 'Advanced',
    def: 'Tools for testing and troubleshooting: the Test kit, words you teach the voice, the diagnostic log, offline files and backup. Most people never need them.',
  },
  // Owner 2026-12-12: settings a beginner may not follow. Each sheet carries
  // the help that used to sit under the control.
  'deck-estimation': {
    label: 'Deck estimation',
    def: 'How finely Play judges the decks left when it divides for the true count: to the whole deck, the half or the quarter. Your deviations and bets are graded on that true count. Only Play uses it.',
  },
  'grade-deviations': {
    label: 'Grade with deviations',
    def: 'On, index plays and insurance are graded at the true count, so you have to play the count. Off, every hand is graded by basic strategy at every count, insurance included.',
  },
  'vary-bets': {
    label: 'Vary bets with the count',
    def: 'On, your bets are graded on your bet ramp, and so is the In/Out toggle. Off, you bet flat: no bet ramp, and the In/Out toggle is not graded.',
  },
  'cover-bets': {
    label: 'Cover bets',
    def: 'A bet counts as correct if it is on your bet ramp or one step either side, so a deliberate over- or under-bet is not marked wrong. Betting exactly to the count every round is what gets counters noticed.',
  },
  'get-out-at': {
    label: 'Get out at true count',
    def: 'Your exit point, for leaving a shoe that has gone bad. Sitting Out is graded right at or below this true count; above it, staying In is right, even where your ramp bets its minimum.',
  },
  'get-in-at': {
    label: 'Get in at true count',
    def: 'Your entry point, for watching a shoe from Out and joining once the count is good. Getting In is graded right at or above it; between your exit and entry points, In and Out are both right.',
  },
  'side-bet': {
    label: 'Side bet',
    def: 'An extra bet beside your main one, on something like your first two cards. Most side bets lose money, but some can be beaten when a count kept just for them runs high.',
  },
  cvcx: {
    label: 'CVCX',
    def: 'A paid blackjack calculator from QFIT that works out what a game and a bet ramp are worth: win per hour, risk of ruin and SCORE. Copy its numbers here to keep them with this profile.',
  },
  'sim-note': {
    label: 'Sim note',
    def: 'A line of your own about the simulation behind these numbers, such as the rules, cut card and bankroll you ran it with.',
  },
  'bot-mistakes': {
    label: 'Bot mistakes',
    def: 'How often the other players make a wrong play, from Perfect up to one decision in 5. Their mistakes change which cards come out, so you still count every card, but they never touch your bankroll or grade.',
  },
  'your-seat': {
    label: 'Your seat',
    def: 'Where you sit among the players. Seat 1 plays first, straight after the deal; the last seat plays just before the dealer and sees the most cards before it decides.',
  },
  'cut-card-setting': {
    label: 'Cut card position',
    def: 'How many decks sit behind the cut card, never dealt before the shuffle. Fewer decks behind means deeper penetration, which makes the count worth more.',
  },
  'cut-vary': {
    label: 'Vary the cut',
    def: "Moves the cut card by up to half a deck either way each shoe, as a real dealer's cut varies, so you cannot know exactly when the shuffle comes.",
  },
  feedback: {
    label: 'Feedback',
    def: 'Training corrects each mistake as you make it. Test stays quiet and scores you at the end.',
  },
  'dealer-pace': {
    label: 'Dealer pace clock',
    def: 'A bar runs down over each decision, as a dealer waiting on you would. Running out never plays the hand for you; the report counts slow decisions. It is off eyes-free.',
  },
  'dealer-mistakes': {
    label: 'Dealer mistakes',
    def: 'Now and then the dealer pays a hand wrong: Occasional about one round in 30, Training about one in 5. Tap Foul before the next deal to call it.',
  },
  'losing-shoe': {
    label: 'Losing shoe',
    def: 'Deals a rigged run of losing hands, so you practise holding to your bet ramp through a bad run. It is graded on your bet ramp and plays solo, with no other players.',
  },
  'check-count': {
    label: 'Count checks',
    def: 'Every few rounds the table stops and asks what the count is. How often, and which count it asks, are set under Count checks.',
  },
  'check-deviations': {
    label: 'Deviations',
    def: 'You are graded on the plays where the count says to leave basic strategy. Off, those hands are graded by basic strategy instead.',
  },
  'check-bets': {
    label: 'Bet checks',
    def: 'Your bet, and whether you sit In or Out, are graded on your bet ramp. Off, you bet flat and nothing about your bet is graded.',
  },
  'check-distractions': {
    label: 'Distractions',
    def: 'Between hands, a quick sum or another table to count, as table talk would break your focus at a casino. You keep your own count through it.',
  },
  'count-checks-ask': {
    label: 'Count checks ask',
    def: 'Which count a check asks for. Running and True ask that one count; Alternate asks the running count each time and the true count too on every second check; Both asks for both every time.',
  },
  verbosity: {
    label: 'Verbosity',
    def: 'How much the app says aloud. Off says nothing; Results speaks only the results; Full also reads out the cards and prompts in drills that speak them.',
  },
  'clip-voice': {
    label: 'Clip voice',
    def: 'The recorded voice for the lines that have recordings, which sound better than the phone’s own voice. Lines with no recording use the Voice setting below.',
  },
  'answer-pause': {
    label: 'Answer pause',
    def: 'Thinking time in an eyes-free drill before the answer is said. Hand drills also keep each verdict up at least this long.',
  },
  'audio-route': {
    label: 'Audio route',
    def: 'Where sound plays while the microphone is open: chosen for you, the phone’s loud speaker, or Bluetooth such as the car. Phones can move sound to the earpiece when the mic opens; this keeps it where you can hear it.',
  },
  'dim-screen': {
    label: 'Dim screen',
    def: 'Blanks the labels on a drill’s tap zones for real driving. The zones stay live, so a tap still answers; leave it off while you learn where they are.',
  },
  'shot-clock': {
    label: 'Shot clock',
    def: 'A time limit on flashcard and deviation-quiz answers. Running out counts the card as missed and puts it back in the review deck.',
  },
  weighting: {
    label: 'Weighting',
    def: 'Which counts the Count, True count and Produce the true count drills deal. Random is as dealt, near zero most of the time; Down and Up lean the count; Big gives big counts either way.',
  },
};

/** Every abbreviation the glossary owns, with the entry that owns it. */
export function ownedAbbreviations(): Map<string, TermId> {
  const out = new Map<string, TermId>();
  for (const [id, entry] of Object.entries(TERMS) as [TermId, TermEntry][]) {
    for (const a of entry.abbr ?? []) out.set(a, id);
  }
  return out;
}

/** The rules chip's labels (legalActions.ts rulesChipLabels) and their terms. */
const RULE_LABEL_TERMS: Record<string, TermId | null> = {
  'Surrender OK': 'surrender',
  'No surrender': 'surrender',
  'No double': 'double',
};

/** The term a rules-chip label opens, or null for a label without one. */
export function termForRuleLabel(label: string): TermId | null {
  return RULE_LABEL_TERMS[label] ?? null;
}
