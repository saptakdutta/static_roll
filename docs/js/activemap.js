// Active Map module: map display with pan/zoom, world-space grid, placeable
// snap-to-grid tokens, and a P2P session bar with connection + presence.
//   5d-1: connection + presence.
//   5d-2: full-state sync on join (in-memory session board, board provider).
//   5d-3: live token sync through the DM hub, ownership enforcement, DM override,
//         and mid-session map/grid changes.

import { getPeerId, getDisplayName, setDisplayName } from "./peer.js";
import {
  onNet, hostSession, joinSession, endSession, getSession,
  setBoardProvider, sendChange,
} from "./net.js";

const MAPS_PATH = "./maps";
const TOKENS_PATH = "./tokens";
const ACTIVE_KEY = "staticroll.activeMap";
const GRID_KEY = "staticroll.mapGrids";
const TOKENS_KEY = "staticroll.mapTokens";

const DEFAULT_CELL = 70;
const MIN_CELL = 20;
const MAX_CELL = 300;

let scale = 1;
let originX = 0;
let originY = 0;

let myPeerId = null;
let tokenManifest = null;
let currentSlug = null;
let selectedTokenId = null;

// ── 5d-2/5d-3: session state ────────────────────────────────────────────────
let inSession = false;
let sessionRole = null;        // "dm" | "player"
let sessionBoard = null;       // { map:{slug,file,title}|null, tokens:[], gridCell, gridShow }
let lastRoster = [];           // retained so re-renders can restore presence UI

// Module-level handles so network callbacks (registered in wireSessionBar) can
// drive the render routines defined inside renderActiveMap's scope.
let _activeContainer = null;
let _renderTokens = () => {};
let _applyGrid = () => {};
let _rerenderView = () => {};

function getActive() {
  try { return JSON.parse(localStorage.getItem(ACTIVE_KEY)); } catch { return null; }
}

// In a session a PLAYER follows the DM's map (session board); the DM follows
// their own local navigation and is authoritative.
function getActiveMap() {
  if (inSession && sessionRole === "player" && sessionBoard) return sessionBoard.map;
  return getActive();
}

// ---- Per-map grid settings ---------------------------------------------

function loadGridSettings() {
  try { return JSON.parse(localStorage.getItem(GRID_KEY)) || {}; } catch { return {}; }
}
function getGridFor(slug) {
  const all = loadGridSettings();
  const g = all[slug] || {};
  return { show: g.show != null ? g.show : false, cell: g.cell != null ? g.cell : DEFAULT_CELL };
}
function saveGridFor(slug, settings) {
  const all = loadGridSettings();
  all[slug] = settings;
  localStorage.setItem(GRID_KEY, JSON.stringify(all));
}
// In a session, grid comes from the (shared) session board.
function getActiveGrid(slug) {
  if (inSession && sessionBoard && sessionBoard.gridCell != null) {
    return { show: !!sessionBoard.gridShow, cell: sessionBoard.gridCell };
  }
  return getGridFor(slug);
}

// ---- Per-map token storage ---------------------------------------------

function loadAllTokens() {
  try { return JSON.parse(localStorage.getItem(TOKENS_KEY)) || {}; } catch { return {}; }
}
function getTokensFor(slug) {
  const all = loadAllTokens();
  return Array.isArray(all[slug]) ? all[slug] : [];
}
function saveTokensFor(slug, tokens) {
  const all = loadAllTokens();
  all[slug] = tokens;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(all));
}

// ---- Board-source abstraction (5d-2) ------------------------------------
// In a session, token reads/writes route to the in-memory session board and
// localStorage is left untouched. Solo play uses localStorage as before.

function readTokens(slug) {
  if (inSession && sessionBoard) {
    return Array.isArray(sessionBoard.tokens) ? sessionBoard.tokens.slice() : [];
  }
  return getTokensFor(slug);
}
function writeTokens(slug, tokens) {
  if (inSession && sessionBoard) { sessionBoard.tokens = tokens.slice(); return; }
  saveTokensFor(slug, tokens);
}

// ---- Ownership (5d-3) ---------------------------------------------------
// Owner may act on their own tokens; the DM may act on anything.
function canActOn(tok) {
  if (inSession && sessionRole === "dm") return true;
  return tok.owner === myPeerId;
}

