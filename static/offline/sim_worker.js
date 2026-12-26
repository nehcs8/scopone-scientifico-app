// Background worker of the offline app: plays a game's deals bot-only, so the recap can compare you with LEONE
// (the offline counterpart of the server's simulations, see backend.js runSims and server/game_store.py).
// Message in:  { job, seats: [4 bot names], models: {name: url}, decks: [4 decks], dealer, runs }
// Message out: { job, games: [{ points: [hand]{category: [t0, t1]}, final: [t0, t1] }] }  or  { job, error }

import { newGame, startNextHand, getValidActions, applyAction, categoryPoints } from './engine.js';
import { PolicyNet, makePlayer } from './ai.js';

const nets = new Map();

async function net(name, url) {
  if (!nets.has(name)) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Could not load model ${name}: ${resp.status}`);
    nets.set(name, new PolicyNet(await resp.arrayBuffer()));
  }
  return nets.get(name);
}

function play(players, decks, dealer) {
  const st = newGame(dealer, decks[0]);
  const points = [];
  while (st.phase !== 'game_over') {
    if (st.phase === 'hand_over') {
      startNextHand(st, decks[st.handNumber]);
      continue;
    }
    const result = applyAction(st, players[st.currentPlayer](st, getValidActions(st)));
    if (result.handOver) points.push(categoryPoints(result.breakdown));
  }
  return { points, final: [st.gameScores[0], st.gameScores[1]] };
}

self.onmessage = async ({ data }) => {
  const { job, seats, models, decks, dealer, runs } = data;
  try {
    const players = [];
    for (const name of seats) players.push(makePlayer(await net(name, models[name])));
    const games = [];
    for (let r = 0; r < runs; r++) games.push(play(players, decks, dealer));
    self.postMessage({ job, games });
  } catch (e) {
    self.postMessage({ job, error: String(e && e.message || e) });
  }
};
