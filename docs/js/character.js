// Character Sheet module: a generic D&D 5e sheet that works for both
// martial characters and spellcasters. Supports MULTIPLE characters stored
// as a roster in localStorage (seamless per-browser autosave) plus per-character
// export/import as a .json file (portable backup / cross-device transfer).
// All derived stats (modifiers, proficiency bonus, saves, skills, spell
// DC/attack) are auto-calculated.

const ROSTER_KEY = "staticroll.characters";       // new multi-character store
const LEGACY_KEY = "staticroll.character";         // old single-character store
const SCHEMA_VERSION = 1;

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const ABILITY_LABELS = {
  str: "Strength", dex: "Dexterity", con: "Constitution",
  int: "Intelligence", wis: "Wisdom", cha: "Charisma",
};

// Each skill maps to its governing ability.
const SKILLS = [
  ["acrobatics", "Acrobatics", "dex"],
  ["animalHandling", "Animal Handling", "wis"],
  ["arcana", "Arcana", "int"],
  ["athletics", "Athletics", "str"],
  ["deception", "Deception", "cha"],
  ["history", "History", "int"],
  ["insight", "Insight", "wis"],
  ["intimidation", "Intimidation", "cha"],
  ["investigation", "Investigation", "int"],
  ["medicine", "Medicine", "wis"],
  ["nature", "Nature", "int"],
  ["perception", "Perception", "wis"],
  ["performance", "Performance", "cha"],
  ["persuasion", "Persuasion", "cha"],
  ["religion", "Religion", "int"],
  ["sleightOfHand", "Sleight of Hand", "dex"],
  ["stealth", "Stealth", "dex"],
  ["survival", "Survival", "wis"],
];

const CONDITIONS = [
  "Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible",
  "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious",
];
const HIT_DIE_SIZES = ["d6", "d8", "d10", "d12"];

// Jump links: label and the heading of the section each one goes to.
const SHEET_LINKS = [
  ["Combat", "Combat"],
  ["Spells", "Spellcasting"],
  ["Features", "Features & Traits"],
  ["Inventory", "Equipment"],
];
const FOLDED_KEY = "staticroll.sheetFolded"; // which sections are folded

// Spell levels on the sheet; 0 is cantrips.
const SPELL_LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

// ---- Data helpers -------------------------------------------------------