// ---- The single mutation funnel (5d-2/5d-3) -----------------------------
// All local token/map/grid mutations funnel through here: mutate the active
// board, re-render, and (in session, when locally originated) emit to the net.
function applyChange(change, opts = {}) {
  const fromNetwork = !!opts.fromNetwork;
  const slug = currentSlug;

  if (change.type === "map-change") {
    if (inSession && sessionBoard) {
      sessionBoard.map = change.map || null;
      if (change.tokens) sessionBoard.tokens = change.tokens.slice();
      if (change.gridCell != null) sessionBoard.gridCell = change.gridCell;
      if (change.gridShow != null) sessionBoard.gridShow = change.gridShow;
    }
    _rerenderView();
    if (inSession && !fromNetwork) sendChange(change);
    return;
  }

  if (change.type === "grid-change") {
    if (inSession && sessionBoard) {
      sessionBoard.gridCell = change.gridCell;
      sessionBoard.gridShow = change.gridShow;
    }
    _applyGrid();
    _renderTokens();
    if (inSession && !fromNetwork) sendChange(change);
    return;
  }

  let tokens = readTokens(slug);
  switch (change.type) {
    case "token-add":
      if (!tokens.some((t) => t.id === change.token.id)) tokens.push(change.token);
      break;
    case "token-move": {
      const t = tokens.find((x) => x.id === change.id);
      if (t) { t.x = change.x; t.y = change.y; }
      break;
    }
    case "token-remove":
      tokens = tokens.filter((t) => t.id !== change.id);
      if (selectedTokenId === change.id) selectedTokenId = null;
      break;
    case "token-resize": {
      const t = tokens.find((x) => x.id === change.id);
      if (t) { t.size = change.size; t.x = change.x; t.y = change.y; }
      break;
    }
    default:
      return;
  }
  writeTokens(slug, tokens);
  _renderTokens();
  if (inSession && !fromNetwork) sendChange(change);
}

// ---- Token manifest -----------------------------------------------------

async function loadTokenManifest() {
  if (tokenManifest) return tokenManifest;
  try {
    const res = await fetch(`${TOKENS_PATH}/index.json`);
    if (!res.ok) throw new Error();
    tokenManifest = await res.json();
  } catch {
    tokenManifest = { tokens: [] };
  }
  return tokenManifest;
}
function tokenImageUrl(src) {
  if (src && src.startsWith("repo:")) {
    const slug = src.slice(5);
    const entry = (tokenManifest?.tokens || []).find((t) => t.slug === slug);
    if (entry) return `${TOKENS_PATH}/${entry.file}`;
  }
  return "";
}

// ---- Render -------------------------------------------------------------

