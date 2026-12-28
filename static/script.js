// ── Italian card rendering ──────────────────────────────────────────────────
const VALUE_LABELS = {1:'A',2:'2',3:'3',4:'4',5:'5',6:'6',7:'7',8:'F',9:'C',10:'R'};

const SUIT_SVGS = {
  denari: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="10" fill="#e8b800" stroke="#a07800" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="5.5" fill="none" stroke="#a07800" stroke-width="1.2"/>
    <circle cx="12" cy="12" r="2" fill="#a07800"/>
  </svg>`,
  coppe: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path d="M4,3 Q4,14 12,17 Q20,14 20,3 Z" fill="#cc2222" stroke="#881111" stroke-width="1.2" stroke-linejoin="round"/>
    <rect x="10.5" y="17" width="3" height="4.5" fill="#cc2222" stroke="#881111" stroke-width="0.8"/>
    <path d="M7,22 L17,22" stroke="#881111" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`,
  bastoni: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <line x1="4" y1="20" x2="20" y2="4" stroke="#7a4a10" stroke-width="4.5" stroke-linecap="round"/>
    <line x1="4" y1="4" x2="20" y2="20" stroke="#7a4a10" stroke-width="4.5" stroke-linecap="round"/>
  </svg>`,
  spade: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <line x1="12" y1="1" x2="12" y2="23" stroke="#1a3080" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M5,9 L12,2 L19,9" stroke="#1a3080" stroke-width="2.5" fill="none" stroke-linejoin="round"/>
    <line x1="6" y1="17" x2="18" y2="17" stroke="#1a3080" stroke-width="2.5" stroke-linecap="round"/>
  </svg>`,
};

// Card faces. "Cartoon" (default): our own SVG art, drawn by card_art.js. "Classic": scans of the Neapolitan
// pattern (Wikimedia Commons, Category:Naples deck, tagged public domain; maker's marks removed), one image per
// card in static/cards/<suit>-<value>.webp, plus back.webp
const CARD_IMG_DIR = 'static/cards/';
function cardFaceUrl(card) {
  return settings.cardStyle === 'classic' ? `${CARD_IMG_DIR}${card.suit}-${card.value}.webp` : CardArt.url(card.suit, card.value);
}
const CARD_RATIO = 1.65;          // height / width (keep in sync with --ch in style.css)

// ── State ──────────────────────────────────────────────────────────────────
let gameState = null;
let lastPlayedIdx = null;
let moveLog = [];          // last 4 HTML strings
let lastLoggedMove = null; // fingerprint to avoid duplicates

// Room + WebSocket
let currentRoomId = null;
let _gameWs = null;
let _lastAnimatedMoveKey = null; // prevents double-animating same move

// Cache for last rendered values (to avoid unnecessary DOM updates)
let _lastRendered = {
  scores: null,
  stats: null,
  handIndicator: null,
  currentPlayer: null,
  visibleHands: null,
  hands: {},
  tableCards: null,
  moveLog: null,
  viewSeat: null,
};

// Account
let myPlayerId = null;
let myUsername = null;

// Lobby
let currentLobbyCode = null;
let _lobbyWs = null;
let availableModels = null;  // Fetched from /api/models
let _lobbyRefreshInterval = null;  // Auto-refresh lobby list

// Fetch available AI models
async function loadAvailableModels() {
  try {
    const resp = await fetch('/api/models');
    if (resp.ok) {
      availableModels = await resp.json();
    }
  } catch (e) {
    console.error('Failed to load models:', e);
  }
}

// Fetch and display public lobbies
async function loadPublicLobbies() {
  try {
    const resp = await fetch('/api/lobbies');
    if (!resp.ok) {
      console.error('Failed to fetch lobbies');
      return;
    }
    const data = await resp.json();
    const lobbies = data.lobbies || [];

    const container = document.getElementById('lobby-list');
    if (lobbies.length === 0) {
      container.innerHTML = '<p style="color:#888; font-size:0.9rem; text-align:center;">No public lobbies available</p>';
      return;
    }

    container.innerHTML = '';
    lobbies.forEach(lobby => {
      const playerCount = Object.values(lobby.slots).filter(sl => sl.type === 'human' && sl.player_id).length;
      const div = document.createElement('div');
      div.style.cssText = 'background:#2a2a2a; padding:8px 12px; margin:4px 0; border-radius:4px; cursor:pointer; display:flex; justify-content:space-between; align-items:center;';
      div.innerHTML = `
        <div>
          <span style="font-weight:600; color:#4a9a4a;">${_esc(lobby.code)}</span>
          <span style="color:#888; font-size:0.85rem; margin-left:8px;">${playerCount} player${playerCount !== 1 ? 's' : ''}</span>
        </div>
        <button class="pregame-btn green" style="padding:4px 12px; font-size:0.8rem; margin:0;">Join</button>
      `;
      div.querySelector('button').onclick = (e) => {
        e.stopPropagation();
        document.getElementById('join-code').value = lobby.code;
        doJoinLobby();
      };
      container.appendChild(div);
    });
  } catch (e) {
    console.error('Error loading lobbies:', e);
  }
}

// Start/stop auto-refresh of lobby list
function startLobbyRefresh() {
  if (window.SCOPONE_OFFLINE || _lobbyRefreshInterval) return;
  loadPublicLobbies();  // Load immediately
  _lobbyRefreshInterval = setInterval(loadPublicLobbies, 3000);  // Refresh every 3 seconds
}

function stopLobbyRefresh() {
  if (_lobbyRefreshInterval) {
    clearInterval(_lobbyRefreshInterval);
    _lobbyRefreshInterval = null;
  }
}

// Build model dropdown options with grouped categories
function buildModelOptions(selectedType) {
  if (!availableModels || !availableModels.grouped) {
    // Fallback to hardcoded options
    return `
      <option value="HEUR_V1"    ${selectedType==='HEUR_V1'   ?'selected':''}>Heuristic V1</option>
      <option value="HEUR_V2"    ${selectedType==='HEUR_V2'   ?'selected':''}>Heuristic V2</option>
      <option value="HEUR_V3"    ${selectedType==='HEUR_V3'   ?'selected':''}>Heuristic V3</option>
      <option value="RANDOM"     ${selectedType==='RANDOM'    ?'selected':''}>Random</option>
    `;
  }

  const g = availableModels.grouped;
  let html = '';

  // Difficulty levels (the apps' opponents)
  if (g.levels && g.levels.length > 0) {
    html += '<optgroup label="Levels">';
    for (const model of g.levels) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  // Heuristic AIs
  if (g.heuristic && g.heuristic.length > 0) {
    html += '<optgroup label="Heuristic AIs">';
    for (const model of g.heuristic) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  // Production networks (CHAMPION, ELITE, VETERAN, DISTILL_V3)
  if (g.production && g.production.length > 0) {
    html += '<optgroup label="Production networks">';
    for (const model of g.production) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  // Random
  if (g.random && g.random.length > 0) {
    html += '<optgroup label="Random">';
    for (const model of g.random) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  // OLD (168-feature)
  if (g.old_168 && g.old_168.length > 0) {
    html += '<optgroup label="OLD (168-feature)">';
    for (const model of g.old_168) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  // F218 (218-feature)
  if (g.f218 && g.f218.length > 0) {
    html += '<optgroup label="F218 (218-feature)">';
    for (const model of g.f218) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  // League
  if (g.league && g.league.length > 0) {
    html += '<optgroup label="League (218-feature)">';
    for (const model of g.league) {
      html += `<option value="${model}" ${selectedType===model?'selected':''}>${model}</option>`;
    }
    html += '</optgroup>';
  }

  return html;
}

// WS message queue: ensures animations play sequentially even under auto-advance
const _wsQueue = [];
let _wsProcessing = false;

// Table card layout: persists across renderState() calls within a hand
const tableCardPositions = {}; // cardIdx -> {x, y, rot, z}
let tableZCounter = 1;

// ── Seat rotation helpers ─────────────────────────────────────────────────
// Each player sees their own seat at the bottom (visual slot 0).
// Visual slots: 0=bottom (me), 1=left, 2=top (partner), 3=right
// Counter-clockwise order: bottom → right → top → left
// DOM ids (seat-N, hand-N, …) and direction tables (OUT, HAND_ANGLE, pileCenter, …) are indexed by slot.
function _viewSeat() {
  const ms = gameState?.my_seat;
  return (ms !== null && ms !== undefined) ? ms : 0;
}
function actualToSlot(actual) { return (actual - _viewSeat() + 4) % 4; }
function slotToActual(slot)   { return (_viewSeat() + slot) % 4; }
function toggleHandSlot(slot) { return toggleHand(slotToActual(slot)); }
let _lastHandNumber = -1;

// ── Pregame navigation ─────────────────────────────────────────────────────
function showScreen(id) {
  document.querySelectorAll('.pregame-screen').forEach(s => s.classList.remove('active'));
  const el = document.getElementById(id);
  if (el) el.classList.add('active');

  // Manage lobby refresh
  if (id === 'screen-home') {
    startLobbyRefresh();
  } else {
    stopLobbyRefresh();
  }
}

// ── Login ──────────────────────────────────────────────────────────────────
async function doLogin() {
  const username = document.getElementById('login-username').value.trim();
  if (!username) return;
  const resp = await fetch('/api/login', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ username })
  });
  if (!resp.ok) { alert('Login failed'); return; }
  const data = await resp.json();
  myPlayerId = data.player_id;
  myUsername = data.username;
  localStorage.setItem('playerId', myPlayerId);
  localStorage.setItem('username', myUsername);
  document.getElementById('home-greeting').textContent = `Hello, ${myUsername}!`;
  showScreen('screen-home');  // This will start lobby refresh via showScreen
}

// ── Lobby ──────────────────────────────────────────────────────────────────
async function doCreateLobby() {
  try {
    const resp = await fetch('/api/lobbies', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ player_id: myPlayerId })
    });
    if (!resp.ok) {
      const errText = await resp.text();
      console.error('Create lobby failed:', resp.status, errText);
      alert(`Could not create lobby: ${resp.status} ${errText}`);
      return;
    }
    const data = await resp.json();
    currentLobbyCode = data.code;
    connectLobbyWs(data.code);
    renderLobbyScreen(data);
    showScreen('screen-lobby');
  } catch (err) {
    console.error('Create lobby error:', err);
    alert(`Error creating lobby: ${err.message}`);
  }
}

async function doJoinLobby() {
  const code = document.getElementById('join-code').value.trim().toUpperCase();
  if (!code) return;
  const resp = await fetch(`/api/lobbies/${code}`);
  if (!resp.ok) { alert(`Lobby "${code}" not found.`); return; }
  const data = await resp.json();
  if (data.started) { alert('That game has already started.'); return; }
  currentLobbyCode = code;
  connectLobbyWs(code);
  renderLobbyScreen(data);
  showScreen('screen-lobby');
}

function connectLobbyWs(code) {
  if (_lobbyWs) { _lobbyWs.close(); _lobbyWs = null; }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  _lobbyWs = new WebSocket(`${proto}//${location.host}/ws/lobby/${code}`);
  _lobbyWs.onmessage = (e) => {
    const data = JSON.parse(e.data);
    renderLobbyScreen(data);
    if (data.started && data.room_id) {
      if (_lobbyWs) { _lobbyWs.close(); _lobbyWs = null; }
      currentLobbyCode = null;
      enterGame(data.room_id);
    }
  };
  _lobbyWs.onclose = () => {
    if (currentLobbyCode === code) setTimeout(() => connectLobbyWs(code), 2000);
  };
}

function _esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderLobbyScreen(lobby) {
  const isOwner = lobby.owner_id === myPlayerId;
  document.getElementById('lobby-code-val').textContent = lobby.code;
  document.getElementById('btn-start-lobby').style.display = isOwner ? '' : 'none';

  // Show privacy toggle button for owner
  const privacyBtn = document.getElementById('btn-toggle-private');
  const privacyIcon = document.getElementById('privacy-icon');
  const privacyText = document.getElementById('privacy-text');
  if (isOwner) {
    privacyBtn.style.display = '';
    if (lobby.private) {
      privacyIcon.textContent = '🔒';
      privacyText.textContent = 'Private';
      privacyBtn.style.background = '#6a4a4a';
    } else {
      privacyIcon.textContent = '🔓';
      privacyText.textContent = 'Public';
      privacyBtn.style.background = '#4a6a4a';
    }
  } else {
    privacyBtn.style.display = 'none';
  }

  const evalBtn = document.getElementById('btn-toggle-eval');
  evalBtn.style.display = isOwner ? '' : 'none';
  evalBtn.style.background = lobby.eval_mode ? '#5a3a8a' : '#555';
  document.getElementById('eval-text').textContent = lobby.eval_mode ? 'Evaluation: on' : 'Evaluation: off';
  document.getElementById('lobby-eval-hint').style.display = lobby.eval_mode ? '' : 'none';

  let mySeat = null;
  for (const [s, sl] of Object.entries(lobby.slots)) {
    if (sl.player_id === myPlayerId) { mySeat = parseInt(s); break; }
  }

  const container = document.getElementById('lobby-slots');
  container.innerHTML = '';

  for (let s = 0; s < 4; s++) {
    const sl = lobby.slots[s];
    const team = s % 2 === 0 ? 0 : 1;
    const row = document.createElement('div');
    row.className = 'lobby-slot';

    let nameHtml = '', actHtml = '';
    if (sl.type === 'human' && sl.player_id) {
      const isMe = sl.player_id === myPlayerId;
      nameHtml = `<span class="lobby-slot-name">${_esc(sl.username)}${isMe ? ' <em style="color:#aaa;font-size:0.8rem;">(you)</em>' : ''}</span>`;
      if (isMe) {
        actHtml = `<button class="ctrl-btn" style="padding:4px 12px;font-size:0.8rem;margin:0;" onclick="doStand()">Stand</button>`;
      }
    } else {
      const aiType = sl.ai_type || 'HEUR_V2';
      nameHtml = `<span class="lobby-slot-name ai">${_esc(aiType)}</span>`;
      if (mySeat === null && !lobby.started) {
        actHtml = `<button class="ctrl-btn" style="padding:4px 12px;font-size:0.8rem;margin:0;background:#3a6e3a;" onclick="doSit(${s})">Sit</button>`;
      }
      if (isOwner) {
        actHtml += `<select onchange="doSetAi(${s}, this.value)">
          ${buildModelOptions(aiType)}
        </select>`;
      }
    }

    row.innerHTML = `
      <span class="team-badge team${team}" style="font-size:0.7rem;padding:2px 5px;flex-shrink:0;">T${team}</span>
      <span class="lobby-seat-label">P${s}</span>
      ${nameHtml}${actHtml}
    `;
    container.appendChild(row);
  }

  const humanCount = Object.values(lobby.slots).filter(sl => sl.type === 'human' && sl.player_id).length;
  const statusEl = document.getElementById('lobby-status');
  if (lobby.started) {
    statusEl.textContent = 'Game in progress...';
  } else if (humanCount === 0) {
    statusEl.textContent = 'Waiting for players to sit...';
  } else {
    statusEl.textContent = `${humanCount} player${humanCount !== 1 ? 's' : ''} ready`;
  }
}

async function doSit(seat) {
  const resp = await fetch(`/api/lobbies/${currentLobbyCode}/sit`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId, seat })
  });
  if (resp.ok) { renderLobbyScreen(await resp.json()); }
  else { const e = await resp.json(); alert(e.detail || 'Could not sit'); }
}

async function doStand() {
  const resp = await fetch(`/api/lobbies/${currentLobbyCode}/stand`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId })
  });
  if (resp.ok) { renderLobbyScreen(await resp.json()); }
}

async function doSetAi(seat, aiType) {
  await fetch(`/api/lobbies/${currentLobbyCode}/set_ai`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId, seat, ai_type: aiType })
  });
  // Lobby WS will push the update
}

async function doTogglePrivate() {
  if (!currentLobbyCode) return;
  const resp = await fetch(`/api/lobbies/${currentLobbyCode}/toggle_private`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId })
  });
  if (!resp.ok) {
    const e = await resp.json();
    alert(e.detail || 'Could not toggle privacy');
  }
  // Lobby WS will push the update
}

async function doToggleEval() {
  if (!currentLobbyCode) return;
  const resp = await fetch(`/api/lobbies/${currentLobbyCode}/toggle_eval`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId })
  });
  if (!resp.ok) {
    const e = await resp.json();
    alert(e.detail || 'Could not toggle evaluation mode');
  }
  // Lobby WS will push the update
}

async function doStartGame() {
  const resp = await fetch(`/api/lobbies/${currentLobbyCode}/start`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId })
  });
  if (!resp.ok) { const e = await resp.json(); alert(e.detail || 'Could not start'); return; }
  const data = await resp.json();
  if (_lobbyWs) { _lobbyWs.close(); _lobbyWs = null; }
  currentLobbyCode = null;
  enterGame(data.room_id);
}

// Difficulty ladder: one trained model per level (see mobile/export_models.py)
const AI_LEVELS = {
  easy:   { model: 'PULCINO', label: '🐣 Pulcino (easy)' },
  medium: { model: 'VOLPE',   label: '🦊 Volpe (medium)' },
  hard:   { model: 'LEONE',   label: '🦁 Leone (hard)' },
  expert: { model: 'DRAGO',   label: '🐉 Drago (expert)' },
};

// You at P0 with an AI partner at P2 against two AIs at P1/P3, all playing at the chosen level
async function startVsAi(level) {
  const model = AI_LEVELS[level].model;
  try {
    const resp = await fetch('/api/rooms', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        human_seats: [0],
        ai_types: { '1': model, '2': model, '3': model },
        player_id: myPlayerId,
      })
    });
    if (!resp.ok) { const e = await resp.json(); alert(e.detail || 'Could not start the game'); return; }
    const data = await resp.json();
    enterGame(data.room_id);
  } catch (err) {
    console.error('startVsAi failed:', err);
    alert(`Could not start the game: ${err.message}`);
  }
}

async function quickWatchAi() {
  const resp = await fetch('/api/rooms', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ human_seats: [], ai_types: {
      '0': 'HEUR_V2', '1': 'HEUR_V1', '2': 'HEUR_V2', '3': 'HEUR_V1'
    }})
  });
  const data = await resp.json();
  enterGame(data.room_id);
}

function leaveLobby() {
  if (_lobbyWs) { _lobbyWs.close(); _lobbyWs = null; }
  currentLobbyCode = null;
  showScreen('screen-home');
  startLobbyRefresh();  // Resume lobby refresh when returning to home
}

// ── Enter game ─────────────────────────────────────────────────────────────
function enterGame(roomId) {
  _abortDeal();
  currentRoomId = roomId;
  document.getElementById('pregame').classList.add('hidden');
  document.getElementById('app').classList.add('visible');

  const badge = document.getElementById('room-badge');
  badge.textContent = `Room: ${roomId}  Watching`;
  badge.style.display = '';

  lastPlayedIdx = null;
  moveLog = [];
  lastLoggedMove = null;
  _lastAnimatedMoveKey = null;
  resetPiles();
  cancelThrow();

  // Reset render cache for new game
  _lastRendered = {
    scores: null,
    stats: null,
    handIndicator: null,
    currentPlayer: null,
    visibleHands: null,
    hands: {},
    tableCards: null,
    moveLog: null,
    viewSeat: null,
  };

  connectGameWs();
  renderState();
  updateButtonState();
}

function showSetup() {
  _abortDeal();
  if (_gameWs) { _gameWs.close(); _gameWs = null; }
  currentRoomId = null;
  gameState = null;
  document.getElementById('pregame').classList.remove('hidden');
  document.getElementById('app').classList.remove('visible');
  showScreen('screen-home');  // This will start lobby refresh via showScreen
}

function copyRoomCode() {
  if (currentRoomId) navigator.clipboard.writeText(currentRoomId);
}

// Returns true if this client can play the current seat.
function canPlayCurrentSeat(gs) {
  if (!gs || gs.phase !== 'playing') return false;
  const seat = gs.current_player;
  if (!gs.human_seats.includes(seat)) return false;
  return gs.my_seat !== null && gs.my_seat !== undefined && gs.my_seat === seat;
}

// ── WebSocket ──────────────────────────────────────────────────────────────
function connectGameWs() {
  if (_gameWs) { _gameWs.close(); _gameWs = null; }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  _gameWs = new WebSocket(`${proto}//${location.host}/ws/${currentRoomId}`);

  _gameWs.onopen = () => {
    if (myPlayerId) {
      _gameWs.send(JSON.stringify({ type: 'identify', player_id: myPlayerId }));
    }
  };

  _gameWs.onmessage = (event) => {
    _wsQueue.push(JSON.parse(event.data));
    _drainWsQueue();
  };

  const thisWs = _gameWs;
  _gameWs.onclose = () => {
    // Only reconnect if this socket is still the active one (not replaced by a new game)
    setTimeout(() => { if (currentRoomId && _gameWs === thisWs) connectGameWs(); }, 2000);
  };
}