function newId() {
  return "c_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

function blankCharacter() {
  return {
    id: newId(),
    schemaVersion: SCHEMA_VERSION,
    name: "",
    class: "",
    level: 1,
    race: "",
    background: "",
    alignment: "",
    xp: 0,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saveProficiencies: {},   // e.g. { str: true }
    skillProficiencies: {},  // e.g. { stealth: true }
    skillExpertise: {},      // doubles the proficiency bonus, e.g. { stealth: true }
    inspiration: { count: "", die: "" }, // e.g. { count: 3, die: "d8" }
    combat: {
      ac: 10, initiativeMisc: 0, speed: 30,
      hpMax: 0, hpCurrent: 0, hpTemp: 0, hitDice: "",
    },
    attacks: [],             // [{ name, bonus, damage }]
    spellcasting: {
      ability: "",           // "int" | "wis" | "cha" | ""
      slots: {},             // total slots: { "1": 2, "2": 0, ... }
      slotsRemaining: {},    // remaining slots: { "1": 1, ... }
      known: {},             // by level, "0" = cantrips: { "1": [{ id, name, notes, prepared }] }
      spells: "",            // freeform spell notes
    },
    features: "",
    conditions: {},          // reminders only, e.g. { prone: true }
    exhaustion: 0,           // 0-6, reminder only
    hitDice: [],             // [{ id, die, total, spent }]
    classFeatures: [],       // [{ id, name, level, notes, total, remaining, shortRest }]
    proficienciesLanguages: "",
    equipment: "",
    currency: { pp: 0, gp: 0, sp: 0, cp: 0 },
    treasure: "",            // items and treasures
    backstory: "",           // the long "Backstory" box
    notes: "",
  };
}

function abilityMod(score) {
  return Math.floor((Number(score) - 10) / 2);
}

function proficiencyBonus(level) {
  return 2 + Math.floor((Math.max(1, Number(level)) - 1) / 4);
}

// Make saved text safe to place inside HTML, including attribute values.
function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmt(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function newSpell(data = {}) {
  return {
    id: data.id || "s_" + Math.random().toString(36).slice(2, 10),
    name: String(data.name || ""),
    notes: String(data.notes || ""),
    prepared: Boolean(data.prepared),
  };
}

function migrateKnown(known) {
  const out = {};
  SPELL_LEVELS.forEach((lvl) => {
    const list = known && known[lvl];
    if (Array.isArray(list)) out[lvl] = list.filter(Boolean).map(newSpell);
  });
  return out;
}

// A class or subclass feature. A blank or zero `total` means no use counter.
function newFeature(data = {}) {
  const total = Math.max(0, Math.floor(Number(data.total) || 0));
  return {
    id: data.id || "f_" + Math.random().toString(36).slice(2, 10),
    name: String(data.name || ""),
    level: data.level ?? "",
    notes: String(data.notes || ""),
    total: total || "",
    remaining: Math.min(total, Math.max(0, Number(data.remaining ?? total) || 0)),
    shortRest: data.shortRest !== false,
  };
}

function newHitDie(data = {}) {
  const count = (v) => Math.max(0, Math.floor(Number(v) || 0));
  return {
    id: data.id || "h_" + Math.random().toString(36).slice(2, 10),
    die: HIT_DIE_SIZES.includes(data.die) ? data.die : "d8",
    total: count(data.total),
    spent: count(data.spent),
  };
}

// Fill in any missing fields so older/partial saves still work.
function migrate(data) {
  const base = blankCharacter();
  return {
    ...base,
    ...data,
    id: data.id || base.id,          // keep existing id, or assign a fresh one
    schemaVersion: SCHEMA_VERSION,
    abilities: { ...base.abilities, ...(data.abilities || {}) },
    combat: { ...base.combat, ...(data.combat || {}) },
    spellcasting: {
      ...base.spellcasting,
      ...(data.spellcasting || {}),
      slots: (data.spellcasting && data.spellcasting.slots) || {},
      slotsRemaining: (data.spellcasting && data.spellcasting.slotsRemaining) || {},
      known: migrateKnown(data.spellcasting && data.spellcasting.known),
    },
    saveProficiencies: data.saveProficiencies || {},
    skillProficiencies: data.skillProficiencies || {},
    skillExpertise: data.skillExpertise || {},
    currency: { ...base.currency, ...(data.currency || {}) },
    inspiration: { ...base.inspiration, ...(data.inspiration || {}) },
    attacks: Array.isArray(data.attacks) ? data.attacks : [],
    conditions: { ...(data.conditions || {}) },
    exhaustion: Math.max(0, Math.min(6, Number(data.exhaustion) || 0)),
    hitDice: Array.isArray(data.hitDice) ? data.hitDice.filter(Boolean).map(newHitDie) : [],
    classFeatures: Array.isArray(data.classFeatures)
      ? data.classFeatures.filter(Boolean).map(newFeature)
      : [],
  };
}

// ---- Roster persistence -------------------------------------------------
//
// Roster shape in localStorage:
//   { activeId: "c_...", order: ["c_...", ...], characters: { id: {...} } }

function loadRoster() {
  // Try the new roster store first.
  try {
    const raw = localStorage.getItem(ROSTER_KEY);
    if (raw) {
      const roster = JSON.parse(raw);
      // Migrate each character in place (keeps old .json imports valid).
      Object.keys(roster.characters || {}).forEach((id) => {
        roster.characters[id] = migrate(roster.characters[id]);
        roster.characters[id].id = id;
      });
      if (!Array.isArray(roster.order)) {
        roster.order = Object.keys(roster.characters || {});
      }
      // Ensure a valid active id.
      if (!roster.activeId || !roster.characters[roster.activeId]) {
        roster.activeId = roster.order[0] || null;
      }
      if (roster.activeId) return roster;
    }
  } catch {
    /* fall through to rebuild */
  }

  // One-time migration: wrap a legacy single character into a roster.
  try {
    const legacyRaw = localStorage.getItem(LEGACY_KEY);
    if (legacyRaw) {
      const legacy = migrate(JSON.parse(legacyRaw));
      const roster = {
        activeId: legacy.id,
        order: [legacy.id],
        characters: { [legacy.id]: legacy },
      };
      saveRoster(roster);
      localStorage.removeItem(LEGACY_KEY); // retire the old key
      return roster;
    }
  } catch {
    /* ignore and create fresh */
  }

  // Nothing stored yet: start with one blank character.
  const first = blankCharacter();
  const roster = {
    activeId: first.id,
    order: [first.id],
    characters: { [first.id]: first },
  };
  saveRoster(roster);
  return roster;
}

function saveRoster(roster) {
  localStorage.setItem(ROSTER_KEY, JSON.stringify(roster));
}

// ---- Module state -------------------------------------------------------

let roster = null;   // full roster object
let state = null;    // the active character (a reference into roster.characters)
let dirty = false;   // unsaved-edit indicator (browser-save status)
let showAllLevels = false; // spell levels with no slots or spells are hidden

// Persist the whole roster and mark clean.
function persist() {
  roster.characters[state.id] = state;
  saveRoster(roster);
  dirty = false;
  updateSaveIndicator();
}

// Mark edits as not-yet-saved (autosave will clear this almost immediately).
function markDirty() {
  dirty = true;
  updateSaveIndicator();
}

// ---- Rendering ----------------------------------------------------------

export function renderCharacter(container) {
  roster = loadRoster();
  state = roster.characters[roster.activeId];
  dirty = false;
  // The sheet gets a fresh wrapper on every render. Delegated listeners go on
  // it (not on the shared container), so old ones are discarded with it.
  container.innerHTML = `<div class="sheet-root">${buildHTML(state)}</div>`;
  bindEvents(container);
  recalc(container);
  updateSaveIndicator();
}

// Display label for a character in the dropdown.
function charLabel(c) {
  const name = (c.name || "").trim() || "(unnamed)";
  const bits = [c.class, c.level ? `Lvl ${c.level}` : ""].filter(Boolean).join(" ");
  return bits ? `${name} — ${bits}` : name;
}

function buildPickerHTML() {
  const options = roster.order
    .map((id) => roster.characters[id])
    .filter(Boolean)
    .map(
      (c) =>
        `<option value="${esc(c.id)}" ${c.id === roster.activeId ? "selected" : ""}>${esc(charLabel(c))}</option>`
    )
    .join("");

  return `
    <div class="char-picker">
      <label class="char-select">Character
        <select id="char-switch">${options}</select>
      </label>
      <button id="char-add" type="button">+ New</button>
      <button id="char-rename" type="button">Rename</button>
      <button id="char-delete" type="button">Delete</button>
    </div>
    <div class="char-savebar">
      <button id="char-save-browser" type="button" title="Save to this browser (localStorage)">💾 Save to Browser</button>
      <button id="char-export" type="button" title="Download a portable .json backup">⬇ Save to Device (.json)</button>
      <label class="import-btn" title="Load a .json file as a new character">⬆ Load from Device (.json)
        <input id="char-import" type="file" accept="application/json,.json" hidden />
      </label>
      <span id="char-save-indicator" class="save-indicator"></span>
    </div>
    <p class="save-hint muted">
      <strong>Browser</strong> save = automatic, this browser only (cleared if you wipe browser data).
      <strong>Device</strong> save = portable .json backup for transfer &amp; safekeeping.
    </p>`;
}

function buildHTML(c) {
  const abilityBlocks = ABILITIES.map(
    (a) => `
    <div class="ability">
      <label>${ABILITY_LABELS[a]}</label>
      <input type="number" data-ability="${a}" value="${c.abilities[a]}" />
      <span class="ability-mod" data-ability-mod="${a}">+0</span>
    </div>`
  ).join("");

  const saveRows = ABILITIES.map(
    (a) => `
    <li>
      <input type="checkbox" data-save="${a}" ${c.saveProficiencies[a] ? "checked" : ""} />
      <span class="save-total" data-save-total="${a}">+0</span>
      <span>${ABILITY_LABELS[a]}</span>
    </li>`
  ).join("");

  const skillRows = SKILLS.map(
    ([key, label, abil]) => `
    <li>
      <input type="checkbox" data-skill="${key}" title="Proficient" aria-label="${label} proficiency" ${c.skillProficiencies[key] ? "checked" : ""} />
      <input type="checkbox" data-expertise="${key}" title="Expertise" aria-label="${label} expertise" ${c.skillExpertise[key] ? "checked" : ""} />
      <span class="skill-total" data-skill-total="${key}">+0</span>
      <span>${label} <em>(${abil})</em></span>
    </li>`
  ).join("");

  const spellBlocks = SPELL_LEVELS.map((lvl) => buildSpellLevelHTML(c, lvl)).join("");

  return `
  <div class="sheet">
    ${buildPickerHTML()}

    <nav class="sheet-nav" aria-label="Sheet sections">
      ${SHEET_LINKS.map(([label, target]) => `<button type="button" data-jump="${esc(target)}">${label}</button>`).join("")}
    </nav>

    <section class="panel">
      <h3>Identity</h3>
      <div class="grid">
        <label>Name <input data-field="name" value="${esc(c.name)}" /></label>
        <label>Class <input data-field="class" value="${esc(c.class)}" /></label>
        <label>Level <input type="number" min="1" max="20" data-field="level" value="${esc(c.level)}" /></label>
        <label>Race <input data-field="race" value="${esc(c.race)}" /></label>
        <label>Background <input data-field="background" value="${esc(c.background)}" /></label>
        <label>Alignment <input data-field="alignment" value="${esc(c.alignment)}" /></label>
        <label>XP <input type="number" min="0" data-field="xp" value="${esc(c.xp)}" /></label>
        <label>Proficiency Bonus <input id="prof-bonus" readonly value="+2" /></label>
      </div>
    </section>

    <section class="panel">
      <h3>Ability Scores</h3>
      <div class="abilities">${abilityBlocks}</div>
    </section>

    <div class="two-col">
      <section class="panel">
        <h3>Saving Throws</h3>
        <ul class="prof-list">${saveRows}</ul>
      </section>
      <section class="panel">
        <h3>Skills</h3>
        <div class="skill-head muted"><span>Prof</span><span>Exp</span></div>
        <ul class="prof-list">${skillRows}</ul>
      </section>
    </div>

    <section class="panel">
      <h3>Combat</h3>
      <div class="grid">
        <label>Armor Class <input type="number" data-combat="ac" value="${esc(c.combat.ac)}" /></label>
        <label>Initiative <input id="initiative" readonly value="+0" /></label>
        <label>Init Misc <input type="number" data-combat="initiativeMisc" value="${esc(c.combat.initiativeMisc)}" /></label>
        <label>Speed <input type="number" data-combat="speed" value="${esc(c.combat.speed)}" /></label>
        <label>Max HP <input type="number" data-combat="hpMax" value="${esc(c.combat.hpMax)}" /></label>
        <label>Current HP <input type="number" data-combat="hpCurrent" value="${esc(c.combat.hpCurrent)}" /></label>
        <label>Temp HP <input type="number" data-combat="hpTemp" value="${esc(c.combat.hpTemp)}" /></label>
        <label>DM Inspiration <input type="number" min="0" max="20" data-inspiration="count" value="${esc(c.inspiration.count)}" /></label>
      </div>
      <h4>Hit Dice</h4>
      ${c.combat.hitDice ? `<p class="old-hit-dice">Old Hit Dice note: <strong>${esc(c.combat.hitDice)}</strong>
        <button type="button" id="clear-old-hit-dice">Remove note</button></p>` : ""}
      <ul class="hit-dice" id="hit-dice"></ul>
      <button type="button" class="small-btn" id="add-hit-die">+ Add die type</button>
    </section>

    <section class="panel">
      <h3>Conditions</h3>
      <div class="conditions">
        ${CONDITIONS.map((name) => `<button type="button" data-condition="${name.toLowerCase()}" aria-pressed="${Boolean(c.conditions[name.toLowerCase()])}">${name}</button>`).join("")}
      </div>
      <div class="exhaustion">
        <span>Exhaustion</span>
        <button type="button" class="small-btn" data-exhaustion="-1" aria-label="Lower exhaustion">−</button>
        <strong id="exhaustion-level"></strong>
        <button type="button" class="small-btn" data-exhaustion="1" aria-label="Raise exhaustion">+</button>
        <span class="muted" id="exhaustion-effect"></span>
      </div>
    </section>

    <section class="panel">
      <h3>Attacks</h3>
      <table class="attacks">
        <thead><tr><th>Name</th><th>Bonus</th><th>Damage</th><th></th></tr></thead>
        <tbody id="attacks-body"></tbody>
      </table>
      <button id="add-attack">+ Add Attack</button>
    </section>

    <section class="panel">
      <h3>Spellcasting <span class="muted">(leave blank if non-caster)</span></h3>
      <div class="grid">
        <label>Spellcasting Ability
          <select data-field="spellAbility">
            <option value="">— none —</option>
            <option value="int">Intelligence</option>
            <option value="wis">Wisdom</option>
            <option value="cha">Charisma</option>
          </select>
        </label>
        <label>Spell Save DC <input id="spell-dc" readonly value="—" /></label>
        <label>Spell Attack <input id="spell-atk" readonly value="—" /></label>
      </div>
      <div class="spells-header">
        <h4>Spells</h4>
        <label class="show-levels"><input type="checkbox" id="show-all-levels" ${showAllLevels ? "checked" : ""} /> Show all levels</label>
        <button type="button" id="long-rest" title="Restore all slots to full">Long Rest ⟳</button>
      </div>
      <p class="muted spell-help">● prepared, ○ not prepared. ✎ opens notes for a spell. Press Enter in a name to add another.</p>
      <div class="spell-levels">${spellBlocks}</div>
      <h4>Other Spell Notes</h4>
      <textarea data-field="spells" rows="3">
${esc(c.spellcasting.spells)}</textarea>
    </section>

    <section class="panel">
      <h3>Features &amp; Traits</h3>
      <textarea data-field="features" rows="4">
${esc(c.features)}</textarea>
    </section>

    <section class="panel">
      <h3>Class and Subclass Features</h3>
      <div class="features-header">
        <p class="muted">▸ opens a description. Set Uses to add a counter.</p>
        <button type="button" id="short-rest" title="Refill features ticked for short rest">Short Rest ⟳</button>
      </div>
      <ul class="feature-list" id="feature-list"></ul>
      <button type="button" id="add-feature">+ Add feature</button>
    </section>

    <section class="panel">
      <h3>Proficiencies &amp; Languages</h3>
      <textarea data-field="proficienciesLanguages" rows="3">
${esc(c.proficienciesLanguages)}</textarea>
    </section>

    <section class="panel">
      <h3>Equipment</h3>
      <textarea data-field="equipment" rows="4">
${esc(c.equipment)}</textarea>
    </section>

    <section class="panel">
      <h3>Currency</h3>
      <div class="grid">
        ${[["pp", "Platinum"], ["gp", "Gold"], ["sp", "Silver"], ["cp", "Copper"]]
          .map(([k, label]) => `<label>${label} (${k}) <input type="number" min="0" step="1" data-currency="${k}" value="${esc(c.currency[k])}" /></label>`)
          .join("")}
      </div>
    </section>

    <section class="panel">
      <h3>Items &amp; Treasure</h3>
      <textarea data-field="treasure" rows="6" aria-label="Items and treasure">\n${esc(c.treasure)}</textarea>
    </section>

    <section class="panel">
      <h3>Backstory</h3>
      <textarea data-field="backstory" rows="6" aria-label="Backstory">\n${esc(c.backstory)}</textarea>
    </section>

    <section class="panel">
      <h3>Notes</h3>
      <textarea data-field="notes" rows="4">
${esc(c.notes)}</textarea>
    </section>
  </div>`;
}

// One block per spell level: slot counter (levels 1-9) plus the spell list.
function buildSpellLevelHTML(c, lvl) {
  const total = c.spellcasting.slots[lvl] || 0;
  const remaining = c.spellcasting.slotsRemaining[lvl] ?? total;
  const slotControls = lvl === 0 ? "" : `
    <div class="level-slots" data-slot-row="${lvl}">
      <label>Slots <input type="number" min="0" data-slot="${lvl}" value="${total}" title="Total slots" /></label>
      <div class="slot-remaining">
        <span class="muted">left</span>
        <button type="button" data-slot-use="${lvl}" title="Use a slot">−</button>
        <span data-slot-left="${lvl}" class="${total > 0 && remaining === 0 ? "depleted" : ""}">${remaining}</span>
        <button type="button" data-slot-restore="${lvl}" title="Restore a slot">+</button>
      </div>
    </div>`;

  return `
    <div class="spell-level" data-level="${lvl}">
      <h5>${lvl === 0 ? "Cantrips" : `Level ${lvl}`}</h5>
      ${slotControls}
      <ul class="spell-list" data-spell-list="${lvl}"></ul>
      <button type="button" class="spell-add" data-spell-add="${lvl}">+ Add ${lvl === 0 ? "cantrip" : "spell"}</button>
    </div>`;
}

// Cantrips and level 1 always show; higher levels only when in use.
function updateLevelVisibility(container) {
  SPELL_LEVELS.forEach((lvl) => {
    const inUse =
      (state.spellcasting.slots[lvl] || 0) > 0 ||
      (state.spellcasting.known[lvl] || []).length > 0;
    container.querySelector(`[data-level="${lvl}"]`).hidden =
      !(showAllLevels || lvl <= 1 || inUse);
  });
}

// Build rows with DOM properties so quotes or "<" in spell text are kept as typed.
function renderSpellList(container, lvl) {
  const list = container.querySelector(`[data-spell-list="${lvl}"]`);
  list.replaceChildren(
    ...(state.spellcasting.known[lvl] || []).map((spell) => {
      const li = document.createElement("li");
      li.dataset.spellId = spell.id;
      li.innerHTML = `
        <div class="spell-row">
          ${lvl === 0 ? "" : `<button type="button" class="spell-prepared" data-spell-prepared></button>`}
          <input data-spell-field="name" placeholder="Spell name" aria-label="Spell name" />
          <button type="button" data-spell-notes title="Notes" aria-label="Notes">✎</button>
          <button type="button" data-spell-del title="Remove spell" aria-label="Remove spell">✕</button>
        </div>
        <textarea data-spell-field="notes" rows="2" placeholder="Range, damage, concentration…" hidden></textarea>`;
      li.querySelector('[data-spell-field="name"]').value = spell.name;
      li.querySelector('[data-spell-field="notes"]').value = spell.notes;
      li.querySelector("[data-spell-notes]").classList.toggle("has-notes", spell.notes !== "");
      if (lvl !== 0) showPrepared(li.querySelector("[data-spell-prepared]"), spell.prepared);
      return li;
    })
  );
}

function showPrepared(btn, prepared) {
  btn.textContent = prepared ? "●" : "○";
  btn.title = prepared ? "Prepared" : "Not prepared";
  btn.setAttribute("aria-label", "Prepared");
  btn.setAttribute("aria-pressed", String(prepared));
}

// Find the level, list and spell that an element inside a spell row belongs to.
function spellContext(el) {
  const li = el.closest("[data-spell-id]");
  const lvl = Number(el.closest("[data-level]").dataset.level);
  const list = state.spellcasting.known[lvl];
  const spell = list.find((x) => x.id === li.dataset.spellId);
  return { li, lvl, list, spell };
}

function addSpell(container, lvl) {
  const spell = newSpell();
  (state.spellcasting.known[lvl] ||= []).push(spell);
  persist();
  renderSpellList(container, lvl);
  container.querySelector(`[data-spell-id="${spell.id}"] input`).focus();
}

function handleSpellClick(e, container) {
  const add = e.target.closest("[data-spell-add]");
  if (add) return addSpell(container, Number(add.dataset.spellAdd));

  const btn = e.target.closest("[data-spell-prepared], [data-spell-notes], [data-spell-del]");
  if (!btn) return;
  const { li, lvl, list, spell } = spellContext(btn);

  if (btn.matches("[data-spell-prepared]")) {
    spell.prepared = !spell.prepared;
    showPrepared(btn, spell.prepared);
    persist();
  } else if (btn.matches("[data-spell-notes]")) {
    const notes = li.querySelector("textarea");
    notes.hidden = !notes.hidden;
    if (!notes.hidden) notes.focus();
  } else {
    const hasText = spell.name || spell.notes;
    if (hasText && !confirm(`Remove "${spell.name || "this spell"}"?`)) return;
    list.splice(list.indexOf(spell), 1);
    persist();
    renderSpellList(container, lvl);
  }
}

// ---- Class features -----------------------------------------------------

// Rows are filled through DOM properties so any text is kept as typed.
function renderFeatures(container, openId) {
  const list = container.querySelector("#feature-list");
  const open = new Set(
    [...list.querySelectorAll("textarea:not([hidden])")].map((t) => t.closest("li").dataset.featureId)
  );
  if (openId) open.add(openId);

  list.replaceChildren(
    ...state.classFeatures.map((f) => {
      const li = document.createElement("li");
      li.dataset.featureId = f.id;
      li.innerHTML = `
        <div class="feature-row">
          <button type="button" data-feature-toggle aria-label="Description"></button>
          <input data-feature-field="name" placeholder="Feature name" aria-label="Feature name" />
          <label>Lvl <input type="number" min="1" max="20" data-feature-field="level" /></label>
          <button type="button" data-feature-del title="Remove feature" aria-label="Remove feature">✕</button>
        </div>
        <div class="feature-uses">
          <label>Uses <input type="number" min="0" data-feature-field="total" /></label>
          <span class="feature-counter">
            <span class="muted">left</span>
            <button type="button" data-feature-use title="Use one">−</button>
            <span data-feature-left></span>
            <button type="button" data-feature-restore title="Restore one">+</button>
          </span>
          <label class="feature-short"><input type="checkbox" data-feature-field="shortRest" /> Refills on short rest</label>
        </div>
        <textarea data-feature-field="notes" rows="3" placeholder="What it does…" aria-label="Description"></textarea>`;
      ["name", "level", "total", "notes"].forEach((k) => {
        li.querySelector(`[data-feature-field="${k}"]`).value = f[k];
      });
      li.querySelector('[data-feature-field="shortRest"]').checked = f.shortRest;
      showFeatureOpen(li, open.has(f.id));
      updateFeatureCounter(li, f);
      return li;
    })
  );
}

function showFeatureOpen(li, isOpen) {
  li.querySelector("textarea").hidden = !isOpen;
  const btn = li.querySelector("[data-feature-toggle]");
  btn.textContent = isOpen ? "▾" : "▸";
  btn.setAttribute("aria-expanded", String(isOpen));
}

function updateFeatureCounter(li, f) {
  const has = f.total > 0;
  li.querySelector(".feature-counter").hidden = !has;
  li.querySelector(".feature-short").hidden = !has;
  const left = li.querySelector("[data-feature-left]");
  left.textContent = f.remaining;
  left.classList.toggle("depleted", has && f.remaining === 0);
}

function featureFor(el) {
  const li = el.closest("[data-feature-id]");
  return { li, feature: state.classFeatures.find((f) => f.id === li.dataset.featureId) };
}

function handleFeatureClick(e, container) {
  if (e.target.closest("#add-feature")) {
    const f = newFeature();
    state.classFeatures.push(f);
    persist();
    renderFeatures(container, f.id);
    container.querySelector(`[data-feature-id="${f.id}"] input`).focus();
    return;
  }
  if (e.target.closest("#short-rest")) {
    state.classFeatures.forEach((f) => {
      if (f.shortRest && f.total > 0) f.remaining = f.total;
    });
    persist();
    renderFeatures(container);
    flashIndicator("Short rest ⟳");
    return;
  }

  const btn = e.target.closest(
    "[data-feature-toggle], [data-feature-del], [data-feature-use], [data-feature-restore]"
  );
  if (!btn) return;
  const { li, feature } = featureFor(btn);

  if (btn.matches("[data-feature-toggle]")) {
    showFeatureOpen(li, li.querySelector("textarea").hidden);
  } else if (btn.matches("[data-feature-del]")) {
    const hasText = feature.name || feature.notes;
    if (hasText && !confirm(`Remove "${feature.name || "this feature"}"?`)) return;
    state.classFeatures.splice(state.classFeatures.indexOf(feature), 1);
    persist();
    renderFeatures(container);
  } else {
    const delta = btn.matches("[data-feature-use]") ? -1 : 1;
    feature.remaining = Math.max(0, Math.min(feature.total || 0, feature.remaining + delta));
    updateFeatureCounter(li, feature);
    persist();
  }
}

function captureFeature(el) {
  const { li, feature } = featureFor(el);
  const key = el.dataset.featureField;
  if (key === "shortRest") {
    feature.shortRest = el.checked;
  } else if (key === "total") {
    // Changing the total keeps the number of uses already spent.
    const spent = feature.total ? feature.total - feature.remaining : 0;
    const total = Math.max(0, Math.floor(Number(el.value) || 0));
    // While the box is empty mid-edit, keep the old count.
    if (el.value === "") return;
    feature.total = total || "";
    feature.remaining = Math.max(0, total - spent);
    updateFeatureCounter(li, feature);
  } else {
    feature[key] = el.value;
  }
}

// ---- Folding sections and jump links -----------------------------------

function loadFolded() {
  try {
    return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY)) || []);
  } catch {
    return new Set();
  }
}

