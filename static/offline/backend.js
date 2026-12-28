// In-browser stand-in for server/game_server_multi.py, so the existing UI (script.js) runs without a server.
// install() replaces window.fetch for /api/... requests and window.WebSocket for /ws/... connections.
// Only what a single human vs 3 AIs needs: login, model list, room create/play/choose_capture/step.
// Payloads mirror server._serialize_for exactly.

import {
  newGame, getValidActions, applyAction, startNextHand, shuffledDeck,
  SUITS, cardSuit, cardValue, PRIMIERA, CATEGORIES, categoryPoints,
  encodeMove, decodeGame, dealsFromDecks, dealKey, firstSeatOfHand, packPoints, unpackPoints,
} from './engine.js';
import { PolicyNet, makePlayer } from './ai.js';

const SYMBOL = { denari: '♦', coppe: '♥', bastoni: '♣', spade: '♠' };
const COLOR = { denari: 'red', coppe: 'red', bastoni: 'black', spade: 'black' };

// AI names (difficulty ladder, see mobile/export_models.py) -> weight files
export const AI_MODELS = {
  PULCINO: { file: 'pulcino.bin', level: 'easy' },
  VOLPE: { file: 'volpe.bin', level: 'medium' },
  LEONE: { file: 'leone.bin', level: 'hard' },
  DRAGO: { file: 'drago.bin', level: 'expert' },
};
let aiDelayMs = 800;
/** Test hook: shorten the pause before each AI move. */
export function setAiDelay(ms) { aiDelayMs = ms; }

const cardDict = (c) => {
  const suit = SUITS[cardSuit(c)];
  return { suit, value: cardValue(c), symbol: SYMBOL[suit], color: COLOR[suit], idx: c };
};

// ── Simulations: the game's four decks played bot-only, in a background worker (sim_worker.js) ──
// As on the server (game_store.make_lineups): "ref" = LEONE in your seat, the game's bots elsewhere; "swap" = the
// same teams with the seats exchanged; "all_ref" = LEONE everywhere. Only the hands already played are compared.
const REFERENCE = 'LEONE';
const SIM_RUNS = 30;            // per lineup (~0.1-0.25 s a game on a phone)

function makeLineups(names) {
  const ref = names.map((b) => (b === null ? REFERENCE : b));
  const out = [
    { name: 'ref', label: `${REFERENCE} in your place`, seats: ref },
    { name: 'swap', label: 'Teams swapped', seats: [0, 1, 2, 3].map((s) => ref[(s + 1) % 4]) },
  ];
  if (ref.some((b) => b !== REFERENCE)) out.push({ name: 'all_ref', label: `${REFERENCE} everywhere`, seats: Array(4).fill(REFERENCE) });
  return out;
}

let simWorker = null;
let simJobs = 0;
const simWaiting = new Map();

function simulate(room, lineup, deck, hand) {
  if (!simWorker) {
    simWorker = new Worker(new URL('sim_worker.js', import.meta.url), { type: 'module' });
    simWorker.onmessage = ({ data }) => {
      const w = simWaiting.get(data.job);
      simWaiting.delete(data.job);
      if (w) (data.error ? w.reject(new Error(data.error)) : w.resolve(data.games));
    };
  }
  const job = ++simJobs;
  const models = {};
  for (const n of lineup.seats) models[n] = new URL(`static/models/${(AI_MODELS[n] || AI_MODELS.LEONE).file}`, document.baseURI).href;
  return new Promise((resolve, reject) => {
    simWaiting.set(job, { resolve, reject });
    simWorker.postMessage({ job, game: room.gameId, lineup: lineup.name, seats: lineup.seats, models, deck,
                            dealer: room.firstDealer, hand, runs: SIM_RUNS });
  });
}

let simRoom = null;                // the newest game: an older one's simulations stop, so they don't hold it up

/** The current hand's deal is final (dealt, and a human dealer is done dealing): play it in every simulated game,
 *  each going on from its previous hand (server: _start_hand_sims). Does nothing before that, or twice. */