// Create a fingerprint of the state for efficient comparison
function getStateFingerprint(state) {
  if (!state) return null;

  // Create a simple fingerprint of all fields that affect rendering
  return JSON.stringify({
    phase: state.phase,
    current_player: state.current_player,
    hand_number: state.hand_number,
    plays_in_hand: state.plays_in_hand,
    table: state.table,
    hands: state.hands,
    game_scores: state.game_scores,
    scope: state.scope,
    taken_counts: state.taken_counts,
    visible_hands: state.visible_hands,
    valid_card_indices: state.valid_card_indices ? [...state.valid_card_indices].sort((a, b) => a - b) : null, // Sort copy for consistency
    has_breakdown: !!state.last_hand_breakdown,
    capture_options: state.capture_options,
    my_seat: state.my_seat,
    deal_hold: !!state.deal_hold,
    eval: state.eval ? [state.eval.games, state.eval.delta_n, state.eval.baseline_pending, state.eval.game_recorded] : null,
    review: state.review ? [state.review.pending, state.review.runs ?? 0, state.review.hands, (state.review.lineups || []).length] : null,
  });
}

// Helper to check if state has meaningfully changed
function hasStateChanged(prev, curr) {
  const prevFp = getStateFingerprint(prev);
  const currFp = getStateFingerprint(curr);
  return prevFp !== currFp;
}

async function _drainWsQueue() {
  if (_wsProcessing) return;
  _wsProcessing = true;
  try {
    while (_wsQueue.length > 0) {
      const data = _wsQueue.shift();

      const prevFp = getStateFingerprint(gameState);
      const currFp = getStateFingerprint(data);

      // Skip if this is truly identical state (duplicate broadcast)
      if (prevFp === currFp) {
        continue;
      }

      // A new hand: play out the deal first (the following AI moves wait in the queue meanwhile)
      const dealMode = _dealModeFor(data);
      if (dealMode) await runDeal(data, dealMode);
      // The server holds the hand until its dealer is done dealing (or does not deal by hand): if that is you, say so
      if (data.deal_hold && data.dealer === data.my_seat && data.my_seat !== null && currentRoomId) {
        fetch(`/api/rooms/${currentRoomId}/deal_done`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player_id: myPlayerId }),
        }).catch(() => {});
      }

      const lm = data.last_move;
      let finishAnim = null;
      if (lm) {
        const key = `${data.hand_number ?? 0}-${data.plays_in_hand ?? 0}-${lm.seat}-${lm.card?.idx}`;
        if (key !== _lastAnimatedMoveKey) {
          _lastAnimatedMoveKey = key;
          // Run animation BEFORE updating state so DOM still has old card in hand
          finishAnim = await runPlayAnimation(lm);
        }
      }

      // Only render if state has actually changed
      if (hasStateChanged(gameState, data)) {
        gameState = data;
        renderState();
        updateButtonState();
      } else {
        // State hasn't changed, just update reference
        gameState = data;
      }
      if (finishAnim) finishAnim();   // swap ghosts for the freshly rendered real cards
    }
  } finally {
    _wsProcessing = false;
  }
}

// ── Game actions ───────────────────────────────────────────────────────────
async function nextMove() {
  const resp = await fetch(`/api/rooms/${currentRoomId}/step`, { method: 'POST' });
  if (!resp.ok) {
    const err = await resp.json();
    console.error(err.detail || 'Error');
  }
  // State update delivered via WebSocket broadcast
}

async function playCard(cardIdx) {
  const body = { card_idx: cardIdx };
  if (myPlayerId) body.player_id = myPlayerId;
  const resp = await fetch(`/api/rooms/${currentRoomId}/play`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  });
  if (!resp.ok) {
    const err = await resp.json();
    console.error(err.detail || 'Invalid move');
    return false;
  }
  return true;
  // State update (including capture_options if needed) delivered via WebSocket
}

function showCaptureOptions(options) {
  const container = document.getElementById('capture-options');
  container.innerHTML = '';
  options.forEach((cards, idx) => {
    const btn = document.createElement('div');
    btn.className = 'capture-opt';
    cards.forEach(card => btn.appendChild(makeCard(card, false, false)));
    btn.onclick = () => chooseCapture(idx);
    container.appendChild(btn);
  });
  document.getElementById('capture-modal').classList.add('visible');
}

async function chooseCapture(optionIdx) {
  document.getElementById('capture-modal').classList.remove('visible');
  const body = { option_idx: optionIdx };
  if (myPlayerId) body.player_id = myPlayerId;
  await fetch(`/api/rooms/${currentRoomId}/choose_capture`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  });
  // State update delivered via WebSocket
}

async function toggleHand(seat) {
  await fetch(`/api/rooms/${currentRoomId}/toggle_hand`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ seat })
  });
  // State update delivered via WebSocket
}

// ── Rendering ──────────────────────────────────────────────────────────────
function makeCard(card, isValid, isPlayed) {
  const el = document.createElement('div');
  el.className = `card ${card.color}`;
  el.dataset.cardIdx    = card.idx;
  el.dataset.cardSuit   = card.suit;
  el.dataset.cardValue  = card.value;
  el.dataset.cardColor  = card.color;
  el.dataset.cardSymbol = card.symbol;
  if (isValid) el.classList.add('valid');
  if (isPlayed) el.classList.add('just-played');

  const label = VALUE_LABELS[card.value] || String(card.value);
  el.style.backgroundImage = `url("${cardFaceUrl(card)}")`;

  if (isValid) {
    el.onclick = () => { if (!_suppressClick && !pendingThrow) playCard(card.idx); };
    el.title = `Play ${label} di ${card.suit}`;
  }
  return el;
}

function makeCardBack() {
  const el = document.createElement('div');
  el.className = 'card card-back';
  return el;
}

function renderHand(containerId, cards, validSet, isHorizontal) {
  const el = document.getElementById(containerId);
  // FLIP: remember where the cards are, so the remaining ones glide into place after a card leaves
  const before = new Map();
  el.querySelectorAll('[data-card-idx]').forEach(c => before.set(c.dataset.cardIdx, c.getBoundingClientRect()));
  el.innerHTML = '';
  if (cards === null) return;
  cards.forEach(card => {
    const isValid = validSet.has(card.idx);
    const isPlayed = card.idx === lastPlayedIdx;
    el.appendChild(makeCard(card, isValid, isPlayed));
  });
  if (before.size > cards.length) {
    const moved = [];
    el.querySelectorAll('[data-card-idx]').forEach(c => {
      const o = before.get(c.dataset.cardIdx);
      if (!o) return;
      const n = c.getBoundingClientRect();
      const dx = o.left - n.left, dy = o.top - n.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      c.style.transition = 'none';
      c.style.transform = `translate(${dx}px, ${dy}px)`;
      moved.push(c);
    });
    if (moved.length) {
      requestAnimationFrame(() => requestAnimationFrame(() => moved.forEach(c => {
        c.style.transition = 'transform 160ms ease-out';
        c.style.transform = '';
      })));
    }
  }
}

// Helper: count denari cards in taken pile
function countDenari(taken, team) {
  if (!taken || !taken[team]) return 0;
  return taken[team].filter(c => c.suit === 'denari').length;
}

function renderState() {
  if (!gameState) return;
  const gs = gameState;

  // Room badge: update seat info once identified
  const badge = document.getElementById('room-badge');
  if (badge && currentRoomId && badge.style.display !== 'none') {
    const seatLabel = gs.my_seat !== null && gs.my_seat !== undefined
      ? `  P${gs.my_seat}` : '  Watching';
    const ev = gs.eval ? `  EVAL game ${gs.eval.game_idx + 1}${gs.eval.mirror ? ' (mirrored)' : ''}` : '';
    const lvl = gs.level && gs.level.level && AI_LEVELS[gs.level.level] ? `  ${AI_LEVELS[gs.level.level].label}` : '';
    badge.textContent = window.SCOPONE_OFFLINE
      ? `${lvl.trim() || 'Offline'}${seatLabel}`
      : `Room: ${currentRoomId}${seatLabel}${ev}${lvl}`;
  }
  document.body.classList.toggle('eval-mode', !!gs.eval);

  // Scores - only update if changed
  const s0 = gs.game_scores['0'] ?? 0;
  const s1 = gs.game_scores['1'] ?? 0;
  const scoresKey = `${s0}-${s1}`;
  if (_lastRendered.scores !== scoresKey) {
    _lastRendered.scores = scoresKey;
    const sc0 = document.getElementById('score-t0');
    const sc1 = document.getElementById('score-t1');
    sc0.textContent = s0;
    sc1.textContent = s1;
    sc0.className = 'score-chip' + (s0 > s1 ? ' winning' : '');
    sc1.className = 'score-chip' + (s1 > s0 ? ' winning' : '');
  }

  // Hand indicator - only update if changed
  const handText = `Hand ${Math.min(gs.hand_number + 1, 4)}/4`;
  if (_lastRendered.handIndicator !== handText) {
    _lastRendered.handIndicator = handText;
    document.getElementById('hand-indicator').textContent = handText;
  }

  // Team stats in topbar - only update if changed
  const takenCounts = gs.taken_counts || {};
  const scope = gs.scope || {};
  const dc = gs.denari_counts || {};
  const denari0 = dc[0] ?? (gs.taken ? countDenari(gs.taken, 0) : 0);
  const denari1 = dc[1] ?? (gs.taken ? countDenari(gs.taken, 1) : 0);
  const statsKey = `${takenCounts[0]}-${denari0}-${scope[0]}-${takenCounts[1]}-${denari1}-${scope[1]}`;
  if (_lastRendered.stats !== statsKey) {
    _lastRendered.stats = statsKey;
    [[0, denari0], [1, denari1]].forEach(([t, d]) => {
      document.getElementById(`c-t${t}`).textContent = takenCounts[t] ?? 0;
      document.getElementById(`d-t${t}`).textContent = d;
      document.getElementById(`sc-t${t}`).textContent = scope[t] ?? 0;
    });

    // Also update individual taken displays (for desktop)
    [0,1,2,3].forEach(slot => {
      const team = slotToActual(slot) % 2;
      const el = document.getElementById(`taken-${slot}`);
      if (el) el.textContent = `${takenCounts[team] ?? 0} taken · ${scope[team] ?? 0} scope`;
    });
  }

  // Active seat highlight - only update if changed
  if (_lastRendered.currentPlayer !== gs.current_player) {
    _lastRendered.currentPlayer = gs.current_player;
    [0,1,2,3].forEach(slot => {
      const panel = document.getElementById(`seat-${slot}`);
      panel.classList.toggle('active-seat', slotToActual(slot) === gs.current_player);
    });
  }

  // Player labels and team badges — update when view seat changes
  const viewSeatKey = String(_viewSeat());
  if (_lastRendered.viewSeat !== viewSeatKey) {
    _lastRendered.viewSeat = viewSeatKey;
    _lastRendered.currentPlayer = null;
    _lastRendered.visibleHands = null;
    _lastRendered.stats = null;
    _lastRendered.hands = {};
    [0,1,2,3].forEach(slot => {
      const actual = slotToActual(slot);
      const team = actual % 2;
      const labelEl = document.getElementById(`player-label-${slot}`);
      const badgeEl = document.getElementById(`team-badge-${slot}`);
      if (labelEl) labelEl.textContent = `P${actual}`;
      if (badgeEl) { badgeEl.textContent = `T${team}`; badgeEl.className = `team-badge team${team}`; }
    });
  }

  // Eye button — only update if visibility changed
  const visibleKey = JSON.stringify(gs.visible_hands);
  if (_lastRendered.visibleHands !== visibleKey) {
    _lastRendered.visibleHands = visibleKey;
    const visible = new Set(gs.visible_hands);
    const isWatchMode = gs.human_seats.length === 0;
    [0,1,2,3].forEach(slot => {
      const actual = slotToActual(slot);
      const btn = document.getElementById(`eye-${slot}`);
      const canToggle = isWatchMode;
      btn.style.display = canToggle ? '' : 'none';
      btn.classList.toggle('on', visible.has(actual));
      btn.textContent = visible.has(actual) ? '👁' : '🙈';
    });
  }

  document.getElementById('seat-0').classList.toggle('my-turn', canPlayCurrentSeat(gs));

  // Hands - only re-render if hands changed
  const validSet = canPlayCurrentSeat(gs) ? new Set(gs.valid_card_indices) : new Set();
  // Sort valid indices for consistent cache key
  const validIndices = Array.from(validSet).sort((a, b) => a - b).join(',');

  [0,1,2,3].forEach(slot => {
    const s = slotToActual(slot);
    const handKey = JSON.stringify(gs.hands[String(s)]) + '-' + validIndices + '-' + gs.current_player;
    if (_lastRendered.hands[slot] !== handKey) {
      _lastRendered.hands[slot] = handKey;
      const isHorizontal = slot === 0 || slot === 2;

      if (gs.hands[String(s)] === null) {
        // Fill hidden hands with card backs
        const el = document.getElementById(`hand-${slot}`);
        el.innerHTML = '';
        const count = gs.hand_sizes?.[String(s)] ?? 0;
        for (let i = 0; i < count; i++) el.appendChild(makeCardBack());
      } else {
        renderHand(`hand-${slot}`, gs.hands[String(s)], validSet, isHorizontal);
      }
    }
  });

  // Table
  const tableEl = document.getElementById('table-cards');
  const emptyEl = document.getElementById('table-empty');

  // Clear position state at the start of each new hand
  if (gs.hand_number !== _lastHandNumber) {
    _lastHandNumber = gs.hand_number;
    Object.keys(tableCardPositions).forEach(k => delete tableCardPositions[k]);
    tableZCounter = 1;
  }

  tableEl.innerHTML = '';
  if (gs.table.length === 0) {
    emptyEl.style.display = '';
  } else {
    emptyEl.style.display = 'none';
    const tcRect = tableEl.getBoundingClientRect();
    gs.table.forEach(card => {
      // Assign a position if none exists yet (e.g. after page refresh)
      if (!tableCardPositions[card.idx]) {
        const spot = computeLandingSpot(actualToSlot(gs.current_player ?? 0), tcRect.width > 0 ? tcRect : { width: 300, height: 300 });
        tableCardPositions[card.idx] = { ...spot, z: tableZCounter++ };
      }
      const pos = tableCardPositions[card.idx];
      const el = makeCard(card, false, false);
      el.style.transform = _tablePose(pos);
      el.style.zIndex = pos.z;
      tableEl.appendChild(el);
    });
  }

  _tableDims = _tableDimsNow();
  renderPiles();

  // If capture options are pending, re-show the modal (e.g. after page refresh)
  if (gs.capture_options && gs.capture_options.length > 1) {
    showCaptureOptions(gs.capture_options);
  }

  // Move log
  updateLog(gs);

  // Show breakdown popup if hand just ended
  if (gs.last_hand_breakdown) {
    showBreakdown(gs.last_hand_breakdown, gs.hand_number, gs.game_scores);
  }
}

// ── Table layout helpers ───────────────────────────────────────────────────

// Assign a random landing position (in #table-cards-relative px) for a card
// thrown by the given seat. Returns {x, y, rot}.
function computeLandingSpot(seat, rect) {
  const W = rect.width, H = rect.height;

  // Get actual table card size
  const { width: cW, height: cH } = _getCardSize();
  const mg = 6;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // Zones cover ~70% of the table biased toward the player's edge, so they overlap
  // in the middle (fulfilling the "radius bigger than half the table" spec).
  // Ranges are clamped so the card stays fully inside the table even on small screens.
  const xFull = [mg, W - cW - mg];
  const yFull = [mg, H - cH - mg];
  const yLo   = [Math.max(mg, H * 0.28), H - cH - mg];        // lower 72%
  const yHi   = [mg, Math.min(H - cH - mg, H * 0.72 - cH)];  // upper 72%
  const xLo   = [mg, Math.min(W - cW - mg, W * 0.72 - cW)];  // left 72%
  const xHi   = [Math.max(mg, W * 0.28), W - cW - mg];        // right 72%

  let [x0, x1] = xFull, [y0, y1] = yFull;
  switch (seat) {
    case 0: [x0, x1] = xFull; [y0, y1] = yLo;  break; // bottom
    case 2: [x0, x1] = xFull; [y0, y1] = yHi;  break; // top
    case 1: [x0, x1] = xLo;   [y0, y1] = yFull; break; // left
    case 3: [x0, x1] = xHi;   [y0, y1] = yFull; break; // right
  }

  // Guard against degenerate ranges (very small table)
  if (x1 <= x0) x1 = x0 + 1;
  if (y1 <= y0) y1 = y0 + 1;

  return {
    x: Math.max(mg, Math.min(W - cW - mg, rnd(x0, x1))),
    y: Math.max(mg, Math.min(H - cH - mg, rnd(y0, y1))),
    rot: (Math.random() - 0.5) * 36,
  };
}

// ── Animation system ───────────────────────────────────────────────────────
// Every moving card is a "ghost": a real card element of exactly the same size as all other cards
// (CSS var --cw), moved only with transform (GPU-composited), never resized. A drawn hand carries the
// card, gathers captured cards, pushes overlapping cards apart; a small broom sweeps the table on a scopa.

const _sleep = ms => new Promise(r => setTimeout(r, ms));