const headingName = (h3) => h3.firstChild.textContent.trim();

function setFolded(panel, folded) {
  panel.classList.toggle("folded", folded);
  panel.querySelector(".panel-toggle").setAttribute("aria-expanded", String(!folded));
}

// Turn each section heading into a fold button.
function setupSections(root) {
  const folded = loadFolded();
  root.querySelectorAll(".panel > h3").forEach((h3) => {
    const name = headingName(h3);
    const panel = h3.parentElement;
    panel.dataset.section = name;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "panel-toggle";
    btn.append(...h3.childNodes);
    h3.append(btn);
    setFolded(panel, folded.has(name));
  });
}

function rememberFolded(name, isFolded) {
  const folded = loadFolded();
  if (isFolded) folded.add(name);
  else folded.delete(name);
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded]));
  } catch {
    // Folding still works; it just won't be remembered.
  }
}

function handleSectionClick(e, root) {
  const toggle = e.target.closest(".panel-toggle");
  if (toggle) {
    const panel = toggle.closest(".panel");
    const folded = !panel.classList.contains("folded");
    setFolded(panel, folded);
    rememberFolded(panel.dataset.section, folded);
    return;
  }
  const jump = e.target.closest("[data-jump]");
  if (jump) {
    const panel = [...root.querySelectorAll(".panel")].find((p) => p.dataset.section === jump.dataset.jump);
    setFolded(panel, false);
    rememberFolded(panel.dataset.section, false);
    panel.scrollIntoView({ block: "start" });
  }
}

