// Maps module: a gallery of battlemaps listed in docs/maps/index.json.
// Each map can be previewed and loaded into the Active Map tab.
// Pure static + vanilla JS.

const MAPS_PATH = "./maps";
const ACTIVE_KEY = "staticroll.activeMap"; // shared with activemap.js

let manifest = null;

async function loadManifest() {
  if (manifest) return manifest;
  const res = await fetch(`${MAPS_PATH}/index.json`);
  if (!res.ok) throw new Error(`Could not load maps index (${res.status})`);
  manifest = await res.json();
  return manifest;
}

export async function renderMaps(container) {
  container.innerHTML = `
    <div class="maps">
      <h2>Maps</h2>
      <p class="muted">Your battlemap library. Click “Load into Active Map” to bring one to the table.</p>
      <div id="maps-grid" class="maps-grid">
        <p class="muted">Loading maps…</p>
      </div>
    </div>`;

  const grid = container.querySelector("#maps-grid");

  let maps = [];
  try {
    const data = await loadManifest();
    maps = data.maps || [];
  } catch (err) {
    grid.innerHTML = `<p class="error">${err.message}</p>`;
    return;
  }

  if (!maps.length) {
    grid.innerHTML = `<p class="muted">No maps yet. Add image files to <code>docs/maps/</code> and list them in <code>index.json</code>.</p>`;
    return;
  }

  grid.innerHTML = maps
    .map(
      (m) => `
      <div class="map-card">
        <div class="map-thumb">
          <img src="${MAPS_PATH}/${m.file}" alt="${m.title}" loading="lazy"
               onerror="this.classList.add('missing'); this.alt='Image not found: ${m.file}';" />
        </div>
        <div class="map-card-body">
          <strong>${m.title}</strong>
          <button class="map-load" data-slug="${m.slug}" data-file="${m.file}" data-title="${m.title}">
            Load into Active Map
          </button>
        </div>
      </div>`
    )
    .join("");

  grid.addEventListener("click", (e) => {
    const btn = e.target.closest(".map-load");
    if (!btn) return;
    const active = {
      slug: btn.dataset.slug,
      file: btn.dataset.file,
      title: btn.dataset.title,
    };
    localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
    // Switch to the Active Map tab by clicking its nav button.
    const navBtn = document.querySelector('.app-nav button[data-view="activemap"]');
    if (navBtn) navBtn.click();
  });
}
