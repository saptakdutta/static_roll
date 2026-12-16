// Character Sheet module: a generic D&D 5e sheet that works for both
// martial characters and spellcasters. Autosaves to localStorage and
// supports export/import as a .json file. All derived stats (modifiers,
// proficiency bonus, saves, skills, spell DC/attack) are auto-calculated.

const STORAGE_KEY = "staticroll.character";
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

// ---- Data helpers -------------------------------------------------------

function blankCharacter() {
  return {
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
    combat: {
      ac: 10, initiativeMisc: 0, speed: 30,
      hpMax: 0, hpCurrent: 0, hpTemp: 0, hitDice: "",
    },
    attacks: [],             // [{ name, bonus, damage }]
    spellcasting: {
      ability: "",           // "int" | "wis" | "cha" | ""
      slots: {},             // total slots: { "1": 2, "2": 0, ... }
      slotsRemaining: {},    // remaining slots: { "1": 1, ... }
      spells: "",            // freeform list
    },
    features: "",
    proficienciesLanguages: "",
    equipment: "",
    notes: "",
  };
}

function abilityMod(score) {
  return Math.floor((Number(score) - 10) / 2);
}

function proficiencyBonus(level) {
  return 2 + Math.floor((Math.max(1, Number(level)) - 1) / 4);
}

function fmt(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

// ---- Persistence --------------------------------------------------------

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return blankCharacter();
    const data = JSON.parse(raw);
    return migrate(data);
  } catch {
    return blankCharacter();
  }
}