// ---- Conditions and hit dice -------------------------------------------

function showExhaustion(container) {
  const n = state.exhaustion;
  container.querySelector("#exhaustion-level").textContent = n;
  container.querySelector("#exhaustion-effect").textContent =
    n === 0 ? "" : n >= 6 ? "Level 6: you die." : `−${2 * n} to D20 Tests, −${5 * n} ft Speed`;
}

function hitDieLeft(h) {
  return Math.max(0, h.total - h.spent);
}

function renderHitDice(container) {
  container.querySelector("#hit-dice").replaceChildren(
    ...state.hitDice.map((h) => {
      const li = document.createElement("li");
      li.dataset.hdId = h.id;
      li.innerHTML = `
        <select data-hd-field="die" aria-label="Die size">
          ${HIT_DIE_SIZES.map((d) => `<option value="${d}">${d}</option>`).join("")}
        </select>
        <label>Total <input type="number" min="0" data-hd-field="total" /></label>
        <span class="hd-counter">
          <span class="muted">left</span>
          <button type="button" class="small-btn" data-hd-step="1" title="Spend one">−</button>
          <strong data-hd-left></strong>
          <button type="button" class="small-btn" data-hd-step="-1" title="Restore one">+</button>
        </span>
        <button type="button" class="small-btn" data-hd-del title="Remove die type" aria-label="Remove die type">✕</button>`;
      li.querySelector("select").value = h.die;
      li.querySelector("input").value = h.total || "";
      li.querySelector("[data-hd-left]").textContent = hitDieLeft(h);
      return li;
    })
  );
}