function simHand(room) {
  const st = room.state;
  if (!room.lineups.length || room.dealHold || st.phase !== 'playing' || st.playsInHand > 0 || room.simHand >= st.handNumber) return;
  const hand = room.simHand = st.handNumber;
  const deck = room.decks[hand].slice();
  simRoom = room;
  room.simPending = true;
  room.simChain = room.simChain.then(() => simHandRun(room, hand, deck));
}

async function simHandRun(room, hand, deck) {
  try {
    for (const lu of room.lineups) {            // one after the other: the reference (compared with you) first
      if (simRoom !== room) return;             // a new game was started
      const done = room.sims[lu.name];
      if ((done ? done[0].length : 0) !== hand) continue;   // an earlier hand failed: this lineup stays incomplete
      const games = await simulate(room, lu, deck, hand);
      if (simRoom !== room) return;
      room.sims[lu.name] = games.map((g) => g.points);
      room.simGames[lu.name] = games;
      if (room.state.phase !== 'playing') broadcast(room);   // the recap is on screen: fill it in
    }
  } catch (e) {
    console.warn('[offline backend] simulations failed', e);
  } finally {
    if (room.simHand === hand) {               // no later hand waiting
      room.simPending = false;
      if (rooms.get(room.id) === room && room.state.phase !== 'playing') broadcast(room);
      if (room.state.phase === 'game_over') saveGame(room);   // the archived game gets its simulations
    }
  }
}

/** The lineups whose simulated games have played the first k hands. */
const simsDone = (room, k) => room.lineups.filter((lu) => room.sims[lu.name] && room.sims[lu.name][0].length >= k);

function margin(hands, team) {
  let m = 0;
  for (const h of hands) for (const c of CATEGORIES) m += h[c][team] - h[c][1 - team];
  return m;
}

/** Expected points per team (team 0 / team 1), from the simulations: hand k (1-based) per category, game up to k. */
function expectedPoints(runs, k) {
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const handXp = {};
  for (const c of CATEGORIES) handXp[c] = [0, 1].map((t) => mean(runs.map((r) => r[k - 1][c][t])));
  const gameXp = [0, 1].map((t) => mean(runs.map((r) => r.slice(0, k).reduce((a, h) => a + CATEGORIES.reduce((b, c) => b + h[c][t], 0), 0))));
  return { hand_xp: handXp, game_xp: gameXp };
}

/** How `team` did in the hands played so far against the simulated games (server: game_store.compare). */
function compare(played, runs, team, reference) {
  const k = played.length;
  const margins = runs.map((r) => margin(r.slice(0, k), team));
  const n = margins.length;
  const mean = margins.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(margins.reduce((a, m) => a + (m - mean) ** 2, 0) / (n - 1)) : 0;
  const you = margin(played, team);
  return {
    team, reference, runs: n, hands: k, you_margin: you, bot_margin: mean,
    bot_min: Math.min(...margins), bot_max: Math.max(...margins), bot_se: n > 1 ? sd / Math.sqrt(n) : null,
    bot_wins: margins.filter((m) => m > 0).length, delta: you - mean, ...expectedPoints(runs, k),
  };
}

/** The recap's comparison (server: _review_payload), on the hands played so far only. */
function reviewPayload(room) {
  const st = room.state;
  if (st.phase === 'playing' || !room.humanSeats.size || !room.handPoints.length || !room.lineups.length) return null;
  const k = room.handPoints.length;
  const team = Math.min(...room.humanSeats) % 2;
  const ref = room.lineups[0];
  const refName = ref.seats[Math.min(...room.humanSeats)];
  const runs = simsDone(room, k).includes(ref) ? room.sims[ref.name] : null;
  const out = runs ? { ...compare(room.handPoints, runs, team, refName), pending: room.simPending }
                   : { pending: room.simPending, reference: refName, team, hands: k };
  out.lineups = simsDone(room, k).map((lu) => ({
    name: lu.name, label: lu.label, seats: lu.seats, runs: room.sims[lu.name].length,
    ...expectedPoints(room.sims[lu.name], k),
  }));
  out.lineups_total = room.lineups.length;
  return out;
}

/** Apply a move, keeping its saved form (one byte, see engine.encodeMove). */
function doMove(room, action) {
  room.moveBytes.push(...encodeMove(room.state, action));
  return applyAction(room.state, action);
}

