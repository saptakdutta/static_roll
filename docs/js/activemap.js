// Active Map module: displays the currently-loaded map with pan (drag),
// zoom (wheel + buttons), a world-space grid, and placeable tokens.
//
// Tokens live inside ".map-layer" (world space) alongside the map image and
// grid, so they pan/zoom in lockstep. Tokens snap to the per-map grid cell
// size on release. Every token carries an `owner` (this browser's peerId):
// in 5c-1 you own everything, but the drag handler already enforces
// "only the owner may move a token" — the foundation for P2P in 5d.

import { getPeerId } from "./peer.js";

const MAPS_PATH = "./maps";
const TOKENS_PATH = "./tokens";
const ACTIVE_KEY = "staticroll.activeMap";
const GRID_KEY = "staticroll.mapGrids";
const TOKENS_KEY = "staticroll.mapTokens";

const DEFAULT_CELL = 70;
const MIN_CELL = 20;
const MAX_CELL = 300;

// View transform state (shared per render).
let scale = 1;
let originX = 0;
let originY = 0;

// Per-render references/state.
let myPeerId = null;
let tokenManifest = null;
let currentSlug = null;
let selectedTokenId = null;

function getActive() {
  try {
    return JSON.parse(localStorage.getItem(ACTIVE_KEY));
  } catch {
    return null;
  }
}

// ---- Per-map grid settings ---------------------------------------------

function loadGridSettings() {
  try {
    return JSON.parse(localStorage.getItem(GRID_KEY)) || {};
  } catch {
    return {};
  }
}

function getGridFor(slug) {
  const all = loadGridSettings();
  const g = all[slug] || {};
  return {
    show: g.show != null ? g.show : false,
    cell: g.cell != null ? g.cell : DEFAULT_CELL,
  };
}

function saveGridFor(slug, settings) {
  const all = loadGridSettings();
  all[slug] = settings;
  localStorage.setItem(GRID_KEY, JSON.stringify(all));
}

// ---- Per-map token storage ---------------------------------------------