function _centerOf(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Actual card dimensions from CSS (responsive + user setting); cached until the layout changes
let _cardSizeCache = null;
function _getCardSize() {
  if (!_cardSizeCache) {
    const temp = document.createElement('div');
    temp.className = 'card';
    temp.style.visibility = 'hidden';
    temp.style.position = 'absolute';
    document.body.appendChild(temp);
    const rect = temp.getBoundingClientRect();
    document.body.removeChild(temp);
    _cardSizeCache = { width: rect.width || 72, height: rect.height || 104 };
  }
  return _cardSizeCache;
}

function _tablePose(pos) {
  return `translate(${pos.x}px, ${pos.y}px) rotate(${pos.rot}deg)`;
}

// Pose of any ghost (card, hand, broom): centre in viewport px + rotation
function _setPose(el, p) {
  el._p = p;
  el.style.transform = `translate3d(${p.cx - el._w / 2}px, ${p.cy - el._h / 2}px, 0) rotate(${p.rot}deg)`;
}

function _makeGhost(card, cx, cy, rot = 0) {
  const { width, height } = _getCardSize();
  const el = makeCard(card, false, false);
  el.classList.add('ghost');
  el._w = width; el._h = height;
  _setPose(el, { cx, cy, rot });
  return el;
}

// Glide a ghost with a CSS transition. fadeDelay: start fading to `opacity` only after that many ms.
function _go(el, cx, cy, ms, { opacity, easing = 'ease-in-out', rot, delay = 0, fadeDelay = 0 } = {}) {
  let t = `transform ${ms}ms ${easing} ${delay}ms`;
  if (opacity !== undefined) {
    t += `, opacity ${Math.max(ms - fadeDelay, 1)}ms ${easing} ${delay + fadeDelay}ms`;
    el.style.opacity = String(opacity);
  }
  el.style.transition = t;
  _setPose(el, { cx, cy, rot: rot !== undefined ? rot : el._p.rot });
}

// ── The hand ─────────────────────────────────────────────────────────────
const OUT = { 0: [0, 1], 1: [-1, 0], 2: [0, -1], 3: [1, 0] };          // direction from the table toward each seat
const HAND_ANGLE = { 0: 0, 1: 90, 2: 180, 3: -90 };
const HAND_SVG = `<svg viewBox="0 0 60 86" xmlns="http://www.w3.org/2000/svg" fill="#f3cda4" stroke="#b07f55" stroke-width="1.6" stroke-linejoin="round">
  <rect x="9"  y="14" width="10" height="38" rx="5"/>
  <rect x="20" y="5"  width="10" height="44" rx="5"/>
  <rect x="31" y="9"  width="10" height="42" rx="5"/>
  <rect x="42" y="18" width="9"  height="34" rx="4.5"/>
  <path d="M9 46 H51 V66 Q51 82 33 84 H27 Q9 82 9 66 Z"/>
  <path d="M10 56 Q-2 46 4 36 Q8 32 12 40 L16 50 Z"/>
</svg>`;
const BROOM_SVG = `<svg viewBox="0 0 40 90" xmlns="http://www.w3.org/2000/svg" stroke-linejoin="round">
  <rect x="17" y="0" width="6" height="52" rx="3" fill="#8a5a2b" stroke="#5c3a18" stroke-width="1.2"/>
  <path d="M10 50 H30 L38 88 H2 Z" fill="#e2b84a" stroke="#9c7a1e" stroke-width="1.4"/>
  <path d="M10 56 L8 86 M16 56 L15 86 M22 56 L22 86 M28 56 L29 86 M34 60 L35 86" stroke="#9c7a1e" stroke-width="1" fill="none"/>
  <rect x="9" y="48" width="22" height="6" rx="2" fill="#b3402f" stroke="#7a2a1e" stroke-width="1"/>
</svg>`;

function _makeHand(seat) {
  const { width } = _getCardSize();
  const el = document.createElement('div');
  el.className = 'ghost-hand';
  el.innerHTML = HAND_SVG;
  el._w = width * 0.95; el._h = width * 1.36;
  el.style.width = el._w + 'px'; el.style.height = el._h + 'px';
  el._seat = seat;
  return el;
}

// Where the hand sits relative to the card it holds (fingertips on the card's middle, wrist toward the seat)
function _handOffset(seat, hand) {
  const { height: cH } = _getCardSize();
  const d = hand._h / 2 - cH * 0.12;
  return { x: OUT[seat][0] * d, y: OUT[seat][1] * d };
}

function _placeHand(hand, cx, cy) {
  const o = _handOffset(hand._seat, hand);
  _setPose(hand, { cx: cx + o.x, cy: cy + o.y, rot: HAND_ANGLE[hand._seat] });
}

function _goHand(hand, cx, cy, ms, opts = {}) {
  const o = _handOffset(hand._seat, hand);
  _go(hand, cx + o.x, cy + o.y, ms, { ...opts, rot: HAND_ANGLE[hand._seat] });
}

const _ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;   // easeInOutCubic

// The hand carries the card along a gentle curve; the card turns to its landing tilt on the way
function _carry(card, hand, from, to, finalRot, durationMs) {
  return new Promise(resolve => {
    const start = performance.now();
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const bulge = dist * 0.09 * (Math.random() < 0.5 ? 1 : -1);
    const px = -dy / dist, py = dx / dist;
    card.style.transition = 'none'; hand.style.transition = 'none';
    function frame(now) {
      const t = Math.min((now - start) / durationMs, 1);
      const e = _ease(t);
      const b = Math.sin(Math.PI * e) * bulge;
      const cx = from.x + dx * e + px * b, cy = from.y + dy * e + py * b;
      _setPose(card, { cx, cy, rot: finalRot * e });
      _placeHand(hand, cx, cy);
      if (t < 1) requestAnimationFrame(frame); else resolve();
    }
    requestAnimationFrame(frame);
  });
}

// Card touches down: its shadow shrinks (no size change)
function _settle(card) {
  card.style.transition = 'box-shadow 180ms ease-out';
  card.style.boxShadow = '1px 2px 5px rgba(0,0,0,0.35)';
}

// The hand lets go and withdraws toward its seat
async function _handAway(hand, seat) {
  const { width: cW } = _getCardSize();
  const p = hand._p;
  _go(hand, p.cx + OUT[seat][0] * cW * 1.1, p.cy + OUT[seat][1] * cW * 1.1, 260, { opacity: 0, easing: 'ease-in', fadeDelay: 60 });
  await _sleep(270);
}

// New card landed on top of others: the hand pushes the overlapped cards aside
async function _pushApart(seat, newCardIdx, ghost, hand) {
  const newPos = tableCardPositions[newCardIdx];
  if (!newPos) return;
  const tableCardsEl = document.getElementById('table-cards');
  const tcRect = tableCardsEl.getBoundingClientRect();
  const { width: cW, height: cH } = _getCardSize();
  const mg = 4;
  const nc = { x: newPos.x + cW / 2, y: newPos.y + cH / 2 };

  const overlaps = [];
  for (const [idxStr, pos] of Object.entries(tableCardPositions)) {
    const idx = parseInt(idxStr);
    if (idx === newCardIdx) continue;
    const c = { x: pos.x + cW / 2, y: pos.y + cH / 2 };
    if (Math.hypot(nc.x - c.x, nc.y - c.y) < cW * 0.6) overlaps.push({ idx, pos, center: c });
  }
  if (overlaps.length === 0) return;

  const clampX = x => Math.max(mg, Math.min(x, tcRect.width - cW - mg));
  const clampY = y => Math.max(mg, Math.min(y, tcRect.height - cH - mg));
  const NUDGE = cW * 0.8, T = 320, ease = 'cubic-bezier(0.22, 0.7, 0.3, 1)';
  let sx = 0, sy = 0;

  overlaps.forEach(({ idx, pos, center }) => {
    let dx = center.x - nc.x, dy = center.y - nc.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) { dx = OUT[seat][0] * -1 || 1; dy = OUT[seat][1] * -1; }   // dead centre: push away from the player
    const n = Math.hypot(dx, dy) || 1;
    dx /= n; dy /= n; sx += dx; sy += dy;
    tableCardPositions[idx] = {
      ...pos, x: clampX(pos.x + dx * NUDGE), y: clampY(pos.y + dy * NUDGE),
      rot: pos.rot + (Math.random() - 0.5) * 14,
    };
    const el = tableCardsEl.querySelector(`[data-card-idx="${idx}"]`);
    if (el) {
      el.style.transition = `transform ${T}ms ${ease}`;
      el.style.transform = _tablePose(tableCardPositions[idx]);
    }
  });

  // The hand drags the new card a little along with the push
  const sn = Math.hypot(sx, sy) || 1;
  const nx = clampX(newPos.x + (sx / sn) * NUDGE * 0.35), ny = clampY(newPos.y + (sy / sn) * NUDGE * 0.35);
  tableCardPositions[newCardIdx] = { ...newPos, x: nx, y: ny };
  const gc = { x: tcRect.left + nx + cW / 2, y: tcRect.top + ny + cH / 2 };
  _go(ghost, gc.x, gc.y, T, { easing: ease });
  if (hand) _goHand(hand, gc.x, gc.y, T, { easing: ease });
  await _sleep(T + 30);
}

// ── Taken-card piles (one per team) ───────────────────────────────────────
// A team's pile sits in a free corner near the first of its players that took something: never over a hand,
// a seat tag, a floating button or the table cards. Newly taken cards land on it a little scattered; the next
// time a member of that team takes cards, or anyone taps the pile, it is squared up into a neat stack.
const PILE_MAX = 14;
const PILE_SCALE = 0.75;         // pile cards are drawn smaller than hand cards (must match --w in .pile .card)
const PILE_ROT = 8;              // max |rotation| of a loose pile card, degrees
const PILE_JITTER = 0.06;        // max spread of loose pile cards, in card widths
const pileState = { hand: -1, 0: { seat: null, items: [], nodes: [] }, 1: { seat: null, items: [], nodes: [] } };
const _pileSpotCache = {};       // team -> { key, spot }

// Area a pile may cover, relative to its centre: worst case of rotation, jitter and the tidy stack's drift
function _pileFootprint() {
  const { width: cW } = _getCardSize();
  const w = cW * PILE_SCALE, h = w * CARD_RATIO, a = PILE_ROT * Math.PI / 180;
  const hw = (w * Math.cos(a) + h * Math.sin(a)) / 2 + cW * PILE_JITTER / 2 + 5;
  const hh = (h * Math.cos(a) + w * Math.sin(a)) / 2 + cW * PILE_JITTER / 2 + 6;
  const count = settings.pileCounts ? 20 : 0;  // the count badge sits under the pile
  return { l: -hw, r: hw, t: -hh, b: hh + count };
}

// Can the other players' hands be shown face up (watch mode, or revealed)? Face-up hands fan out wider.
function _othersMayShow() {
  const gs = gameState;
  if (!gs || gs.human_seats.length === 0) return true;
  return [1, 2, 3].some(slot => gs.hands?.[String(slotToActual(slot))]?.length > 0);
}

// What a pile must stay clear of, in board coordinates. Hands are taken at their largest (10 cards, and face up
// when they may be shown) so a pile never ends up under a hand that grows later.
function _pileObstacles(b, faceUp) {
  const { width: cW, height: cH } = _getCardSize();
  const rel = el => { const r = el.getBoundingClientRect(); return { l: r.left - b.left, t: r.top - b.top, r: r.right - b.left, b: r.bottom - b.top }; };
  const pad = (r, p) => ({ l: r.l - p, t: r.t - p, r: r.r + p, b: r.b + p });
  const W = b.width, H = b.height, obs = [];
  const tagH = id => { const t = document.querySelector(`#seat-${id} .seat-tag`); return t ? t.getBoundingClientRect().height + 4 : 22; };

  const bottomW = Math.min(W, 10 * cW + 9 * 6 + 12);                       // own hand: one row, up to 6px gaps
  obs.push({ l: (W - bottomW) / 2, r: (W + bottomW) / 2, t: H - 8 - cH, b: H });     // (seat tags: from the DOM below)
  const topW = cW * (1 + 9 * (faceUp ? 0.55 : 0.28));                      // top hand: fanned (see #seat-2 CSS)
  obs.push({ l: (W - topW) / 2, r: (W + topW) / 2, t: 0, b: 8 + cH });
  const sideH = cH * (1 + 9 * (faceUp ? 0.45 : 0.2));                      // side hands: fanned columns (#seat-1/3)
  [1, 3].forEach(s => {
    const panel = document.getElementById(`seat-${s}`);
    if (!panel) return;
    const r = rel(panel), cx = (r.l + r.r) / 2;
    const tag = document.querySelector(`#seat-${s} .seat-tag`);
    const tagW = tag ? tag.getBoundingClientRect().width : cW;
    const half = Math.max(cW, tagW) / 2;
    obs.push({ l: cx - half, r: cx + half, t: H / 2 - sideH / 2, b: H / 2 + sideH / 2 + tagH(s) });
  });
  document.querySelectorAll('#seat-0 .seat-tag, #seat-1 .seat-tag, #seat-2 .seat-tag, #seat-3 .seat-tag, #board .float-btn')
    .forEach(el => { if (el.offsetParent) obs.push(pad(rel(el), 4)); });
  const tc = document.getElementById('table-cards');
  if (tc) obs.push({ ...rel(tc), w: 1 });                                  // the playing field: covering it is the lesser evil
  const log = document.getElementById('move-log');
  if (log && log.children.length) {                                        // last-moves row, room for 2 long chips
    const r = rel(log.children[0]), cy = (r.t + r.b) / 2;
    obs.push({ l: W / 2 - 150, r: W / 2 + 150, t: cy - 13, b: cy + 13, w: 2 });  // only translucent text: a soft limit
  }
  return obs;
}

// Centre of a team's pile in board coordinates: the free spot nearest to the corner that belongs to `slot`.
// If nothing is fully free (tiny screens), the spot that overlaps the least, hands counting most.
function _pileSpot(slot, team, b) {
  const { width: cW } = _getCardSize();
  const W = b.width, H = b.height;
  const other = team === 1 && pileState[0].seat !== null ? _pileSpotCache[0]?.spot : null;
  const faceUp = _othersMayShow();
  const key = [slot, W.toFixed(0), H.toFixed(0), cW.toFixed(1), settings.pileCounts, faceUp, other ? `${other.x},${other.y}` : ''].join('|');
  const cached = _pileSpotCache[team];
  if (cached && cached.key === key) return cached.spot;

  const fp = _pileFootprint();
  const obs = _pileObstacles(b, faceUp);
  if (other) obs.push({ l: other.x + fp.l - 6, r: other.x + fp.r + 6, t: other.y + fp.t - 6, b: other.y + fp.b + 6 });
  const corner = { 0: { x: W, y: H }, 1: { x: 0, y: H }, 2: { x: 0, y: 0 }, 3: { x: W, y: 0 } }[slot];
  const M = 4, step = 4;
  let best = null;
  for (let y = M - fp.t; y <= H - M - fp.b; y += step) {
    for (let x = M - fp.l; x <= W - M - fp.r; x += step) {
      let overlap = 0;
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i];
        const ix = Math.min(x + fp.r, o.r) - Math.max(x + fp.l, o.l);
        if (ix <= 0) continue;
        const iy = Math.min(y + fp.b, o.b) - Math.max(y + fp.t, o.t);
        if (iy <= 0) continue;
        overlap += ix * iy * (o.w ?? 4);
      }
      const score = overlap * 1000 + Math.hypot(x - corner.x, y - corner.y);
      if (!best || score < best.score) best = { x, y, score };
    }
  }
  const spot = best ? { x: best.x, y: best.y } : { x: W / 2, y: H / 2 };
  _pileSpotCache[team] = { key, spot };
  return spot;
}

// Centre of a team's pile in viewport coordinates
function pileCenter(slot, team) {
  const b = document.getElementById('board').getBoundingClientRect();
  const s = _pileSpot(slot, team, b);
  return { x: b.left + s.x, y: b.top + s.y };
}

function _pileTransform(it, i) {
  if (it.tidy) return `translate(${(-i * 0.7).toFixed(1)}px, ${(-i * 0.9).toFixed(1)}px) rotate(0deg)`;
  return `translate(calc(var(--cw) * ${it.dx.toFixed(3)}), calc(var(--cw) * ${it.dy.toFixed(3)})) rotate(${it.rot.toFixed(1)}deg)`;
}

function resetPiles() {
  pileState.hand = -1;
  [0, 1].forEach(t => {
    pileState[t].seat = null; pileState[t].items = []; pileState[t].nodes = [];
    const el = document.getElementById(`pile-${t}`);
    if (el) el.innerHTML = '<div class="pile-count"></div>';
  });
}

function renderPiles() {
  const gs = gameState;
  if (!gs) return;
  if (gs.hand_number !== pileState.hand) { resetPiles(); pileState.hand = gs.hand_number; }
  const b = document.getElementById('board').getBoundingClientRect();
  [0, 1].forEach(t => {
    const n = gs.taken_counts?.[t] ?? 0;
    const P = pileState[t];
    const el = document.getElementById(`pile-${t}`);
    const vis = Math.min(n, PILE_MAX);
    while (P.items.length < vis) P.items.push({ dx: (Math.random() - 0.5) * PILE_JITTER, dy: (Math.random() - 0.5) * PILE_JITTER, rot: (Math.random() - 0.5) * 2 * PILE_ROT, tidy: false, fresh: true });
    while (P.items.length > vis) { P.items.pop(); const nd = P.nodes.pop(); if (nd) nd.remove(); }
    if (n > 0 && P.seat === null) P.seat = t;          // e.g. after a reload: default to the team's first seat
    el.style.display = n > 0 ? 'block' : 'none';
    if (n <= 0) return;
    const c = pileCenter(actualToSlot(P.seat), t);
    el.style.left = (c.x - b.left) + 'px';
    el.style.top  = (c.y - b.top) + 'px';
    const countEl = el.querySelector('.pile-count');
    countEl.textContent = n;
    while (P.nodes.length < P.items.length) {
      const nd = makeCardBack();
      el.insertBefore(nd, countEl);
      P.nodes.push(nd);
    }
    P.items.forEach((it, i) => {
      const nd = P.nodes[i];
      nd.style.transform = _pileTransform(it, i);
      nd.style.zIndex = i;
      if (it.fresh) { it.fresh = false; nd.classList.add('fresh'); setTimeout(() => nd.classList.remove('fresh'), 260); }
    });
  });
}

// A member of the team touches the pile: it becomes one tidy stack
function tidyPile(t) {
  const P = pileState[t];
  P.items.forEach(it => { it.tidy = true; });
  P.items.forEach((it, i) => { if (P.nodes[i]) P.nodes[i].style.transform = _pileTransform(it, i); });
}

// Tapping or clicking a pile squares it up, with a small press so the touch is felt even on a tidy pile
[0, 1].forEach(t => {
  const el = document.getElementById(`pile-${t}`);
  if (!el) return;
  el.addEventListener('click', () => {
    tidyPile(t);
    el.classList.remove('pressed');
    void el.offsetWidth;                                   // restart the press animation
    el.classList.add('pressed');
  });
  el.addEventListener('animationend', e => { if (e.target === el) el.classList.remove('pressed'); });
});

// ── Dealing mini-game ─────────────────────────────────────────────────────
// With the "Dealing: Manual" setting, every new hand starts with the deal played out at a 3D table seen from your
// seat, with the other three players sitting around it. The server has already dealt (this is cosmetic, it never
// changes who holds which card); the browser holds back the new hand until the 40 cards have been thrown.
// When you are the dealer you flick each card from the deck to the next player, counter-clockwise, one at a time,
// choosing the arc (flat … lob) and the spin. There is no fixed division of the table: the zones grow out of where
// the cards land. Every point of the table belongs to the player whose cards (or seat, before their first card) are
// nearest, so the zones always cover the whole table and their borders move as the deal goes on: two cards of the
// same player far apart, with nobody else's in between, make that player's zone large. A card must land in its
// player's zone; otherwise, or if it flips over (it then shows its face), it stays there until you tap it and throw
// it again. You may also tap any card already dealt to pick it up and throw it again (e.g. to tighten a sprawling
// zone); that counts as dealing it again. At the end every player gets a score for how tightly their cards are
// grouped. When someone else deals, the throws play automatically.
//
// Physics (table coordinates = the board in px, height z in px): the card flies on a parabola set by speed and arc,
// spin curves its path and keeps it steady: without spin it wobbles more the longer it flies, and a spinning card
// also takes a harder or steeper landing before it turns over (it never flips because of the spin itself). It lands,
// losing more speed the steeper it comes down, and slides on the felt. It flips if it lands too fast, comes down too
// steep, wobbles too much, catches a card already there at speed, or hits the edge very hard.
// The same physics (and the same flick reading, _flickRelease) moves a card you flick onto the table during play,
// see _throwOnTable; there the card always lands face up.
// Spin comes from where you hold the card (see GRIP): the throw pulls the card by your finger, so holding it off
// its centre gives it a turn (grip offset × throw direction). The movement only sets direction and speed.
const DEAL = {
  TILT: 46,           // degrees the table tilts away from you (landscape / desktop)
  TILT_PORTRAIT: 30,  // less on a tall screen, so the table uses its height
  GAIN: 1.0,          // throw speed = pointer speed at release (in table px/s) × GAIN
  MIN_THROW: 260,     // px/s: slower than this the card is placed where it is let go, not thrown
  HOLD_RADIUS: 0.9,   // how far the held card follows the pointer from the deck, in card heights
  GRAVITY: 3400,      // px/s² for a 1000px board diagonal
  AIR_DRAG: 0.12,     // 1/s (a heavy card keeps its speed in the air)
  FRICTION: 2600,     // px/s² on the felt for a 1000px board diagonal
  PILE_FRICTION: 1.8, // friction multiplier while sliding over cards already dealt
  ARC_MIN: 6, ARC_MAX: 62, ARC_DEFAULT: 22,  // launch angle, degrees
  SPIN_STEADY: 0.35,  // a fast-spinning card takes up to 35% harder / steeper landings before it flips
  STEEP_FLIP: 52,     // degrees: coming down steeper than this lands the card on its edge
  CURVE: 0.05,        // how much spin bends the flight
  WOBBLE: 1.1,        // rad/s: how fast an unspun card starts to wobble in the air
  SPIN_STAB: 3.5,     // spin (rad/s) that halves the wobble
  WOBBLE_FLIP: 1.2,   // rad: wobbling more than this on landing flips the card
  ZONE_CELL: 4,       // px per cell of the zone map drawn on the felt
  RAIL_KEEP: 0.08,    // fraction of speed a card keeps bouncing off the table edge
  AUTO_GAP: 85,       // ms between automatic throws
  AUTO_ARC: 24,       // arc of the automatic throws
  SCORE_TIGHT: 0.3,   // a player's cards within this spread (rms, card widths) score 100…
  SCORE_LOOSE: 2.2,   // …and 0 from this spread on
  MISS_COST: 3,       // points off the deal score per card that had to be dealt again
};
const DEAL_BEST_KEY = 'scopone.dealBest';
const _dealCtl = { arc: DEAL.ARC_DEFAULT };   // the arc control (kept between deals)
let _deal = null;            // the deal in progress
let _dealtHandKey = null;    // room:hand already dealt (a reconnect must not deal it again)

// Should this state start a deal, and who throws? 'manual' (you deal), 'auto' (someone else deals) or null
function _dealModeFor(data) {
  if (settings.dealing !== 'manual' || !data || data.phase !== 'playing' || (data.plays_in_hand ?? 0) !== 0) return null;
  if (data.eval || !data.human_seats?.length || data.my_seat === null || data.my_seat === undefined) return null;
  const key = `${currentRoomId}:${data.hand_number}`;
  if (key === _dealtHandKey) return null;
  _dealtHandKey = key;
  return data.dealer === data.my_seat ? 'manual' : 'auto';
}

// Where each player's hand sits on the table (slot 0 = you, 1 = left, 2 = across, 3 = right)
function _dealHandSpots(W, H, cW, cH) {
  return { 0: { x: W / 2, y: H - 6 - cH / 2 }, 2: { x: W / 2, y: 6 + cH / 2 },
           1: { x: 6 + cW / 2, y: H / 2 }, 3: { x: W - 6 - cW / 2, y: H / 2 } };
}

