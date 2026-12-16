// Renders content for each view.
import { renderWiki } from "./wiki.js";
import { renderCharacter } from "./character.js";

const container = document.getElementById("app-content");

const staticViews = {
  dice: () => `
    <h2>Dice Roller</h2>
    <p>Phase 3 goes here: mix-and-match dice with graphics and bonuses.</p>
  `,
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
  const render = staticViews[view] || (() => `<p>Unknown view.</p>`);
  container.innerHTML = render();
}
