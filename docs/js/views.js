import { renderWiki } from "./wiki.js";
import { renderCharacter } from "./character.js";
import { renderDice } from "./dice.js";

const container = document.getElementById("app-content");

const staticViews = {
  map: () => `
    <h2>Map</h2>
    <p>Later phase: P2P synced interactive map.</p>
  `,
};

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
  const render = staticViews[view] || (() => `<p>Unknown view.</p>`);
  container.innerHTML = render();
}