function hitDieFor(el) {
  const li = el.closest("[data-hd-id]");
  return { li, die: state.hitDice.find((h) => h.id === li.dataset.hdId) };
}

function handleCombatExtrasClick(e, container) {
  const condition = e.target.closest("[data-condition]");
  if (condition) {
    const key = condition.dataset.condition;
    state.conditions[key] = !state.conditions[key];
    condition.setAttribute("aria-pressed", String(state.conditions[key]));
    persist();
    return;
  }
  const exhaustion = e.target.closest("[data-exhaustion]");
  if (exhaustion) {
    state.exhaustion = Math.max(0, Math.min(6, state.exhaustion + Number(exhaustion.dataset.exhaustion)));
    showExhaustion(container);
    persist();
    return;
  }
  if (e.target.closest("#add-hit-die")) {
    state.hitDice.push(newHitDie());
    persist();
    renderHitDice(container);
    return;
  }
  if (e.target.closest("#clear-old-hit-dice")) {
    state.combat.hitDice = "";
    persist();
    e.target.closest(".old-hit-dice").remove();
    return;
  }

  const btn = e.target.closest("[data-hd-step], [data-hd-del]");
  if (!btn) return;
  const { li, die } = hitDieFor(btn);
  if (btn.matches("[data-hd-del]")) {
    if (die.total && !confirm(`Remove the ${die.die} hit dice?`)) return;
    state.hitDice.splice(state.hitDice.indexOf(die), 1);
    persist();
    renderHitDice(container);
  } else {
    die.spent = Math.max(0, Math.min(die.total, die.spent + Number(btn.dataset.hdStep)));
    li.querySelector("[data-hd-left]").textContent = hitDieLeft(die);
    persist();
  }
}