function loadAllTokens() {
  try {
    return JSON.parse(localStorage.getItem(TOKENS_KEY)) || {};
  } catch {
    return {};
  }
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

// ---- Token manifest (repo tokens) --------------------------------------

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

// Resolve a token's image URL from its `src` (repo:<slug> for now).
function tokenImageUrl(src) {
  if (src && src.startsWith("repo:")) {
    const slug = src.slice(5);
    const entry = (tokenManifest?.tokens || []).find((t) => t.slug === slug);
    if (entry) return `${TOKENS_PATH}/${entry.file}`;
  }
  return ""; // unknown/unsupported (idb: handled in 5c-2)
}

// ---- Render -------------------------------------------------------------

export async function renderActiveMap(container) {
  myPeerId = getPeerId();
  selectedTokenId = null;

  const active = getActive();

  if (!active || !active.file) {
    container.innerHTML = `
      <div class="activemap">
        <h2>Active Map</h2>
        <p class="muted">No map loaded. Go to the <strong>Maps</strong> tab and click
        “Load into Active Map” to place one on the table.</p>
      </div>`;
    return;
  }

  const slug = active.slug || active.file;
  currentSlug = slug;
  const grid = getGridFor(slug);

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

  const viewport = container.querySelector("#map-viewport");
  const layer = container.querySelector("#map-layer");
  const img = container.querySelector("#map-image");
  const gridEl = container.querySelector("#map-grid");
  const tokenLayer = container.querySelector("#token-layer");

  // Reset transform on each load.
  scale = 1;
  originX = 0;
  originY = 0;
  applyTransform(layer);

  function sizeToImage() {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w && h) {
      layer.style.width = `${w}px`;
      layer.style.height = `${h}px`;
      gridEl.style.width = `${w}px`;
      gridEl.style.height = `${h}px`;
      tokenLayer.style.width = `${w}px`;
      tokenLayer.style.height = `${h}px`;
    }
    applyGrid();
    renderTokens();
  }
  if (img.complete) {
    sizeToImage();
  } else {
    img.addEventListener("load", sizeToImage);
  }

  // ---- Grid rendering ----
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

  container.querySelector("#grid-show").addEventListener("change", () => {
    applyGrid();
    persistGrid();
  });
  container.querySelector("#grid-cell").addEventListener("input", () => {
    applyGrid();
    persistGrid();
    renderTokens(); // re-place tokens' pixel sizes to the new cell
  });

  // ---- Token rendering ----
  function renderTokens() {
    const cell = currentCell();
    const tokens = getTokensFor(slug);
    tokenLayer.innerHTML = tokens
      .map((t) => {
        const url = tokenImageUrl(t.src);
        const px = (t.size || 1) * cell;
        const mine = t.owner === myPeerId;
        const selected = t.id === selectedTokenId;
        return `
          <div class="token ${mine ? "mine" : "theirs"} ${selected ? "selected" : ""}"
               data-token-id="${t.id}"
               style="left:${t.x}px; top:${t.y}px; width:${px}px; height:${px}px;">
            <img src="${url}" alt="" draggable="false"
                 onerror="this.classList.add('missing');" />
            ${
              selected && mine
                ? `<button class="token-del" data-del="${t.id}" title="Remove token">✕</button>
                   <button class="token-size" data-size="${t.id}" title="Toggle 1×1 / 2×2">${t.size === 2 ? "2×2" : "1×1"}</button>`
                : ""
            }
          </div>`;
      })
      .join("");
  }

  // Add a token at the current view center, snapped to the grid.
  function addTokenAtCenter(tokenSlug) {
    const cell = currentCell();
    const rect = viewport.getBoundingClientRect();
    // Center of viewport in world coordinates (inverse transform).
    const worldX = (rect.width / 2 - originX) / scale;
    const worldY = (rect.height / 2 - originY) / scale;
    const snapped = snapToGrid(worldX, worldY, cell, 1);

    const tokens = getTokensFor(slug);
    tokens.push({
      id: "t_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      src: `repo:${tokenSlug}`,
      x: snapped.x,
      y: snapped.y,
      size: 1,
      owner: myPeerId, // ownership stamped at creation
    });
    saveTokensFor(slug, tokens);
    renderTokens();
  }

  // Palette click → add token.
  container.querySelector(".token-palette").addEventListener("click", (e) => {
    const chip = e.target.closest(".token-chip");
    if (!chip) return;
    addTokenAtCenter(chip.dataset.tokenSlug);
  });

  // ---- Token interactions (select / delete / size / drag) ----
  let tokenDrag = null; // { id, offsetX, offsetY } in world coords

  tokenLayer.addEventListener("mousedown", (e) => {
    const delBtn = e.target.closest(".token-del");
    const sizeBtn = e.target.closest(".token-size");
    const tokenEl = e.target.closest(".token");

    // Delete
    if (delBtn) {
      e.stopPropagation();
      removeToken(delBtn.dataset.del);
      return;
    }
    // Size toggle
    if (sizeBtn) {
      e.stopPropagation();
      toggleSize(sizeBtn.dataset.size);
      return;
    }
    if (!tokenEl) return;

    const id = tokenEl.dataset.tokenId;
    const tokens = getTokensFor(slug);
    const tok = tokens.find((t) => t.id === id);
    if (!tok) return;

    // Select it.
    selectedTokenId = id;
    renderTokens();

    // Ownership check: only the owner may move the token.
    // (In 5c-1 you own everything; in 5d this blocks moving others' tokens.)
    if (tok.owner !== myPeerId) {
      e.stopPropagation(); // still prevent map-pan, but no move
      return;
    }

    // Begin drag: record cursor offset within token, in world units.
    e.stopPropagation(); // don't start a map pan
    const worldCursor = screenToWorld(e.clientX, e.clientY, viewport);
    tokenDrag = {
      id,
      offsetX: worldCursor.x - tok.x,
      offsetY: worldCursor.y - tok.y,
    };
  });

    window.addEventListener("mousemove", (e) => {
    if (!tokenDrag) return;
    const worldCursor = screenToWorld(e.clientX, e.clientY, viewport);
    // Track the live (unsnapped) position ON the drag state, so mouseup
    // snaps the actual dragged position (not a stale re-parsed value).
    tokenDrag.liveX = worldCursor.x - tokenDrag.offsetX;
    tokenDrag.liveY = worldCursor.y - tokenDrag.offsetY;
    // Move just this token's DOM element for smoothness.
    const el = tokenLayer.querySelector(`.token[data-token-id="${tokenDrag.id}"]`);
    if (el) {
      el.style.left = `${tokenDrag.liveX}px`;
      el.style.top = `${tokenDrag.liveY}px`;
    }
  });

    window.addEventListener("mouseup", () => {
    if (!tokenDrag) return;
    const cell = currentCell();
    const tokens = getTokensFor(slug);
    const tok = tokens.find((t) => t.id === tokenDrag.id);
    // Snap the LIVE dragged position (falls back to current if no move happened).
    if (tok) {
      const rawX = tokenDrag.liveX != null ? tokenDrag.liveX : tok.x;
      const rawY = tokenDrag.liveY != null ? tokenDrag.liveY : tok.y;
      const snapped = snapToGrid(rawX, rawY, cell, tok.size || 1);
      tok.x = snapped.x;
      tok.y = snapped.y;
      saveTokensFor(slug, tokens);
      renderTokens();
    }
    tokenDrag = null;
  });

  function removeToken(id) {
    let tokens = getTokensFor(slug);
    const tok = tokens.find((t) => t.id === id);
    if (!tok || tok.owner !== myPeerId) return; // only owner can remove
    tokens = tokens.filter((t) => t.id !== id);
    saveTokensFor(slug, tokens);
    if (selectedTokenId === id) selectedTokenId = null;
    renderTokens();
  }

  function toggleSize(id) {
    const cell = currentCell();
    const tokens = getTokensFor(slug);
    const tok = tokens.find((t) => t.id === id);
    if (!tok || tok.owner !== myPeerId) return;
    tok.size = tok.size === 2 ? 1 : 2;
    // Re-snap so the (possibly larger) token stays grid-aligned.
    const snapped = snapToGrid(tok.x, tok.y, cell, tok.size);
    tok.x = snapped.x;
    tok.y = snapped.y;
    saveTokensFor(slug, tokens);
    renderTokens();
  }

  // ---- Zoom (buttons) ----
  container.querySelector("#zoom-in").addEventListener("click", () => zoomAt(layer, viewport, 1.2));
  container.querySelector("#zoom-out").addEventListener("click", () => zoomAt(layer, viewport, 1 / 1.2));
  container.querySelector("#zoom-reset").addEventListener("click", () => {
    scale = 1;
    originX = 0;
    originY = 0;
    applyTransform(layer);
  });

  // ---- Zoom (wheel) ----
  viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAtPoint(layer, viewport, factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  // ---- Pan (drag on empty map) ----
  let dragging = false;
  let startX = 0;
  let startY = 0;

  viewport.addEventListener("mousedown", (e) => {
    // If the click began on a token, token handlers stopPropagation, so we
    // won't reach here. Clicking empty map deselects + starts a pan.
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

// ---- Helpers ------------------------------------------------------------

function clampCell(v) {
  if (!Number.isFinite(v)) return DEFAULT_CELL;
  return Math.min(MAX_CELL, Math.max(MIN_CELL, v));
}

function applyTransform(layer) {
  layer.style.transform = `translate(${originX}px, ${originY}px) scale(${scale})`;
}

// Convert a screen (client) point to world coordinates inside .map-layer.
function screenToWorld(clientX, clientY, viewport) {
  const rect = viewport.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  return {
    x: (px - originX) / scale,
    y: (py - originY) / scale,
  };
}

// Snap a token's top-left so its NxN footprint sits on grid cells, and
// keep it centered on the cell(s) it occupies.
function snapToGrid(worldX, worldY, cell, size) {
  // Treat (worldX, worldY) as the token's top-left; snap that to a cell line.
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