// The spot in front of a player where their cards should land (before they have any)
function _dealSeed(d, slot) {
  const h = d.hands[slot], mx = d.W / 2 - h.x, my = d.H / 2 - h.y, ml = Math.hypot(mx, my) || 1;
  const k = d.cH * 1.1;
  return { x: h.x + mx / ml * k, y: h.y + my / ml * k };
}

// Centre of each player's cards so far (the spot in front of them before the first one): where automatic throws aim
function _dealZonesNow(d) {
  const z = {};
  [0, 1, 2, 3].forEach(slot => {
    const cs = d.done.filter(c => c.entry.slot === slot);
    if (cs.length) z[slot] = { x: cs.reduce((a, c) => a + c.x, 0) / cs.length, y: cs.reduce((a, c) => a + c.y, 0) / cs.length, n: cs.length };
    else { const q = _dealSeed(d, slot); z[slot] = { x: q.x, y: q.y, n: 0 }; }
  });
  return z;
}

// The points that define the zones: every card dealt so far, plus each player's seat spot
function _dealZonePoints(d) {
  const pts = [0, 1, 2, 3].map(slot => { const q = _dealSeed(d, slot); return { x: q.x, y: q.y, slot }; });
  d.done.forEach(c => pts.push({ x: c.x, y: c.y, slot: c.entry.slot }));
  return pts;
}

// Whose zone is a point in? The player owning the nearest of those points
function _dealOwner(pts, x, y) {
  let best = -1, bd = Infinity;
  for (const p of pts) { const dd = (p.x - x) ** 2 + (p.y - y) ** 2; if (dd < bd) { bd = dd; best = p.slot; } }
  return best;
}

function _dealJudge(d, x, y) { return { slot: _dealOwner(_dealZonePoints(d), x, y) }; }

// ── Physics ──
// How much the spin steadies the card: 1 without spin, up to 1 + SPIN_STEADY
function _spinSteady(c) { const w = Math.abs(c.w); return 1 + DEAL.SPIN_STEADY * w / (w + DEAL.SPIN_STAB); }

function _dealStep(c, dt, d, others) {
  const canFlip = !c.auto && !c.keepFace && !c.flip;
  const sp = Math.hypot(c.vx, c.vy);
  if (c.phase === 'air') {
    const k = Math.max(0, 1 - DEAL.AIR_DRAG * dt);
    c.vx *= k; c.vy *= k;
    c.t += dt;
    // Spin bends the flight; an unsteady card also veers as it wobbles
    c.wob = c.auto ? 0 : DEAL.WOBBLE * c.t / (1 + Math.abs(c.w) / DEAL.SPIN_STAB);
    const bend = DEAL.CURVE * c.w + (c.auto ? 0 : c.wob * Math.sin(c.wobF * c.t + c.wobP) * 0.35);
    const ax = -c.vy * bend, ay = c.vx * bend;
    c.vx += ax * dt; c.vy += ay * dt;
    c.x += c.vx * dt; c.y += c.vy * dt;
    c.vz -= d.gravity * dt; c.z += c.vz * dt;
    c.rot += c.w * dt;
    c.pitch = c.wob * Math.sin(c.wobF * c.t + c.wobP);
    if (c.z <= 0 && c.vz < 0) {                                       // touch down
      const vh = Math.hypot(c.vx, c.vy), steep = Math.atan2(-c.vz, vh) * 180 / Math.PI;
      c.z = 0; c.phase = 'slide';
      if (canFlip) {
        const steady = _spinSteady(c);
        if (vh > d.flipSpeed * steady) c.flip = 'speed';
        else if (steep > DEAL.STEEP_FLIP * steady && !c.railHit) c.flip = 'steep';   // (not when the edge stopped it)
        else if (c.wob > DEAL.WOBBLE_FLIP) c.flip = 'wobble';
      }
      const keep = Math.max(0.1, 0.8 - 0.7 * Math.sin(steep * Math.PI / 180));   // steeper: less slide
      c.vx *= keep; c.vy *= keep; c.w *= 0.5;
      c.pitch = 0;
    }
  } else {
    let fr = d.friction;
    if (!c.auto && others) {
      for (const o of others) {
        if (o === c || o.phase !== 'rest') continue;
        if (Math.hypot(o.x - c.x, o.y - c.y) < d.cW * 0.7) {
          if (!c.hitCard && canFlip && sp > d.flipSpeed * 0.6 * _spinSteady(c)) c.flip = 'trip';  // catches the edge of a card
          c.hitCard = true; fr *= DEAL.PILE_FRICTION; break;
        }
      }
    }
    const ns = Math.max(0, sp - fr * dt);
    if (sp > 0) { c.vx *= ns / sp; c.vy *= ns / sp; }
    c.x += c.vx * dt; c.y += c.vy * dt;
    c.w *= Math.max(0, 1 - 5 * dt); c.rot += c.w * dt;
    if (ns < 4) { c.vx = c.vy = 0; c.phase = 'rest'; }
  }
  // The table edge stops the card with hardly a bounce; only a very hard hit knocks it over. (Only a card moving
  // outward hits it: one thrown in from outside the table, as from your hand during play, flies in over it.)
  const mx = d.cW / 2, my = d.cH / 2;
  const rail = v => { if (canFlip && Math.abs(v) > d.flipSpeed * 1.15 * _spinSteady(c)) c.flip = 'rail'; c.railHit = true; c.w *= 0.3; return Math.abs(v) * DEAL.RAIL_KEEP; };
  if (c.x < mx && c.vx < 0) { c.x = mx; c.vx = rail(c.vx); }
  if (c.x > d.W - mx && c.vx > 0) { c.x = d.W - mx; c.vx = -rail(c.vx); }
  if (c.y < my && c.vy < 0) { c.y = my; c.vy = rail(c.vy); }
  if (c.y > d.H - my && c.vy > 0) { c.y = d.H - my; c.vy = -rail(c.vy); }
  return c.phase !== 'rest';
}

function _dealBody(x, y, vx, vy, arcDeg, spin, auto) {
  const v = Math.hypot(vx, vy), a = arcDeg * Math.PI / 180;
  return { x, y, vx: vx * Math.cos(a), vy: vy * Math.cos(a), z: 8, vz: v * Math.sin(a), w: spin, rot: 0, pitch: 0,
           t: 0, wob: 0, wobF: 9 + Math.random() * 6, wobP: Math.random() * Math.PI * 2, phase: 'air', auto };
}

// Throw a steady card at `speed` on an empty table: how far it goes, how fast it touches down
function _dealSimulate(speed, d, arc) {
  const c = _dealBody(1e8, 1e8, speed, 0, arc, 0, true);
  const free = { ...d, W: 1e9, H: 1e9 };
  let touchdown = null;
  for (let i = 0; i < 4000; i++) {
    const before = Math.hypot(c.vx, c.vy), wasAir = c.phase === 'air';
    if (!_dealStep(c, 1 / 120, free, null)) break;
    if (wasAir && c.phase !== 'air' && touchdown === null) touchdown = before;
  }
  return { dist: c.x - 1e8, touchdown: touchdown ?? speed };
}

function _dealSpeedFor(dist, d, arc) {
  let lo = 0, hi = 20000;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (_dealSimulate(m, d, arc).dist < dist) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// ── Rendering: 3D cards with a shadow on the felt ──
function _dealCardEl(entry) {
  const { width, height } = _getCardSize();
  const el = document.createElement('div');
  el.className = 'deal-card3d';
  el.innerHTML = '<div class="dface dback card card-back"></div><div class="dface dfront card deal-unknown">?</div>';
  const sh = document.createElement('div');
  sh.className = 'deal-shadow';
  el._w = width; el._h = height; el._entry = entry; el._shadow = sh;
  return el;
}

function _dealSetFace(c, card) {
  const front = c.el.querySelector('.dfront');
  if (!front || !card) return;
  const face = makeCard(card, false, false);
  face.classList.add('dface', 'dfront');
  front.replaceWith(face);
}

function _dealPose(c, now) {
  const el = c.el, w = el._w, h = el._h;
  let flip = 0;
  if (c.flipStart) flip = Math.min(180, ((now ?? performance.now()) - c.flipStart) / 320 * 180);
  el.style.transform = `translate3d(${(c.x - w / 2).toFixed(1)}px, ${(c.y - h / 2).toFixed(1)}px, ${(c.z + 0.5).toFixed(1)}px) ` +
    `rotateZ(${c.rot.toFixed(3)}rad) rotateX(${(c.pitch || 0).toFixed(3)}rad) rotateY(${flip.toFixed(1)}deg)`;
  const sh = el._shadow, k = Math.min(c.z / (_deal ? _deal.cH * 2 : 200), 1);
  sh.style.transform = `translate3d(${(c.x - w / 2 + c.z * 0.18).toFixed(1)}px, ${(c.y - h / 2 + c.z * 0.1).toFixed(1)}px, 0.2px) rotateZ(${c.rot.toFixed(3)}rad) scale(${(1 + k * 0.25).toFixed(3)})`;
  sh.style.opacity = (0.45 - k * 0.3).toFixed(2);
  return flip < 180 && c.flipStart;
}

// ── HUD and zones ──
function _dealHud(text) { const el = document.getElementById('deal-msg'); if (el) el.textContent = text; }

function _dealTarget(d) {
  return d.pending ? d.pending.entry.slot : d.next < d.order.length ? d.order[d.next].slot : null;
}

// Paint the zones on the felt: a light tint per team, the target player's zone in gold, lines on the borders
function _dealDrawZones() {
  const d = _deal;
  if (!d) return;
  const target = d.mode === 'manual' && !d.scored ? _dealTarget(d) : null;
  const key = `${d.done.length}|${target}|${d.done.length ? d.done[d.done.length - 1].x : 0}`;
  if (key === d.zoneKey) return;
  d.zoneKey = key;
  const cv = d.zoneCanvas, ctx = cv.getContext('2d'), cs = DEAL.ZONE_CELL;
  const nx = cv.width, ny = cv.height, pts = _dealZonePoints(d);
  const own = new Int8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) own[j * nx + i] = _dealOwner(pts, (i + 0.5) * cs, (j + 0.5) * cs);
  const fill = slot => slot === target ? 'rgba(255,215,0,0.20)' : d.slotTeam[slot] === 0 ? 'rgba(90,150,220,0.10)' : 'rgba(220,90,90,0.10)';
  ctx.clearRect(0, 0, nx, ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const o = own[j * nx + i];
    const edge = (i + 1 < nx && own[j * nx + i + 1] !== o) || (j + 1 < ny && own[(j + 1) * nx + i] !== o);
    ctx.fillStyle = edge ? 'rgba(255,255,255,0.45)' : fill(o);
    ctx.fillRect(i, j, 1, 1);
  }
}

function _dealUpdateHud() {
  const d = _deal;
  if (!d) return;
  const deckLeft = d.order.length - d.next;
  d.deckEl.querySelector('.deal-count').textContent = deckLeft;
  d.deckEl.style.visibility = deckLeft > 0 ? '' : 'hidden';
  _dealDrawZones();
  const btn = document.getElementById('deal-auto');
  btn.textContent = d.scored ? 'Continue ▶' : d.mode === 'manual' ? 'Deal the rest ⏩' : 'Skip ⏩';
  btn.style.display = d.scored || deckLeft > 0 || d.flying.size ? '' : 'none';
  document.getElementById('deal-controls').style.display = d.mode === 'manual' && !d.scored && !d.autoing ? '' : 'none';
  if (d.mode === 'manual' && !d.pending && !d.scored && d.next < d.order.length) {
    const s = d.order[d.next].slot;
    const who = s === 0 ? 'you' : `P${d.order[d.next].seat}`;
    _dealHud(`Card ${d.next + 1}/40 → ${who}` + (d.misses ? ` · dealt again: ${d.misses}` : ''));
  }
}

function _dealSyncControls() {
  const arc = document.getElementById('deal-arc');
  if (arc) { arc.value = _dealCtl.arc; document.getElementById('deal-arc-v').textContent = `${Math.round(_dealCtl.arc)}°`; }
}

// ── A thrown card stopped: is it in the right player's zone? ──
const _DEAL_FLIP_MSG = {
  speed: 'It flipped: thrown too hard',
  steep: 'It flipped: it came down too steep, lower the arc',
  wobble: 'It flipped: it wobbled in the air, hold it off-centre to spin it',
  trip: 'It flipped: it caught another card',
  rail: 'It flipped: it hit the edge of the table',
};

function _dealSettled(c) {
  const d = _deal;
  if (!d) return;
  d.flying.delete(c);
  const j = _dealJudge(d, c.x, c.y);
  if (c.auto || (!c.flip && j.slot === c.entry.slot)) {
    d.done.push(c);
    if (!c.auto) c.el.classList.add('dealt');           // can be tapped to pick it up and throw it again
    _dealMaybeFinish();
    return;
  }
  d.pending = c;
  d.misses++;
  c.el.classList.add('misplaced');
  if (c.flip) _dealReveal(c);
  const why = c.flip ? _DEAL_FLIP_MSG[c.flip] :
    j.slot === 0 ? 'It stopped short, in your zone' : `It landed in P${d.slotSeat[j.slot]}'s zone`;
  _dealHud(c.flip ? `${why}: it is shuffled back into the deck. Tap it to go on` : `${why}. Tap it to deal it again`);
  _dealUpdateHud();
}

// Turn a flipped card face up. A card seen while dealing is shuffled back into the deck: the server (which tells
// only the dealer, only during the deal) shows it and swaps it with a random card still to be dealt, so the next
// card off the deck may be another one, and your own cards may change
function _dealReveal(c) {
  const d = _deal;
  if (c.flipStart) return;
  c.flipStart = performance.now();
  d.anim.add(c);
  if (c.entry.card) _dealSetFace(c, c.entry.card);
  if (d.mode !== 'manual') return;
  fetch(`/api/rooms/${currentRoomId}/deal_reveal`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ player_id: myPlayerId, seat: c.entry.seat, index: c.entry.round }),
  }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
    if (_deal !== d || !j) return;
    if (j.card && !c.entry.card) _dealSetFace(c, j.card);
    if (j.dealt_hand) {
      // Your cards after the swap: the ones still in the deck may have changed
      for (const e of d.order) if (e.seat === d.slotSeat[0]) e.card = j.dealt_hand[e.round] || e.card;
    }
  });
}

// Tap a card that has to be dealt again: it goes back on the deck
function _dealRetrieve(e) {
  const d = _deal;
  const el = e.target.closest && e.target.closest('.deal-card3d');
  if (!d || !el || d.mode !== 'manual' || d.scored || d.autoing) return;
  let c;
  if (d.pending) {
    if (el !== d.pending.el) return;
    c = d.pending;
    d.pending = null;
    d.next--;                                        // the same card is next again
  } else {
    // A card already dealt: pick it up and throw it again before going on
    if (d.held || d.flying.size) return;
    c = d.done.find(x => x.el === el && !x.auto);
    if (!c) return;
    d.done.splice(d.done.indexOf(c), 1);
    d.misses++;
    const i = d.order.indexOf(c.entry);
    d.order.splice(i, 1);
    d.next--;
    d.order.splice(d.next, 0, c.entry);
    _dealHud('Picked up: throw it again');
  }
  e.preventDefault(); e.stopPropagation();
  d.anim.delete(c);
  c.el.style.transition = 'transform 280ms ease-in, opacity 280ms ease-in';
  c.flipStart = null;
  c.x = d.deck.x; c.y = d.deck.y; c.z = d.cH * 0.6; c.rot = 0; c.pitch = 0;
  _dealPose(c);
  c.el.style.opacity = '0.3';
  c.el._shadow.remove();
  setTimeout(() => c.el.remove(), 290);
  _dealUpdateHud();
}

function _dealLoop(t) {
  const d = _deal;
  if (!d) return;
  const dt = Math.min(0.033, Math.max(0, (t - (d.lastT || t)) / 1000));
  d.lastT = t;
  for (const c of [...d.flying]) {
    if (c.phase === 'held') continue;
    let moving = true;
    for (let i = 0; i < 4 && moving; i++) moving = _dealStep(c, dt / 4, d, d.done);
    if (c.flip && !c.flipStart) _dealReveal(c);     // it turns over as it lands, and shows its face
    _dealPose(c, t);
    if (!moving) _dealSettled(c);
  }
  for (const c of [...d.anim]) if (!_dealPose(c, t)) d.anim.delete(c);
  d.raf = requestAnimationFrame(_dealLoop);
}

function _dealLaunch(c, vx, vy, arc, spin) {
  const rot = c.rot;
  Object.assign(c, _dealBody(c.x, c.y, vx, vy, arc, spin, !!c.auto), { rot });
  c.el.style.transition = '';
  _deal.flying.add(c);
}

// Take the next card off the deck as a physics body
function _dealTakeCard() {
  const d = _deal;
  const entry = d.order[d.next++];
  const el = _dealCardEl(entry);
  d.table.appendChild(el._shadow);
  d.table.appendChild(el);
  if (entry.card) _dealSetFace({ el }, entry.card);
  const c = { entry, el, x: d.deck.x, y: d.deck.y, z: 4, vz: 0, vx: 0, vy: 0, rot: (Math.random() - 0.5) * 0.06, w: 0, pitch: 0, phase: 'held' };
  _dealPose(c);
  return c;
}

// An automatic throw to a spot in front of the player: always lands and never flips
function _dealAutoThrow() {
  const d = _deal;
  if (!d || d.next >= d.order.length) return;
  const c = _dealTakeCard();
  c.auto = true;
  const z = _dealZonesNow(d)[c.entry.slot];
  const spread = z.n ? d.cW * 0.35 : d.cW * 0.25;
  const tx = z.x + (Math.random() - 0.5) * spread, ty = z.y + (Math.random() - 0.5) * spread;
  const dx = tx - c.x, dy = ty - c.y, dist = Math.hypot(dx, dy) || 1;
  const v = _dealSpeedFor(dist, d, DEAL.AUTO_ARC);
  _dealLaunch(c, dx / dist * v, dy / dist * v, DEAL.AUTO_ARC, 0);
  _dealUpdateHud();
}

async function _dealAutoRest() {
  const d = _deal;
  d.autoing = true;
  if (d.pending) { d.pending.el._shadow.remove(); d.pending.el.remove(); d.anim.delete(d.pending); d.pending = null; d.next--; }
  _dealUpdateHud();
  while (_deal === d && d.next < d.order.length) {
    _dealAutoThrow();
    await _sleep(DEAL.AUTO_GAP);
  }
}

// Skip / Deal the rest / Continue
function dealAutoButton() {
  const d = _deal;
  if (!d) return;
  if (d.scored || d.mode === 'auto' || d.autoing) { _dealFinish(); return; }
  if (d.held) { _gripEnd(d.held.grip); d.held.el._shadow.remove(); d.held.el.remove(); d.next--; d.held = null; }
  _dealAutoRest();
}

function _dealMaybeFinish() {
  const d = _deal;
  _dealUpdateHud();
  if (d.done.length !== d.order.length) return;
  const manual = d.done.filter(c => !c.auto).length;
  if (d.mode === 'manual' && manual >= 8) setTimeout(() => { if (_deal === d) _dealShowScore(); }, 350);
  else setTimeout(() => { if (_deal === d) _dealFinish(); }, 450);
}

// How tightly each player's cards landed: rms distance from their centre, in card widths, mapped to 0-100.
// Only cards you threw yourself count; every card dealt again costs a few points off the total.
function _dealScore(d) {
  const players = {};
  [0, 1, 2, 3].forEach(slot => {
    const cs = d.done.filter(c => !c.auto && c.entry.slot === slot);
    if (cs.length < 2) return;
    const mx = cs.reduce((a, c) => a + c.x, 0) / cs.length, my = cs.reduce((a, c) => a + c.y, 0) / cs.length;
    const rms = Math.sqrt(cs.reduce((a, c) => a + (c.x - mx) ** 2 + (c.y - my) ** 2, 0) / cs.length) / d.cW;
    const score = Math.round(100 * Math.min(1, Math.max(0, (DEAL.SCORE_LOOSE - rms) / (DEAL.SCORE_LOOSE - DEAL.SCORE_TIGHT))));
    players[slot] = { score, x: mx, y: my };
  });
  const vals = Object.values(players).map(p => p.score);
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  return { players, total: Math.max(0, Math.round(avg - DEAL.MISS_COST * d.misses)), complete: d.done.every(c => !c.auto) };
}