export async function renderActiveMap(container) {
  myPeerId = getPeerId();
  selectedTokenId = null;
  _activeContainer = container;
  _rerenderView = () => renderActiveMap(container);

  // DM authoritative: if the DM navigated to a different local map mid-session,
  // adopt it into the session board and broadcast it to players.
  if (inSession && sessionRole === "dm" && sessionBoard) {
    const am = getActive();
    const amSlug = am ? (am.slug || am.file) : null;
    const sbSlug = sessionBoard.map ? (sessionBoard.map.slug || sessionBoard.map.file) : null;
    if (amSlug !== sbSlug) {
      const g = am ? getGridFor(amSlug) : { cell: DEFAULT_CELL, show: false };
      sessionBoard.map = am;
      sessionBoard.tokens = am ? getTokensFor(amSlug) : [];
      sessionBoard.gridCell = g.cell;
      sessionBoard.gridShow = g.show;
      sendChange({
        type: "map-change", map: am, tokens: sessionBoard.tokens,
        gridCell: g.cell, gridShow: g.show,
      });
    }
  }

  const active = getActiveMap();

  if (!active || !active.file) {
    container.innerHTML = `
      <div class="activemap">
        <h2>Active Map</h2>
        ${buildSessionBarHTML()}
        <p class="muted">No map loaded. Go to the <strong>Maps</strong> tab and click
        “Load into Active Map” to place one on the table.</p>
      </div>`;
    _renderTokens = () => {};
    _applyGrid = () => {};
    wireSessionBar(container);
    return;
  }

  const slug = active.slug || active.file;
  currentSlug = slug;
  const grid = getActiveGrid(slug);

  await loadTokenManifest();
  const palette = (tokenManifest.tokens || [])
    .map(
      (t) => `
      <button class="token-chip" data-token-slug="${t.slug}" title="Add ${t.name}">
        <img src="${TOKENS_PATH}/${t.file}" alt="${t.name}"
             onerror="this.classList.add('missing'); this.alt='?';" />
        <span>${t.name}</span>
      </button>`
    )
    .join("");

  container.innerHTML = `
    <div class="activemap">
      ${buildSessionBarHTML()}

      <div class="activemap-bar">
        <h2>Active Map</h2>
        <span class="muted">${active.title || active.file}</span>
        <div class="activemap-controls">
          <label class="grid-toggle" title="Show / hide grid">
            <input type="checkbox" id="grid-show" ${grid.show ? "checked" : ""} /> Grid
          </label>
          <label class="grid-cell" title="Grid square size in map pixels">
            px/sq
            <input type="number" id="grid-cell" min="${MIN_CELL}" max="${MAX_CELL}" value="${grid.cell}" />
          </label>
          <button id="zoom-out" title="Zoom out">−</button>
          <button id="zoom-reset" title="Reset view">Reset</button>
          <button id="zoom-in" title="Zoom in">+</button>
        </div>
      </div>

      <div class="token-palette" title="Click a token to add it to the map">
        ${palette || '<span class="muted">No tokens. Add images to <code>docs/tokens/</code> and list them in <code>index.json</code>.</span>'}
      </div>

      <div id="map-viewport" class="map-viewport">
        <div id="map-layer" class="map-layer">
          <img id="map-image" class="map-image"
               src="${MAPS_PATH}/${active.file}" alt="${active.title || ""}"
               draggable="false"
               onerror="this.classList.add('missing'); this.alt='Image not found: ${active.file}';" />
          <div id="map-grid" class="map-grid"></div>
          <div id="token-layer" class="token-layer"></div>
        </div>
      </div>
      <p class="map-hint muted">Drag map to pan • Scroll to zoom • Click a palette token to place • Drag a token to move (snaps to grid)</p>
    </div>`;

  wireSessionBar(container);

  const viewport = container.querySelector("#map-viewport");
  const layer = container.querySelector("#map-layer");
  const img = container.querySelector("#map-image");
  const gridEl = container.querySelector("#map-grid");
  const tokenLayer = container.querySelector("#token-layer");

  scale = 1; originX = 0; originY = 0;
  applyTransform(layer);

  function sizeToImage() {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w && h) {
      layer.style.width = `${w}px`; layer.style.height = `${h}px`;
      gridEl.style.width = `${w}px`; gridEl.style.height = `${h}px`;
      tokenLayer.style.width = `${w}px`; tokenLayer.style.height = `${h}px`;
    }
    applyGrid();
    renderTokens();
  }
  if (img.complete) sizeToImage();
  else img.addEventListener("load", sizeToImage);

  function currentCell() {
    return clampCell(Number(container.querySelector("#grid-cell").value));
  }
  function applyGrid() {
    const show = container.querySelector("#grid-show").checked;
    const cell = currentCell();
    gridEl.style.display = show ? "block" : "none";
    gridEl.style.backgroundSize = `${cell}px ${cell}px`;
  }
  function persistGrid() {
    saveGridFor(slug, {
      show: container.querySelector("#grid-show").checked,
      cell: currentCell(),
    });
  }

  // Expose the current render routines to the network callbacks.
  _renderTokens = renderTokens;
  _applyGrid = applyGrid;

  container.querySelector("#grid-show").addEventListener("change", () => {
    applyGrid();
    if (inSession && sessionBoard) {
      sessionBoard.gridShow = container.querySelector("#grid-show").checked;
      sessionBoard.gridCell = currentCell();
      if (sessionRole === "dm") {
        sendChange({ type: "grid-change", gridCell: sessionBoard.gridCell, gridShow: sessionBoard.gridShow });
      }
    } else {
      persistGrid();
    }
  });
  container.querySelector("#grid-cell").addEventListener("input", () => {
    applyGrid(); renderTokens();
    if (inSession && sessionBoard) {
      sessionBoard.gridCell = currentCell();
      sessionBoard.gridShow = container.querySelector("#grid-show").checked;
      if (sessionRole === "dm") {
        sendChange({ type: "grid-change", gridCell: sessionBoard.gridCell, gridShow: sessionBoard.gridShow });
      }
    } else {
      persistGrid();
    }
  });

  function renderTokens() {
    const cell = currentCell();
    const tokens = readTokens(slug);
    tokenLayer.innerHTML = tokens
      .map((t) => {
        const url = tokenImageUrl(t.src);
        const px = (t.size || 1) * cell;
        const mine = t.owner === myPeerId;
        const selected = t.id === selectedTokenId;
        const showControls = selected && canActOn(t);
        return `
          <div class="token ${mine ? "mine" : "theirs"} ${selected ? "selected" : ""}"
               data-token-id="${t.id}"
               style="left:${t.x}px; top:${t.y}px; width:${px}px; height:${px}px;">
            <img src="${url}" alt="" draggable="false" onerror="this.classList.add('missing');" />
            ${
              showControls
                ? `<button class="token-del" data-del="${t.id}" title="Remove token">✕</button>
                   <button class="token-size" data-size="${t.id}" title="Toggle 1×1 / 2×2">${t.size === 2 ? "2×2" : "1×1"}</button>`
                : ""
            }
          </div>`;
      })
      .join("");
  }

  function addTokenAtCenter(tokenSlug) {
    const cell = currentCell();
    const rect = viewport.getBoundingClientRect();
    const worldX = (rect.width / 2 - originX) / scale;
    const worldY = (rect.height / 2 - originY) / scale;
    const snapped = snapToGrid(worldX, worldY, cell, 1);
    const token = {
      id: "t_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      src: `repo:${tokenSlug}`,
      x: snapped.x, y: snapped.y, size: 1, owner: myPeerId,
    };
    applyChange({ type: "token-add", token });
  }

  container.querySelector(".token-palette").addEventListener("click", (e) => {
    const chip = e.target.closest(".token-chip");
    if (!chip) return;
    addTokenAtCenter(chip.dataset.tokenSlug);
  });

  let tokenDrag = null;

  tokenLayer.addEventListener("mousedown", (e) => {
    const delBtn = e.target.closest(".token-del");
    const sizeBtn = e.target.closest(".token-size");
    const tokenEl = e.target.closest(".token");

    if (delBtn) { e.stopPropagation(); removeToken(delBtn.dataset.del); return; }
    if (sizeBtn) { e.stopPropagation(); toggleSize(sizeBtn.dataset.size); return; }
    if (!tokenEl) return;

    const id = tokenEl.dataset.tokenId;
    const tokens = readTokens(slug);
    const tok = tokens.find((t) => t.id === id);
    if (!tok) return;

    selectedTokenId = id;
    renderTokens();

    if (!canActOn(tok)) { e.stopPropagation(); return; }

    e.stopPropagation();
    const worldCursor = screenToWorld(e.clientX, e.clientY, viewport);
    tokenDrag = { id, offsetX: worldCursor.x - tok.x, offsetY: worldCursor.y - tok.y };
  });

  window.addEventListener("mousemove", (e) => {
    if (!tokenDrag) return;
    const worldCursor = screenToWorld(e.clientX, e.clientY, viewport);
    tokenDrag.liveX = worldCursor.x - tokenDrag.offsetX;
    tokenDrag.liveY = worldCursor.y - tokenDrag.offsetY;
    const el = tokenLayer.querySelector(`.token[data-token-id="${tokenDrag.id}"]`);
    if (el) { el.style.left = `${tokenDrag.liveX}px`; el.style.top = `${tokenDrag.liveY}px`; }
  });

  window.addEventListener("mouseup", () => {
    if (!tokenDrag) return;
    const cell = currentCell();
    const tokens = readTokens(slug);
    const tok = tokens.find((t) => t.id === tokenDrag.id);
    if (tok && canActOn(tok)) {
      const rawX = tokenDrag.liveX != null ? tokenDrag.liveX : tok.x;
      const rawY = tokenDrag.liveY != null ? tokenDrag.liveY : tok.y;
      const snapped = snapToGrid(rawX, rawY, cell, tok.size || 1);
      applyChange({ type: "token-move", id: tok.id, x: snapped.x, y: snapped.y });
    }
    tokenDrag = null;
  });

  function removeToken(id) {
    const tokens = readTokens(slug);
    const tok = tokens.find((t) => t.id === id);
    if (!tok || !canActOn(tok)) return;
    applyChange({ type: "token-remove", id });
  }

  function toggleSize(id) {
    const cell = currentCell();
    const tokens = readTokens(slug);
    const tok = tokens.find((t) => t.id === id);
    if (!tok || !canActOn(tok)) return;
    const newSize = tok.size === 2 ? 1 : 2;
    const snapped = snapToGrid(tok.x, tok.y, cell, newSize);
    applyChange({ type: "token-resize", id, size: newSize, x: snapped.x, y: snapped.y });
  }

  container.querySelector("#zoom-in").addEventListener("click", () => zoomAt(layer, viewport, 1.2));
  container.querySelector("#zoom-out").addEventListener("click", () => zoomAt(layer, viewport, 1 / 1.2));
  container.querySelector("#zoom-reset").addEventListener("click", () => {
    scale = 1; originX = 0; originY = 0; applyTransform(layer);
  });

  viewport.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    zoomAtPoint(layer, viewport, factor, e.clientX, e.clientY);
  }, { passive: false });

  let dragging = false, startX = 0, startY = 0;
  viewport.addEventListener("mousedown", (e) => {
    if (e.target.closest(".token")) return;
    selectedTokenId = null;
    renderTokens();
    dragging = true;
    startX = e.clientX - originX;
    startY = e.clientY - originY;
    viewport.classList.add("dragging");
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    originX = e.clientX - startX;
    originY = e.clientY - startY;
    applyTransform(layer);
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
    viewport.classList.remove("dragging");
  });
}

