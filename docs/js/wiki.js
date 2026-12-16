// Wiki module: loads a manifest of .md pages, renders them with `marked`,
// and provides a searchable page list. DM authors content as .md files
// in /public/wiki/ and lists them in /public/wiki/index.json.

// Load the Markdown parser from a CDN as an ES module (no build step needed).
import { marked } from "https://cdn.jsdelivr.net/npm/marked@12/lib/marked.esm.js";

const WIKI_PATH = "./wiki";

let manifest = null; // cached { pages: [...] }

// Fetch and cache the manifest of available pages.
async function loadManifest() {
  if (manifest) return manifest;
  const res = await fetch(`${WIKI_PATH}/index.json`);
  if (!res.ok) throw new Error(`Could not load wiki index (${res.status})`);
  manifest = await res.json();
  return manifest;
}

// Fetch a single markdown file and convert it to HTML.
async function loadPage(slug) {
  const res = await fetch(`${WIKI_PATH}/${slug}.md`);
  if (!res.ok) throw new Error(`Could not load page "${slug}" (${res.status})`);
  const md = await res.text();
  return marked.parse(md);
}

// Render the full wiki UI (sidebar list + content area) into `container`.
export async function renderWiki(container) {
  container.innerHTML = `
    <div class="wiki">
      <aside class="wiki-sidebar">
        <input id="wiki-search" type="search" placeholder="Search pages..." />
        <ul id="wiki-list" class="wiki-list"></ul>
      </aside>
      <article id="wiki-content" class="wiki-content">
        <p class="muted">Select a page to begin.</p>
      </article>
    </div>
  `;

  const listEl = container.querySelector("#wiki-list");
  const contentEl = container.querySelector("#wiki-content");
  const searchEl = container.querySelector("#wiki-search");

  let pages = [];
  try {
    const data = await loadManifest();
    pages = data.pages || [];
  } catch (err) {
    contentEl.innerHTML = `<p class="error">${err.message}</p>`;
    return;
  }

  // Render the (optionally filtered) list of page links.
  function renderList(filter = "") {
    const q = filter.trim().toLowerCase();
    const filtered = pages.filter((p) => {
      if (!q) return true;
      const inTitle = p.title.toLowerCase().includes(q);
      const inTags = (p.tags || []).some((t) => t.toLowerCase().includes(q));
      return inTitle || inTags;
    });

    listEl.innerHTML = filtered
      .map(
        (p) => `<li><button class="wiki-link" data-slug="${p.slug}">${p.title}</button></li>`
      )
      .join("") || `<li class="muted">No matches.</li>`;
  }

  // Load and display one page.
  async function showPage(slug) {
    contentEl.innerHTML = `<p class="muted">Loading...</p>`;
    try {
      contentEl.innerHTML = await loadPage(slug);
    } catch (err) {
      contentEl.innerHTML = `<p class="error">${err.message}</p>`;
    }
    // Highlight the active link
    listEl.querySelectorAll(".wiki-link").forEach((b) => {
      b.classList.toggle("active", b.dataset.slug === slug);
    });
  }

  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".wiki-link");
    if (btn) showPage(btn.dataset.slug);
  });

  searchEl.addEventListener("input", (e) => renderList(e.target.value));

  renderList();
  // Auto-open the first page if there is one.
  if (pages.length) showPage(pages[0].slug);
}