function _dealShowScore() {
  const d = _deal;
  const sc = _dealScore(d);
  d.scored = true;
  Object.values(sc.players).forEach(p => {
    const b = document.createElement('div');
    b.className = 'deal-badge ' + (p.score >= 75 ? 'good' : p.score >= 40 ? 'ok' : 'bad');
    b.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, ${(d.cH * 0.5).toFixed(1)}px) rotateX(${-d.tilt}deg) translate(-50%, -50%)`;
    b.textContent = p.score;
    d.table.appendChild(b);
  });
  let best = 0;
  try { best = Number(localStorage.getItem(DEAL_BEST_KEY)) || 0; } catch (e) { /* storage unavailable */ }
  let tail;
  if (!sc.complete) tail = ' · partly auto-dealt, not a record';
  else if (sc.total > best) { tail = best ? ` · new best (was ${best})!` : ' · first record!'; try { localStorage.setItem(DEAL_BEST_KEY, String(sc.total)); } catch (e) { /* ignore */ } }
  else tail = ` · best ${best}`;
  _dealHud(`Deal score ${sc.total}/100` + (d.misses ? ` (${d.misses} dealt again)` : '') + tail);
  _dealUpdateHud();
}

function _dealTeardown(d) {
  cancelAnimationFrame(d.raf);
  window.removeEventListener('keydown', d.onKey);
  d.layer.classList.remove('active', 'leaving');
  d.layer.querySelector('.deal-scene').innerHTML = '';
  document.body.classList.remove('dealing');
  d.resolve();
}

// Fade the table out and give control back to the game
function _dealFinish() {
  const d = _deal;
  if (!d) return;
  _deal = null;
  d.layer.classList.add('leaving');
  setTimeout(() => _dealTeardown(d), 380);
}

// Leaving the game mid-deal
function _abortDeal() {
  const d = _deal;
  if (!d) return;
  _deal = null;
  _dealTeardown(d);
}

// ── Mapping the screen onto the tilted table: a homography from the projected table corners ──
function _homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let col = 0; col < 8; col++) {                       // Gaussian elimination with partial pivoting
    let piv = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]]; [b[col], b[piv]] = [b[piv], b[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let k = col; k < 8; k++) A[r][k] -= f * A[col][k];
      b[r] -= f * b[col];
    }
  }
  const h = b.map((v, i) => v / A[i][i]);
  return (x, y) => { const w = h[6] * x + h[7] * y + 1; return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w }; };
}

function _dealScreenToTable(d) {
  const pts = d.corners.map(el => { const r = el.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; });
  return _homography(pts, [[0, 0], [d.W, 0], [0, d.H], [d.W, d.H]]);
}

// ── Deck input: press on the deck where you want to hold the card, flick towards the player, let go ──
function _dealPointerDown(e) {
  const d = _deal;
  if (!d || d.mode !== 'manual' || d.autoing || d.scored || d.pending || d.held || d.flying.size || d.next >= d.order.length) return;
  e.preventDefault();
  d.deckEl.setPointerCapture(e.pointerId);
  d.map = _dealScreenToTable(d);
  const c = _dealTakeCard();
  c.z = d.cH * 0.35;
  d.held = c;
  const p = d.map(e.clientX, e.clientY);
  d.grab = { x: p.x, y: p.y, id: e.pointerId };
  d.samples = [{ t: e.timeStamp, x: p.x, y: p.y }];
  // Where on the top card you pressed is where you hold it
  const rx = Math.max(-d.cW / 2, Math.min(d.cW / 2, p.x - c.x)), ry = Math.max(-d.cH / 2, Math.min(d.cH / 2, p.y - c.y));
  c.grip = _gripStart({ el: c.el, rx, ry, cW: d.cW, cH: d.cH, rot: c.rot, x: c.x + rx, y: c.y + ry,
    onPose: (cx, cy, rot) => { c.x = cx; c.y = cy; c.rot = rot; _dealPose(c); } });
  _dealUpdateHud();
}

function _dealPointerMove(e) {
  const d = _deal;
  if (!d || !d.held || e.pointerId !== d.grab.id) return;
  e.preventDefault();
  const pts = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
  pts.forEach(q => { const p = d.map(q.clientX, q.clientY); d.samples.push({ t: q.timeStamp || e.timeStamp, x: p.x, y: p.y }); });
  const last = d.samples[d.samples.length - 1];
  while (d.samples.length > 2 && last.t - d.samples[0].t > 150) d.samples.shift();
  let ox = last.x - d.grab.x, oy = last.y - d.grab.y;
  const R = d.cH * DEAL.HOLD_RADIUS, len = Math.hypot(ox, oy);
  if (len > R) { ox *= R / len; oy *= R / len; }
  _gripMove(d.held.grip, d.grab.x + ox, d.grab.y + oy);   // your finger (the card swings around it)
}

function _dealPointerUp(e) {
  const d = _deal;
  if (!d || !d.held || e.pointerId !== d.grab.id) return;
  const c = d.held;
  d.held = null;
  _gripEnd(c.grip);
  if (e.type === 'pointercancel') { c.el._shadow.remove(); c.el.remove(); d.next--; _dealUpdateHud(); return; }
  const p = d.map(e.clientX, e.clientY);
  const last = d.samples[d.samples.length - 1];
  if (p.x !== last.x || p.y !== last.y) d.samples.push({ t: e.timeStamp, x: p.x, y: p.y });
  const f = _flickRelease(d.samples, e.timeStamp);
  if (!f.thrown) {
    Object.assign(c, { z: 0, vx: 0, vy: 0, w: 0, phase: 'slide', t: 0, wob: 0 });   // let go gently: placed where it is
    d.flying.add(c);
    return;
  }
  _dealLaunch(c, f.vx, f.vy, _dealCtl.arc, _gripSpin(c.grip, f.vx, f.vy));
  _hapticTick(8);
}

// ── Grip: where you hold a card sets its spin (deal and play) ──
// While you drag, the card hangs from your finger: moving it swings the card so its centre trails behind (a
// preview of the spin). When you throw, the pull at the grip point turns the card: spin = GRIP.SPIN × (grip offset
// × throw direction, in half card heights) × speed (per 1000 px/s). Held at the centre, or at the end facing away
// from (or toward) the throw: no spin. Held at a side: the most spin, clockwise or not depending on the side.
const GRIP = {
  SPIN: 5,           // rad/s per half card height of lever per 1000 px/s
  SPIN_CAP: 18,      // rad/s
  SWING_K: 6,        // how strongly moving the finger swings the card
  SWING_RET: 30,     // spring back to the angle it was picked up at (1/s²)
  SWING_DAMP: 14,    // damping (1/s)
  SWING_MAX: 0.45,   // rad
};

// g: { el (gets a dot at the grip), rx, ry (grip from the card centre, card's own frame, px), cW, cH,
//      rot (card angle, rad), x, y (finger), onPose(cx, cy, rot) }
function _gripStart(g) {
  Object.assign(g, { rot0: g.rot, theta: 0, omega: 0, vx: 0, vy: 0, px: g.x, py: g.y, last: performance.now(), live: true });
  const dot = document.createElement('span');
  dot.className = 'grip-dot';
  dot.style.left = `${(g.cW / 2 + g.rx).toFixed(1)}px`;
  dot.style.top = `${(g.cH / 2 + g.ry).toFixed(1)}px`;
  g.el.appendChild(dot);
  g.dot = dot;
  const frame = (now) => {
    if (!g.live || !g.el.isConnected) { g.live = false; return; }
    const dt = Math.min(0.033, Math.max(0.001, (now - g.last) / 1000));
    g.last = now;
    // Finger velocity, smoothed
    const k = Math.min(1, dt * 25);
    g.vx += ((g.x - g.px) / dt - g.vx) * k; g.vy += ((g.y - g.py) / dt - g.vy) * k;
    g.px = g.x; g.py = g.y;
    // From the finger to the card centre: d = -R(rot) r; moving the finger pulls the centre behind it
    const a = g.rot0 + g.theta, cs = Math.cos(a), sn = Math.sin(a);
    const dx = -(g.rx * cs - g.ry * sn), dy = -(g.rx * sn + g.ry * cs);
    const torque = -(dx * g.vy - dy * g.vx) / (g.cH * g.cH);
    g.omega += (GRIP.SWING_K * torque - GRIP.SWING_RET * g.theta - GRIP.SWING_DAMP * g.omega) * dt;
    g.theta = Math.max(-GRIP.SWING_MAX, Math.min(GRIP.SWING_MAX, g.theta + g.omega * dt));
    g.rot = g.rot0 + g.theta;
    const c2 = Math.cos(g.rot), s2 = Math.sin(g.rot);
    g.onPose(g.x - (g.rx * c2 - g.ry * s2), g.y - (g.rx * s2 + g.ry * c2), g.rot);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return g;
}

function _gripMove(g, x, y) { if (g) { g.x = x; g.y = y; } }

function _gripEnd(g) {
  if (!g) return;
  g.live = false;
  if (g.dot) { g.dot.remove(); g.dot = null; }
}

// Spin of a throw at (vx, vy) px/s by a card held at g
function _gripSpin(g, vx, vy) {
  const v = Math.hypot(vx, vy);
  if (!g || v < 1) return 0;
  const cs = Math.cos(g.rot), sn = Math.sin(g.rot);
  const wx = g.rx * cs - g.ry * sn, wy = g.rx * sn + g.ry * cs;     // grip offset on the table
  const lever = (wx * vy - wy * vx) / v / (g.cH / 2);
  const w = GRIP.SPIN * lever * v / 1000;
  return Math.max(-GRIP.SPIN_CAP, Math.min(GRIP.SPIN_CAP, w));
}

// Read a flick from pointer samples {t (ms), x, y (px)} when the pointer is let go at tRelease (used by the deal
// and by play). Velocity = the last 90ms of movement × GAIN; holding still for a moment before letting go, or moving
// slower than MIN_THROW, means no throw. (The spin comes from the grip, _gripSpin; the shape of the gesture is
// left free for future effects.)
function _flickRelease(samples, tRelease) {
  const end = samples[samples.length - 1];
  const recent = samples.filter(s => end.t - s.t <= 90);
  const a = recent[0];
  const dtS = Math.max((end.t - a.t) / 1000, 0.008);
  const vx = (end.x - a.x) / dtS * DEAL.GAIN, vy = (end.y - a.y) / dtS * DEAL.GAIN;
  const paused = tRelease - end.t > 110;
  const thrown = recent.length >= 2 && !paused && Math.hypot(vx, vy) >= DEAL.MIN_THROW;
  return { thrown, vx, vy };
}

// A card flicked onto the table during play: it flies with the deal's physics (arc and spin controls, curve, wobble,
// slide, table edge) inside the table area, but always lands face up. f = { vx, vy, spin }. Resolves when it rests.
function _throwOnTable(ghost, from, f, zone) {
  const { width: cW, height: cH } = _getCardSize();
  const W = zone.width, H = zone.height, diag = Math.hypot(W, H);
  const world = { W, H, cW, cH, gravity: DEAL.GRAVITY * diag / 1000, friction: DEAL.FRICTION * diag / 1000, flipSpeed: Infinity };
  const c = _dealBody(from.x - zone.left, from.y - zone.top, f.vx, f.vy, _dealCtl.arc, f.spin, false);
  c.keepFace = true;
  c.rot = (ghost._p.rot || 0) * Math.PI / 180;
  ghost.style.transition = 'none';
  return new Promise(resolve => {
    const t0 = performance.now();
    let last = t0;
    const frame = (now) => {
      const dt = Math.min(0.033, Math.max(0, (now - last) / 1000));
      last = now;
      let moving = true;
      for (let i = 0; i < 4 && moving; i++) moving = _dealStep(c, dt / 4, world, null);
      const p = { cx: zone.left + c.x, cy: zone.top + c.y, rot: c.rot * 180 / Math.PI };
      const lift = Math.min(c.z / (cH * 2), 1);
      ghost._p = p;
      ghost.style.transform = `perspective(${(cH * 8).toFixed(0)}px) translate3d(${p.cx - ghost._w / 2}px, ${p.cy - ghost._h / 2}px, 0) ` +
        `rotate(${p.rot}deg) rotateX(${(c.pitch || 0).toFixed(3)}rad) scale(${(1 + lift * 0.25).toFixed(3)})`;
      if (moving && now - t0 < 4000) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

function _hapticTick(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* not supported */ } }

// Arc from the keyboard (W/S)
function _dealKey(e) {
  const d = _deal;
  if (!d || d.mode !== 'manual' || e.target.closest?.('input, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 's') _dealCtl.arc = Math.min(DEAL.ARC_MAX, Math.max(DEAL.ARC_MIN, _dealCtl.arc + (k === 'w' ? 4 : -4)));
  else return;
  _dealSyncControls();
}

// ── The scene: table, players, deck ──
function _dealAvatar(slot, seat, team, isDealer, d) {
  const av = document.createElement('div');
  av.className = `deal-avatar av-t${team}` + (isDealer ? ' dealer' : '');
  av.innerHTML = `<div class="av-head"></div><div class="av-body"></div><div class="av-name">P${seat}${isDealer ? ' · deals' : ''}</div>`;
  const aw = d.cW * 1.9, ah = d.cW * 2.3;
  av.style.width = aw + 'px'; av.style.height = ah + 'px';
  const pos = { 1: { x: -aw * 0.35, y: d.H * 0.42 }, 2: { x: d.W / 2, y: -d.cH * 0.15 }, 3: { x: d.W + aw * 0.35, y: d.H * 0.42 } }[slot];
  av.style.transform = `translate3d(${(pos.x - aw / 2).toFixed(1)}px, ${(pos.y - ah).toFixed(1)}px, 0) rotateX(${-d.tilt}deg)`;
  return av;
}

// Fit the tilted table and the players inside the board
function _dealFit(d) {
  const scene = d.scene;
  scene.style.transform = 'none';
  const bb = d.layer.getBoundingClientRect();
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  [...d.corners, ...scene.querySelectorAll('.deal-avatar')].forEach(el => {
    const q = el.getBoundingClientRect();
    l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom);
  });
  const ctl = document.getElementById('deal-controls');
  const m = 8, top = 44;                                    // room for the message bar at the top…
  const bottom = d.mode === 'manual' && ctl ? ctl.offsetHeight + 14 : m;   // …and for the arc/spin controls
  const s = Math.min((bb.width - 2 * m) / (r - l), (bb.height - top - bottom) / (b - t));
  const tx = (bb.left + bb.width / 2) - ((l + r) / 2) * s, ty = (bb.bottom - bottom) - b * s;
  scene.style.transformOrigin = '0 0';
  scene.style.transform = `translate(${(tx - bb.left).toFixed(1)}px, ${(ty - bb.top).toFixed(1)}px) scale(${s.toFixed(4)})`;
}

// Play out the deal of the hand in `data`; resolves when the hand can be shown
function runDeal(data, mode) {
  return new Promise(resolve => {
    const board = document.getElementById('board');
    const layer = document.getElementById('deal-layer');
    const sceneEl = layer.querySelector('.deal-scene');
    const b = board.getBoundingClientRect();
    const { width: cW, height: cH } = _getCardSize();
    // The table keeps sensible proportions (not a corridor on a tall phone); the view scales it to fit
    const W = Math.min(b.width, b.height * 1.5), H = Math.min(b.height, b.width * (b.height > b.width ? 1.6 : 1.25));
    const tilt = b.height > b.width ? DEAL.TILT_PORTRAIT : DEAL.TILT;
    const me = data.my_seat;
    const slotOf = seat => (seat - me + 4) % 4;
    const dealerSlot = slotOf(data.dealer);

    // 10 rounds, one card at a time, counter-clockwise from the player after the dealer
    const order = [];
    const mine = [...(data.dealt_hand || data.hands?.[String(me)] || [])];   // your cards in the order they are dealt
    for (let r = 0; r < 10; r++) {
      for (let k = 1; k <= 4; k++) {
        const seat = ((data.dealer - k) % 4 + 4) % 4;
        order.push({ seat, slot: slotOf(seat), round: r, card: seat === me ? mine[r] || null : null });
      }
    }

    resetPiles();
    document.body.classList.add('dealing');
    layer.classList.add('active');
    layer.classList.remove('leaving');
    sceneEl.innerHTML = '';
    sceneEl.style.perspective = (Math.max(W, H) * 1.35).toFixed(0) + 'px';
    const table = document.createElement('div');
    table.className = 'deal-table';
    Object.assign(table.style, { width: W + 'px', height: H + 'px', transform: `rotateX(${tilt}deg)` });
    sceneEl.appendChild(table);
    const corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => {
      const m = document.createElement('div');
      m.className = 'deal-corner';
      m.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      table.appendChild(m);
      return m;
    });
    const zoneCanvas = document.createElement('canvas');
    zoneCanvas.className = 'deal-zonemap';
    zoneCanvas.width = Math.ceil(W / DEAL.ZONE_CELL); zoneCanvas.height = Math.ceil(H / DEAL.ZONE_CELL);
    Object.assign(zoneCanvas.style, { width: zoneCanvas.width * DEAL.ZONE_CELL + 'px', height: zoneCanvas.height * DEAL.ZONE_CELL + 'px' });
    table.appendChild(zoneCanvas);

    const slotSeat = {}, slotTeam = {};
    [0, 1, 2, 3].forEach(seat => { slotSeat[slotOf(seat)] = seat; slotTeam[slotOf(seat)] = seat % 2; });
    const hands = _dealHandSpots(W, H, cW, cH);
    _deal = {
      mode, order, layer, scene: sceneEl, table, corners, zoneCanvas, slotSeat, slotTeam, hands, dealerSlot, resolve,
      W, H, cW, cH, tilt, scored: false,
      gravity: DEAL.GRAVITY * Math.hypot(W, H) / 1000,
      friction: DEAL.FRICTION * Math.hypot(W, H) / 1000,
      next: 0, done: [], flying: new Set(), anim: new Set(), pending: null, held: null, misses: 0, autoing: false,
    };
    const d = _deal;
    [1, 2, 3].forEach(slot => table.appendChild(_dealAvatar(slot, slotSeat[slot], slotTeam[slot], slot === dealerSlot, d)));

    // The deck, in front of the dealer
    const seed = _dealSeed(d, dealerSlot), hs = hands[dealerSlot];
    d.deck = dealerSlot === 0 ? { x: W / 2, y: hs.y - cH * 0.15 } : seed;
    const deckEl = document.createElement('div');
    deckEl.className = 'deal-deck3d' + (mode === 'manual' ? ' mine' : '');
    deckEl.innerHTML = '<div class="card card-back"></div><div class="card card-back"></div><div class="card card-back"></div><span class="deal-count"></span>';
    deckEl.style.transform = `translate3d(${d.deck.x}px, ${d.deck.y}px, 0)`;
    table.appendChild(deckEl);
    d.deckEl = deckEl;
    deckEl.addEventListener('pointerdown', _dealPointerDown);
    deckEl.addEventListener('pointermove', _dealPointerMove);
    deckEl.addEventListener('pointerup', _dealPointerUp);
    deckEl.addEventListener('pointercancel', _dealPointerUp);
    table.addEventListener('pointerdown', _dealRetrieve);

    // Landing harder than this flips the card: how fast a throw 30% longer than the farthest player touches down
    const far = Math.max(...[0, 1, 2, 3].filter(s => s !== dealerSlot).map(s => {
      const q = _dealSeed(d, s); return Math.hypot(q.x - d.deck.x, q.y - d.deck.y);
    }));
    d.flipSpeed = _dealSimulate(_dealSpeedFor(far * 1.3, d, DEAL.ARC_DEFAULT), d, DEAL.ARC_DEFAULT).touchdown;

    _dealSyncControls();
    _dealUpdateHud();                                       // (shows the controls before measuring the fit)
    _dealFit(d);
    d.onKey = _dealKey;
    window.addEventListener('keydown', d.onKey);
    if (mode === 'manual') _dealHud('Your deal: flick each card into the highlighted zone (hold it off-centre to spin it). Tap a dealt card to throw it again');
    else _dealHud(`P${data.dealer} is dealing…`);
    d.raf = requestAnimationFrame(_dealLoop);
    if (mode === 'auto') setTimeout(() => { if (_deal === d) _dealAutoRest(); }, 400);
  });
}

(function setupDealControls() {
  const arc = document.getElementById('deal-arc');
  if (!arc) return;
  arc.min = DEAL.ARC_MIN; arc.max = DEAL.ARC_MAX;
  arc.addEventListener('input', () => { _dealCtl.arc = Number(arc.value); _dealSyncControls(); });
  _dealSyncControls();
})();

// ── Taking cards ─────────────────────────────────────────────────────────
// Everything in `group` is moved by the same transition, `followers` ride along under the leader
function _moveGroup(leader, followers, hand, cx, cy, ms, easing = 'ease-in-out') {
  _go(leader, cx, cy, ms, { easing });
  followers.forEach((f, i) => _go(f, cx + (i + 1) * 1.6, cy - (i + 1) * 1.6, ms, { easing }));
  if (hand) _goHand(hand, cx, cy, ms, { easing });
}

// The leader card (held by the hand) goes to each card in `targets` (nearest first) and picks it up
async function _collect(leader, followers, hand, targets) {
  const remaining = [...targets];
  const hop = Math.max(110, Math.min(240, 900 / Math.max(remaining.length, 1)));
  while (remaining.length) {
    const p = leader._p;
    remaining.sort((a, b) => Math.hypot(a._p.cx - p.cx, a._p.cy - p.cy) - Math.hypot(b._p.cx - p.cx, b._p.cy - p.cy));
    const g = remaining.shift();
    _moveGroup(leader, followers, hand, g._p.cx, g._p.cy, hop);
    await _sleep(hop + 15);
    g.style.transition = 'box-shadow 120ms'; g.style.boxShadow = '0 8px 18px rgba(0,0,0,0.5)';   // picked up
    followers.push(g);
    await _sleep(50);
  }
}

// The hand carries the picked-up cards back to the team's pile and drops them on it
async function _toPile(leader, followers, hand, pileC, team, handSeat) {
  const { width: cW } = _getCardSize();
  _moveGroup(leader, followers, hand, pileC.x, pileC.y, 520, 'cubic-bezier(0.45, 0, 0.2, 1)');
  await _sleep(440);
  tidyPile(team);                                           // the hand reaches the pile and squares it up
  await _sleep(100);
  const all = [leader, ...followers];
  all.forEach((g, i) => _go(g, pileC.x + (Math.random() - 0.5) * cW * 0.3, pileC.y + (Math.random() - 0.5) * cW * 0.3, 170, {
    easing: 'ease-out', opacity: 0, rot: (Math.random() - 0.5) * 60, delay: i * 25, fadeDelay: 60,
  }));
  await _sleep(170 + all.length * 25 + 20);
  if (hand) await _handAway(hand, handSeat);
}

// Scopa: a small broom sweeps the cards toward the pile in one flowing stroke
function _sweep(cards, from, endC, ms) {
  return new Promise(resolve => {
    const { width: cW } = _getCardSize();
    const dx0 = endC.x - from.x, dy0 = endC.y - from.y, n0 = Math.hypot(dx0, dy0) || 1;
    const u = [dx0 / n0, dy0 / n0];
    const broom = document.createElement('div');
    broom.className = 'ghost-broom';
    broom.innerHTML = BROOM_SVG;
    broom._w = cW * 0.8; broom._h = cW * 1.75;
    broom.style.width = broom._w + 'px'; broom.style.height = broom._h + 'px';
    document.getElementById('anim-overlay').appendChild(broom);

    const lead = cW * 1.2;                                   // broom starts behind the pile
    const S = { x: from.x - u[0] * lead, y: from.y - u[1] * lead };
    const E = endC;
    const px = -u[1], py = u[0];                             // sideways
    const baseAngle = Math.atan2(-u[0], u[1]) * 180 / Math.PI;   // bristles lead toward the pile
    const f0 = Math.min(0.35, lead / (Math.hypot(E.x - S.x, E.y - S.y) || 1));
    const starts = cards.map(c => ({ x: c._p.cx, y: c._p.cy, rot: c._p.rot }));
    const jit = cards.map(() => ({ s: (Math.random() - 0.5) * cW * 0.5, r: (Math.random() - 0.5) * 30 }));
    const path = e => {
      const wob = Math.sin(e * Math.PI * 3) * cW * 0.45 * (1 - 0.5 * e);
      return { x: S.x + (E.x - S.x) * e + px * wob, y: S.y + (E.y - S.y) * e + py * wob };
    };
    const b0 = path(f0);
    const start = performance.now();
    cards.forEach(c => { c.style.transition = 'none'; });
    broom.style.opacity = '0'; broom.style.transition = 'none';

    function frame(now) {
      const t = Math.min((now - start) / ms, 1);
      const e = _ease(t);
      const B = path(e);
      _setPose(broom, { cx: B.x, cy: B.y, rot: baseAngle + Math.sin(e * Math.PI * 3 + 1.2) * 14 });
      broom.style.opacity = String(Math.min(1, t * 8, (1 - t) * 6));
      cards.forEach((c, i) => {
        const ei = Math.max(0, e - i * 0.018);               // later cards trail a little
        if (ei <= f0) return;
        const Bi = path(ei);
        const k = Math.min(1, (ei - f0) / 0.25);              // pile bunches up as it is pushed
        const s = starts[i];
        _setPose(c, {
          cx: s.x + (Bi.x - b0.x) + jit[i].s * k * px + (starts[0].x - s.x) * 0.3 * k,
          cy: s.y + (Bi.y - b0.y) + jit[i].s * k * py + (starts[0].y - s.y) * 0.3 * k,
          rot: s.rot + jit[i].r * k,
        });
        c.style.opacity = String(Math.max(0, 1 - (e - 0.82) / 0.18));
      });
      if (t < 1) requestAnimationFrame(frame);
      else { broom.remove(); resolve(); }
    }
    requestAnimationFrame(frame);
  });
}

// Plays the animation of a move. Resolves to a cleanup() function: call it right AFTER the new state is
// rendered, so the landed ghost is swapped for the real table card in the same frame (no flash).
// If the local player threw/dropped the card by hand (pendingThrow), the card is already on the table; for a
// capture their PARTNER's hand then starts from the table card, picks the thrown card up and takes both.
async function runPlayAnimation(lm) {
  if (!lm) return null;

  const pend = (pendingThrow && pendingThrow.ready && pendingThrow.cardIdx === lm.card.idx && pendingThrow.seat === lm.seat)
    ? pendingThrow : null;
  pendingThrow = null;

  const overlay = document.getElementById('anim-overlay');
  const label   = document.getElementById('anim-label');
  if (!pend) overlay.innerHTML = '';
  label.style.opacity = '0';

  const seat = lm.seat, team = seat % 2, slot = actualToSlot(seat);
  const { width: cW, height: cH } = _getCardSize();
  const seatEl = document.getElementById(`seat-${slot}`);
  const handEl = document.getElementById(`hand-${slot}`);
  const tcEl   = document.getElementById('table-cards');
  const seatC  = _centerOf(seatEl);
  const tableC = _centerOf(tcEl);

  let handCardEl = pend ? pend.handCardEl : handEl.querySelector(`[data-card-idx="${lm.card.idx}"]`);
  if (!handCardEl && handEl.children.length) handCardEl = handEl.children[Math.floor(handEl.children.length / 2)];
  const startC = pend ? { x: pend.ghost._p.cx, y: pend.ghost._p.cy } : (handCardEl ? _centerOf(handCardEl) : seatC);

  const tableSnap = [];
  document.querySelectorAll('#table-cards [data-card-idx]').forEach(el => {
    const idx = parseInt(el.dataset.cardIdx);
    const cardData = (lm.capture || []).find(c => c.idx === idx);
    if (lm.asso || cardData) {
      tableSnap.push({ card: cardData, el, pos: _centerOf(el), rot: tableCardPositions[idx]?.rot ?? 0 });
    }
  });
  const capSnaps = tableSnap.filter(s => s.card?.suit);

  const isCapture = lm.asso || (lm.capture && lm.capture.length > 0);
  let spot = null, tcRect = null;
  if (!isCapture) {
    tcRect = tcEl.getBoundingClientRect();
    spot = pend
      ? { x: pend.ghost._p.cx - cW / 2 - tcRect.left, y: pend.ghost._p.cy - cH / 2 - tcRect.top, rot: pend.ghost._p.rot }
      : computeLandingSpot(slot, tcRect);
    tableCardPositions[lm.card.idx] = { ...spot, z: tableZCounter++ };
  }
  const finalRot = spot ? spot.rot : (Math.random() - 0.5) * 16;

  // The first player of a team to take something decides where that team's pile is
  if (isCapture && pileState[team].seat === null) pileState[team].seat = seat;
  const pileC = pileCenter(actualToSlot(pileState[team].seat ?? seat), team);

  const nearestTo = (p, list) => [...list].sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.y - p.y) - Math.hypot(b.pos.x - p.x, b.pos.y - p.y));
  const centroid = capSnaps.length
    ? { x: capSnaps.reduce((a, p) => a + p.pos.x, 0) / capSnaps.length, y: capSnaps.reduce((a, p) => a + p.pos.y, 0) / capSnaps.length }
    : tableC;

  const cleanup = () => {
    overlay.innerHTML = '';
    label.style.opacity = '0';
    if (handCardEl) handCardEl.style.visibility = '';
    tableSnap.forEach(s => { s.el.style.visibility = ''; });
  };

  try {
    if (handCardEl) handCardEl.style.visibility = 'hidden';
    tableSnap.forEach(s => { s.el.style.visibility = 'hidden'; });

    const ghostOf = new Map();
    capSnaps.forEach(({ card: c, pos, rot }) => {
      const g = _makeGhost(c, pos.x, pos.y, rot);
      g.style.boxShadow = '1px 2px 5px rgba(0,0,0,0.35)';
      overlay.appendChild(g);
      ghostOf.set(c.idx, g);
    });
    const captureGhosts = capSnaps.map(s => ghostOf.get(s.card.idx));
    const mainGhost = pend ? pend.ghost : _makeGhost(lm.card, startC.x, startC.y, 0);
    if (!pend) overlay.appendChild(mainGhost);

    label.innerHTML = lm.asso  ? `<span class="anim-accent">Asso piglia tutto!</span>P${seat}`
                    : lm.scopa ? `<span class="anim-accent">SCOPA!</span>P${seat}` : '';
    label.style.opacity = (lm.asso || lm.scopa) ? '1' : '0';

    // The hand (the player's own, unless they threw the card themselves) takes hold of the card …
    let hand = null;
    if (!pend) {
      hand = _makeHand(slot);
      overlay.appendChild(hand);
      _placeHand(hand, startC.x, startC.y);
      await _sleep(20);
      hand.style.transition = 'opacity 120ms ease-out';
      hand.style.opacity = '1';
      await _sleep(130);
    }

    if (!isCapture) {
      // … carries it to the table; if it lands on others, the hand pushes them aside
      if (hand) {
        await _carry(mainGhost, hand, startC, { x: tcRect.left + spot.x + cW / 2, y: tcRect.top + spot.y + cH / 2 }, finalRot, 380 + Math.random() * 80);
      }
      _settle(mainGhost);
      await _pushApart(slot, lm.card.idx, mainGhost, hand);
      if (hand) await _handAway(hand, slot);
      // mainGhost stays: it is the new table card until cleanup() swaps in the real one

    } else if (lm.scopa) {
      if (hand) {
        await _carry(mainGhost, hand, startC, centroid, finalRot, 380 + Math.random() * 80);
        _settle(mainGhost);
        await _handAway(hand, slot);
      }
      await _sweep([mainGhost, ...captureGhosts], pend ? centroid : centroid, pileC, 900);
      tidyPile(team);

    } else {
      // The played card (or, after a hand-thrown card, the table card) picks the other cards up one by one,
      // then the hand takes them back to the pile
      const followers = [];
      let leader, targets;
      if (!pend) {
        const order = nearestTo(startC, capSnaps).map(s => ghostOf.get(s.card.idx));
        leader = mainGhost;
        const first = order.shift();
        await _carry(mainGhost, hand, startC, { x: first._p.cx, y: first._p.cy }, finalRot * 0.3, 380 + Math.random() * 80);
        first.style.boxShadow = '0 8px 18px rgba(0,0,0,0.5)';
        followers.push(first);
        targets = order;
      } else {
        const order = nearestTo(startC, capSnaps).map(s => ghostOf.get(s.card.idx));
        leader = order.shift();                              // the card that was already on the table
        overlay.appendChild(leader);                         // … on top
        _settle(mainGhost);
        hand = _makeHand((slot + 2) % 4);                    // the partner reaches in from the opposite side
        overlay.appendChild(hand);
        _placeHand(hand, leader._p.cx, leader._p.cy);
        leader.style.boxShadow = '0 8px 18px rgba(0,0,0,0.5)';
        await _sleep(20);
        hand.style.transition = 'opacity 120ms ease-out';
        hand.style.opacity = '1';
        await _sleep(130);
        targets = [mainGhost, ...order];
      }
      await _collect(leader, followers, hand, targets);
      await _toPile(leader, followers, hand, pileC, team, hand._seat);
    }
  } catch (err) {
    console.error('Play animation failed:', err);
  }
  return cleanup;
}

// ── Dragging / throwing your own cards ────────────────────────────────────
// Tap: the hand plays the card. Drag and let go: the card lands where you drop it. Flick: it flies on in
// the direction (and with the speed) of the flick, spinning by where you hold it (GRIP). The card then stays in
// the overlay until the move arrives. In a tight hand the next card covers part of this one: the visible strip you
// press on stands for the whole card, and the card comes out of the hand with that point under your finger.
let pendingThrow = null;      // { seat, cardIdx, ghost, handCardEl, ready }
let _suppressClick = false;

function cancelThrow() {
  if (!pendingThrow) return;
  const p = pendingThrow;
  pendingThrow = null;
  if (p.ghost) p.ghost.remove();
  if (p.handCardEl) p.handCardEl.style.visibility = '';
}

function _clampToTable(c) {
  const r = document.getElementById('table-cards').getBoundingClientRect();
  const { width: cW, height: cH } = _getCardSize();
  return {
    x: Math.max(r.left + cW / 2 + 4, Math.min(c.x, r.right - cW / 2 - 4)),
    y: Math.max(r.top + cH / 2 + 4, Math.min(c.y, r.bottom - cH / 2 - 4)),
  };
}

function setupOwnCardDrag() {
  const handEl = document.getElementById('hand-0');
  let st = null;

  handEl.addEventListener('pointerdown', (e) => {
    if (pendingThrow || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.target.closest('.card.valid');
    if (!el || !gameState) return;
    st = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, drag: false, pts: [], ghost: null, grip: null };
  });

  handEl.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id) return;
    if (!st.drag) {
      if (Math.hypot(e.clientX - st.x0, e.clientY - st.y0) < 10) return;
      const idx = parseInt(st.el.dataset.cardIdx);
      const card = (gameState.hands[String(gameState.my_seat)] || []).find(c => c.idx === idx);
      if (!card) { st = null; return; }
      st.drag = true;
      try { handEl.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or already released pointer */ }
      // Grip: where you pressed, the visible strip stretched over the whole card
      const r = st.el.getBoundingClientRect();
      let visRight = r.right;
      const next = st.el.nextElementSibling;
      if (next) { const nr = next.getBoundingClientRect(); if (nr.left < r.right && nr.left > r.left + 4) visRight = nr.left; }
      const fx = Math.max(0, Math.min(1, (st.x0 - r.left) / (visRight - r.left)));
      const fy = Math.max(0, Math.min(1, (st.y0 - r.top) / r.height));
      const { width: cW, height: cH } = _getCardSize();
      const rx = (fx - 0.5) * cW, ry = (fy - 0.5) * cH;
      st.ghost = _makeGhost(card, e.clientX - rx, e.clientY - ry, 0);
      document.getElementById('anim-overlay').appendChild(st.ghost);
      st.el.style.visibility = 'hidden';
      const ghost = st.ghost;
      st.grip = _gripStart({ el: ghost, rx, ry, cW, cH, rot: 0, x: e.clientX, y: e.clientY,
        onPose: (cx, cy, rot) => _setPose(ghost, { cx, cy, rot: rot * 180 / Math.PI }) });
    }
    const now = performance.now();
    st.pts.push({ t: now, x: e.clientX, y: e.clientY });
    while (st.pts.length > 2 && now - st.pts[0].t > 150) st.pts.shift();
    _gripMove(st.grip, e.clientX, e.clientY);
  });

  const finish = async (e, cancelled) => {
    if (!st || e.pointerId !== st.id) return;
    const s = st; st = null;
    if (!s.drag) return;                                    // a tap: the card's own click handler plays it
    _suppressClick = true; setTimeout(() => { _suppressClick = false; }, 60);
    _gripEnd(s.grip);
    const { width: cW, height: cH } = _getCardSize();
    const ghost = s.ghost;
    const cur = { x: ghost._p.cx, y: ghost._p.cy };
    const f = s.pts.length ? _flickRelease(s.pts, performance.now()) : { thrown: false, vx: 0, vy: 0 };
    f.spin = _gripSpin(s.grip, f.vx, f.vy);
    const zone = document.getElementById('table-cards').getBoundingClientRect();
    const flick = f.thrown;
    const raw = flick ? { x: cur.x + f.vx * 0.25, y: cur.y + f.vy * 0.25 } : cur;
    const back = raw.y > zone.bottom + cH * 0.5 || cancelled;   // let go over the hand (or flicked toward it): not played

    pendingThrow = { seat: gameState.my_seat, cardIdx: parseInt(s.el.dataset.cardIdx), ghost, handCardEl: s.el, ready: false };
    if (back) {
      const home = _centerOf(s.el);
      _go(ghost, home.x, home.y, 180, { easing: 'ease-out', rot: 0 });
      await _sleep(190);
      cancelThrow();
      return;
    }
    let target, finalRot;
    if (flick) {                                            // flies with the deal's physics
      await _throwOnTable(ghost, cur, f, zone);
      target = _clampToTable({ x: ghost._p.cx, y: ghost._p.cy });
      finalRot = ((ghost._p.rot % 360) + 540) % 360 - 180;
    } else {                                                // let go gently: placed where it is
      target = _clampToTable(cur);
      finalRot = (Math.random() - 0.5) * 12;
      _go(ghost, target.x, target.y, 120, { easing: 'ease-out', rot: finalRot });
      await _sleep(130);
    }
    ghost.style.transition = 'none';
    _setPose(ghost, { cx: target.x, cy: target.y, rot: finalRot });
    _settle(ghost);
    pendingThrow.ready = true;
    const mine = pendingThrow;
    setTimeout(() => { if (pendingThrow === mine) cancelThrow(); }, 12000);   // safety net
    const ok = await playCard(mine.cardIdx);
    if (!ok && pendingThrow === mine) cancelThrow();
  };
  handEl.addEventListener('pointerup', (e) => finish(e, false));
  handEl.addEventListener('pointercancel', (e) => finish(e, true));
}

// Mini card with the same suit icon as the real cards
function miniCard(c) {
  return `<span class="mini ${c.color}">${VALUE_LABELS[c.value] || c.value}<span class="sicon">${SUIT_SVGS[c.suit] || ''}</span></span>`;
}

// Slim ticker with the last two moves: who, the card played, and what it took
function updateLog(gs) {
  const lm = gs.last_move;
  if (lm) {
    const fp = `${lm.seat}-${lm.card.idx}`;
    if (fp !== lastLoggedMove) {
      lastLoggedMove = fp;
      let what;
      if (lm.asso) what = '<span class="arrow">▸</span><span class="star">all</span>';
      else if (lm.capture.length > 0) {
        what = '<span class="arrow">▸</span>' + lm.capture.map(miniCard).join('') + (lm.scopa ? '<span class="star">★</span>' : '');
      } else what = '<span class="arrow">↓</span>';
      moveLog.push(`<span class="chip"><span class="who t${lm.seat % 2}">P${lm.seat}</span>${miniCard(lm.card)}${what}</span>`);
      if (moveLog.length > 2) moveLog.shift();
    }
  }
  const logKey = moveLog.join('|');
  if (_lastRendered.moveLog !== logKey) {
    _lastRendered.moveLog = logKey;
    document.getElementById('move-log').innerHTML = moveLog.join('');
  }
}

function toggleInfo(e) {
  if (e) e.stopPropagation();
  document.getElementById('info-panel').classList.toggle('open');
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#info-panel')) document.getElementById('info-panel').classList.remove('open');
});
document.querySelector('.info-table th.sicon').innerHTML = SUIT_SVGS.denari;

function updateButtonState() {
  const btn = document.getElementById('btn-next');
  const controls = document.getElementById('controls');
  if (!gameState) { btn.disabled = true; btn.style.display = 'none'; controls.classList.remove('show'); return; }

  const gs = gameState;
  const isWatchMode = gs.human_seats.length === 0;
  controls.classList.toggle('show', isWatchMode);   // New Game lives in the ☰ menu

  // Only show "Next Move" button in watch mode (no human players)
  if (!isWatchMode) {
    btn.style.display = 'none';
    return;
  }

  btn.style.display = '';  // Show button in watch mode

  if (gs.phase === 'game_over') {
    btn.disabled = true;
    btn.textContent = 'Game Over';
    return;
  }
  if (gs.phase === 'hand_over') {
    btn.disabled = true;  // use breakdown dialog button instead
    btn.textContent = 'Next Hand';
    return;
  }
  btn.disabled = false;
  btn.textContent = 'Next Move';
}

// ── Hand breakdown dialog ─────────────────────────────────────────────────
function showBreakdown(bd, handNum, gameScores) {
  const isGameOver = handNum >= 4;
  document.getElementById('breakdown-title').textContent =
    isGameOver ? 'Game Over!' : `Hand ${handNum} Complete`;

  const tbody = document.getElementById('breakdown-body');
  tbody.innerHTML = '';

  // ── Details Section (hidden by default) ──────────────────────────────────

  // Add card counts (details)
  if (bd.card_counts) {
    const c0 = bd.card_counts['0'] ?? 0;
    const c1 = bd.card_counts['1'] ?? 0;
    const ctr = document.createElement('tr');
    ctr.className = 'breakdown-detail';
    ctr.style.borderBottom = '1px solid #333';
    ctr.innerHTML = `
      <td style="color:#aaa;font-size:0.9rem">Cards captured</td>
      <td style="color:#aaa;font-size:0.9rem">${c0}</td>
      <td style="color:#aaa;font-size:0.9rem">${c1}</td>
    `;
    tbody.appendChild(ctr);
  }

  // Add denari counts (details)
  if (bd.denari_counts) {
    const d0 = bd.denari_counts['0'] ?? 0;
    const d1 = bd.denari_counts['1'] ?? 0;
    const dtr = document.createElement('tr');
    dtr.className = 'breakdown-detail';
    dtr.style.borderBottom = '1px solid #444';
    dtr.innerHTML = `
      <td style="color:#aaa;font-size:0.9rem">Denari captured</td>
      <td style="color:#aaa;font-size:0.9rem">${d0}</td>
      <td style="color:#aaa;font-size:0.9rem">${d1}</td>
    `;
    tbody.appendChild(dtr);
  }

  // Add primiera cards (details) - using Italian card display
  if (bd.primiera_cards) {
    const suits = ['denari', 'coppe', 'bastoni', 'spade'];
    const suitLabels = {'denari': 'Denari', 'coppe': 'Coppe', 'bastoni': 'Bastoni', 'spade': 'Spade'};

    suits.forEach(suit => {
      const p0 = bd.primiera_cards['0']?.[suit];
      const p1 = bd.primiera_cards['1']?.[suit];
      const ptr = document.createElement('tr');
      ptr.className = 'breakdown-detail breakdown-primiera';
      ptr.style.fontSize = '0.8rem';
      ptr.style.color = '#999';

      // Label cell
      const labelCell = document.createElement('td');
      labelCell.textContent = suitLabels[suit];
      ptr.appendChild(labelCell);

      // Team 0 card cell
      const t0Cell = document.createElement('td');
      t0Cell.style.textAlign = 'center';
      if (p0) {
        const cardContainer = document.createElement('div');
        cardContainer.style.display = 'flex';
        cardContainer.style.justifyContent = 'center';
        cardContainer.style.alignItems = 'center';
        cardContainer.style.gap = '4px';
        const card = makeCard({
          idx: -1,  // dummy idx
          suit: suit,
          value: p0.value,
          color: (suit === 'denari' || suit === 'coppe') ? 'red' : 'black',
          symbol: suit === 'denari' ? '♦' : suit === 'coppe' ? '♥' : suit === 'bastoni' ? '♣' : '♠'
        }, false, false);
        card.style.setProperty('--w', '44px');
        cardContainer.appendChild(card);
        const score = document.createElement('span');
        score.textContent = `(${p0.primiera_value})`;
        score.style.fontSize = '0.8rem';
        score.style.color = '#aaa';
        score.style.marginLeft = '4px';
        cardContainer.appendChild(score);
        t0Cell.appendChild(cardContainer);
      } else {
        t0Cell.textContent = '—';
      }
      ptr.appendChild(t0Cell);

      // Team 1 card cell
      const t1Cell = document.createElement('td');
      t1Cell.style.textAlign = 'center';
      if (p1) {
        const cardContainer = document.createElement('div');
        cardContainer.style.display = 'flex';
        cardContainer.style.justifyContent = 'center';
        cardContainer.style.alignItems = 'center';
        cardContainer.style.gap = '4px';
        const card = makeCard({
          idx: -1,  // dummy idx
          suit: suit,
          value: p1.value,
          color: (suit === 'denari' || suit === 'coppe') ? 'red' : 'black',
          symbol: suit === 'denari' ? '♦' : suit === 'coppe' ? '♥' : suit === 'bastoni' ? '♣' : '♠'
        }, false, false);
        card.style.setProperty('--w', '44px');
        cardContainer.appendChild(card);
        const score = document.createElement('span');
        score.textContent = `(${p1.primiera_value})`;
        score.style.fontSize = '0.8rem';
        score.style.color = '#aaa';
        score.style.marginLeft = '4px';
        cardContainer.appendChild(score);
        t1Cell.appendChild(cardContainer);
      } else {
        t1Cell.textContent = '—';
      }
      ptr.appendChild(t1Cell);

      tbody.appendChild(ptr);
    });

    // Separator after details
    const sep = document.createElement('tr');
    sep.className = 'breakdown-detail';
    sep.innerHTML = '<td colspan="3" style="border-top:1px solid #444;padding-top:8px;"></td>';
    tbody.appendChild(sep);
  }

  // ── Basic View (always visible) ───────────────────────────────────────────

  const categories = [
    ['Carte',      bd.carte],
    ['Denari',     bd.denari],
    ['Settebello', bd.settebello],
    ['Primiera',   bd.primiera],
    ['Napola',     bd.napola],
    ['Scope',      bd.scope],
  ];

  // Expected points (xP): what the bot-only replays of this same deal gave each team (games with humans)
  const rv = gameState && gameState.review;
  const showXp = !!rv;
  const xpOf = (key, t) => rv && rv.hand_xp ? rv.hand_xp[key][t] : null;
  const xpCell = v => showXp ? `<td class="xp">${v === null || v === undefined ? '…' : v.toFixed(1)}</td>` : '';
  document.getElementById('breakdown-head').innerHTML = showXp
    ? `<tr><th>Category</th><th>Team 0</th><th class="xp" title="Expected points: average of ${rv.runs || 16} bot-only replays of this deal">xP</th><th>Team 1</th><th class="xp">xP</th></tr>`
    : '<tr><th>Category</th><th>Team 0</th><th>Team 1</th></tr>';
  // Detail rows are built with 3 cells: give them empty xP cells
  if (showXp) tbody.querySelectorAll('tr').forEach(tr => {
    const tds = tr.querySelectorAll(':scope > td');
    if (tds.length === 1) tds[0].colSpan = 5;
    else if (tds.length === 3) { tds[1].after(document.createElement('td')); tr.appendChild(document.createElement('td')); }
  });

  let total0 = 0, total1 = 0, xpTot0 = 0, xpTot1 = 0;
  categories.forEach(([name, pts]) => {
    if (!pts) return;
    const p0 = pts['0'] ?? 0;
    const p1 = pts['1'] ?? 0;
    total0 += p0;
    total1 += p1;
    const key = name.toLowerCase(), x0 = xpOf(key, 0), x1 = xpOf(key, 1);
    xpTot0 += x0 ?? 0; xpTot1 += x1 ?? 0;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${name}</td>
      <td class="${p0 > p1 ? 'winner' : 'loser'}">${p0 > 0 ? '+'+p0 : '–'}</td>${xpCell(x0)}
      <td class="${p1 > p0 ? 'winner' : 'loser'}">${p1 > 0 ? '+'+p1 : '–'}</td>${xpCell(x1)}
    `;
    tbody.appendChild(tr);
  });
  const haveXp = !!(rv && rv.hand_xp);

  // Totals row
  const ttr = document.createElement('tr');
  ttr.style.borderTop = '1px solid #555';
  ttr.innerHTML = `
    <td style="font-weight:700">Hand Total</td>
    <td class="${total0 > total1 ? 'winner' : 'loser'}" style="font-weight:700">+${total0}</td>${xpCell(haveXp ? xpTot0 : null)}
    <td class="${total1 > total0 ? 'winner' : 'loser'}" style="font-weight:700">+${total1}</td>${xpCell(haveXp ? xpTot1 : null)}
  `;
  tbody.appendChild(ttr);

  // Game scores row
  const gs0 = gameScores['0'] ?? 0, gs1 = gameScores['1'] ?? 0;
  const gtr = document.createElement('tr');
  gtr.innerHTML = `
    <td style="color:#aaa;font-size:0.9rem;font-weight:600">Game Score</td>
    <td class="${gs0 > gs1 ? 'winner' : 'loser'}" style="font-size:0.9rem;font-weight:600">${gs0}</td>${xpCell(haveXp ? rv.game_xp[0] : null)}
    <td class="${gs1 > gs0 ? 'winner' : 'loser'}" style="font-size:0.9rem;font-weight:600">${gs1}</td>${xpCell(haveXp ? rv.game_xp[1] : null)}
  `;
  tbody.appendChild(gtr);

  // Update button text and actions
  const btn = document.querySelector('.breakdown-close');
  if (isGameOver) {
    btn.textContent = 'Close';
    btn.onclick = () => dismissFinalBreakdown();
  } else {
    btn.textContent = 'Next Hand →';
    btn.onclick = () => closeBreakdown();
  }

  // Add "Back to Main Menu" button if game is over
  const menuBtn = document.querySelector('.breakdown-menu-btn');
  if (isGameOver) {
    menuBtn.style.display = 'block';
  } else {
    menuBtn.style.display = 'none';
  }

  // Reset details visibility (hidden by default)
  const detailsBtn = document.querySelector('.breakdown-details-btn');
  detailsBtn.textContent = 'Show Details';
  detailsBtn.style.display = 'block';
  document.querySelectorAll('.breakdown-detail').forEach(el => el.style.display = 'none');

  renderEvalSummary(isGameOver ? gameState && gameState.eval : null);
  renderReview(gameState && gameState.review);

  document.getElementById('breakdown-panel').classList.add('visible');
}

