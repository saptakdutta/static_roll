// Dice Roller module: build mix-and-match dice pools (e.g. 2d6 + 1d8 + 3),
// roll with animation, support advantage/disadvantage on d20, and keep a
// roll history in localStorage. Pure vanilla JS, no dependencies.
//
// Visuals: the d6 renders as a true CSS 3D cube that rotates to show its
// rolled face; other dice use distinct clip-path silhouettes.

const HISTORY_KEY = "staticroll.diceHistory";
const DIE_TYPES = [4, 6, 8, 10, 12, 20, 100];
const MAX_HISTORY = 30;

// Current pool: { 4: count, 6: count, ... }
let pool = {};
let modifier = 0;
let mode = "normal"; // "normal" | "adv" | "dis"

// ---- Dice logic ---------------------------------------------------------

function rollDie(sides) {
  return Math.floor(Math.random() * sides) + 1;
}

// Parse a text expression like "2d6 + 1d8 + 3" or "d20-1" into a pool+mod.
function parseExpression(expr) {
  const newPool = {};
  let mod = 0;
  const cleaned = expr.replace(/\s+/g, "").toLowerCase();
  const termRe = /([+-]?)(\d*)d(\d+)|([+-]?\d+)/g;
  let m;
  let matchedAny = false;
  while ((m = termRe.exec(cleaned)) !== null) {
    matchedAny = true;
    if (m[3]) {
      const sign = m[1] === "-" ? -1 : 1;
      const count = (m[2] === "" ? 1 : parseInt(m[2], 10)) * 1;
      const sides = parseInt(m[3], 10);
      if (!DIE_TYPES.includes(sides)) {
        throw new Error(`Unsupported die type: d${sides}`);
      }
      newPool[sides] = (newPool[sides] || 0) + count * (sign < 0 ? 0 : 1);
    } else if (m[4]) {
      mod += parseInt(m[4], 10);
    }
  }
  if (!matchedAny) throw new Error("Could not understand that expression.");
  return { pool: newPool, mod };
}

// Build a readable expression string from the current pool + modifier.
function poolToString() {
  const parts = DIE_TYPES.filter((s) => pool[s] > 0).map(
    (s) => `${pool[s]}d${s}`
  );
  let str = parts.join(" + ");
  if (modifier > 0) str += `${str ? " + " : ""}${modifier}`;
  else if (modifier < 0) str += ` - ${Math.abs(modifier)}`;
  return str || "—";
}

// Execute the roll. Returns a structured result.
function performRoll() {
  const groups = [];
  let total = 0;

  DIE_TYPES.forEach((sides) => {
    const count = pool[sides] || 0;
    for (let i = 0; i < count; i++) {
      if (sides === 20 && mode !== "normal") {
        const a = rollDie(20);
        const b = rollDie(20);
        const kept = mode === "adv" ? Math.max(a, b) : Math.min(a, b);
        groups.push({ sides, value: kept, pair: [a, b], mode });
        total += kept;
      } else {
        const v = rollDie(sides);
        groups.push({ sides, value: v });
        total += v;
      }
    }
  });

  total += modifier;
  return { groups, modifier, total, expr: poolToString(), mode };
}

// ---- History ------------------------------------------------------------

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
}

function saveHistory(list) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
}

function addHistory(result) {
  const list = loadHistory();
  list.unshift({
    expr: result.expr,
    total: result.total,
    mode: result.mode,
    detail: result.groups.map((g) => g.value),
    time: new Date().toLocaleTimeString(),
  });
  saveHistory(list);
}

// ---- Rendering ----------------------------------------------------------

export function renderDice(container) {
  pool = {};
  modifier = 0;
  mode = "normal";

  container.innerHTML = `
  <div class="dice">
    <section class="panel">
      <h3>Build Your Roll</h3>
      <div class="dice-buttons">
        ${DIE_TYPES.map(
          (s) => `<button class="die-btn" data-die="${s}">d${s}</button>`
        ).join("")}
      </div>

      <div class="dice-controls">
        <label>Modifier
          <input type="number" id="dice-mod" value="0" />
        </label>
        <div class="dice-mode" role="group" aria-label="Roll mode">
          <button data-mode="normal" class="active">Normal</button>
          <button data-mode="adv">Advantage</button>
          <button data-mode="dis">Disadvantage</button>
        </div>
      </div>

      <div class="dice-current">
        <span class="muted">Current roll:</span>
        <strong id="dice-expr">—</strong>
        <button id="dice-clear" title="Clear pool">Clear</button>
      </div>

      <div class="dice-expr-input">
        <label>Or type an expression
          <input type="text" id="dice-text" placeholder="e.g. 2d6 + 1d8 + 3" />
        </label>
        <button id="dice-parse">Set</button>
      </div>

      <button id="dice-roll" class="roll-btn">🎲 Roll</button>
    </section>

    <section class="panel">
      <h3>Result</h3>
      <div id="dice-stage" class="dice-stage">
        <p class="muted">Build a roll and hit Roll.</p>
      </div>
    </section>

    <section class="panel">
      <div class="history-header">
        <h3>History</h3>
        <button id="dice-clear-history">Clear history</button>
      </div>
      <ul id="dice-history" class="dice-history"></ul>
    </section>
  </div>`;

  bindEvents(container);
  renderHistory(container);
  updateExpr(container);
}