// ---- Session bar --------------------------------------------------------

function buildSessionBarHTML() {
  const name = getDisplayName();
  return `
    <div class="session-bar">
      <div class="session-setup">
        <label class="session-name">Your name
          <input id="session-name" type="text" value="${name.replace(/"/g, "&quot;")}" placeholder="e.g. DM or your character" />
        </label>
        <button id="session-host" type="button">Host Session</button>
        <span class="session-join">
          <input id="session-code" type="text" placeholder="ROOM CODE" />
          <button id="session-join-btn" type="button">Join</button>
        </span>
      </div>
      <div id="session-live" class="session-live" hidden></div>
      <div id="session-presence" class="session-presence"></div>
      <div id="session-status" class="session-status muted"></div>
    </div>`;
}

function renderLiveBar(live, role, code, statusEl) {
  live.innerHTML =
    role === "dm"
      ? `<span class="session-dot hosting"></span> Hosting — Room code:
         <strong class="room-code">${code}</strong>
         <button id="session-copy" type="button">Copy</button>
         <button id="session-end" type="button">End Session</button>`
      : `<span class="session-dot connected"></span> Connected to
         <strong class="room-code">${code}</strong>
         <button id="session-end" type="button">Leave</button>`;
  const copyBtn = live.querySelector("#session-copy");
  if (copyBtn) {
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(code).then(
        () => { statusEl.textContent = "Room code copied."; },
        () => { statusEl.textContent = "Copy failed — share it manually."; }
      );
    });
  }
  live.querySelector("#session-end").addEventListener("click", () => endSession());
}