// After every hand: your team so far compared with the reference bot (LEONE) playing your seats on the same deals,
// several times (computed by the server in the background, see game_store.py; it only covers hands already played)
function renderReview(rv) {
  const box = document.getElementById('review-summary');
  if (!rv) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  const ref = _esc(rv.reference || 'LEONE');
  if (rv.runs === undefined) {
    box.innerHTML = rv.pending ? `<div><b>You vs ${ref}</b> — ${ref} is replaying your deals… (the comparison appears here)</div>`
      : `<div><b>You vs ${ref}</b> — comparison not available for this game</div>`;
    return;
  }
  const sg = (x, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(d);
  const ci = rv.bot_se ? ` <span style="font-weight:400;color:#aaa">± ${(1.96 * rv.bot_se).toFixed(1)}</span>` : '';
  box.innerHTML = `
    <div><b>You vs ${ref}</b> ${rv.hands < 4 ? `after hand ${rv.hands} of 4` : 'over the whole game'}</div>
    <div>Your margin <b>${sg(rv.you_margin, 0)}</b> · ${ref}: avg <b>${sg(rv.bot_margin)}</b> (${sg(rv.bot_min, 0)} … ${sg(rv.bot_max, 0)}, won ${rv.bot_wins}/${rv.runs})</div>
    <div class="rv-delta ${rv.delta >= 0 ? 'good' : 'bad'}">You − ${ref}: ${sg(rv.delta)}${ci}</div>
    ${renderLineups(rv, sg)}
    <div class="rv-note">xP = expected points: the average of ${rv.runs} bot-only games on these same deals, ${ref} in
    your place and the same bots in the other seats. Margin = your team's score minus the
    opponents', over the hands played so far; ± is the 95% range of ${ref}'s average.</div>`;
}

// The simulated lineups (who sat where) and what the same deals gave each team in them, for the game so far
function renderLineups(rv, sg) {
  const lus = rv.lineups || [];
  if (!lus.length) return '';
  const gs = (gameState && gameState.game_scores) || {};
  const teams = s => `${_esc(s[0])} + ${_esc(s[2])} <span style="color:#888">vs</span> ${_esc(s[1])} + ${_esc(s[3])}`;
  const rows = lus.map(lu => `<tr><td>${_esc(lu.label)}<div class="rv-seats">${teams(lu.seats)}</div></td>` +
    `<td>${lu.game_xp[0].toFixed(1)}</td><td>${lu.game_xp[1].toFixed(1)}</td><td>${lu.runs}</td></tr>`).join('');
  // The reference lineup and the swapped one are the same two teams on both sides of the deals (duplicate):
  // their difference is how much stronger one team is, with the luck of the cards removed
  let dup = '';
  const a = lus.find(l => l.name === 'ref'), b = lus.find(l => l.name === 'swap');
  if (a && b) {
    const t = rv.team ?? 0, o = 1 - t;
    const lead = ((a.game_xp[t] - a.game_xp[o]) + (b.game_xp[o] - b.game_xp[t])) / 2;
    dup = `<div class="rv-note">Duplicate (${_esc(a.label)} + ${_esc(b.label)}): your side's bots
      (${_esc(a.seats[t])} + ${_esc(a.seats[t + 2])}) lead the other side's by <b>${sg(lead)}</b> points per game so far, with the cards evened out.</div>`;
  }
  return `<table class="rv-lineups">
      <tr><th>Simulated lineup (team 0 vs team 1)</th><th>xP 0</th><th>xP 1</th><th>games</th></tr>
      <tr><td>This game</td><td>${gs['0'] ?? '–'}</td><td>${gs['1'] ?? '–'}</td><td></td></tr>
      ${rows}
      ${lus.length < (rv.lineups_total || 0) ? `<tr><td colspan="4" style="color:#999">${rv.lineups_total - lus.length} more lineup(s) simulating…</td></tr>` : ''}
    </table>${dup}`;
}

// Evaluation mode: results of the finished game + running session statistics
function renderEvalSummary(ev) {
  const box = document.getElementById('eval-summary');
  const nextBtn = document.getElementById('btn-eval-next');
  const closeBtn = document.querySelector('.breakdown-close');
  if (!ev) {
    box.style.display = 'none'; nextBtn.style.display = 'none';
    closeBtn.style.display = '';
    return;
  }
  closeBtn.style.display = 'none';   // in evaluation mode the panel stays until you continue or leave

  const fmt = (x, d = 1) => (x === null || x === undefined) ? '…' : (x > 0 ? '+' : '') + x.toFixed(d);
  const rows = ev.pairs.map(p =>
    `<tr><td>${p.pair + 1}</td><td>${fmt(p.human_margin, 0)}</td><td>${fmt(p.bot_margin)}</td><td>${fmt(p.delta)}</td></tr>`
  ).join('');
  const ci = ev.delta_se !== null ? ` ± ${(1.96 * ev.delta_se).toFixed(1)} (95%)` : '';
  box.innerHTML = `
    <div><b>Evaluation</b> — partner ${_esc(ev.partner)}, opponents ${_esc(ev.opponents.join(' / '))}</div>
    <div>Games: ${ev.wins}W ${ev.draws}D ${ev.losses}L of ${ev.games}, avg margin ${fmt(ev.avg_margin)}</div>
    <table>
      <tr><th>Pair</th><th>You (2 games)</th><th>Bot in your seat</th><th>You − bot</th></tr>
      ${rows || '<tr><td colspan="4">complete a pair (2 games) to compare</td></tr>'}
    </table>
    <div style="margin-top:6px;">
      Mean You − bot per pair: <b>${fmt(ev.delta_mean)}${ci}</b> (n=${ev.delta_n})
      ${ev.baseline_pending ? ' — baseline computing…' : ''}
    </div>
    <div style="color:#999;">Positive = you beat what ${_esc(ev.partner)} would score in your seat on the same deals.
    Margins are team points (you − opponents) summed over the pair; finish every game you start.</div>`;
  box.style.display = 'block';
  nextBtn.style.display = 'block';
}

async function evalNextGame() {
  if (!gameState || !gameState.eval) return;
  const resp = await fetch(`/api/eval/${gameState.eval.session_id}/next`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ player_id: myPlayerId })
  });
  if (!resp.ok) { const e = await resp.json(); alert(e.detail || 'Could not start next game'); return; }
  const data = await resp.json();
  document.getElementById('breakdown-panel').classList.remove('visible');
  if (_gameWs) { _gameWs.close(); _gameWs = null; }
  gameState = null;
  enterGame(data.room_id);
}

