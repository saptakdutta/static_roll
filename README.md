# Static Roll

A serverless virtual tabletop (VTT) companion for Dungeons & Dragons 5e,
built for a home group running the **Tyranny of Dragons** campaign.

Static Roll runs entirely in the browser — no backend, no database, no build
step. It is hosted for free on **GitHub Pages** and can be tested locally with
a tiny Python static-file server. All data lives in the browser (`localStorage`)
or is authored as files committed to the repo.

## Features

- **Wiki & Lore** — DM-authored campaign pages written in Markdown, with
  live search and tag filtering. Pages are plain `.md` files listed in a
  manifest.
- **Character Sheet** — a full, generic D&D 5e sheet that works for both
  martial characters and spellcasters:
  - Auto-calculated ability modifiers, proficiency bonus, saving throws,
    skills, initiative, and spell save DC / spell attack.
  - Skill **expertise** (double proficiency bonus) and an inspiration count and die.
  - Spells listed by level (cantrips and 1–9), with prepared markers and
    optional notes per spell.
  - Spell slot tracking with **total vs. remaining** slots, quick use/restore
    buttons, and a **Long Rest** reset.
  - **Multiple characters** stored as a roster, with a dropdown to switch,
    plus New / Rename / Delete.
  - **Two-tier saving:** seamless autosave to the browser (`localStorage`)
    *and* portable **Export / Import `.json`** for backups and transferring
    between devices. A save-state indicator shows browser-save status.
- **Dice Roller** — mix-and-match dice pools (e.g. `2d6 + 1d8 + 3`) with
  flat modifiers, advantage/disadvantage on d20, a typed-expression input,
  and a persistent roll history. Includes a **true 3D CSS cube for the d6**
  and distinct colored silhouettes for d4/d8/d10/d12/d20/d100.
- **Maps** — a battlemap library (gallery) read from a manifest; click
  **“Load into Active Map”** to bring a map to the table.
- **Active Map** — pan (drag) and zoom (wheel/buttons) over the loaded map,
  with:
  - A **toggleable, world-space grid** whose cell size is adjustable and
    **saved per map**, so each map remembers its own scale.
  - **Tokens** placed from a palette of repo-committed images, which
    **snap to the grid on release**, support **1×1 and 2×2** sizes (for
    large/gigantic creatures), and can be selected, resized, and removed.
  - An **ownership model**: every token is stamped with the creating
    browser’s peer ID, and move/delete/resize are gated to the owner — the
    foundation for the planned peer-to-peer sync.

## Offline use

After one visit while online, the app opens without a connection: wiki pages,
character sheets, dice and tokens all work. Map images are not saved, and
multiplayer sync needs a connection.

- The latest files are fetched whenever possible; saved copies are the fallback.
- When you add a new `.js` or `.css` file, list it in `APP_FILES` in `docs/sw.js`.
- `marked` and `peerjs` are stored in `docs/js/vendor/` (licenses alongside).

## Tech stack

- **Plain HTML, CSS, and vanilla JavaScript** (ES modules).
- **No bundler, no Node, no dependencies to install.** Markdown rendering uses
  the `marked` library, stored in the repo.
- **Python standard library** only, for the local dev server.
- Persistence via **`localStorage`** (sheets, dice history, grid settings,
  token placements, peer identity).

## Project structure

```
static_roll/
├── serve.py            # Local static-file server for development (serves ./docs)
├── pyproject.toml      # uv/Python project config
├── README.md
└── docs/               # The entire web app (served by GitHub Pages)
    ├── index.html      # App shell + nav
    ├── css/
    │   └── styles.css
    ├── js/
    │   ├── main.js        # App entry point + navigation
    │   ├── views.js       # View router
    │   ├── wiki.js        # Wiki / lore rendering
    │   ├── dice.js        # Dice roller (3D d6 + silhouettes)
    │   ├── character.js   # Multi-character 5e sheet
    │   ├── maps.js        # Maps gallery
    │   ├── activemap.js   # Active map: pan/zoom, grid, tokens
    │   └── peer.js        # Per-browser peer identity (token ownership seed)
    ├── wiki/
    │   ├── index.json     # Manifest listing all wiki pages
    │   ├── welcome.md
    │   ├── tyranny_of_dragons.md
    │   └── day-0.md
    ├── maps/
    │   ├── index.json     # Manifest listing all maps
    │   └── *.jpg|png      # Battlemap images
    └── tokens/
        ├── index.json     # Manifest listing repo tokens
        └── *.png          # Token images (transparent PNGs look best)
```

## Running locally