function wireSessionBar(container) {
  const nameInput = container.querySelector("#session-name");
  const hostBtn = container.querySelector("#session-host");
  const codeInput = container.querySelector("#session-code");
  const joinBtn = container.querySelector("#session-join-btn");
  const setup = container.querySelector(".session-setup");
  const live = container.querySelector("#session-live");
  const presenceEl = container.querySelector("#session-presence");
  const statusEl = container.querySelector("#session-status");

  nameInput.addEventListener("input", () => setDisplayName(nameInput.value));

  // DM supplies the authoritative board snapshot to joining players (5d-2).
  setBoardProvider(() => {
    if (sessionRole !== "dm" || !sessionBoard) return null;
    return {
      map: sessionBoard.map || null,
      tokens: Array.isArray(sessionBoard.tokens) ? sessionBoard.tokens.slice() : [],
      gridCell: sessionBoard.gridCell,
      gridShow: sessionBoard.gridShow,
    };
  });

  onNet({
    onStatus: (msg) => { statusEl.textContent = msg; },
    onError: (msg) => { statusEl.textContent = "⚠ " + msg; },
    onRoster: (roster) => { lastRoster = roster || []; renderPresence(presenceEl, lastRoster); },

    onStarted: ({ role, code }) => {
      inSession = true;
      sessionRole = role;

      if (role === "dm") {
        const g = currentSlug ? getGridFor(currentSlug) : { cell: DEFAULT_CELL, show: false };
        sessionBoard = {
          map: getActive(),
          tokens: currentSlug ? getTokensFor(currentSlug) : [],
          gridCell: g.cell,
          gridShow: g.show,
        };
      } else {
        sessionBoard = { map: null, tokens: [], gridCell: null, gridShow: false };
      }

      setup.hidden = true;
      live.hidden = false;
      renderLiveBar(live, role, code, statusEl);
    },

    onEnded: () => {
      inSession = false;
      sessionRole = null;
      sessionBoard = null;
      setBoardProvider(null);
      lastRoster = [];
      setup.hidden = false;
      live.hidden = true;
      live.innerHTML = "";
      renderPresence(presenceEl, []);
      _rerenderView();   // fall back to the solo/localStorage view
    },

    // 5d-2: joining player adopts the DM's board wholesale, then re-renders.
    onFullState: (board) => {
      if (!board) return;
      sessionBoard = {
        map: board.map || null,
        tokens: Array.isArray(board.tokens) ? board.tokens.slice() : [],
        gridCell: board.gridCell != null ? board.gridCell : null,
        gridShow: !!board.gridShow,
      };
      _rerenderView();
    },

    // 5d-3: authoritative inbound changes — apply without re-broadcasting.
    onChange: (change) => applyChange(change, { fromNetwork: true }),
  });

  hostBtn.addEventListener("click", () => {
    setDisplayName(nameInput.value);
    hostSession(nameInput.value);
  });
  joinBtn.addEventListener("click", () => {
    setDisplayName(nameInput.value);
    joinSession(codeInput.value, nameInput.value);
  });

  // Reflect an already-active session after a re-render (tab switch, map/grid
  // change, full-state adoption). Connections don't survive a page refresh.
  const s = getSession();
  if (s && s.role) {
    setup.hidden = true;
    live.hidden = false;
    renderLiveBar(live, s.role, s.code, statusEl);
    renderPresence(presenceEl, lastRoster);
  }
}