function bindEvents(container) {
  container.querySelectorAll(".die-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = Number(btn.dataset.die);
      pool[s] = (pool[s] || 0) + 1;
      updateExpr(container);
    });
    btn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const s = Number(btn.dataset.die);
      if (pool[s] > 0) pool[s]--;
      updateExpr(container);
    });
  });

  container.querySelector("#dice-mod").addEventListener("input", (e) => {
    modifier = Number(e.target.value) || 0;
    updateExpr(container);
  });

  container.querySelectorAll(".dice-mode button").forEach((btn) => {
    btn.addEventListener("click", () => {
      mode = btn.dataset.mode;
      container
        .querySelectorAll(".dice-mode button")
        .forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  container.querySelector("#dice-clear").addEventListener("click", () => {
    pool = {};
    modifier = 0;
    container.querySelector("#dice-mod").value = 0;
    updateExpr(container);
  });

  container.querySelector("#dice-parse").addEventListener("click", () => {
    const txt = container.querySelector("#dice-text").value;
    try {
      const parsed = parseExpression(txt);
      pool = parsed.pool;
      modifier = parsed.mod;
      container.querySelector("#dice-mod").value = modifier;
      updateExpr(container);
    } catch (err) {
      alert(err.message);
    }
  });

  container.querySelector("#dice-roll").addEventListener("click", () => {
    const totalDice = DIE_TYPES.reduce((n, s) => n + (pool[s] || 0), 0);
    if (totalDice === 0 && modifier === 0) {
      alert("Add some dice first!");
      return;
    }
    const result = performRoll();
    animateAndShow(container, result);
    addHistory(result);
    renderHistory(container);
  });

  container.querySelector("#dice-clear-history").addEventListener("click", () => {
    saveHistory([]);
    renderHistory(container);
  });
}

function updateExpr(container) {
  container.querySelector("#dice-expr").textContent = poolToString();
}

// ---- Visual building blocks --------------------------------------------

// The six rotations that bring each d6 face value to the front.
const CUBE_FACE_ROTATION = {
  1: "rotateX(0deg) rotateY(0deg)",
  2: "rotateX(-90deg) rotateY(0deg)",
  3: "rotateY(-90deg)",
  4: "rotateY(90deg)",
  5: "rotateX(90deg) rotateY(0deg)",
  6: "rotateY(180deg)",
};

// Build a true 3D CSS cube for the d6. `final` is the rolled value (1-6).
function buildCube(final) {
  const faces = [1, 2, 3, 4, 5, 6]
    .map((n) => `<div class="cube-face cube-face-${n}">${n}</div>`)
    .join("");
  return `
    <div class="die-wrap">
      <div class="cube-scene">
        <div class="cube rolling-3d" data-final="${final}">
          ${faces}
        </div>
      </div>
      <span class="die-label">d6</span>
    </div>`;
}

// Build a flat silhouette die for non-d6 types.
function buildSilhouette(g) {
  const advNote =
    g.pair != null
      ? `<span class="die-pair">(${g.pair[0]}, ${g.pair[1]} → ${
          g.mode === "adv" ? "high" : "low"
        })</span>`
      : "";
  return `
    <div class="die-wrap">
      <div class="die-shape die-d${g.sides} rolling" data-final="${g.value}">
        <span class="die-face">?</span>
      </div>
      <span class="die-label">d${g.sides}</span>
      ${advNote}
    </div>`;
}

// Animate the dice briefly, then reveal final values.
function animateAndShow(container, result) {
  const stage = container.querySelector("#dice-stage");

  const diceHTML = result.groups
    .map((g) => (g.sides === 6 ? buildCube(g.value) : buildSilhouette(g)))
    .join("");

  stage.innerHTML = `
    <div class="dice-tray">${diceHTML || '<p class="muted">(modifier only)</p>'}</div>
    <div class="dice-total">
      <span class="muted">${result.expr}${result.mode !== "normal" ? ` [${result.mode}]` : ""}</span>
      <div class="total-value">Total: <strong>…</strong></div>
    </div>`;

  // Settle the silhouette dice.
  stage.querySelectorAll(".die-shape").forEach((die) => {
    const final = die.dataset.final;
    setTimeout(() => {
      die.classList.remove("rolling");
      die.classList.add("settled");
      die.querySelector(".die-face").textContent = final;
    }, 650);
  });

  // Settle the 3D cubes: stop tumbling and rotate to the rolled face.
  stage.querySelectorAll(".cube").forEach((cube) => {
    const final = cube.dataset.final;
    setTimeout(() => {
      cube.classList.remove("rolling-3d");
      cube.classList.add("settled-3d");
      cube.style.transform = CUBE_FACE_ROTATION[final] || CUBE_FACE_ROTATION[1];
    }, 650);
  });

  // Reveal total last.
  setTimeout(() => {
    const strong = stage.querySelector(".total-value strong");
    if (strong) strong.textContent = result.total;
    stage.querySelector(".total-value").classList.add("reveal");
  }, 800);
}

function renderHistory(container) {
  const list = loadHistory();
  const ul = container.querySelector("#dice-history");
  if (!list.length) {
    ul.innerHTML = `<li class="muted">No rolls yet.</li>`;
    return;
  }
  ul.innerHTML = list
    .map(
      (h) => `
      <li>
        <span class="hist-total">${h.total}</span>
        <span class="hist-expr">${h.expr}${h.mode !== "normal" ? ` [${h.mode}]` : ""}</span>
        <span class="hist-detail muted">[${h.detail.join(", ")}]</span>
        <span class="hist-time muted">${h.time}</span>
      </li>`
    )
    .join("");
}