function save(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// Fill in any missing fields so older/partial saves still work.
function migrate(data) {
  const base = blankCharacter();
  return {
    ...base,
    ...data,
    schemaVersion: SCHEMA_VERSION,
    abilities: { ...base.abilities, ...(data.abilities || {}) },
    combat: { ...base.combat, ...(data.combat || {}) },
    spellcasting: {
      ...base.spellcasting,
      ...(data.spellcasting || {}),
      slots: (data.spellcasting && data.spellcasting.slots) || {},
      slotsRemaining: (data.spellcasting && data.spellcasting.slotsRemaining) || {},
    },
    saveProficiencies: data.saveProficiencies || {},
    skillProficiencies: data.skillProficiencies || {},
    attacks: Array.isArray(data.attacks) ? data.attacks : [],
  };
}

// ---- Rendering ----------------------------------------------------------

let state = null; // current character in memory

export function renderCharacter(container) {
  state = load();
  container.innerHTML = buildHTML(state);
  bindEvents(container);
  recalc(container);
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
      <input type="checkbox" data-skill="${key}" ${c.skillProficiencies[key] ? "checked" : ""} />
      <span class="skill-total" data-skill-total="${key}">+0</span>
      <span>${label} <em>(${abil})</em></span>
    </li>`
  ).join("");

  const slotRows = Array.from({ length: 9 }, (_, i) => {
    const lvl = i + 1;
    const total = c.spellcasting.slots[lvl] || 0;
    const remaining =
      c.spellcasting.slotsRemaining[lvl] != null
        ? c.spellcasting.slotsRemaining[lvl]
        : total;
    return `
      <div class="slot" data-slot-row="${lvl}">
        <label>Lvl ${lvl}</label>
        <div class="slot-controls">
          <input type="number" min="0" data-slot="${lvl}" value="${total}" title="Total slots" />
          <div class="slot-remaining">
            <button type="button" data-slot-use="${lvl}" title="Use a slot">−</button>
            <span data-slot-left="${lvl}">${remaining}</span>
            <button type="button" data-slot-restore="${lvl}" title="Restore a slot">+</button>
          </div>
        </div>
      </div>`;
  }).join("");

  return `
  <div class="sheet">
    <div class="sheet-toolbar">
      <button id="char-export">Export .json</button>
      <label class="import-btn">Import .json
        <input id="char-import" type="file" accept="application/json,.json" hidden />
      </label>
      <button id="char-new">New / Clear</button>
      <span id="char-status" class="muted"></span>
    </div>

    <section class="panel">
      <h3>Identity</h3>
      <div class="grid">
        <label>Name <input data-field="name" value="${c.name}" /></label>
        <label>Class <input data-field="class" value="${c.class}" /></label>
        <label>Level <input type="number" min="1" max="20" data-field="level" value="${c.level}" /></label>
        <label>Race <input data-field="race" value="${c.race}" /></label>
        <label>Background <input data-field="background" value="${c.background}" /></label>
        <label>Alignment <input data-field="alignment" value="${c.alignment}" /></label>
        <label>XP <input type="number" min="0" data-field="xp" value="${c.xp}" /></label>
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
        <ul class="prof-list">${skillRows}</ul>
      </section>
    </div>

    <section class="panel">
      <h3>Combat</h3>
      <div class="grid">
        <label>Armor Class <input type="number" data-combat="ac" value="${c.combat.ac}" /></label>
        <label>Initiative <input id="initiative" readonly value="+0" /></label>
        <label>Init Misc <input type="number" data-combat="initiativeMisc" value="${c.combat.initiativeMisc}" /></label>
        <label>Speed <input type="number" data-combat="speed" value="${c.combat.speed}" /></label>
        <label>Max HP <input type="number" data-combat="hpMax" value="${c.combat.hpMax}" /></label>
        <label>Current HP <input type="number" data-combat="hpCurrent" value="${c.combat.hpCurrent}" /></label>
        <label>Temp HP <input type="number" data-combat="hpTemp" value="${c.combat.hpTemp}" /></label>
        <label>Hit Dice <input data-combat="hitDice" value="${c.combat.hitDice}" /></label>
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
      <div class="slots-header">
        <h4>Spell Slots <span class="muted">(total / remaining)</span></h4>
        <button type="button" id="long-rest" title="Restore all slots to full">Long Rest ⟳</button>
      </div>
      <div class="slots">${slotRows}</div>
      <h4>Spells Known / Prepared</h4>
      <textarea data-field="spells" rows="5" placeholder="One per line, e.g. Fire Bolt, Shield, Magic Missile...">${c.spellcasting.spells}</textarea>
    </section>

    <section class="panel">
      <h3>Features &amp; Traits</h3>
      <textarea data-field="features" rows="4">${c.features}</textarea>
    </section>

    <section class="panel">
      <h3>Proficiencies &amp; Languages</h3>
      <textarea data-field="proficienciesLanguages" rows="3">${c.proficienciesLanguages}</textarea>
    </section>

    <section class="panel">
      <h3>Equipment</h3>
      <textarea data-field="equipment" rows="4">${c.equipment}</textarea>
    </section>

    <section class="panel">
      <h3>Notes</h3>
      <textarea data-field="notes" rows="4">${c.notes}</textarea>
    </section>
  </div>`;
}

// ---- Events & recalculation --------------------------------------------

function bindEvents(container) {
  // Set spellcasting ability dropdown to saved value
  const spellSel = container.querySelector('[data-field="spellAbility"]');
  if (spellSel) spellSel.value = state.spellcasting.ability || "";

  // Generic input handler: update state, recalc, autosave.
  container.addEventListener("input", (e) => {
    captureField(e.target);
    recalc(container);
    if (e.target.dataset.slot) updateSlotDisplay(container, e.target.dataset.slot);
    save(state);
    flashStatus(container, "Saved");
  });

  container.addEventListener("change", (e) => {
    if (e.target.matches("[data-save], [data-skill], [data-field='spellAbility']")) {
      captureField(e.target);
      recalc(container);
      save(state);
      flashStatus(container, "Saved");
    }
  });

  // Attacks table
  renderAttacks(container);
  container.querySelector("#add-attack").addEventListener("click", () => {
    state.attacks.push({ name: "", bonus: "", damage: "" });
    save(state);
    renderAttacks(container);
  });

  // Spell slot quick controls (use / restore / long rest)
  container.addEventListener("click", (e) => {
    const useBtn = e.target.closest("[data-slot-use]");
    const restoreBtn = e.target.closest("[data-slot-restore]");
    const longRest = e.target.closest("#long-rest");

    if (useBtn) {
      const lvl = useBtn.dataset.slotUse;
      adjustRemaining(lvl, -1);
      updateSlotDisplay(container, lvl);
      save(state);
    } else if (restoreBtn) {
      const lvl = restoreBtn.dataset.slotRestore;
      adjustRemaining(lvl, +1);
      updateSlotDisplay(container, lvl);
      save(state);
    } else if (longRest) {
      for (let lvl = 1; lvl <= 9; lvl++) {
        state.spellcasting.slotsRemaining[lvl] = state.spellcasting.slots[lvl] || 0;
        updateSlotDisplay(container, lvl);
      }
      save(state);
      flashStatus(container, "Long rest ⟳");
    }
  });

  // Toolbar
  container.querySelector("#char-export").addEventListener("click", exportJSON);
  container.querySelector("#char-import").addEventListener("change", (e) =>
    importJSON(e, container)
  );
  container.querySelector("#char-new").addEventListener("click", () => {
    if (confirm("Clear the current character? (Export first if you want a backup.)")) {
      state = blankCharacter();
      save(state);
      renderCharacter(container);
    }
  });
}

function captureField(el) {
  if (el.dataset.field) {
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
  } else if (el.dataset.ability) {
    state.abilities[el.dataset.ability] = Number(el.value) || 0;
  } else if (el.dataset.combat) {
    const k = el.dataset.combat;
    state.combat[k] = k === "hitDice" ? el.value : Number(el.value) || 0;
  } else if (el.dataset.save) {
    state.saveProficiencies[el.dataset.save] = el.checked;
  } else if (el.dataset.skill) {
    state.skillProficiencies[el.dataset.skill] = el.checked;
  } else if (el.dataset.slot) {
    const lvl = el.dataset.slot;
    const total = Number(el.value) || 0;
    state.spellcasting.slots[lvl] = total;
    // Clamp remaining into [0, total]; default to full if unset.
    const rem = state.spellcasting.slotsRemaining[lvl];
    state.spellcasting.slotsRemaining[lvl] =
      rem == null ? total : Math.min(rem, total);
  }
}

function recalc(container) {
  const pb = proficiencyBonus(state.level);
  container.querySelector("#prof-bonus").value = fmt(pb);

  // Ability mods
  ABILITIES.forEach((a) => {
    const mod = abilityMod(state.abilities[a]);
    const el = container.querySelector(`[data-ability-mod="${a}"]`);
    if (el) el.textContent = fmt(mod);
  });

  // Saves
  ABILITIES.forEach((a) => {
    const mod = abilityMod(state.abilities[a]);
    const prof = state.saveProficiencies[a] ? pb : 0;
    const el = container.querySelector(`[data-save-total="${a}"]`);
    if (el) el.textContent = fmt(mod + prof);
  });

  // Skills
  SKILLS.forEach(([key, , abil]) => {
    const mod = abilityMod(state.abilities[abil]);
    const prof = state.skillProficiencies[key] ? pb : 0;
    const el = container.querySelector(`[data-skill-total="${key}"]`);
    if (el) el.textContent = fmt(mod + prof);
  });

  // Initiative
  const init = abilityMod(state.abilities.dex) + (state.combat.initiativeMisc || 0);
  container.querySelector("#initiative").value = fmt(init);

  // Spellcasting derived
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
        <td><input data-atk="${i}" data-atk-field="name" value="${atk.name || ""}" /></td>
        <td><input data-atk="${i}" data-atk-field="bonus" value="${atk.bonus || ""}" /></td>
        <td><input data-atk="${i}" data-atk-field="damage" value="${atk.damage || ""}" /></td>
        <td><button data-atk-del="${i}">✕</button></td>
      </tr>`
    )
    .join("");

  body.querySelectorAll("input[data-atk]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const i = Number(inp.dataset.atk);
      state.attacks[i][inp.dataset.atkField] = inp.value;
      save(state);
    });
  });
  body.querySelectorAll("button[data-atk-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.attacks.splice(Number(btn.dataset.atkDel), 1);
      save(state);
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
    const row = container.querySelector(`[data-slot-row="${lvl}"]`);
    if (row) row.classList.toggle("slot-empty", total === 0);
    span.classList.toggle("depleted", total > 0 && rem === 0);
  }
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

function importJSON(e, container) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      state = migrate(data);
      save(state);
      renderCharacter(container);
      flashStatus(container, "Imported ✓");
    } catch (err) {
      alert("Could not import: the file is not valid character JSON.");
    }
  };
  reader.readAsText(file);
  e.target.value = ""; // allow re-importing the same file later
}

function flashStatus(container, msg) {
  const el = container.querySelector("#char-status");
  if (!el) return;
  el.textContent = msg;
  clearTimeout(flashStatus._t);
  flashStatus._t = setTimeout(() => (el.textContent = ""), 1200);
}
