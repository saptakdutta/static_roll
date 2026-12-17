import { renderWiki } from "./wiki.js";
import { renderCharacter } from "./character.js";
import { renderDice } from "./dice.js";
import { renderMaps } from "./maps.js";
import { renderActiveMap } from "./activemap.js";

const container = document.getElementById("app-content");

export function renderView(view) {
  if (view === "wiki") {
    renderWiki(container);
    return;
  }
  if (view === "character") {
    renderCharacter(container);
    return;
  }
  if (view === "dice") {
    renderDice(container);
    return;
  }
  if (view === "maps") {
    renderMaps(container);
    return;
  }
  if (view === "activemap") {
    renderActiveMap(container);
    return;
  }
  container.innerHTML = `<p>Unknown view.</p>`;
}