/** After every applied move: remember each hand's points as it ends; archive the game when it is over. */
function afterMove(room, result) {
  if (result.handOver) {
    room.lastHandBreakdown = enhanceBreakdown(result.breakdown, room.state.taken);
    room.handPoints.push(categoryPoints(result.breakdown));
    if (room.state.phase === 'game_over') saveGame(room);
  }
}

// ── Archive: finished games on this device (IndexedDB), served like the server's /api/archive ──
// A record keeps what the server keeps (game_store.py), in the same formats: moves one byte each, points 12 bytes
// a hand, the same deal and deck keys; plus the four decks (160 bytes), since games here are not seeded.
// Simulated games: their moves, points and scores per lineup.
let archiveDb = null;
function openArchiveDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!archiveDb) {
    archiveDb = new Promise((resolve, reject) => {
      const req = indexedDB.open('scopone-archive', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('games', { keyPath: 'game_id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return archiveDb;
}

async function archiveOp(mode, fn) {
  const db = await openArchiveDb();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('games', mode);
    const req = fn(tx.objectStore('games'));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  });
}

async function sha1hex(text) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function saveGame(room) {
  if (!room.humanSeats.size || typeof indexedDB === 'undefined') return;
  try {
    const st = room.state;
    const deals = dealsFromDecks(room.firstDealer, room.decks);
    const dealKeys = deals.map((d, h) => dealKey(room.firstDealer, h, d));
    const complete = simsDone(room, room.handPoints.length);
    const lineups = complete.map((lu) => ({
      index: room.lineups.indexOf(lu), name: lu.name, label: lu.label, seats: lu.seats,
      points: room.simGames[lu.name].map((g) => packPoints(g.points)),
      finals: room.simGames[lu.name].map((g) => g.final),
      moves: room.simGames[lu.name].map((g) => g.moves),
    }));
    let result = null;
    const ref = room.lineups[0];
    if (ref && complete.includes(ref)) {
      const team = Math.min(...room.humanSeats) % 2;
      const c = compare(room.handPoints, room.sims[ref.name], team, ref.seats[Math.min(...room.humanSeats)]);
      result = { reference: c.reference, teams: { [team]: { runs: c.runs, you_margin: c.you_margin, bot_margin: c.bot_margin,
                                                             bot_se: c.bot_se, bot_wins: c.bot_wins, delta: c.delta } } };
    }
    const deckKey = (await sha1hex(dealKeys.join('|'))).slice(0, 16);
    await archiveOp('readwrite', (store) => store.put({
      game_id: room.gameId, mode: 'play', started_at: room.startedAt, ended_at: room.endedAt || (room.endedAt = Date.now() / 1000),
      finished: true, level: room.level,
      seats: [0, 1, 2, 3].map((s) => (room.humanSeats.has(s) ? { kind: 'human', username: 'You' } : { kind: 'bot', bot: room.aiNames[s] })),
      my_seat: Math.min(...room.humanSeats), dealer: room.firstDealer, decks: Uint8Array.from(room.decks.flat()),
      moves: Uint8Array.from(room.moveBytes), points: packPoints(room.handPoints),
      score0: st.gameScores[0], score1: st.gameScores[1], result,
      deal_keys: dealKeys, deck_key: deckKey, lineups,
    }));
  } catch (e) {
    console.warn('[offline backend] could not archive the game', e);
  }
}

const recDecks = (rec) => [0, 1, 2, 3].map((h) => Array.from(rec.decks.subarray(h * 40, h * 40 + 40)));
const publicGame = (rec, hand) => ({
  game_id: rec.game_id, mode: rec.mode, started_at: rec.started_at, ended_at: rec.ended_at, finished: rec.finished,
  score0: rec.score0, score1: rec.score1, result: rec.result, my_seat: rec.my_seat, seats: rec.seats,
  ...(hand !== undefined ? { hand, sims: rec.lineups.reduce((a, lu) => a + lu.finals.length, 0) } : {}),
});

function lineupStats(lu) {
  const pts = lu.points.map(unpackPoints);
  const n = pts.length;
  return {
    index: lu.index, name: lu.name, label: lu.label, seats: lu.seats, runs: n,
    hand_xp: n ? pts[0].map((_, h) => Object.fromEntries(CATEGORIES.map((c) => [c, [0, 1].map((t) => pts.reduce((a, r) => a + r[h][c][t], 0) / n)]))) : [],
    final_xp: n ? [0, 1].map((t) => lu.finals.reduce((a, f) => a + f[t], 0) / n) : null,
    wins: [0, 1].map((t) => lu.finals.filter((f) => f[t] > f[1 - t]).length),
  };
}

async function archiveRecord(id) {
  const rec = await archiveOp('readonly', (store) => store.get(id));
  if (!rec) throw new HttpError(404, 'Game not found');
  return rec;
}

// Export: every game on the device as one JSON file, to import into a server's archive (POST /api/archive/import).
// Bytes are base64; the server replays every game and simulated game on its decks before keeping it.
export const EXPORT_FORMAT = 'scopone-archive';
const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

function exportRecord(rec) {
  return {
    game_id: rec.game_id, started_at: rec.started_at, ended_at: rec.ended_at, level: rec.level,
    seats: rec.seats, my_seat: rec.my_seat, dealer: rec.dealer, decks: b64(rec.decks), moves: b64(rec.moves),
    lineups: rec.lineups.map((lu) => ({ index: lu.index, name: lu.name, label: lu.label, seats: lu.seats,
                                        moves: lu.moves.map(b64) })),
  };
}

async function archiveRoute(method, path, query) {
  let m;
  if (path === 'archive/export') {
    const all = ((await archiveOp('readonly', (store) => store.getAll())) || []).filter((r) => r.finished);
    all.sort((a, b) => a.started_at - b.started_at);
    return { format: EXPORT_FORMAT, version: 1, exported_at: Date.now() / 1000, games: all.map(exportRecord) };
  }
  if (path === 'archive/my') {
    const all = (await archiveOp('readonly', (store) => store.getAll())) || [];
    all.sort((a, b) => b.started_at - a.started_at);
    const offset = Number(query.get('offset')) || 0;
    const limit = Number(query.get('limit')) || 30;
    return { games: all.slice(offset, offset + limit).map((r) => publicGame(r)) };
  }
  if ((m = path.match(/^archive\/games\/([^/]+)$/))) {
    const rec = await archiveRecord(m[1]);
    const decks = recDecks(rec);
    const deals = dealsFromDecks(rec.dealer, decks);
    return {
      ...publicGame(rec), dealer: rec.dealer, deck_key: rec.deck_key, deals, deal_keys: rec.deal_keys,
      first_seats: [0, 1, 2, 3].map((h) => firstSeatOfHand(rec.dealer, h)),
      moves: decodeGame(rec.dealer, decks, rec.moves).moves, points: unpackPoints(rec.points),
      lineups: rec.lineups.map(lineupStats),
    };
  }
  if ((m = path.match(/^archive\/games\/([^/]+)\/sims\/(\d+)\/(\d+)$/))) {
    const rec = await archiveRecord(m[1]);
    const lu = rec.lineups.find((l) => l.index === Number(m[2]));
    const moves = lu && lu.moves[Number(m[3])];
    if (!moves) throw new HttpError(404, 'Simulation not found');
    const d = decodeGame(rec.dealer, recDecks(rec), moves);
    return { game_id: rec.game_id, lineup: lu.index, run: Number(m[3]), name: lu.name, label: lu.label, seats: lu.seats, ...d };
  }
  const all = async () => (await archiveOp('readonly', (store) => store.getAll())) || [];
  if ((m = path.match(/^archive\/games\/([^/]+)\/matches$/))) {
    const rec = await archiveRecord(m[1]);
    const others = (await all()).filter((r) => r.game_id !== rec.game_id).sort((a, b) => a.started_at - b.started_at);
    return {
      game_id: rec.game_id, deck_key: rec.deck_key,
      deck: others.filter((r) => r.deck_key === rec.deck_key).map((r) => publicGame(r)),
      hands: rec.deal_keys.map((key, h) => ({ hand: h, games: others.filter((r) => r.deal_keys.includes(key)).map((r) => publicGame(r, r.deal_keys.indexOf(key))) })),
    };
  }
  if (path === 'archive/search') {
    const deal = query.get('deal'), deck = query.get('deck');
    if (!deal === !deck) throw new HttpError(400, 'Give either deal or deck');
    const rows = (await all()).sort((a, b) => a.started_at - b.started_at);
    return { games: deal ? rows.filter((r) => r.deal_keys.includes(deal)).map((r) => publicGame(r, r.deal_keys.indexOf(deal)))
                         : rows.filter((r) => r.deck_key === deck).map((r) => publicGame(r, null)) };
  }
  throw new HttpError(404, 'Not available in the offline app');
}

const rooms = new Map();
const netCache = new Map();
let realFetch = null;
let nextRoomNo = 1;

async function loadPlayer(name) {
  const key = name in AI_MODELS ? name : 'LEONE';
  if (!netCache.has(key)) {
    const resp = await realFetch(new URL(`static/models/${AI_MODELS[key].file}`, document.baseURI));
    if (!resp.ok) throw new Error(`Could not load model ${key}: ${resp.status}`);
    netCache.set(key, new PolicyNet(await resp.arrayBuffer()));
  }
  return makePlayer(netCache.get(key));
}

// ── Room state → client payload ────────────────────────────────────────────

function enhanceBreakdown(breakdown, taken) {
  const cardCounts = {};
  const denariCounts = {};
  const primieraCards = { 0: {}, 1: {} };
  for (const t of [0, 1]) {
    cardCounts[t] = taken[t].length;
    denariCounts[t] = taken[t].filter((c) => cardSuit(c) === 0).length;
    for (const c of taken[t]) {
      const suit = SUITS[cardSuit(c)];
      const pv = PRIMIERA[cardValue(c)];
      const cur = primieraCards[t][suit];
      if (!cur || pv > cur.primiera_value) primieraCards[t][suit] = { value: cardValue(c), primiera_value: pv };
    }
  }
  return { ...breakdown, card_counts: cardCounts, denari_counts: denariCounts, primiera_cards: primieraCards };
}

function serialize(room, ownedSeat) {
  const st = room.state;
  const hands = {};
  for (let seat = 0; seat < 4; seat++) {
    const show = ownedSeat !== null ? seat === ownedSeat : room.visibleHands.has(seat);
    hands[seat] = show
      ? st.hands[seat].slice().sort((a, b) => cardValue(a) - cardValue(b) || cardSuit(a) - cardSuit(b)).map(cardDict)
      : null;
  }
  let validIndices = [];
  if (st.phase === 'playing' && !room.dealHold && room.humanSeats.has(st.currentPlayer) && ownedSeat !== null && st.currentPlayer === ownedSeat) {
    validIndices = [...new Set(getValidActions(st).map((a) => a.card))];
  }
  const captureOptions = room.pendingCapture.length
    ? room.pendingCapture.map((a) => (a.capture || []).map(cardDict).sort((x, y) => x.value - y.value))
    : null;
  const handSizes = {};
  for (let s = 0; s < 4; s++) handSizes[s] = st.hands[s].length;
  return {
    room_id: room.id,
    phase: st.phase,
    current_player: st.phase === 'playing' ? st.currentPlayer : -1,
    capture_options: captureOptions,
    hand_number: st.handNumber,
    dealer: st.dealer,
    plays_in_hand: st.playsInHand,
    hands,
    table: st.table.map(cardDict),
    hand_sizes: handSizes,
    taken_counts: { 0: st.taken[0].length, 1: st.taken[1].length },
    denari_counts: { 0: st.taken[0].filter((c) => cardSuit(c) === 0).length, 1: st.taken[1].filter((c) => cardSuit(c) === 0).length },
    scope: { ...st.scope },
    game_scores: { ...st.gameScores },
    valid_card_indices: validIndices,
    human_seats: [...room.humanSeats],
    visible_hands: [...room.visibleHands],
    last_move: room.lastMove,
    last_hand_breakdown: room.lastHandBreakdown,
    my_seat: ownedSeat,
    deal_hold: !!room.dealHold,
    dealt_hand: room.dealHold && ownedSeat !== null && ownedSeat === st.dealer ? st.hands[ownedSeat].map(cardDict) : null,
    level: room.level,
    eval: null,
    review: reviewPayload(room),
  };
}

function broadcast(room) {
  for (const sock of [...room.sockets]) sock._deliver(serialize(room, sock.seat));
}

function moveInfo(seat, action, result) {
  return {
    seat,
    card: cardDict(action.card),
    capture: (action.capture || []).map(cardDict),
    scopa: result.scopa,
    asso: result.asso,
  };
}

// ── Game flow ──────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function autoStepLoop(room) {
  if (room.autoStepping) return;
  room.autoStepping = true;
  try {
    for (;;) {
      await sleep(aiDelayMs);
      const st = room.state;
      if (st.phase !== 'playing' || room.dealHold || room.humanSeats.has(st.currentPlayer)) return;
      const seat = st.currentPlayer;
      const action = room.ai[seat](st, getValidActions(st));
      const result = doMove(room, action);
      room.lastMove = moveInfo(seat, action, result);
      afterMove(room, result);
      broadcast(room);
      if (st.phase !== 'playing') return;
    }
  } finally {
    room.autoStepping = false;
  }
}

function triggerAutoStep(room) {
  const st = room.state;
  if (room.humanSeats.size > 0 && st.phase === 'playing' && !room.dealHold && !room.humanSeats.has(st.currentPlayer) && !room.autoStepping) {
    autoStepLoop(room);
  }
}

// Remember the hands as dealt, so a card that flips over during the dealing mini-game can be shown, and hold the
// hand while a human dealer deals (see the server's _snapshot_deal / deal_reveal / deal_done)
const DEAL_REVEAL_MAX = 6;
const DEAL_HOLD_MS = 120000;
function snapshotDeal(room) {
  room.dealHandNo = room.state.handNumber;
  room.dealHands = [0, 1, 2, 3].map((s) => room.state.hands[s].slice());
  room.dealReveals = 0;
  room.dealHold = room.humanSeats.has(room.state.dealer);
  if (room.dealHold) {
    const hand = room.state.handNumber;
    const t = setTimeout(() => { if (room.dealHold && room.state.handNumber === hand) releaseDeal(room); }, DEAL_HOLD_MS);
    if (t && t.unref) t.unref();               // (Node tests: don't keep the process alive)
  }
  simHand(room);
}

function releaseDeal(room) {
  room.dealHold = false;
  simHand(room);
  broadcast(room);
  triggerAutoStep(room);
}

async function createRoom(body) {
  // The four hands' decks are drawn now (the simulations get each one when its hand is dealt, see simHand)
  const decks = [0, 1, 2, 3].map(() => shuffledDeck());
  const room = {
    id: `L${String(nextRoomNo++).padStart(3, '0')}`,
    state: newGame(0, decks[0]),
    decks,
    firstDealer: 0,
    aiNames: {},
    handPoints: [],
    lineups: [],
    sims: {},
    simPending: false,
    simHand: -1,
    simChain: Promise.resolve(),
    dealHold: false,
    simGames: {},
    moveBytes: [],
    gameId: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    startedAt: Date.now() / 1000,
    endedAt: null,
    humanSeats: new Set(body.human_seats || []),
    playerSeats: {},
    ai: {},
    visibleHands: new Set(),
    lastMove: null,
    lastHandBreakdown: null,
    pendingCapture: [],
    autoStepping: false,
    sockets: new Set(),
    level: null,
  };
  for (let s = 0; s < 4; s++) {
    if (room.humanSeats.has(s)) {
      if (body.player_id) room.playerSeats[s] = body.player_id;
    } else {
      const name = (body.ai_types && body.ai_types[String(s)]) || 'LEONE';
      room.ai[s] = await loadPlayer(name);
      room.aiNames[s] = name in AI_MODELS ? name : 'LEONE';
      room.level = room.level || { name, level: (AI_MODELS[name] || AI_MODELS.LEONE).level };
    }
  }
  if (room.humanSeats.size === 0) room.visibleHands = new Set([0, 1, 2, 3]);
  snapshotDeal(room);
  rooms.set(room.id, room);
  if (room.humanSeats.size && typeof Worker !== 'undefined') {
    room.lineups = makeLineups([0, 1, 2, 3].map((s) => (room.humanSeats.has(s) ? null : room.aiNames[s])));
    simHand(room);
  }
  triggerAutoStep(room);
  return { room_id: room.id };
}

function applyHuman(room, seat, action) {
  const st = room.state;
  const result = doMove(room, action);
  room.lastMove = moveInfo(seat, action, result);
  afterMove(room, result);
  broadcast(room);
  triggerAutoStep(room);
  return serialize(room, null);
}

class HttpError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
  }
}