// Toggle breakdown details visibility
function toggleBreakdownDetails() {
  const detailRows = document.querySelectorAll('.breakdown-detail');
  const btn = document.querySelector('.breakdown-details-btn');
  const isHidden = detailRows[0]?.style.display === 'none';

  detailRows.forEach(row => {
    row.style.display = isHidden ? '' : 'none';
  });

  btn.textContent = isHidden ? 'Hide Details' : 'Show Details';
}

function dismissFinalBreakdown() {
  document.getElementById('breakdown-panel').classList.remove('visible');
  gameState.last_hand_breakdown = null;  // Prevent it from reappearing
}

function backToMainMenu() {
  if (window._swUpdated) { location.reload(); return; }   // an app update arrived during the game
  document.getElementById('breakdown-panel').classList.remove('visible');
  document.getElementById('app').classList.remove('visible');
  document.getElementById('pregame').classList.remove('hidden');
  showScreen('screen-home');

  // Close WebSocket connection
  if (_gameWs) {
    _gameWs.close();
    _gameWs = null;
  }

  // Reset state
  gameState = null;
  currentRoomId = null;
  mySeat = null;
  moveLog = [];
}

async function closeBreakdown() {
  document.getElementById('breakdown-panel').classList.remove('visible');
  lastPlayedIdx = null;
  lastLoggedMove = null;
  await fetch(`/api/rooms/${currentRoomId}/step`, { method: 'POST' });
  // State update delivered via WebSocket
}

// ── Settings (text size, card size, suggestions) ──────────────────────────
const SETTINGS_KEY = 'scopone.settings';
const settings = { textScale: 1, cardScale: 1, hints: true, pileCounts: false, dealing: 'manual', cardStyle: 'cartoon' };

function hintsOn() { return settings.hints; }

function applySettings() {
  const root = document.documentElement;
  root.style.setProperty('--text-scale', String(settings.textScale));
  root.style.setProperty('--card-scale', String(settings.cardScale));
  document.body.classList.toggle('hints-off', !settings.hints);
  document.body.classList.toggle('pile-counts', settings.pileCounts);
  root.style.setProperty('--card-back-img', settings.cardStyle === 'classic' ? 'url(cards/back.webp)' : `url("${CardArt.backUrl()}")`);
  // Faces already on screen follow the card style
  document.querySelectorAll('.card[data-card-suit]').forEach(el => {
    el.style.backgroundImage = `url("${cardFaceUrl({ suit: el.dataset.cardSuit, value: Number(el.dataset.cardValue) })}")`;
  });
  document.querySelectorAll('#settings-modal .seg').forEach(seg => {
    const cur = String(settings[seg.dataset.setting]);
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === cur));
  });
}

function loadSettings() {
  try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (e) { /* storage unavailable */ }
  applySettings();
}

// Card size changed (setting or window resize): table positions are in px, so lay them out again
function _tableDimsNow() {
  const r = document.getElementById('table-cards').getBoundingClientRect();
  const { width: cW, height: cH } = _getCardSize();
  return { W: r.width, H: r.height, cW, cH };
}

// Screen or card size changed: keep every card where it was, relative to the table (positions are permanent)
let _tableDims = null;
function relayoutTable() {
  const old = _tableDims;
  _cardSizeCache = null;
  const now = _tableDimsNow();
  if (old && old.W > 0 && now.W > 0) {
    const mg = 6;
    const rx = Math.max(now.W - now.cW - 2 * mg, 1) / Math.max(old.W - old.cW - 2 * mg, 1);
    const ry = Math.max(now.H - now.cH - 2 * mg, 1) / Math.max(old.H - old.cH - 2 * mg, 1);
    Object.values(tableCardPositions).forEach(p => {
      p.x = mg + (p.x - mg) * rx;
      p.y = mg + (p.y - mg) * ry;
    });
  }
  _tableDims = now;
  if (gameState) renderState();
}

function setSetting(key, raw) {
  settings[key] = (key === 'hints' || key === 'pileCounts') ? raw === 'true' : (key === 'dealing' || key === 'cardStyle') ? raw : parseFloat(raw);
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  applySettings();
  if (key === 'hints') {
    _lastRendered.moveLog = null;
    if (gameState) updateLog(gameState);
  } else if (key === 'cardStyle') {
    // nothing to lay out again
  } else {
    relayoutTable();
  }
}

function openSettings()  { document.getElementById('settings-modal').classList.add('visible'); }
function closeSettings() { document.getElementById('settings-modal').classList.remove('visible'); }

document.getElementById('settings-modal').addEventListener('click', (e) => {
  const btn = e.target.closest('.seg button');
  if (btn) { setSetting(btn.closest('.seg').dataset.setting, btn.dataset.v); return; }
  if (e.target.id === 'settings-modal') closeSettings();
});

let _resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(_resizeTimer);
  _resizeTimer = setTimeout(relayoutTable, 150);
});
setupOwnCardDrag();

loadSettings();

// The offline app could not start (e.g. a broken update of its offline copy): say why, and repair by dropping the
// offline copy and loading everything again (by itself once, if there is a network)
async function repairApp() {
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) await reg.unregister();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch (e) { /* reload anyway */ }
  location.reload();
}