function renderPresence(el, roster) {
  if (!roster || !roster.length) { el.innerHTML = ""; return; }
  const mine = getPeerId();
  const chips = roster
    .map((p) => {
      const you = p.peerId === mine ? " (you)" : "";
      const dot = p.role === "dm" ? "dm" : "player";
      const label = p.role === "dm" ? `${p.name} (DM)` : p.name;
      return `<span class="presence-chip"><span class="presence-dot ${dot}"></span>${label}${you}</span>`;
    })
    .join("");
  el.innerHTML = `<span class="presence-count">Connected (${roster.length}):</span> ${chips}`;
}

// ---- Helpers ------------------------------------------------------------

function clampCell(v) {
  if (!Number.isFinite(v)) return DEFAULT_CELL;
  return Math.min(MAX_CELL, Math.max(MIN_CELL, v));
}
function applyTransform(layer) {
  layer.style.transform = `translate(${originX}px, ${originY}px) scale(${scale})`;
}
function screenToWorld(clientX, clientY, viewport) {
  const rect = viewport.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  return { x: (px - originX) / scale, y: (py - originY) / scale };
}
function snapToGrid(worldX, worldY, cell /*, size */) {
  const gx = Math.round(worldX / cell) * cell;
  const gy = Math.round(worldY / cell) * cell;
  return { x: gx, y: gy };
}
function zoomAt(layer, viewport, factor) {
  const rect = viewport.getBoundingClientRect();
  zoomAtPoint(layer, viewport, factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}
function zoomAtPoint(layer, viewport, factor, clientX, clientY) {
  const rect = viewport.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const newScale = Math.min(8, Math.max(0.2, scale * factor));
  const ratio = newScale / scale;
  originX = px - (px - originX) * ratio;
  originY = py - (py - originY) * ratio;
  scale = newScale;
  applyTransform(layer);
}