function getRoom(id) {
  const room = rooms.get(id);
  if (!room) throw new HttpError(404, `Room '${id}' not found`);
  return room;
}

function checkAuth(room, seat, playerId) {
  const expected = room.playerSeats[seat];
  if (expected !== undefined && playerId !== expected) throw new HttpError(403, `Not authorized to play seat ${seat}`);
}

async function route(method, path, body, query = new URLSearchParams()) {
  let m;
  if (path.startsWith('archive/')) return archiveRoute(method, path, query);
  if (method === 'POST' && path === 'login') {
    return { player_id: 'local-player', username: (body.username || 'Player').trim() || 'Player' };
  }
  if (method === 'GET' && path === 'models') {
    return {
      models: Object.keys(AI_MODELS),
      grouped: { levels: Object.keys(AI_MODELS), heuristic: [], random: [], old_168: [], f218: [], league: [] },
    };
  }
  if (method === 'POST' && path === 'rooms') return createRoom(body);

  if ((m = path.match(/^rooms\/([^/]+)\/deal_reveal$/)) && method === 'POST') {
    const room = getRoom(m[1]);
    const st = room.state;
    if (st.phase !== 'playing' || !room.dealHands || room.dealHandNo !== st.handNumber || !room.dealHold || st.playsInHand > 0) {
      throw new HttpError(400, 'No deal in progress');
    }
    if (room.playerSeats[st.dealer] !== body.player_id) throw new HttpError(403, 'Only the dealer sees cards flipped while dealing');
    const hand = room.dealHands[body.seat];
    if (!hand || !(body.index >= 0 && body.index < hand.length)) throw new HttpError(400, 'Invalid card');
    const shown = room.dealReveals < DEAL_REVEAL_MAX;
    room.dealReveals++;
    const card = hand[body.index];
    // Shuffled back: swapped with a random card still in the deck (the later deal positions, itself included).
    // Position = round * 4 + i (the i-th player from the first one), which is also its index in this hand's deck.
    const pos = body.index * 4 + ((st.dealer - 1 - body.seat) % 4 + 4) % 4;
    const other = pos + Math.floor(Math.random() * (40 - pos));
    if (other !== pos) {
      const where = (p) => [((st.dealer - 1 - (p % 4)) % 4 + 4) % 4, Math.floor(p / 4)];
      const [sa, ra] = where(pos), [sb, rb] = where(other);
      [st.hands[sa][ra], st.hands[sb][rb]] = [st.hands[sb][rb], st.hands[sa][ra]];
      const deck = room.decks[st.handNumber];
      [deck[pos], deck[other]] = [deck[other], deck[pos]];
      room.dealHands = [0, 1, 2, 3].map((s) => st.hands[s].slice());   // (the simulations get the deck once dealt)
    }
    return { card: shown ? cardDict(card) : null, dealt_hand: st.hands[st.dealer].map(cardDict) };
  }

  if ((m = path.match(/^rooms\/([^/]+)\/deal_done$/)) && method === 'POST') {
    const room = getRoom(m[1]);
    if (!room.dealHold) return { ok: true };
    if (room.playerSeats[room.state.dealer] !== body.player_id) throw new HttpError(403, 'Only the dealer ends the deal');
    releaseDeal(room);
    return { ok: true };
  }

  if ((m = path.match(/^rooms\/([^/]+)\/(toggle_hand|play|choose_capture|step)$/)) && method === 'POST') {
    const room = getRoom(m[1]);
    const st = room.state;
    const op = m[2];

    if (op === 'toggle_hand') {
      if (![0, 1, 2, 3].includes(body.seat)) throw new HttpError(400, 'Invalid seat');
      if (!room.visibleHands.delete(body.seat)) room.visibleHands.add(body.seat);
      broadcast(room);
      return { visible_hands: [...room.visibleHands] };
    }

    if (op === 'play') {
      if (st.phase !== 'playing') throw new HttpError(400, `Phase is '${st.phase}'`);
      if (room.dealHold) throw new HttpError(400, 'The dealer is still dealing');
      const seat = st.currentPlayer;
      if (!room.humanSeats.has(seat)) throw new HttpError(400, `Seat ${seat} is not human`);
      checkAuth(room, seat, body.player_id);
      const cardActions = getValidActions(st).filter((a) => a.card === body.card_idx);
      if (!cardActions.length) throw new HttpError(400, `Card index ${body.card_idx} is not a valid move`);
      const value = cardValue(cardActions[0].card);
      const exact = cardActions.filter((a) => a.capture && a.capture.length === 1 && cardValue(a.capture[0]) === value);
      if (cardActions.length === 1 || exact.length === 1) {
        room.pendingCapture = [];
        return applyHuman(room, seat, exact.length === 1 ? exact[0] : cardActions[0]);
      }
      room.pendingCapture = cardActions;
      broadcast(room);
      return serialize(room, null);
    }

    if (op === 'choose_capture') {
      if (!room.pendingCapture.length) throw new HttpError(400, 'No pending capture');
      const seat = st.currentPlayer;
      checkAuth(room, seat, body.player_id);
      if (!(body.option_idx >= 0 && body.option_idx < room.pendingCapture.length)) throw new HttpError(400, 'Invalid option index');
      const action = room.pendingCapture[body.option_idx];
      room.pendingCapture = [];
      return applyHuman(room, seat, action);
    }

    // step: next hand (after a hand breakdown) or one AI move in watch mode
    if (st.phase === 'game_over') throw new HttpError(400, 'Game over');
    if (st.phase === 'hand_over') {
      room.lastHandBreakdown = null;
      startNextHand(st, room.decks[st.handNumber]);
      snapshotDeal(room);
      room.lastMove = null;
      broadcast(room);
      triggerAutoStep(room);
      return serialize(room, null);
    }
    const seat = st.currentPlayer;
    if (room.humanSeats.has(seat)) throw new HttpError(400, `Seat ${seat} is human — use /play`);
    const action = room.ai[seat](st, getValidActions(st));
    const result = doMove(room, action);
    room.lastMove = moveInfo(seat, action, result);
    afterMove(room, result);
    broadcast(room);
    return serialize(room, null);
  }

  throw new HttpError(404, 'Not available in the offline app');
}