// ---- Events & recalculation --------------------------------------------

function bindEvents(container) {
  // Set spellcasting ability dropdown to saved value
  const spellSel = container.querySelector('[data-field="spellAbility"]');
  if (spellSel) spellSel.value = state.spellcasting.ability || "";

  const root = container.querySelector(".sheet-root");

  // Generic input handler: update state, recalc, autosave.
  root.addEventListener("input", (e) => {
    // Ignore the character-switch dropdown and the view toggle (handled separately).
    if (e.target.id === "char-switch" || e.target.id === "show-all-levels") return;
    captureField(e.target);
    recalc(container);
    if (e.target.dataset.slot) updateSlotDisplay(container, e.target.dataset.slot);
    markDirty();
    persist(); // autosave to browser
    refreshPickerLabel(container);
  });

  root.addEventListener("change", (e) => {
    if (e.target.matches('[data-feature-field="total"]') && e.target.value === "") {
      const { li, feature } = featureFor(e.target);
      feature.total = "";
      feature.remaining = 0;
      updateFeatureCounter(li, feature);
      persist();
    }
    if (e.target.matches("[data-save], [data-skill], [data-expertise], [data-inspiration], [data-field='spellAbility']")) {
      captureField(e.target);
      recalc(container);
      markDirty();
      persist();
    }
  });

  // Attacks table
  renderAttacks(container);
  container.querySelector("#add-attack").addEventListener("click", () => {
    state.attacks.push({ name: "", bonus: "", damage: "" });
    persist();
    renderAttacks(container);
  });

  // Folding sections, jump links, conditions and hit dice
  setupSections(root);
  showExhaustion(container);
  renderHitDice(container);
  root.addEventListener("click", (e) => {
    handleSectionClick(e, root);
    handleCombatExtrasClick(e, container);
  });

  // Class features
  renderFeatures(container);
  root.addEventListener("click", (e) => handleFeatureClick(e, container));

  // Spell lists
  SPELL_LEVELS.forEach((lvl) => renderSpellList(container, lvl));
  updateLevelVisibility(container);
  root.querySelector("#show-all-levels").addEventListener("change", (e) => {
    showAllLevels = e.target.checked;
    updateLevelVisibility(container);
  });
  root.addEventListener("click", (e) => handleSpellClick(e, container));
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || !e.target.matches('[data-spell-field="name"]')) return;
    e.preventDefault();
    addSpell(container, spellContext(e.target).lvl);
  });

  // Spell slot quick controls (use / restore / long rest)
  root.addEventListener("click", (e) => {
    const useBtn = e.target.closest("[data-slot-use]");
    const restoreBtn = e.target.closest("[data-slot-restore]");
    const longRest = e.target.closest("#long-rest");

    if (useBtn) {
      const lvl = useBtn.dataset.slotUse;
      adjustRemaining(lvl, -1);
      updateSlotDisplay(container, lvl);
      persist();
    } else if (restoreBtn) {
      const lvl = restoreBtn.dataset.slotRestore;
      adjustRemaining(lvl, +1);
      updateSlotDisplay(container, lvl);
      persist();
    } else if (longRest) {
      for (let lvl = 1; lvl <= 9; lvl++) {
        state.spellcasting.slotsRemaining[lvl] = state.spellcasting.slots[lvl] || 0;
        updateSlotDisplay(container, lvl);
      }
      persist();
      flashIndicator("Long rest ⟳");
    }
  });

  // ---- Character picker controls ----
  container.querySelector("#char-switch").addEventListener("change", (e) => {
    switchCharacter(container, e.target.value);
  });

  container.querySelector("#char-add").addEventListener("click", () => {
    if (!confirmIfDirty()) {
      // user cancelled; re-sync dropdown to current
      container.querySelector("#char-switch").value = roster.activeId;
      return;
    }
    const c = blankCharacter();
    roster.characters[c.id] = c;
    roster.order.push(c.id);
    roster.activeId = c.id;
    saveRoster(roster);
    renderCharacter(container);
  });

  container.querySelector("#char-rename").addEventListener("click", () => {
    const current = state.name || "";
    const name = prompt("Character name:", current);
    if (name === null) return; // cancelled
    state.name = name.trim();
    persist();
    renderCharacter(container); // refresh dropdown label + name field
  });

  container.querySelector("#char-delete").addEventListener("click", () => {
    const label = charLabel(state);
    if (!confirm(`Delete "${label}"? This removes it from this browser.\n\nTip: Save to Device first if you want a backup.`)) {
      return;
    }
    delete roster.characters[state.id];
    roster.order = roster.order.filter((id) => id !== state.id);
    if (roster.order.length === 0) {
      const c = blankCharacter();
      roster.characters[c.id] = c;
      roster.order.push(c.id);
      roster.activeId = c.id;
    } else {
      roster.activeId = roster.order[0];
    }
    saveRoster(roster);
    renderCharacter(container);
  });

  // Manual "Save to Browser" (autosave already runs; this is reassurance)
  container.querySelector("#char-save-browser").addEventListener("click", () => {
    persist();
    flashIndicator("Saved to browser ✓");
  });

  // Device export / import
  container.querySelector("#char-export").addEventListener("click", exportJSON);
  container.querySelector("#char-import").addEventListener("change", (e) =>
    importJSON(e, container)
  );
}