function showBootError(err) {
  console.error('App start failed', err);
  const auto = navigator.onLine && !sessionStorage.getItem('scopone.repaired');
  const box = document.createElement('div');
  box.className = 'pregame-box';
  box.style.cssText = 'max-width:420px;margin:auto';
  box.innerHTML = `<h2>Scopone could not start</h2>
    <p class="subtitle">${auto ? 'Repairing the app…' : 'Tap Repair while online: the app is downloaded again.'}</p>
    <p class="subtitle" style="font-size:0.75rem;color:#888;word-break:break-word">${_esc(String(err && err.message || err))}</p>
    <button class="pregame-btn green" onclick="sessionStorage.setItem('scopone.repaired','1'); repairApp()">Repair</button>`;
  const pre = document.getElementById('pregame');
  document.querySelectorAll('.pregame-screen').forEach(s => s.classList.remove('active'));
  pre.classList.remove('hidden');
  pre.appendChild(box);
  if (auto) { sessionStorage.setItem('scopone.repaired', '1'); repairApp(); }
}

// ── Init ───────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
  // Offline app: run the game engine and AI in the browser instead of talking to a server
  if (window.SCOPONE_OFFLINE) {
    let install;
    try {
      ({ install } = await import('./offline/backend.js'));
    } catch (e) {
      showBootError(e);
      return;
    }
    install();
    document.body.classList.add('offline-app');
    myPlayerId = 'local-player';
    myUsername = 'Player';
    document.getElementById('home-greeting').textContent = 'Choose your opponent';
    loadAvailableModels();
    showScreen('screen-home');
    return;
  }

  // Load available AI models
  loadAvailableModels();

  myPlayerId = localStorage.getItem('playerId');
  myUsername = localStorage.getItem('username');

  // If we have stored credentials, try to re-login to validate them
  if (myPlayerId && myUsername) {
    try {
      const resp = await fetch('/api/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ username: myUsername })
      });
      if (resp.ok) {
        const data = await resp.json();
        myPlayerId = data.player_id;
        localStorage.setItem('playerId', data.player_id);
        localStorage.setItem('username', data.username);
        document.getElementById('home-greeting').textContent = `Hello, ${data.username}!`;
        showScreen('screen-home');  // This will start lobby refresh via showScreen
      } else {
        // Login failed, clear storage and show login screen
        localStorage.removeItem('playerId');
        localStorage.removeItem('username');
        myPlayerId = null;
        myUsername = null;
        showScreen('screen-login');
      }
    } catch (err) {
      console.error('Re-login failed:', err);
      showScreen('screen-login');
    }
  } else {
    showScreen('screen-login');
  }

  document.getElementById('login-username').addEventListener('keydown', e => {
    if (e.key === 'Enter') doLogin();
  });
  document.getElementById('join-code').addEventListener('keydown', e => {
    if (e.key === 'Enter') doJoinLobby();
  });
});

// ── Keyboard shortcut: Space = next move ──────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && document.getElementById('breakdown-panel').classList.contains('visible')) {
    // Check if game is over
    if (gameState && gameState.phase === 'game_over') {
      dismissFinalBreakdown();
    } else {
      closeBreakdown();
    }
    e.preventDefault();
  } else if (e.code === 'Space' && !document.getElementById('btn-next').disabled) {
    nextMove();
    e.preventDefault();
  }
});

// Menu toggle
function toggleMenu() {
  const modal = document.getElementById('menu-modal');
  modal.classList.toggle('visible');
}

// Close menu when clicking outside
document.getElementById('menu-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'menu-modal') toggleMenu();
});
// ── Archive: your saved games (server: /api/archive/*, game_store.py) ──────
// List → a game: every hand as dealt, its moves, the points with the simulations' xP, the simulated lineups (and
// their games' moves), and the other games that were dealt the same cards. Only finished games can be opened.
const ARCH_SUITS = ['denari', 'coppe', 'bastoni', 'spade'];
const ARCH_CATS = ['carte', 'denari', 'settebello', 'primiera', 'napola', 'scope'];
const ARCH_CAT_LABEL = {carte: 'Carte', denari: 'Denari', settebello: 'Settebello', primiera: 'Primiera',
                        napola: 'Napola', scope: 'Scope'};
const ARCH_PAGE = 30;
let _arch = {games: [], more: false, game: null, matches: null, hand: 0, play: 'game', plays: {}, mySeat: null,
             trail: []};

function _archCard(i) {
  const suit = ARCH_SUITS[Math.floor(i / 10)], value = i % 10 + 1;
  const url = cardFaceUrl({suit, value});
  const color = suit === 'denari' || suit === 'coppe' ? 'red' : 'black';
  return `<div class="card ${color}" title="${VALUE_LABELS[value]} di ${suit}"
               style="background-image:url(&quot;${url}&quot;)"></div>`;
}

function _archSeatName(seat) {
  if (!seat) return '?';
  return seat.kind === 'human' ? (seat.username || 'Player') : (seat.bot || 'Bot');
}

function _archDate(t) {
  const d = new Date(t * 1000);
  return d.toLocaleDateString(undefined, {day: 'numeric', month: 'short'}) + ' ' +
         d.toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'});
}

function _archTeams(seats, mySeat) {
  const name = s => `<span class="${s === mySeat ? 'arch-me' : ''}">${_esc(_archSeatName(seats[s]))}</span>`;
  return [`${name(0)} &amp; ${name(2)}`, `${name(1)} &amp; ${name(3)}`];
}

function openArchive() {
  showScreen('screen-archive');
  _arch.trail = [];
  archiveList(true);
}

function archiveBack() {
  if (_arch.trail.length) {
    const prev = _arch.trail.pop();
    if (prev) archiveGame(prev, true); else archiveList(false);
  } else if (_arch.game) {
    archiveList(false);
  } else {
    showScreen('screen-home');
  }
}

async function archiveList(reload) {
  _arch.game = null;
  document.getElementById('archive-title').textContent = '📜 Archive';
  document.getElementById('archive-back').textContent = 'Back to Home';
  const body = document.getElementById('archive-body');
  if (reload || !_arch.games.length) {
    body.innerHTML = '<p class="arch-note">Loading…</p>';
    _arch.games = [];
    await _archLoadMore();
  }
  _archRenderList();
}

async function _archLoadMore() {
  if (!myPlayerId) return;
  try {
    const resp = await fetch(`/api/archive/my?player_id=${encodeURIComponent(myPlayerId)}` +
                             `&offset=${_arch.games.length}&limit=${ARCH_PAGE}`);
    const data = resp.ok ? await resp.json() : {games: []};
    _arch.games.push(...data.games);
    _arch.more = data.games.length === ARCH_PAGE;
  } catch (e) {
    _arch.more = false;
  }
}

function _archRenderList() {
  const body = document.getElementById('archive-body');
  const search = `
    <div class="join-row">
      <input id="arch-search" class="pregame-input" type="text" placeholder="Deck key or deal key">
      <button class="pregame-btn blue" onclick="archiveSearch()">Find</button>
    </div>` + _archTransferBar();
  if (!_arch.games.length) {
    body.innerHTML = search + '<p class="arch-note">No saved games yet: every game you finish is saved here.</p>';
    return;
  }
  const rows = _arch.games.map(g => {
    const [a, b] = _archTeams(g.seats, g.my_seat);
    const team = g.my_seat % 2;
    let res = '<span class="arch-dim">unfinished</span>', delta = '';
    if (g.finished) {
      const mine = team === 0 ? g.score0 : g.score1, theirs = team === 0 ? g.score1 : g.score0;
      res = `<b class="${mine > theirs ? 'arch-win' : mine < theirs ? 'arch-loss' : ''}">${g.score0}–${g.score1}</b>`;
      const r = g.result && g.result.teams && g.result.teams[String(team)];
      if (r) {
        const d = r.delta;
        delta = `<span class="${d >= 0 ? 'arch-win' : 'arch-loss'}" title="Your margin minus ${_esc(g.result.reference)}'s, same cards">
                   ${d >= 0 ? '+' : ''}${d.toFixed(1)} vs ${_esc(g.result.reference)}</span>`;
      }
    }
    const mode = g.mode === 'eval' ? ' · eval' : g.mode === 'watch' ? ' · watched' : g.mode === 'phone' ? ' · 📱 phone' : '';
    const click = g.finished ? `onclick="archiveGame('${g.game_id}')"` : '';
    return `<div class="arch-row${g.finished ? '' : ' disabled'}" ${click}>
      <div class="arch-row-top"><span class="arch-dim">${_archDate(g.started_at)}${mode}</span>${delta}</div>
      <div class="arch-row-main"><span>${a}</span>${res}<span>${b}</span></div>
    </div>`;
  }).join('');
  const more = _arch.more ? '<button class="pregame-btn grey" onclick="archiveMore()">Load more</button>' : '';
  body.innerHTML = search + `<div class="arch-list">${rows}</div>` + more;
}

async function archiveMore() {
  await _archLoadMore();
  _archRenderList();
}

async function archiveSearch() {
  const q = document.getElementById('arch-search').value.trim();
  if (!q) return;
  const key = q.includes(';') ? 'deal' : 'deck';
  const body = document.getElementById('archive-body');
  const resp = await fetch(`/api/archive/search?${key}=${encodeURIComponent(q)}`);
  const data = resp.ok ? await resp.json() : {games: []};
  const list = data.games.length ? _archMatchList(data.games)
                                 : '<p class="arch-note">No finished game was dealt these cards.</p>';
  body.innerHTML = `<p class="arch-note">${key === 'deal' ? 'Deal' : 'Deck'} found in ${data.games.length} game(s)</p>${list}
    <button class="pregame-btn grey" onclick="archiveList(false)">Back to the list</button>`;
}

function _archMatchList(games, hand) {
  return '<div class="arch-list">' + games.map(g => {
    const [a, b] = _archTeams(g.seats, null);
    const h = g.hand !== null && g.hand !== undefined && hand === undefined ? ` · hand ${g.hand + 1}` : '';
    return `<div class="arch-row" onclick="archiveGame('${g.game_id}', false, true)">
      <div class="arch-row-top"><span class="arch-dim">${_archDate(g.started_at)}${h}</span>
        <span class="arch-dim">${g.sims ? g.sims + ' simulated' : ''}</span></div>
      <div class="arch-row-main"><span>${a}</span><b>${g.score0}–${g.score1}</b><span>${b}</span></div>
    </div>`;
  }).join('') + '</div>';
}

async function archiveGame(id, back, push) {
  if (push && _arch.game) _arch.trail.push(_arch.game.game_id);
  else if (!back && !push) _arch.trail = [];
  const listed = _arch.games.find(g => g.game_id === id);
  _arch.mySeat = listed ? listed.my_seat : null;
  const body = document.getElementById('archive-body');
  body.innerHTML = '<p class="arch-note">Loading…</p>';
  document.getElementById('archive-back').textContent = 'Back';
  try {
    const [g, m] = await Promise.all([
      fetch(`/api/archive/games/${id}`).then(r => r.ok ? r.json() : Promise.reject(r.status)),
      fetch(`/api/archive/games/${id}/matches`).then(r => r.ok ? r.json() : null)]);
    _arch.game = g; _arch.matches = m; _arch.hand = 0; _arch.play = 'game'; _arch.plays = {game: g.moves};
  } catch (e) {
    body.innerHTML = '<p class="arch-note">This game cannot be opened.</p>';
    return;
  }
  document.getElementById('archive-title').textContent = `📜 ${_archDate(_arch.game.started_at)}`;
  _archRenderGame();
}

function archiveHand(h) { _arch.hand = h; _archRenderGame(); }

async function archivePlay(v) {
  // v: 'game' or 'lineup:run'
  if (!_arch.plays[v]) {
    const [lu, run] = v.split(':');
    const resp = await fetch(`/api/archive/games/${_arch.game.game_id}/sims/${lu}/${run}`);
    if (!resp.ok) return;
    const sim = await resp.json();
    _arch.plays[v] = sim.moves;
    _arch.plays[v + ':seats'] = sim.seats;
  }
  _arch.play = v;
  _archRenderGame();
}

function _archRenderGame() {
  const g = _arch.game, h = _arch.hand, me = _arch.mySeat;
  const [a, b] = _archTeams(g.seats, me);
  const head = `<div class="arch-row-main arch-final"><span>${a}</span><b>${g.score0}–${g.score1}</b><span>${b}</span></div>`;
  const tabs = '<div class="arch-tabs">' + [0, 1, 2, 3].map(i =>
    `<button class="${i === h ? 'active' : ''}" onclick="archiveHand(${i})">Hand ${i + 1}</button>`).join('') + '</div>';

  // The four hands as dealt, in play order from the first player
  const f = g.first_seats[h];
  const dealt = [0, 1, 2, 3].map(i => {
    const s = ((f - i) % 4 + 4) % 4;
    const cards = [...g.deals[h][s]].sort((x, y) => (x % 10) - (y % 10) || x - y).map(_archCard).join('');
    return `<div class="arch-seat arch-t${s % 2}"><div class="arch-seat-name">${i === 0 ? '▶ ' : ''}${_esc(_archSeatName(g.seats[s]))}
      ${s === me ? '<small>(you)</small>' : ''}</div><div class="arch-cards">${cards}</div></div>`;
  }).join('');

  // Points of this hand, and what the simulated lineups got with the same cards (xP, team 0 / team 1)
  const pts = g.points[h];
  const lus = g.lineups.filter(lu => lu.runs);
  const luHead = lus.map(lu => `<th colspan="2" title="${_esc(lu.label)}: ${_esc(lu.seats.join(', '))}">${_esc(lu.name)} xP</th>`).join('');
  const rows = ARCH_CATS.map(c => `<tr><td>${ARCH_CAT_LABEL[c]}</td><td>${pts[c][0] || '–'}</td><td>${pts[c][1] || '–'}</td>` +
    lus.map(lu => `<td class="xp">${lu.hand_xp[h][c][0].toFixed(2)}</td><td class="xp">${lu.hand_xp[h][c][1].toFixed(2)}</td>`).join('') + '</tr>').join('');
  const sum = (o, t) => ARCH_CATS.reduce((acc, c) => acc + o[c][t], 0);
  const tot = `<tr class="arch-tot"><td>Hand</td><td>${sum(pts, 0)}</td><td>${sum(pts, 1)}</td>` +
    lus.map(lu => `<td class="xp">${sum(lu.hand_xp[h], 0).toFixed(1)}</td><td class="xp">${sum(lu.hand_xp[h], 1).toFixed(1)}</td>`).join('') + '</tr>';
  const table = `<table class="arch-table"><thead><tr><th></th><th>A</th><th>B</th>${luHead}</tr></thead>
    <tbody>${rows}${tot}</tbody></table>`;

  // Moves of this hand (40), of the real game or of a simulated one
  const moves = _arch.plays[_arch.play].slice(h * 40, h * 40 + 40);
  const seats = _arch.play === 'game' ? g.seats.map(_archSeatName) : _arch.plays[_arch.play + ':seats'];
  const opts = [`<option value="game">This game</option>`].concat(lus.flatMap(lu =>
    Array.from({length: Math.min(lu.runs, 10)}, (_, r) =>
      `<option value="${lu.index}:${r}" ${_arch.play === `${lu.index}:${r}` ? 'selected' : ''}>${_esc(lu.label)} · game ${r + 1}</option>`))).join('');
  const moveRows = moves.map(([s, c, cap], i) => {
    const take = cap === null ? '' : cap.length ? `<span class="arch-arrow">→</span>${cap.map(_archCard).join('')}`
                                                : '<span class="arch-arrow">→ asso piglia tutto</span>';
    return `<div class="arch-move arch-t${s % 2}"><span class="arch-mv-no">${i + 1}</span>
      <span class="arch-mv-name">${_esc(seats[s])}</span><span class="arch-cards">${_archCard(c)}${take}</span></div>`;
  }).join('');

  // The simulated lineups over the whole game
  const luTable = lus.length ? `<table class="arch-table"><thead><tr><th>Lineup</th><th>Games</th><th>A</th><th>B</th><th>A wins</th></tr></thead><tbody>` +
    lus.map(lu => `<tr><td title="${_esc(lu.seats.join(', '))}">${_esc(lu.label)}<div class="arch-dim">${_esc(lu.seats.join(' · '))}</div></td>
      <td>${lu.runs}</td><td>${lu.final_xp[0].toFixed(1)}</td><td>${lu.final_xp[1].toFixed(1)}</td>
      <td>${Math.round(100 * lu.wins[0] / lu.runs)}%</td></tr>`).join('') + '</tbody></table>'
    : '<p class="arch-note">No simulations for this game.</p>';

  // Other games dealt the same cards
  const m = _arch.matches;
  let same = '';
  if (m) {
    const hm = m.hands[h].games;
    same = `<div class="arch-sub">Same cards elsewhere</div>
      <p class="arch-note">Whole deck: ${m.deck.length ? m.deck.length + ' other game(s)' : 'never dealt before'} ·
        this hand: ${hm.length ? hm.length + ' other game(s)' : 'never dealt before'}</p>
      ${hm.length ? _archMatchList(hm, h) : ''}
      <p class="arch-key" title="Search this to find the deck again">deck ${_esc(g.deck_key)}</p>`;
  }

  let res = '';
  const team = me === null || me === undefined ? null : me % 2;
  const r = g.result && team !== null && g.result.teams[String(team)];
  if (r) {
    res = `<p class="arch-note">Your team's margin ${r.you_margin >= 0 ? '+' : ''}${r.you_margin} vs
      ${_esc(g.result.reference)}'s ${r.bot_margin >= 0 ? '+' : ''}${r.bot_margin.toFixed(1)} with the same cards
      (${r.runs} games): <b class="${r.delta >= 0 ? 'arch-win' : 'arch-loss'}">${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}</b></p>`;
  }

  document.getElementById('archive-body').innerHTML = `${head}${res}${tabs}
    <div class="arch-sub">Dealt</div><div class="arch-deal">${dealt}</div>
    <div class="arch-sub">Points</div>${table}
    <div class="arch-sub">Moves <select class="arch-select" onchange="archivePlay(this.value)">${opts}</select></div>
    <div class="arch-moves">${moveRows}</div>
    <div class="arch-sub">Simulated lineups (whole game)</div>${luTable}
    ${same}`;
}


// ── Moving the phone's games to a server: Export (offline app) → file → Import (server's archive page) ──
function _archTransferBar() {
  if (window.SCOPONE_OFFLINE) {
    return `<div class="arch-transfer">
      <button class="pregame-btn grey" onclick="archiveExport()">⬇ Export games to a file</button>
      <p class="arch-note" id="arch-io-note">To see them on the PC: import the file in the archive of the online app.</p>
    </div>`;
  }
  return `<div class="arch-transfer">
    <button class="pregame-btn grey" onclick="document.getElementById('arch-import-file').click()">⬆ Import games from the phone</button>
    <input type="file" id="arch-import-file" accept=".json,application/json,text/plain" style="display:none"
           onchange="archiveImport(this)">
    <p class="arch-note" id="arch-io-note"></p>
  </div>`;
}

async function archiveExport() {
  const note = document.getElementById('arch-io-note');
  try {
    const data = await (await fetch('/api/archive/export')).json();
    if (!data.games || !data.games.length) {
      note.textContent = 'No finished games to export yet.';
      return;
    }
    const name = `scopone-games-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([JSON.stringify(data)], name, {type: 'application/json'});
    const count = `${data.games.length} game${data.games.length === 1 ? '' : 's'}`;
    // On a phone: the share sheet (save to Files, AirDrop, mail…); elsewhere: a download
    if (navigator.canShare && navigator.canShare({files: [file]})) {
      try {
        await navigator.share({files: [file], title: 'Scopone games'});
        note.textContent = `${count} exported. Import the file in the archive of the online app.`;
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    note.textContent = `${count} exported to ${name}. Import it in the archive of the online app.`;
  } catch (e) {
    note.textContent = `Export failed: ${e.message || e}`;
  }
}

async function archiveImport(input) {
  const note = document.getElementById('arch-io-note');
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (!myPlayerId) {
    note.textContent = 'Log in first: the games are added to your account.';
    return;
  }
  note.textContent = `Importing ${file.name}… (every game is replayed to check it)`;
  try {
    const resp = await fetch(`/api/archive/import?player_id=${encodeURIComponent(myPlayerId)}`,
                             {method: 'POST', headers: {'Content-Type': 'application/json'}, body: await file.text()});
    const r = await resp.json();
    if (!resp.ok) throw new Error(r.detail || resp.status);
    await archiveList(true);
    const parts = [`${r.added} imported`];
    if (r.already) parts.push(`${r.already} already here`);
    if (r.rejected) parts.push(`${r.rejected} rejected (${r.errors.map(_esc).join('; ')})`);
    document.getElementById('arch-io-note').innerHTML = parts.join(', ') + '.';
  } catch (e) {
    note.textContent = `Import failed: ${e.message || e}`;
  }
}
