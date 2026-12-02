# Sokoban Map Editor & Auto Solver

A browser-based Sokoban level editor, A* auto-solver (with Web Worker support), interactive playtest mode, and JSON map exporter.
[sokoban-solver.pufferfishhehehe.workers.dev/](https://sokoban-solver.pufferfishhehehe.workers.dev/)

## Project Structure

```text
sokoban-editor-solver/
├── index.html          # Main application markup
├── css/
│   └── style.css       # Light/Dark theme variables & custom UI styles
├── js/
│   ├── solver.js       # A* solver algorithm, deadlock detection, MinHeap
│   ├── i18n.js         # Multi-language dictionary (English / 繁體中文 / 日本語)
│   └── app.js          # Editor state, Canvas rendering, hotkeys, playtest & playback
└── README.md
```

## Features

- **Light & Dark Theme**: Toggle between Light (default) and Dark color schemes in the Settings panel.
- **Customizable Hotkeys**: Click the keyboard icon next to Settings to rebind tool and playtest hotkeys, or reset to defaults.
  - Default Tools: `Q` (Wall), `W` (Floor), `E` (Box), `R` (Target), `T` (Player), `D` (Clear)
  - Default Playtest: `O` (Start Playtest), `P` / `Esc` (Exit Playtest)
- **Directional Player Sprite**: Top-down player sprite rotates dynamically to face the movement direction in both Playtest and Solution Playback modes.
- **A* Solver & Playback**: Automatic deadlock detection with step-by-step playback and adjustable speed.
- **Zero Build Step**: Open `index.html` directly or deploy straight to GitHub Pages / Cloudflare Pages.