// Switch the active character, guarding against unsaved edits.
function switchCharacter(container, id) {
  if (id === roster.activeId) return;
  if (!confirmIfDirty()) {
    container.querySelector("#char-switch").value = roster.activeId; // revert
    return;
  }
  if (!roster.characters[id]) return;
  roster.activeId = id;
  saveRoster(roster);
  renderCharacter(container);
}

// If there are unsaved edits OR just as a backup reminder, confirm the action.
function confirmIfDirty() {
  if (!dirty) return true;
  return confirm(
    "You have very recent edits. They autosave to this browser, " +
    "but consider using Save to Device (.json) for a backup.\n\nContinue?"
  );
}

// Update just the active option's label in the dropdown (e.g. as you type a name).
function refreshPickerLabel(container) {
  const sel = container.querySelector("#char-switch");
  if (!sel) return;
  const opt = sel.querySelector(`option[value="${state.id}"]`);
  if (opt) opt.textContent = charLabel(state);
}

function captureField(el) {
  if (el.dataset.hdField) {
    const { li, die } = hitDieFor(el);
    if (el.dataset.hdField === "die") die.die = el.value;
    else die.total = Math.max(0, Math.floor(Number(el.value) || 0));
    li.querySelector("[data-hd-left]").textContent = hitDieLeft(die);
  } else if (el.dataset.featureField) {
    captureFeature(el);
  } else if (el.dataset.spellField) {
    const { li, spell } = spellContext(el);
    spell[el.dataset.spellField] = el.value;
    li.querySelector("[data-spell-notes]").classList.toggle("has-notes", spell.notes !== "");
  } else if (el.dataset.field) {
    const f = el.dataset.field;
    if (f === "spellAbility") {
      state.spellcasting.ability = el.value;
    } else if (f === "spells") {
      state.spellcasting.spells = el.value;
    } else if (["level", "xp"].includes(f)) {
      state[f] = Number(el.value) || 0;
    } else {
      state[f] = el.value;
    }
  } else if (el.dataset.currency) {
    state.currency[el.dataset.currency] = Math.max(0, Math.floor(Number(el.value) || 0));
  } else if (el.dataset.ability) {
    state.abilities[el.dataset.ability] = Number(el.value) || 0;
  } else if (el.dataset.combat) {
    const k = el.dataset.combat;
    state.combat[k] = k === "hitDice" ? el.value : Number(el.value) || 0;
  } else if (el.dataset.save) {
    state.saveProficiencies[el.dataset.save] = el.checked;
  } else if (el.dataset.skill) {
    const key = el.dataset.skill;
    state.skillProficiencies[key] = el.checked;
    // Expertise requires proficiency, so removing one removes the other.
    if (!el.checked) {
      state.skillExpertise[key] = false;
      el.parentElement.querySelector("[data-expertise]").checked = false;
    }
  } else if (el.dataset.expertise) {
    const key = el.dataset.expertise;
    state.skillExpertise[key] = el.checked;
    if (el.checked) {
      state.skillProficiencies[key] = true;
      el.parentElement.querySelector("[data-skill]").checked = true;
    }
  } else if (el.dataset.inspiration) {
    const k = el.dataset.inspiration;
    if (k === "count" && el.value !== "") {
      el.value = Math.max(0, Math.min(20, Math.round(Number(el.value)) || 0));
    }
    state.inspiration[k] = k === "count" && el.value !== "" ? Number(el.value) : el.value;
  } else if (el.dataset.slot) {
    const lvl = el.dataset.slot;
    const total = Number(el.value) || 0;
    state.spellcasting.slots[lvl] = total;
    const rem = state.spellcasting.slotsRemaining[lvl];
    state.spellcasting.slotsRemaining[lvl] =
      rem == null ? total : Math.min(rem, total);
  }
}

