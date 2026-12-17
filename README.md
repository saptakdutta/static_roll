# Static Roll

A serverless virtual tabletop (VTT) companion for Dungeons & Dragons 5e,
built for a home group running the **Tyranny of Dragons** campaign.

Static Roll runs entirely in the browser — no backend, no database, no build
step. It is hosted for free on **GitHub Pages** and can be tested locally with
a tiny Python static-file server.

## Features

- **Wiki & Lore** — DM-authored campaign pages written in Markdown, with
  search and tag filtering.
- **Character Sheet** — a full, generic D&D 5e sheet that works for both
  martial characters and spellcasters:
  - Auto-calculated ability modifiers, proficiency bonus, saving throws,
    skills, initiative, and spell save DC / spell attack.
  - Spell slot tracking with **total vs. remaining** slots, quick use/restore
    buttons, and a **Long Rest** reset.
  - Autosaves to the browser (`localStorage`) and exports / imports as a
    portable `.json` file.
- **Dice Roller** — mix-and-match dice pools with bonuses.
- **Synced Map** — *(planned)* peer-to-peer (WebRTC) token movement, no server.

## Tech stack

- **Plain HTML, CSS, and vanilla JavaScript** (ES modules).
- **No bundler, no Node, no dependencies to install.** Markdown rendering uses
  the `marked` library loaded directly from a CDN.
- **Python standard library** only, for the local dev server.

## Project structure

```
static_roll/
├── serve.py          # Local static-file server for development
├── pyproject.toml    # uv/Python project config
├── README.md
└── docs/             # The entire web app (served by GitHub Pages)
    ├── index.html
    ├── css/
    │   └── styles.css
    ├── js/
    │   ├── main.js       # App entry point + navigation
    │   ├── views.js      # View router
    │   ├── wiki.js       # Wiki/lore rendering
    │   ├── dice.js       # dice rolling and rendering
    │   └── character.js  # Character sheet
    └── wiki/
        ├── index.json    # Manifest listing all wiki pages
        ├── welcome.md
        └── tyranny_of_dragons.md
```

## Running locally

Requires [uv](https://docs.astral.sh/uv/) (Python). No other installs needed.

```bash
# From the project root:
uv run serve.py
```

Then open <http://localhost:8000> in your browser.

The dev server sends no-cache headers, so a normal refresh always shows your
latest edits.

## Authoring wiki / lore pages

As the DM, you control all content. To add a page:

1. Create a new Markdown file in `docs/wiki/`, e.g. `docs/wiki/session-01.md`.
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

## Using the character sheet

- Fill in abilities, proficiencies, combat stats, attacks, and spells.
- Derived values (modifiers, saves, skills, spell DC) calculate automatically.
- Track spell slots with the **− / +** buttons; use **Long Rest** to refill.
- The sheet autosaves in your browser. Use **Export .json** to save a backup
  file, and **Import .json** to load it later or on another device.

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

## Roadmap

- [x] Project scaffold + GitHub Pages deploy
- [x] Wiki & lore (Markdown)
- [x] Character sheet (5e, JSON save/load)
- [x] Spell slot tracking (total / remaining + long rest)
- [x] Dice roller (graphics, mix-and-match, bonuses)
- [ ] Characters as map tokens
- [ ] Peer-to-peer sync layer (WebRTC)
- [ ] Synced interactive map

## License

Personal project for a home D&D group. Not affiliated with Wizards of the
Coast. D&D content is used under fair use for private, non-commercial play.