// ── Browser glue ───────────────────────────────────────────────────────────

class LocalSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.seat = null;
    this.roomId = (String(url).match(/\/ws\/([^/?#]+)/) || [])[1];
    setTimeout(() => {
      this.readyState = 1;
      if (this.onopen) this.onopen({});
    }, 0);
  }

  send(text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg && msg.type === 'identify') {
      const room = rooms.get(this.roomId);
      if (!room) return;
      const entry = Object.entries(room.playerSeats).find(([, pid]) => pid === msg.player_id);
      this.seat = entry ? Number(entry[0]) : null;
      room.sockets.add(this);
      this._deliver(serialize(room, this.seat));
    }
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    const room = rooms.get(this.roomId);
    if (room) room.sockets.delete(this);
    setTimeout(() => this.onclose && this.onclose({}), 0);
  }

  _deliver(obj) {
    if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) });
  }
}

export function install() {
  realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const m = String(url).match(/\/api\/([^?#]*)/);
    if (!m) return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { /* ignore */ }
    try {
      const data = await route(method, m[1], body, new URL(url, document.baseURI).searchParams);
      return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (!(e instanceof HttpError)) console.error('[offline backend]', e);
      return new Response(JSON.stringify({ detail: e.message }), { status, headers: { 'Content-Type': 'application/json' } });
    }
  };
  window.WebSocket = LocalSocket;
}
