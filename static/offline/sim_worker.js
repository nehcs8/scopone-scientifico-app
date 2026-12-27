// Background worker of the offline app: plays a game's deals bot-only, so the recap can compare you with LEONE
// (the offline counterpart of the server's simulations, see backend.js simHand and server/game_store.py sim_hand).
// One hand at a time: once the dealer is done, the hand's deck (as dealt, cards flipped while dealing included) is
// played in every simulated game, each of which goes on from its previous hand (the worker keeps them).
// Message in:  { job, game, lineup, seats: [4 bot names], models: {name: url}, deck, dealer, hand, runs }
// Message out: { job, games: [{ moves: Uint8Array (see engine.encodeMove), points: [hand]{category: [t0, t1]},
//               final: [t0, t1] }] }  or  { job, error }

import { newGame, startNextHand, getValidActions, applyAction, categoryPoints, encodeMove } from './engine.js';
import { PolicyNet, makePlayer } from './ai.js';

const nets = new Map();
let current = null;              // the game being simulated
const games = new Map();         // lineup -> run -> { st, moves, points }

async function net(name, url) {
  if (!nets.has(name)) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Could not load model ${name}: ${resp.status}`);
    nets.set(name, new PolicyNet(await resp.arrayBuffer()));
  }
  return nets.get(name);
}

function playHand(players, g) {
  const st = g.st;
  for (;;) {
    const action = players[st.currentPlayer](st, getValidActions(st));
    g.moves.push(...encodeMove(st, action));
    const result = applyAction(st, action);
    if (result.handOver) {
      g.points.push(categoryPoints(result.breakdown));
      return;
    }
  }
}

self.onmessage = async ({ data }) => {
  const { job, game, lineup, seats, models, deck, dealer, hand, runs } = data;
  try {
    if (game !== current) {      // a new game: the older one's simulations are dropped
      current = game;
      games.clear();
    }
    const players = [];
    for (const name of seats) players.push(makePlayer(await net(name, models[name])));
    let gs = games.get(lineup);
    if (hand === 0 || !gs) {
      if (hand !== 0) throw new Error(`no simulated games for hand ${hand}`);
      gs = Array.from({ length: runs }, () => ({ st: newGame(dealer, deck.slice()), moves: [], points: [] }));
      games.set(lineup, gs);
    } else {
      for (const g of gs) startNextHand(g.st, deck.slice());
    }
    for (const g of gs) playHand(players, g);
    self.postMessage({ job, games: gs.map((g) => ({
      moves: Uint8Array.from(g.moves), points: g.points.slice(), final: [g.st.gameScores[0], g.st.gameScores[1]] })) });
  } catch (e) {
    self.postMessage({ job, error: String(e && e.message || e) });
  }
};