Requires [uv](https://docs.astral.sh/uv/) (Python). No other installs needed.

```bash
# From the project root:
uv run serve.py
```

Then open <http://localhost:8000> in your browser.

The dev server sends no-cache headers, so a normal refresh always shows your
latest edits. ES modules require serving over `http://` — opening
`index.html` directly from disk (`file://`) will not work, which is why the
dev server exists.

## Content authoring (DM workflow)

### Wiki / lore pages

1. Create a Markdown file in `docs/wiki/`, e.g. `docs/wiki/session-01.md`.
2. Add an entry to `docs/wiki/index.json`:

   ```json
   {
     "slug": "session-01",
     "title": "Session 1: The Burning of Greenest",
     "tags": ["session", "log"]
   }
   ```

   - `slug` = the filename without `.md`
   - `title` = what appears in the sidebar
   - `tags` = optional, used for search
3. Refresh the Wiki tab.

### Maps

1. Add an image to `docs/maps/`, e.g. `docs/maps/greenest.jpg`.
2. Add an entry to `docs/maps/index.json`:

   ```json
   { "slug": "greenest", "title": "Greenest Under Attack", "file": "greenest.jpg" }
   ```
3. Open the Maps tab and click **Load into Active Map**.

Keep map images reasonably sized (resize to ~2000–4000px wide; `.jpg`/`.webp`
for photos, `.png` for transparency) to stay well within GitHub Pages limits.

### Tokens

1. Add a square-ish image to `docs/tokens/` (transparent PNG looks best as
   tokens are clipped to circles), e.g. `docs/tokens/fighter.png`.
2. Add an entry to `docs/tokens/index.json`:

   ```json
   { "slug": "fighter", "name": "Fighter", "file": "fighter.png" }
   ```
3. On the Active Map tab, click the token in the palette to place it.

## Using the app

### Character sheet

- Fill in abilities, proficiencies, combat stats, attacks, and spells; derived
  values calculate automatically.
- Add spells under Cantrips or a level. **● / ○** marks a spell as prepared and
  **✎** opens its notes. Tick **Show all levels** to use a higher level.
- Track spell slots with the **− / +** buttons; use **Long Rest** to refill.
- Switch characters with the dropdown; use **+ New**, **Rename**, **Delete**.
- **Save to Browser** is automatic (and manual, via the button); **Save to
  Device (.json)** downloads a portable backup; **Load from Device (.json)**
  imports a file as a *new* character (never overwrites).

### Dice roller

- Click dice buttons to build a pool (right-click a die button to remove one),
  set a modifier, pick Normal / Advantage / Disadvantage, and **Roll** — or
  type an expression like `2d6 + 1d8 + 3` and hit **Set**.
- Rolls are logged in a persistent history.

### Active map

- **Pan:** drag empty map. **Zoom:** scroll or use − / Reset / +.
- **Grid:** toggle on/off and set **px/square**; the setting is saved per map.
- **Tokens:** click a palette token to place it (snapped to grid). Click a
  token to select it (shows **✕** to remove and a **1×1 / 2×2** size toggle).
  Drag to move — it snaps to the grid on release. Token placements are saved
  per map.

## Deployment (GitHub Pages)

The app is served from the `docs/` folder on the `main` branch.

1. Push/upload the repo to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Set **Branch** to `main` and **Folder** to `/docs`, then **Save**.
5. After a minute or two, the app is live at:

   ```
   https://<your-username>.github.io/<repo-name>/
   ```

All asset paths are **relative** (`./css/…`, `./js/…`, `./wiki/…`,
`./maps/…`, `./tokens/…`) so the app works correctly under the
`/<repo-name>/` subpath used by project Pages.

## Data & privacy

- All user data (character sheets, dice history, grid settings, token
  placements, peer identity) is stored in **your browser’s `localStorage`**.
  It is per-browser and per-device, and is erased if you clear browsing data.
- Use the character sheet’s **Export .json** for durable backups and to move
  characters between devices.
- No data is sent to any server; there is no backend.

## Roadmap

- [x] Project scaffold + GitHub Pages deploy
- [x] Wiki & lore (Markdown)
- [x] Character sheet (5e, JSON save/load)
- [x] Spell slot tracking (total / remaining + long rest)
- [x] Multiple characters (roster + browser/device saves)
- [x] Dice roller (3D d6, silhouettes, mix-and-match, bonuses, history)
- [x] Maps library + Active Map (pan/zoom)
- [x] World-space grid overlay (per-map cell size)
- [x] Tokens: repo palette, place, drag, **snap-to-grid**, 1×1 / 2×2, remove
- [x] Token ownership model (peer ID stamped per token)
- [ ] Uploaded custom tokens cached in IndexedDB *(parked — future 5c-2)*
- [x] Peer-to-peer sync layer (WebRTC) *(next: 5d)*
- [~] Synced token movement across players (owner-only moves enforced)
- [ ] DM “move anything” override
- [ ] Optional token labels, drag-from-palette placement

## License

Personal project for a home D&D group. Not affiliated with Wizards of the
Coast. D&D content is used under fair use for private, non-commercial play.
