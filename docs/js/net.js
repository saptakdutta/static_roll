// docs/js/net.js
// Networking module (Phase 5d-3): PeerJS-based session layer.
// Star topology — the DM is the hub/authority; players connect only to the DM.
//   5d-1: connections + presence.
//   5d-2: full-state sync on join (setBoardProvider / full-state / onFullState).
//   5d-3: live token sync + ownership enforcement + mid-session map/grid changes.
//
// PeerJS is stored in ./vendor as an ES module, so it also loads offline.
// Data flows peer-to-peer; the public broker is used only for the handshake.

import Peer from "./vendor/peerjs.esm.js";

const PROTOCOL_VERSION = 1;
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let peer = null;               // PeerJS instance
let role = null;               // "dm" | "player" | null
let myPeerId = null;
let myName = null;
let roomCode = null;

// DM side: connected players  Map<peerId, { conn, name }>
const connections = new Map();
// Player side: single connection to the DM
let dmConn = null;

// DM supplies a snapshot of the current board on demand (set by activemap.js)
let boardProvider = null;

// Registered callbacks
const handlers = {
  onStatus: () => {},
  onRoster: () => {},
  onError: () => {},
  onStarted: () => {},
  onEnded: () => {},
  onFullState: () => {},   // 5d-2: player receives the DM's board
  onChange: () => {},      // 5d-3: inbound token-* / map-change / grid-change
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function onNet(newHandlers = {}) {
  Object.assign(handlers, newHandlers);
}

export function setBoardProvider(fn) {
  boardProvider = typeof fn === "function" ? fn : null;
}

export function getSession() {
  if (!role) return null;
  return {
    role,
    peerId: myPeerId,
    name: myName,
    code: roomCode,
    roster: buildRoster(),
  };
}

export function hostSession(name) {
  cleanup();
  role = "dm";
  myName = name;
  roomCode = makeRoomCode();
  myPeerId = `staticroll-${roomCode}`;

  handlers.onStatus(`Creating room ${roomCode}…`);

  peer = new Peer(myPeerId, { config: ICE });

  peer.on("open", (id) => {
    myPeerId = id;
    handlers.onStarted({ role, code: roomCode, peerId: myPeerId });
    handlers.onStatus(`Hosting room ${roomCode}`);
    handlers.onRoster(buildRoster());
  });

  peer.on("connection", (conn) => {
    conn.on("open", () => {
      conn.on("data", (msg) => handleDmMessage(conn, msg));
    });
    conn.on("close", () => {
      removeConnection(conn.peer);
    });
    conn.on("error", () => {
      removeConnection(conn.peer);
    });
  });

  peer.on("error", (err) => {
    handlers.onError(err?.message || String(err));
  });

  return roomCode;
}

export function joinSession(code, name) {
  cleanup();
  role = "player";
  myName = name;
  roomCode = normalizeCode(code);
  const dmId = `staticroll-${roomCode}`;

  handlers.onStatus(`Joining room ${roomCode}…`);

  peer = new Peer({ config: ICE });

  peer.on("open", (id) => {
    myPeerId = id;
    dmConn = peer.connect(dmId, { reliable: true });

    dmConn.on("open", () => {
      send(dmConn, { v: PROTOCOL_VERSION, type: "hello", peerId: myPeerId, name: myName });
      handlers.onStarted({ role, code: roomCode, peerId: myPeerId });
      handlers.onStatus(`Connected to room ${roomCode}`);
    });

    dmConn.on("data", (msg) => handlePlayerMessage(msg));

    dmConn.on("close", () => {
      handlers.onStatus("Disconnected from DM.");
      handlers.onEnded({ reason: "dm-closed" });
      cleanup();
    });

    dmConn.on("error", (err) => {
      handlers.onError(err?.message || "Connection error.");
    });
  });

  peer.on("error", (err) => {
    handlers.onError(err?.message || String(err));
  });

  return roomCode;
}

export function endSession() {
  if (role === "player" && dmConn && dmConn.open) {
    try { send(dmConn, { v: PROTOCOL_VERSION, type: "bye" }); } catch { /* ignore */ }
  }
  const wasRole = role;
  cleanup();
  handlers.onEnded({ reason: wasRole === "dm" ? "host-ended" : "left" });
}

// ---------------------------------------------------------------------------
// 5d-3: outbound change sender (called by activemap.js via applyChange)
// ---------------------------------------------------------------------------
// change is one of:
//   { type:"token-add",    token }
//   { type:"token-move",   id, x, y }
//   { type:"token-remove", id }
//   { type:"token-resize", id, size, x, y }
//   { type:"map-change",   map }               (DM only)
//   { type:"grid-change",  gridCell, gridShow } (DM only)

export function sendChange(change) {
  if (!role) return;

  if (role === "dm") {
    // DM applies locally (caller already did) and broadcasts to everyone.
    dmBroadcast({ v: PROTOCOL_VERSION, ...change });
  } else {
    // Player sends intent to the DM, who validates + relays.
    if (dmConn && dmConn.open) {
      send(dmConn, { v: PROTOCOL_VERSION, ...change, from: myPeerId });
    }
  }
}

// ---------------------------------------------------------------------------
// DM-side message handling
// ---------------------------------------------------------------------------

function handleDmMessage(conn, msg) {
  if (!msg || msg.v !== PROTOCOL_VERSION) return;

  switch (msg.type) {
    case "hello": {
      connections.set(conn.peer, { conn, name: msg.name || "Player" });
      const roster = buildRoster();

      // Greet the newcomer, then announce presence to all.
      send(conn, { v: PROTOCOL_VERSION, type: "welcome", roster });
      dmBroadcast({ v: PROTOCOL_VERSION, type: "presence", roster });
      handlers.onRoster(roster);

      // 5d-2: send the joining player the full current board.
      if (boardProvider) {
        const board = boardProvider();
        send(conn, { v: PROTOCOL_VERSION, type: "full-state", board });
      }
      break;
    }

    case "bye": {
      removeConnection(conn.peer);
      break;
    }

    // 5d-3: player-originated token intents — validate ownership, then relay.
    case "token-add":
    case "token-move":
    case "token-remove":
    case "token-resize": {
      if (!validatePlayerChange(conn.peer, msg)) return;

      // Apply to the DM's own board + UI, then rebroadcast to all others.
      handlers.onChange(stripMeta(msg));
      dmBroadcast(stripMeta(msg), conn.peer /* exclude sender */);
      break;
    }

    default:
      break;
  }
}

// Ownership backstop: a player may only act on tokens they own.
// token-add is always allowed (creator stamps their own owner).
function validatePlayerChange(senderPeerId, msg) {
  if (msg.type === "token-add") {
    return msg.token && msg.token.owner === senderPeerId;
  }
  const board = boardProvider ? boardProvider() : null;
  const tok = board?.tokens?.find((t) => t.id === msg.id);
  if (!tok) return false;
  return tok.owner === senderPeerId;
}

// ---------------------------------------------------------------------------
// Player-side message handling
// ---------------------------------------------------------------------------

function handlePlayerMessage(msg) {
  if (!msg || msg.v !== PROTOCOL_VERSION) return;

  switch (msg.type) {
    case "welcome":
      handlers.onRoster(msg.roster || []);
      break;

    case "presence":
      handlers.onRoster(msg.roster || []);
      break;

    case "full-state":            // 5d-2
      handlers.onFullState(msg.board || null);
      break;

    // 5d-3: authoritative broadcasts from the DM.
    case "token-add":
    case "token-move":
    case "token-remove":
    case "token-resize":
    case "map-change":
    case "grid-change":
      handlers.onChange(stripMeta(msg));
      break;

    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dmBroadcast(msg, excludePeerId = null) {
  for (const [peerId, { conn }] of connections) {
    if (peerId === excludePeerId) continue;
    if (conn && conn.open) send(conn, msg);
  }
}

function send(conn, msg) {
  try { conn.send(msg); } catch (err) { handlers.onError(err?.message || String(err)); }
}

function removeConnection(peerId) {
  if (connections.has(peerId)) {
    connections.delete(peerId);
    const roster = buildRoster();
    dmBroadcast({ v: PROTOCOL_VERSION, type: "presence", roster });
    handlers.onRoster(roster);
  }
}

function buildRoster() {
  const roster = [];
  if (role === "dm") {
    roster.push({ peerId: myPeerId, name: myName, role: "dm" });
    for (const [peerId, { name }] of connections) {
      roster.push({ peerId, name, role: "player" });
    }
  }
  return roster;
}

function stripMeta(msg) {
  // Remove transport-only fields before applying/rebroadcasting.
  const { v, from, ...rest } = msg;
  return rest;
}

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

function normalizeCode(code) {
  return String(code || "").trim().toUpperCase();
}

function cleanup() {
  try {
    for (const [, { conn }] of connections) { if (conn) conn.close(); }
  } catch { /* ignore */ }
  connections.clear();

  if (dmConn) { try { dmConn.close(); } catch { /* ignore */ } dmConn = null; }
  if (peer)   { try { peer.destroy(); } catch { /* ignore */ } peer = null; }

  role = null;
  myPeerId = null;
  roomCode = null;
  boardProvider = null;
}