function recalc(container) {
  const pb = proficiencyBonus(state.level);
  container.querySelector("#prof-bonus").value = fmt(pb);

  ABILITIES.forEach((a) => {
    const mod = abilityMod(state.abilities[a]);
    const el = container.querySelector(`[data-ability-mod="${a}"]`);
    if (el) el.textContent = fmt(mod);
  });

  ABILITIES.forEach((a) => {
    const mod = abilityMod(state.abilities[a]);
    const prof = state.saveProficiencies[a] ? pb : 0;
    const el = container.querySelector(`[data-save-total="${a}"]`);
    if (el) el.textContent = fmt(mod + prof);
  });

  SKILLS.forEach(([key, , abil]) => {
    const mod = abilityMod(state.abilities[abil]);
    const prof = state.skillExpertise[key] ? 2 * pb : state.skillProficiencies[key] ? pb : 0;
    const el = container.querySelector(`[data-skill-total="${key}"]`);
    if (el) el.textContent = fmt(mod + prof);
  });

  const init = abilityMod(state.abilities.dex) + (state.combat.initiativeMisc || 0);
  container.querySelector("#initiative").value = fmt(init);

  const ab = state.spellcasting.ability;
  const dcEl = container.querySelector("#spell-dc");
  const atkEl = container.querySelector("#spell-atk");
  if (ab) {
    const mod = abilityMod(state.abilities[ab]);
    dcEl.value = 8 + pb + mod;
    atkEl.value = fmt(pb + mod);
  } else {
    dcEl.value = "—";
    atkEl.value = "—";
  }
}

function renderAttacks(container) {
  const body = container.querySelector("#attacks-body");
  body.innerHTML = state.attacks
    .map(
      (atk, i) => `
      <tr>
        <td><input data-atk="${i}" data-atk-field="name" value="${esc(atk.name || "")}" /></td>
        <td><input data-atk="${i}" data-atk-field="bonus" value="${esc(atk.bonus || "")}" /></td>
        <td><input data-atk="${i}" data-atk-field="damage" value="${esc(atk.damage || "")}" /></td>
        <td><button data-atk-del="${i}">✕</button></td>
      </tr>`
    )
    .join("");

  body.querySelectorAll("input[data-atk]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const i = Number(inp.dataset.atk);
      state.attacks[i][inp.dataset.atkField] = inp.value;
      persist();
    });
  });
  body.querySelectorAll("button[data-atk-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.attacks.splice(Number(btn.dataset.atkDel), 1);
      persist();
      renderAttacks(container);
    });
  });
}

// Change remaining slots for a level, clamped to [0, total].
function adjustRemaining(lvl, delta) {
  const total = state.spellcasting.slots[lvl] || 0;
  const current =
    state.spellcasting.slotsRemaining[lvl] != null
      ? state.spellcasting.slotsRemaining[lvl]
      : total;
  const next = Math.max(0, Math.min(total, current + delta));
  state.spellcasting.slotsRemaining[lvl] = next;
}

// Refresh the remaining-count display for one spell level.
function updateSlotDisplay(container, lvl) {
  const total = state.spellcasting.slots[lvl] || 0;
  const rem =
    state.spellcasting.slotsRemaining[lvl] != null
      ? state.spellcasting.slotsRemaining[lvl]
      : total;
  const span = container.querySelector(`[data-slot-left="${lvl}"]`);
  if (span) {
    span.textContent = rem;
    span.classList.toggle("depleted", total > 0 && rem === 0);
  }
}

// ---- Save indicator -----------------------------------------------------

function updateSaveIndicator() {
  const el = document.getElementById("char-save-indicator");
  if (!el) return;
  if (dirty) {
    el.textContent = "● Unsaved changes";
    el.className = "save-indicator unsaved";
  } else {
    el.textContent = "✓ Saved to browser";
    el.className = "save-indicator saved";
  }
}

// Briefly show a transient message in the indicator, then revert to state.
function flashIndicator(msg) {
  const el = document.getElementById("char-save-indicator");
  if (!el) return;
  el.textContent = msg;
  el.className = "save-indicator saved";
  clearTimeout(flashIndicator._t);
  flashIndicator._t = setTimeout(updateSaveIndicator, 1400);
}

// ---- Export / Import ----------------------------------------------------

function exportJSON() {
  const name = (state.name || "character").trim().replace(/[^\w\-]+/g, "_");
  const blob = new Blob([JSON.stringify(state, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Import adds the file as a NEW character in the roster (never overwrites).
function importJSON(e, container) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = migrate(JSON.parse(reader.result));
      // Give it a fresh id if that id already exists, so we never clobber.
      if (roster.characters[data.id]) data.id = newId();
      roster.characters[data.id] = data;
      roster.order.push(data.id);
      roster.activeId = data.id;
      saveRoster(roster);
      renderCharacter(container);
      flashIndicator("Imported ✓");
    } catch (err) {
      alert("Could not import: the file is not valid character JSON.");
    }
  };
  reader.readAsText(file);
  e.target.value = ""; // allow re-importing the same file later
}
