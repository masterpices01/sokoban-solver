(function () {
  'use strict';

  const { MinHeap, DIRS, solveSokoban } = window.SokobanSolver;
  const I18N = window.SokobanI18N;

  // =========================================================================
  // 1. CONSTANTS, DEFAULTS & PRESETS
  // =========================================================================
  // 0: Empty, 1: Wall, 2: Floor, 3: Box, 4: Target, 5: Player
  const STORAGE_KEY = 'sokoban_solver_studio_v3';
  const MAX_HISTORY = 60;
  const BASE_TILE_SIZE = 46;

  const DEFAULT_HOTKEYS = {
    wall: 'q',
    floor: 'w',
    box: 'e',
    target: 'r',
    player: 't',
    clear: 'd',
    playtest: 'o',
    exitPlaytest: 'p'
  };

  const HOTKEY_META = [
    { action: 'wall',         toolId: 1, i18nKey: 'toolWall' },
    { action: 'floor',        toolId: 2, i18nKey: 'toolFloor' },
    { action: 'box',          toolId: 3, i18nKey: 'toolBox' },
    { action: 'target',       toolId: 4, i18nKey: 'toolTarget' },
    { action: 'player',       toolId: 5, i18nKey: 'toolPlayer' },
    { action: 'clear',        toolId: 0, i18nKey: 'toolClear' },
    { action: 'playtest',     toolId: null, i18nKey: 'hotkeyPlaytest' },
    { action: 'exitPlaytest', toolId: null, i18nKey: 'hotkeyExitPlaytest' }
  ];

  function createEmptyGrid(w, h) {
    return Array.from({ length: h }, () => Array(w).fill(0));
  }

  function cloneGrid(grid) {
    return grid.map(row => row.slice());
  }

  function parseAsciiToGrid(lines, targetW = 10, targetH = 10) {
    const grid = createEmptyGrid(targetW, targetH);
    const srcH = lines.length;
    const srcW = Math.max(...lines.map(l => l.length));
    const offsetY = Math.max(0, Math.floor((targetH - srcH) / 2));
    const offsetX = Math.max(0, Math.floor((targetW - srcW) / 2));
    const charMap = { ' ': 0, '#': 1, '.': 2, '$': 3, 'O': 4, '@': 5 };

    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < lines[y].length; x++) {
        const gx = offsetX + x;
        const gy = offsetY + y;
        if (gx >= 0 && gx < targetW && gy >= 0 && gy < targetH) {
          grid[gy][gx] = charMap[lines[y][x]] ?? 0;
        }
      }
    }
    return grid;
  }

  function buildDefaultPresets() {
    return [
      {
        id: 0,
        width: 10,
        height: 10,
        grid: parseAsciiToGrid([
          '#######',
          '#..O..#',
          '#..$..#',
          '#.O$@.#',
          '#.....#',
          '#######'
        ], 10, 10)
      },
      {
        id: 1,
        width: 10,
        height: 10,
        grid: parseAsciiToGrid([
          '  #####  ',
          '###...###',
          '#O.$@$.O#',
          '###...###',
          '  #####  '
        ], 10, 10)
      },
      {
        id: 2,
        width: 10,
        height: 10,
        grid: parseAsciiToGrid([
          '########',
          '#O..#..#',
          '#O.$...#',
          '#O.$$@.#',
          '#......#',
          '########'
        ], 10, 10)
      },
      {
        id: 3,
        width: 10,
        height: 10,
        grid: parseAsciiToGrid([
          '########',
          '#......#',
          '#.$##$.#',
          '#..@O..#',
          '#..O...#',
          '########'
        ], 10, 10)
      },
      {
        id: 4,
        width: 10,
        height: 10,
        grid: parseAsciiToGrid([
          '#####',
          '#.$##',
          '#$@.#',
          '#..##',
          '#O.# ',
          '#O.# ',
          '#### '
        ], 10, 10)
      }
    ];
  }

  // =========================================================================
  // 2. APPLICATION STATE
  // =========================================================================
  const state = {
    lang: 'en',
    theme: 'light', // Default: Light theme
    hotkeys: { ...DEFAULT_HOTKEYS },
    width: 10,
    height: 10,
    gridMode: true,
    activeTool: 1,
    activePresetIndex: 0,
    grid: createEmptyGrid(10, 10),
    presets: buildDefaultPresets(),
    camera: { x: 0, y: 0, zoom: 1 },
    speedMs: 220
  };

  let undoStack = [];
  let redoStack = [];

  // Solver & Playback State
  let solverWorker = null;
  let workerAvailable = false;
  let solveRequestId = 0;
  let currentSolverResult = null;
  let isSolving = false;

  let playback = {
    active: false,
    playing: false,
    stepIndex: 0,
    frames: [], // Array of { player: [x,y], boxes: Set<string>, dir: 'U'|'D'|'L'|'R' }
    timer: null
  };

  // Playtest State
  let playtest = {
    active: false,
    player: null, // { x, y }
    facing: 'U',  // 'U' | 'D' | 'L' | 'R'
    boxes: new Set(),
    moves: 0,
    pushes: 0,
    cleared: false
  };

  // Interaction State
  let listeningHotkeyAction = null;
  let isPainting = false;
  let isPanning = false;
  let panStart = { x: 0, y: 0, camX: 0, camY: 0 };
  let hoverCell = { x: -1, y: -1 };
  let strokeSnapshotTaken = false;
  let touchSwipeStart = null;
  let toastTimer = null;

  // =========================================================================
  // 3. DOM REFERENCES
  // =========================================================================
  const canvas = document.getElementById('sokobanCanvas');
  const ctx = canvas.getContext('2d');
  const canvasWrapper = document.getElementById('canvasWrapper');

  const gridModeToggle = document.getElementById('gridModeToggle');
  const gridWidthInput = document.getElementById('gridWidthInput');
  const gridHeightInput = document.getElementById('gridHeightInput');
  const applyGridSizeBtn = document.getElementById('applyGridSizeBtn');
  const toolButtons = document.querySelectorAll('.tool-btn');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const presetListEl = document.getElementById('presetList');
  const resetMapBtn = document.getElementById('resetMapBtn');
  const restorePresetsBtn = document.getElementById('restorePresetsBtn');

  const modeBadge = document.getElementById('modeBadge');
  const modeLabel = document.getElementById('modeLabel');
  const activePresetTitle = document.getElementById('activePresetTitle');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomDisplay = document.getElementById('zoomDisplay');
  const resetViewBtn = document.getElementById('resetViewBtn');
  const coordDisplay = document.getElementById('coordDisplay');
  const mapStatsDisplay = document.getElementById('mapStatsDisplay');
  const footerToolKeys = document.getElementById('footerToolKeys');
  const footerPlaytestKeys = document.getElementById('footerPlaytestKeys');

  const hotkeysBtn = document.getElementById('hotkeysBtn');
  const hotkeysPanel = document.getElementById('hotkeysPanel');
  const closeHotkeysBtn = document.getElementById('closeHotkeysBtn');
  const hotkeyListContainer = document.getElementById('hotkeyListContainer');
  const resetHotkeysBtn = document.getElementById('resetHotkeysBtn');

  const settingsBtn = document.getElementById('settingsBtn');
  const settingsPanel = document.getElementById('settingsPanel');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const themeToggle = document.getElementById('themeToggle');
  const themeIcon = document.getElementById('themeIcon');
  const themeModeText = document.getElementById('themeModeText');
  const langButtons = document.querySelectorAll('.lang-btn');

  const testSolveBtn = document.getElementById('testSolveBtn');
  const solveTimeDisplay = document.getElementById('solveTimeDisplay');
  const solverStatusCard = document.getElementById('solverStatusCard');
  const solverStatusIcon = document.getElementById('solverStatusIcon');
  const solverStatusTitle = document.getElementById('solverStatusTitle');
  const solverStatusDesc = document.getElementById('solverStatusDesc');

  const playtestBtn = document.getElementById('playtestBtn');
  const playtestIcon = document.getElementById('playtestIcon');
  const playtestText = document.getElementById('playtestText');
  const playtestHotkeyBadge = document.getElementById('playtestHotkeyBadge');
  const resetPlaytestBtn = document.getElementById('resetPlaytestBtn');

  const stepCounter = document.getElementById('stepCounter');
  const stepProgressBar = document.getElementById('stepProgressBar');
  const playPauseBtn = document.getElementById('playPauseBtn');
  const playPauseIcon = document.getElementById('playPauseIcon');
  const playPauseText = document.getElementById('playPauseText');
  const prevStepBtn = document.getElementById('prevStepBtn');
  const nextStepBtn = document.getElementById('nextStepBtn');
  const resetPlaybackBtn = document.getElementById('resetPlaybackBtn');
  const speedSlider = document.getElementById('speedSlider');
  const speedLabelEl = document.getElementById('speedLabel');
  const moveListContainer = document.getElementById('moveListContainer');

  const jsonOutput = document.getElementById('jsonOutput');
  const copyJsonBtn = document.getElementById('copyJsonBtn');
  const downloadJsonBtn = document.getElementById('downloadJsonBtn');
  const toastEl = document.getElementById('toast');

  // =========================================================================
  // 4. UTILITIES, THEME & STORAGE
  // =========================================================================
  function t(key) {
    const dict = I18N[state.lang] || I18N.en;
    return dict[key] !== undefined ? dict[key] : I18N.en[key];
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('opacity-0');
    toastEl.classList.add('opacity-100');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('opacity-100');
      toastEl.classList.add('opacity-0');
    }, 2200);
  }

  function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const isDark = state.theme === 'dark';
    themeToggle.checked = isDark;
    themeIcon.textContent = isDark ? '🌙' : '☀️';
    themeModeText.textContent = isDark ? t('themeDark') : t('themeLight');
    renderCanvas();
  }

  function formatKeyLabel(key) {
    if (!key) return '?';
    if (key === ' ') return 'Space';
    return key.length === 1 ? key.toUpperCase() : key;
  }

  function normalizeGrid(rawGrid, w, h) {
    const safeW = Math.max(4, Math.min(25, parseInt(w, 10) || 10));
    const safeH = Math.max(4, Math.min(25, parseInt(h, 10) || 10));
    const out = createEmptyGrid(safeW, safeH);
    if (Array.isArray(rawGrid)) {
      for (let y = 0; y < Math.min(safeH, rawGrid.length); y++) {
        const row = rawGrid[y];
        if (Array.isArray(row)) {
          for (let x = 0; x < Math.min(safeW, row.length); x++) {
            const v = Number(row[x]);
            out[y][x] = (v >= 0 && v <= 5) ? v : 0;
          }
        }
      }
    }
    return { width: safeW, height: safeH, grid: out };
  }

  function getMapCounts() {
    let boxes = 0, targets = 0, players = 0;
    let playerPos = null;
    for (let y = 0; y < state.height; y++) {
      const row = state.grid[y];
      if (!row) continue;
      for (let x = 0; x < state.width; x++) {
        const v = row[x];
        if (v === 3) boxes++;
        else if (v === 4) targets++;
        else if (v === 5) {
          players++;
          playerPos = { x, y };
        }
      }
    }
    return { boxes, targets, players, playerPos };
  }

  function saveStateToStorage() {
    try {
      if (state.presets[state.activePresetIndex]) {
        state.presets[state.activePresetIndex].width = state.width;
        state.presets[state.activePresetIndex].height = state.height;
        state.presets[state.activePresetIndex].grid = cloneGrid(state.grid);
      }
      const payload = {
        lang: state.lang,
        theme: state.theme,
        hotkeys: state.hotkeys,
        width: state.width,
        height: state.height,
        gridMode: state.gridMode,
        activeTool: state.activeTool,
        activePresetIndex: state.activePresetIndex,
        grid: state.grid,
        presets: state.presets,
        speedMs: state.speedMs
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      console.warn('localStorage save failed:', err);
    }
  }

  function loadStateFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        loadPresetIntoGrid(0, false);
        return;
      }
      const parsed = JSON.parse(raw);
      if (parsed.lang && I18N[parsed.lang]) state.lang = parsed.lang;
      if (parsed.theme === 'light' || parsed.theme === 'dark') state.theme = parsed.theme;
      if (parsed.hotkeys && typeof parsed.hotkeys === 'object') {
        state.hotkeys = { ...DEFAULT_HOTKEYS };
        for (const key of Object.keys(DEFAULT_HOTKEYS)) {
          if (typeof parsed.hotkeys[key] === 'string' && parsed.hotkeys[key].length > 0) {
            state.hotkeys[key] = parsed.hotkeys[key].toLowerCase();
          }
        }
      }
      if (typeof parsed.gridMode === 'boolean') state.gridMode = parsed.gridMode;
      if (typeof parsed.activeTool === 'number') state.activeTool = parsed.activeTool;
      if (typeof parsed.speedMs === 'number') state.speedMs = parsed.speedMs;

      if (Array.isArray(parsed.presets) && parsed.presets.length === 5) {
        state.presets = parsed.presets.map((p, idx) => {
          const norm = normalizeGrid(p.grid, p.width, p.height);
          return { id: idx, width: norm.width, height: norm.height, grid: norm.grid };
        });
      } else {
        state.presets = buildDefaultPresets();
      }

      if (typeof parsed.activePresetIndex === 'number' && parsed.activePresetIndex >= 0 && parsed.activePresetIndex < 5) {
        state.activePresetIndex = parsed.activePresetIndex;
      }

      const norm = normalizeGrid(parsed.grid, parsed.width, parsed.height);
      state.width = norm.width;
      state.height = norm.height;
      state.grid = norm.grid;
    } catch (err) {
      console.warn('localStorage load failed, using defaults:', err);
      loadPresetIntoGrid(0, false);
    }
  }

  // =========================================================================
  // 5. HOTKEYS MANAGEMENT & UI
  // =========================================================================
  function syncHotkeyBadges() {
    document.querySelectorAll('[data-hotkey-badge]').forEach(el => {
      const action = el.getAttribute('data-hotkey-badge');
      el.textContent = formatKeyLabel(state.hotkeys[action]);
    });

    const toolKeysStr = ['wall', 'floor', 'box', 'target', 'player', 'clear']
      .map(a => formatKeyLabel(state.hotkeys[a]))
      .join('/');
    footerToolKeys.textContent = toolKeysStr;

    const ptKeysStr = `${formatKeyLabel(state.hotkeys.playtest)}/${formatKeyLabel(state.hotkeys.exitPlaytest)}`;
    footerPlaytestKeys.textContent = ptKeysStr;

    playtestHotkeyBadge.textContent = playtest.active
      ? formatKeyLabel(state.hotkeys.exitPlaytest)
      : formatKeyLabel(state.hotkeys.playtest);
  }

  function renderHotkeySettingsList() {
    hotkeyListContainer.innerHTML = '';
    HOTKEY_META.forEach(item => {
      const isListening = listeningHotkeyAction === item.action;
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg app-card border app-border';

      const label = document.createElement('span');
      label.className = 'text-xs font-medium app-text-primary truncate';
      label.textContent = t(item.i18nKey);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hotkey-bind-btn px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition text-center ${
        isListening ? 'listening' : ''
      }`;
      btn.textContent = isListening ? t('pressKeyPrompt') : formatKeyLabel(state.hotkeys[item.action]);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        listeningHotkeyAction = isListening ? null : item.action;
        renderHotkeySettingsList();
      });

      row.appendChild(label);
      row.appendChild(btn);
      hotkeyListContainer.appendChild(row);
    });
  }

  function assignHotkey(action, newKey) {
    const normalized = newKey.toLowerCase();
    const prevKey = state.hotkeys[action];

    // If another action already uses this key, swap them to avoid conflicts
    for (const otherAction of Object.keys(state.hotkeys)) {
      if (otherAction !== action && state.hotkeys[otherAction] === normalized) {
        state.hotkeys[otherAction] = prevKey;
        break;
      }
    }

    state.hotkeys[action] = normalized;
    listeningHotkeyAction = null;
    saveStateToStorage();
    syncHotkeyBadges();
    renderHotkeySettingsList();

    const meta = HOTKEY_META.find(m => m.action === action);
    showToast(t('toastHotkeyUpdated')(meta ? t(meta.i18nKey) : action, normalized));
  }

  function resetDefaultHotkeys() {
    state.hotkeys = { ...DEFAULT_HOTKEYS };
    listeningHotkeyAction = null;
    saveStateToStorage();
    syncHotkeyBadges();
    renderHotkeySettingsList();
    showToast(t('toastHotkeysReset'));
  }

  // =========================================================================
  // 6. UNDO / REDO HISTORY MANAGEMENT
  // =========================================================================
  function updateHistoryButtons() {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }

  function pushUndoSnapshot() {
    undoStack.push({
      width: state.width,
      height: state.height,
      grid: cloneGrid(state.grid)
    });
    if (undoStack.length > MAX_HISTORY) {
      undoStack.shift();
    }
    redoStack = [];
    updateHistoryButtons();
  }

  function undo() {
    if (undoStack.length === 0) return;
    stopPlayback(true);
    exitPlaytest(false);
    redoStack.push({
      width: state.width,
      height: state.height,
      grid: cloneGrid(state.grid)
    });
    const snap = undoStack.pop();
    state.width = snap.width;
    state.height = snap.height;
    state.grid = cloneGrid(snap.grid);
    syncInputsToState();
    updateHistoryButtons();
    onMapChanged();
  }

  function redo() {
    if (redoStack.length === 0) return;
    stopPlayback(true);
    exitPlaytest(false);
    undoStack.push({
      width: state.width,
      height: state.height,
      grid: cloneGrid(state.grid)
    });
    const snap = redoStack.pop();
    state.width = snap.width;
    state.height = snap.height;
    state.grid = cloneGrid(snap.grid);
    syncInputsToState();
    updateHistoryButtons();
    onMapChanged();
  }

  // =========================================================================
  // 7. WEB WORKER SOLVER
  // =========================================================================
  function initSolverWorker() {
    try {
      const workerCode = `
        ${MinHeap.toString()}
        const DIRS = ${JSON.stringify(DIRS)};
        ${solveSokoban.toString()}
        self.onmessage = function(e) {
          const { requestId, width, height, grid } = e.data;
          const result = solveSokoban(width, height, grid);
          self.postMessage({ requestId, result });
        };
      `;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      solverWorker = new Worker(url);
      workerAvailable = true;

      solverWorker.onmessage = function (e) {
        const { requestId, result } = e.data;
        if (requestId !== solveRequestId) return;
        handleSolveComplete(result);
      };

      solverWorker.onerror = function (err) {
        console.warn('Worker error, falling back to main thread:', err);
        workerAvailable = false;
        try { solverWorker.terminate(); } catch (_) {}
        solverWorker = null;
      };
    } catch (err) {
      console.warn('Web Worker unavailable, using main thread fallback:', err);
      workerAvailable = false;
      solverWorker = null;
    }
  }

  function triggerManualSolve() {
    const counts = getMapCounts();
    if (!(counts.players === 1 && counts.boxes > 0 && counts.boxes === counts.targets)) {
      return;
    }
    stopPlayback(true);
    exitPlaytest(false);

    solveRequestId++;
    const currentId = solveRequestId;
    isSolving = true;
    currentSolverResult = null;
    updateSolverUI();

    const snapshotGrid = cloneGrid(state.grid);

    if (workerAvailable && solverWorker) {
      solverWorker.postMessage({
        requestId: currentId,
        width: state.width,
        height: state.height,
        grid: snapshotGrid
      });
    } else {
      setTimeout(() => {
        if (currentId !== solveRequestId) return;
        const result = solveSokoban(state.width, state.height, snapshotGrid);
        handleSolveComplete(result);
      }, 20);
    }
  }

  function handleSolveComplete(result) {
    isSolving = false;
    currentSolverResult = result;
    if (result.solvable) {
      buildPlaybackFrames(result.moves);
    } else {
      playback.frames = [];
      playback.stepIndex = 0;
      playback.active = false;
    }
    updateSolverUI();
    updatePlaybackUI();
    updateJsonOutput();
    renderCanvas();
  }

  // =========================================================================
  // 8. PLAYBACK ENGINE (With Player Facing Direction)
  // =========================================================================
  function buildPlaybackFrames(moves) {
    const frames = [];
    let player = null;
    const boxes = new Set();

    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        if (state.grid[y][x] === 5) player = [x, y];
        else if (state.grid[y][x] === 3) boxes.add(`${x},${y}`);
      }
    }

    const initialDir = moves.length > 0 ? moves[0].toUpperCase() : 'U';
    frames.push({
      player: player ? player.slice() : [0, 0],
      boxes: new Set(boxes),
      dir: initialDir
    });

    const dirMap = {
      u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0],
      U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0]
    };

    for (const m of moves) {
      const [dx, dy] = dirMap[m];
      const nx = player[0] + dx;
      const ny = player[1] + dy;
      const nKey = `${nx},${ny}`;
      if (boxes.has(nKey)) {
        boxes.delete(nKey);
        boxes.add(`${nx + dx},${ny + dy}`);
      }
      player = [nx, ny];
      frames.push({
        player: player.slice(),
        boxes: new Set(boxes),
        dir: m.toUpperCase()
      });
    }

    playback.frames = frames;
    playback.stepIndex = 0;
    playback.active = false;
    playback.playing = false;
  }

  function stopPlayback(resetToZero = false) {
    if (playback.timer) {
      clearInterval(playback.timer);
      playback.timer = null;
    }
    playback.playing = false;
    if (resetToZero) {
      playback.stepIndex = 0;
      playback.active = false;
    }
    updateModeBadge();
    updatePlaybackUI();
    renderCanvas();
  }

  function togglePlayPause() {
    if (!currentSolverResult || !currentSolverResult.solvable || playback.frames.length <= 1) return;
    exitPlaytest(false);

    if (playback.playing) {
      stopPlayback(false);
      return;
    }

    if (playback.stepIndex >= playback.frames.length - 1) {
      playback.stepIndex = 0;
    }

    playback.active = true;
    playback.playing = true;
    updateModeBadge();
    updatePlaybackUI();
    renderCanvas();

    playback.timer = setInterval(() => {
      if (playback.stepIndex < playback.frames.length - 1) {
        playback.stepIndex++;
        updatePlaybackUI();
        renderCanvas();
      } else {
        stopPlayback(false);
      }
    }, state.speedMs);
  }

  function stepForward() {
    if (!currentSolverResult || !currentSolverResult.solvable || playback.frames.length <= 1) return;
    exitPlaytest(false);
    if (playback.playing) stopPlayback(false);
    playback.active = true;
    if (playback.stepIndex < playback.frames.length - 1) {
      playback.stepIndex++;
    }
    updateModeBadge();
    updatePlaybackUI();
    renderCanvas();
  }

  function stepBackward() {
    if (!currentSolverResult || !currentSolverResult.solvable || playback.frames.length <= 1) return;
    exitPlaytest(false);
    if (playback.playing) stopPlayback(false);
    if (playback.stepIndex > 0) {
      playback.stepIndex--;
      playback.active = playback.stepIndex > 0;
    } else {
      playback.active = false;
    }
    updateModeBadge();
    updatePlaybackUI();
    renderCanvas();
  }

  function jumpToStep(idx) {
    if (!currentSolverResult || !currentSolverResult.solvable) return;
    exitPlaytest(false);
    if (playback.playing) stopPlayback(false);
    playback.stepIndex = Math.max(0, Math.min(playback.frames.length - 1, idx));
    playback.active = playback.stepIndex > 0;
    updateModeBadge();
    updatePlaybackUI();
    renderCanvas();
  }

  // =========================================================================
  // 9. PLAYTEST MODE (With Dynamic Facing Direction)
  // =========================================================================
  function startPlaytest() {
    const counts = getMapCounts();
    if (!counts.playerPos) {
      showToast(t('toastNeedPlayer'));
      return;
    }
    stopPlayback(true);
    playtest.active = true;
    resetPlaytestState();
    updatePlaytestUI();
    updateModeBadge();
    renderCanvas();
    showToast(t('toastPlaytestStart'));
  }

  function resetPlaytestState() {
    const boxes = new Set();
    let player = null;
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        if (state.grid[y][x] === 5) player = { x, y };
        else if (state.grid[y][x] === 3) boxes.add(`${x},${y}`);
      }
    }
    playtest.player = player;
    playtest.facing = 'U';
    playtest.boxes = boxes;
    playtest.moves = 0;
    playtest.pushes = 0;
    playtest.cleared = checkPlaytestWin();
    updatePlaytestUI();
    renderCanvas();
  }

  function exitPlaytest(rerender = true) {
    if (!playtest.active) return;
    playtest.active = false;
    playtest.player = null;
    playtest.facing = 'U';
    playtest.boxes = new Set();
    playtest.moves = 0;
    playtest.pushes = 0;
    playtest.cleared = false;
    updatePlaytestUI();
    updateModeBadge();
    if (rerender) renderCanvas();
  }

  function checkPlaytestWin() {
    let targetCount = 0;
    let onTarget = 0;
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        if (state.grid[y][x] === 4) {
          targetCount++;
          if (playtest.boxes.has(`${x},${y}`)) onTarget++;
        }
      }
    }
    return targetCount > 0 && onTarget === targetCount && playtest.boxes.size === targetCount;
  }

  function deltaToDir(dx, dy) {
    if (dy < 0) return 'U';
    if (dy > 0) return 'D';
    if (dx < 0) return 'L';
    if (dx > 0) return 'R';
    return playtest.facing;
  }

  function movePlaytest(dx, dy) {
    if (!playtest.active || !playtest.player) return;

    // Always turn player toward the attempted movement direction
    playtest.facing = deltaToDir(dx, dy);

    const nx = playtest.player.x + dx;
    const ny = playtest.player.y + dy;
    if (nx < 0 || nx >= state.width || ny < 0 || ny >= state.height) {
      renderCanvas();
      return;
    }

    const targetTile = state.grid[ny][nx];
    if (targetTile === 0 || targetTile === 1) {
      renderCanvas();
      return;
    }

    const nKey = `${nx},${ny}`;
    if (playtest.boxes.has(nKey)) {
      const bx = nx + dx;
      const by = ny + dy;
      if (bx < 0 || bx >= state.width || by < 0 || by >= state.height) {
        renderCanvas();
        return;
      }
      const behindTile = state.grid[by][bx];
      if (behindTile === 0 || behindTile === 1) {
        renderCanvas();
        return;
      }
      const bKey = `${bx},${by}`;
      if (playtest.boxes.has(bKey)) {
        renderCanvas();
        return;
      }

      playtest.boxes.delete(nKey);
      playtest.boxes.add(bKey);
      playtest.pushes++;
    }

    playtest.player = { x: nx, y: ny };
    playtest.moves++;

    const wasCleared = playtest.cleared;
    playtest.cleared = checkPlaytestWin();
    if (playtest.cleared && !wasCleared) {
      showToast(t('toastPlaytestCleared'));
    }
    updatePlaytestUI();
    renderCanvas();
  }

  function updatePlaytestUI() {
    const counts = getMapCounts();
    playtestBtn.disabled = !playtest.active && counts.players !== 1;
    if (playtest.active) {
      playtestBtn.classList.add('active');
      playtestIcon.textContent = '⏹';
      playtestText.textContent = t('stopPlaytest');
      resetPlaytestBtn.classList.remove('hidden');
      stepCounter.textContent = playtest.cleared
        ? t('playtestCleared')(playtest.moves, playtest.pushes)
        : t('playtestMoves')(playtest.moves, playtest.pushes);
    } else {
      playtestBtn.classList.remove('active');
      playtestIcon.textContent = '🎮';
      playtestText.textContent = t('startPlaytest');
      resetPlaytestBtn.classList.add('hidden');
      updatePlaybackStepCounter();
    }
    syncHotkeyBadges();
  }

  // =========================================================================
  // 10. UI SYNCHRONIZATION & I18N
  // =========================================================================
  function applyLanguage() {
    document.documentElement.lang = state.lang === 'zh' ? 'zh-Hant' : state.lang;
    document.title = t('pageTitle');

    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      const val = t(key);
      if (typeof val === 'string') {
        el.textContent = val;
      }
    });

    langButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === state.lang);
    });

    themeModeText.textContent = state.theme === 'dark' ? t('themeDark') : t('themeLight');

    renderPresetList();
    renderHotkeySettingsList();
    syncHotkeyBadges();
    updateModeBadge();
    updateMapStats();
    updateSolverUI();
    updatePlaybackUI();
    updatePlaytestUI();
  }

  function syncInputsToState() {
    gridModeToggle.checked = state.gridMode;
    gridWidthInput.value = state.width;
    gridHeightInput.value = state.height;
    speedSlider.value = state.speedMs;
    speedLabelEl.textContent = `${state.speedMs}ms`;
    toolButtons.forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.tool) === state.activeTool);
    });
  }

  function renderPresetList() {
    const presetMeta = t('presets');
    presetListEl.innerHTML = '';
    state.presets.forEach((p, idx) => {
      const meta = presetMeta[idx] || { name: `Preset ${idx + 1}`, desc: '' };
      const btn = document.createElement('button');
      btn.className = `preset-btn w-full px-3 py-2 rounded-lg border text-left transition flex items-center justify-between ${
        idx === state.activePresetIndex ? 'active' : ''
      }`;
      btn.innerHTML = `
        <div class="min-w-0">
          <div class="text-xs font-semibold truncate">${meta.name}</div>
          <div class="text-[10px] app-text-muted truncate">${meta.desc}</div>
        </div>
        <span class="text-[10px] font-mono app-text-muted shrink-0 ml-2">${p.width}×${p.height}</span>
      `;
      btn.addEventListener('click', () => {
        if (idx === state.activePresetIndex) return;
        pushUndoSnapshot();
        loadPresetIntoGrid(idx, true);
      });
      presetListEl.appendChild(btn);
    });
    const activeMeta = presetMeta[state.activePresetIndex];
    activePresetTitle.textContent = activeMeta ? activeMeta.name : `Preset ${state.activePresetIndex + 1}`;
  }

  function updateModeBadge() {
    if (playtest.active) {
      modeBadge.className = 'w-2 h-2 rounded-full bg-[#34d399] animate-pulse';
      modeLabel.textContent = t('modePlaytest');
      canvas.className = 'cursor-play';
    } else if (playback.active) {
      modeBadge.className = 'w-2 h-2 rounded-full bg-[#60a5fa]';
      modeLabel.textContent = t('modePlayback');
      canvas.className = 'cursor-paint';
    } else {
      modeBadge.className = 'w-2 h-2 rounded-full bg-[#f1cb59]';
      modeLabel.textContent = t('modeEdit');
      canvas.className = isPanning ? 'cursor-grabbing' : 'cursor-paint';
    }
  }

  function updateMapStats() {
    const { boxes, targets, players } = getMapCounts();
    mapStatsDisplay.textContent = `${t('boxesLabel')}: ${boxes} / ${t('targetsLabel')}: ${targets}`;
    const canTest = players === 1 && boxes > 0 && boxes === targets && !isSolving;
    testSolveBtn.disabled = !canTest;
    playtestBtn.disabled = !playtest.active && players !== 1;
  }

  function updateSolverUI() {
    const counts = getMapCounts();
    const canTest = counts.players === 1 && counts.boxes > 0 && counts.boxes === counts.targets;
    testSolveBtn.disabled = !canTest || isSolving;

    if (isSolving) {
      solveTimeDisplay.textContent = '...';
      solverStatusCard.className = 'rounded-xl p-3.5 border transition-colors status-card-solving';
      solverStatusIcon.className = 'mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 bg-[#f1cb59]/25 text-[#c99210] animate-spin';
      solverStatusIcon.textContent = '◌';
      solverStatusTitle.textContent = t('statusSolvingTitle');
      solverStatusDesc.textContent = t('statusSolvingDesc');
      return;
    }

    if (!currentSolverResult) {
      solveTimeDisplay.textContent = '';
      solverStatusCard.className = 'rounded-xl p-3.5 border transition-colors status-card-idle';
      solverStatusIcon.className = 'mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 status-icon-idle';
      solverStatusIcon.textContent = '?';
      solverStatusTitle.textContent = t('statusNotTestedTitle');
      solverStatusDesc.textContent = canTest ? t('statusNotTestedReady') : t('statusNotTestedInvalid');
      return;
    }

    solveTimeDisplay.textContent = `${Math.round(currentSolverResult.timeMs)}ms`;

    if (currentSolverResult.solvable) {
      solverStatusCard.className = 'rounded-xl p-3.5 border transition-colors status-card-solvable';
      solverStatusIcon.className = 'mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 bg-[#34d399] text-[#102018]';
      solverStatusIcon.textContent = '✓';
      solverStatusTitle.textContent = t('statusSolvableTitle');
      solverStatusDesc.textContent = t('statusSolvableDesc')(
        currentSolverResult.moves.length,
        currentSolverResult.pushes,
        currentSolverResult.statesExplored
      );
    } else {
      solverStatusCard.className = 'rounded-xl p-3.5 border transition-colors status-card-unsolvable';
      solverStatusIcon.className = 'mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 bg-[#f87171] text-[#281216]';
      solverStatusIcon.textContent = '✕';
      solverStatusTitle.textContent = t('statusUnsolvableTitle');
      let desc = '';
      switch (currentSolverResult.reasonCode) {
        case 'NO_PLAYER': desc = t('reasonNoPlayer'); break;
        case 'MULTI_PLAYER': desc = t('reasonMultiPlayer'); break;
        case 'NO_BOXES': desc = t('reasonNoBoxes'); break;
        case 'NO_TARGETS': desc = t('reasonNoTargets'); break;
        case 'COUNT_MISMATCH': desc = t('reasonCountMismatch')(currentSolverResult.boxes, currentSolverResult.targets); break;
        case 'DEADLOCK': desc = t('reasonDeadlock'); break;
        case 'MAX_STATES': desc = t('reasonMaxStates')(currentSolverResult.maxStates); break;
        case 'TIMEOUT': desc = t('reasonTimeout'); break;
        default: desc = t('reasonUnsolvable')(currentSolverResult.statesExplored || 0); break;
      }
      solverStatusDesc.textContent = desc;
    }
  }

  function updatePlaybackStepCounter() {
    const total = Math.max(0, playback.frames.length - 1);
    stepCounter.textContent = `${t('stepLabel')} ${playback.stepIndex} / ${total}`;
  }

  function updatePlaybackUI() {
    const hasSolution = !!(currentSolverResult && currentSolverResult.solvable && playback.frames.length > 1);
    const total = Math.max(0, playback.frames.length - 1);

    playPauseBtn.disabled = !hasSolution;
    prevStepBtn.disabled = !hasSolution || playback.stepIndex <= 0;
    nextStepBtn.disabled = !hasSolution || playback.stepIndex >= total;
    resetPlaybackBtn.disabled = !hasSolution || playback.stepIndex === 0;

    playPauseIcon.textContent = playback.playing ? '⏸' : '▶';
    playPauseText.textContent = playback.playing ? t('pauseSolution') : t('playSolution');

    if (!playtest.active) {
      updatePlaybackStepCounter();
    }
    const pct = total > 0 ? (playback.stepIndex / total) * 100 : 0;
    stepProgressBar.style.width = `${pct}%`;

    if (!hasSolution) {
      moveListContainer.innerHTML = `<span class="app-text-muted">${t('noSolutionSteps')}</span>`;
      return;
    }

    const arrowMap = { u: '↑', d: '↓', l: '←', r: '→', U: '⬆', D: '⬇', L: '⬅', R: '➡' };
    moveListContainer.innerHTML = '';
    currentSolverResult.moves.forEach((m, i) => {
      const stepNum = i + 1;
      const isPush = m === m.toUpperCase();
      const chip = document.createElement('button');
      chip.className = `step-chip px-1.5 py-0.5 rounded border text-[11px] font-mono transition ${
        stepNum === playback.stepIndex ? 'active' : isPush ? 'push-step' : ''
      }`;
      chip.textContent = `${stepNum}:${arrowMap[m] || m}`;
      chip.addEventListener('click', () => jumpToStep(stepNum));
      moveListContainer.appendChild(chip);
    });
  }

  function updateJsonOutput() {
    const presetMeta = t('presets')[state.activePresetIndex];
    const data = {
      name: presetMeta ? presetMeta.name : `Preset ${state.activePresetIndex + 1}`,
      width: state.width,
      height: state.height,
      legend: { 0: 'empty', 1: 'wall', 2: 'floor', 3: 'box', 4: 'target', 5: 'player' },
      grid: state.grid,
      solvable: currentSolverResult ? currentSolverResult.solvable : null,
      solution: currentSolverResult && currentSolverResult.solvable ? currentSolverResult.moves.join('') : null
    };
    jsonOutput.value = JSON.stringify(data, null, 2);
  }

  function onMapChanged() {
    solveRequestId++;
    isSolving = false;
    currentSolverResult = null;
    playback.frames = [];
    playback.stepIndex = 0;
    playback.active = false;
    if (playback.timer) {
      clearInterval(playback.timer);
      playback.timer = null;
      playback.playing = false;
    }
    saveStateToStorage();
    renderPresetList();
    updateMapStats();
    updateSolverUI();
    updatePlaybackUI();
    updatePlaytestUI();
    updateJsonOutput();
    renderCanvas();
  }

  function loadPresetIntoGrid(index, save = true) {
    stopPlayback(true);
    exitPlaytest(false);
    state.activePresetIndex = index;
    const p = state.presets[index];
    const norm = normalizeGrid(p.grid, p.width, p.height);
    state.width = norm.width;
    state.height = norm.height;
    state.grid = cloneGrid(norm.grid);
    syncInputsToState();
    centerCamera();
    if (save) {
      onMapChanged();
    } else {
      renderPresetList();
      updateMapStats();
      updateSolverUI();
      updatePlaybackUI();
      updatePlaytestUI();
      updateJsonOutput();
      renderCanvas();
    }
  }

  // =========================================================================
  // 11. CANVAS RENDERING (Theme-Aware + Directional Player)
  // =========================================================================
  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvasWrapper.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderCanvas();
  }

  function centerCamera() {
    const rect = canvasWrapper.getBoundingClientRect();
    const boardW = state.width * BASE_TILE_SIZE;
    const boardH = state.height * BASE_TILE_SIZE;
    const pad = 80;
    const fitZoom = Math.min(
      1.35,
      Math.max(0.45, Math.min((rect.width - pad) / boardW, (rect.height - pad) / boardH))
    );
    state.camera.zoom = Math.round(fitZoom * 20) / 20;
    state.camera.x = (rect.width - boardW * state.camera.zoom) / 2;
    state.camera.y = (rect.height - boardH * state.camera.zoom) / 2;
    zoomDisplay.textContent = `${Math.round(state.camera.zoom * 100)}%`;
    renderCanvas();
  }

  function screenToGrid(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - state.camera.x) / state.camera.zoom;
    const wy = (sy - state.camera.y) / state.camera.zoom;
    const gx = Math.floor(wx / BASE_TILE_SIZE);
    const gy = Math.floor(wy / BASE_TILE_SIZE);
    return { gx, gy, sx, sy };
  }

  function drawWall(x, y, s) {
    const bevel = Math.max(2, s * 0.11);
    ctx.fillStyle = '#8e8c95';
    ctx.fillRect(x, y, s, s);

    ctx.fillStyle = '#b9b7c1';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x + s - bevel, y + bevel);
    ctx.lineTo(x + bevel, y + bevel);
    ctx.lineTo(x + bevel, y + s - bevel);
    ctx.lineTo(x, y + s);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#5a5861';
    ctx.beginPath();
    ctx.moveTo(x + s, y);
    ctx.lineTo(x + s, y + s);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x + bevel, y + s - bevel);
    ctx.lineTo(x + s - bevel, y + s - bevel);
    ctx.lineTo(x + s - bevel, y + bevel);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#38363e';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
  }

  function drawFloor(x, y, s) {
    ctx.fillStyle = '#616069';
    ctx.fillRect(x, y, s, s);
  }

  function drawTarget(x, y, s) {
    ctx.fillStyle = '#484750';
    ctx.fillRect(x, y, s, s);

    ctx.beginPath();
    ctx.arc(x + s / 2, y + s / 2, s * 0.27, 0, Math.PI * 2);
    ctx.strokeStyle = '#9d9ba6';
    ctx.lineWidth = Math.max(2, s * 0.075);
    ctx.stroke();
  }

  function drawBox(x, y, s, onTarget) {
    const pad = s * 0.05;
    const bx = x + pad;
    const by = y + pad;
    const bs = s - pad * 2;
    const bevel = Math.max(2, bs * 0.11);

    ctx.fillStyle = onTarget ? '#f6d66b' : '#f1cb59';
    ctx.fillRect(bx, by, bs, bs);

    ctx.fillStyle = '#fce594';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + bs, by);
    ctx.lineTo(bx + bs - bevel, by + bevel);
    ctx.lineTo(bx + bevel, by + bevel);
    ctx.lineTo(bx + bevel, by + bs - bevel);
    ctx.lineTo(bx, by + bs);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#c99e30';
    ctx.beginPath();
    ctx.moveTo(bx + bs, by);
    ctx.lineTo(bx + bs, by + bs);
    ctx.lineTo(bx, by + bs);
    ctx.lineTo(bx + bevel, by + bs - bevel);
    ctx.lineTo(bx + bs - bevel, by + bs - bevel);
    ctx.lineTo(bx + bs - bevel, by + bevel);
    ctx.closePath();
    ctx.fill();

    const xPad = bs * 0.27;
    ctx.strokeStyle = onTarget ? '#7c5d14' : '#a68028';
    ctx.lineWidth = Math.max(2, bs * 0.085);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + xPad, by + xPad);
    ctx.lineTo(bx + bs - xPad, by + bs - xPad);
    ctx.moveTo(bx + bs - xPad, by + xPad);
    ctx.lineTo(bx + xPad, by + bs - xPad);
    ctx.stroke();

    if (onTarget) {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx + 1, by + 1, bs - 2, bs - 2);
    }
  }

  /**
   * Draws the top-down player rotated to face `dir` ('U' | 'D' | 'L' | 'R').
   * The gray sphere's exposed crescent represents the face pointing toward `dir`,
   * while the black sphere represents the hair covering the top/back of the head.
   */
  function drawPlayer(x, y, s, dir = 'U') {
    const cx = x + s / 2;
    const cy = y + s / 2;

    let angle = 0;
    if (dir === 'R') angle = Math.PI / 2;
    else if (dir === 'D') angle = Math.PI;
    else if (dir === 'L') angle = -Math.PI / 2;

    // Ground shadow (slightly offset downward in world space for consistent lighting)
    ctx.save();
    ctx.translate(cx, cy + s * 0.07);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.34, s * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Rotated player body & head
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Top-down shoulders/coat
    ctx.fillStyle = '#2d2c33';
    ctx.strokeStyle = '#8b8994';
    ctx.lineWidth = Math.max(1.5, s * 0.045);
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.32, s * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gray sphere (exposed portion at local -Y is the face)
    ctx.fillStyle = '#d5d3de';
    ctx.beginPath();
    ctx.arc(0, -s * 0.035, s * 0.135, 0, Math.PI * 2);
    ctx.fill();

    // Black sphere (hair covering the top/back of the head at local +Y)
    ctx.fillStyle = '#1f1e24';
    ctx.beginPath();
    ctx.arc(0, s * 0.025, s * 0.105, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function renderCanvas() {
    const rect = canvasWrapper.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);

    const canvasBg = getCssVar('--canvas-bg') || '#e6e6ee';
    const canvasBoard = getCssVar('--canvas-board') || '#d8d8e2';
    const canvasGrid = getCssVar('--canvas-grid') || 'rgba(24, 23, 28, 0.14)';
    const frameBand = getCssVar('--canvas-frame-band') || '#c4c3d0';
    const frameOuter = getCssVar('--canvas-frame-outer') || '#868496';

    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, rect.width, rect.height);

    if (!Array.isArray(state.grid) || state.grid.length === 0) return;

    ctx.save();
    ctx.translate(state.camera.x, state.camera.y);
    ctx.scale(state.camera.zoom, state.camera.zoom);

    const s = BASE_TILE_SIZE;
    const boardW = state.width * s;
    const boardH = state.height * s;

    ctx.fillStyle = canvasBoard;
    ctx.fillRect(0, 0, boardW, boardH);

    // Determine dynamic entity positions & facing direction
    let dynamicPlayer = null;
    let dynamicBoxes = null;
    let dynamicDir = 'U';

    if (playtest.active && playtest.player) {
      dynamicPlayer = [playtest.player.x, playtest.player.y];
      dynamicBoxes = playtest.boxes;
      dynamicDir = playtest.facing || 'U';
    } else if (playback.active && playback.frames[playback.stepIndex]) {
      dynamicPlayer = playback.frames[playback.stepIndex].player;
      dynamicBoxes = playback.frames[playback.stepIndex].boxes;
      dynamicDir = playback.frames[playback.stepIndex].dir || 'U';
    }

    // 1. Static tiles
    for (let y = 0; y < state.height; y++) {
      const row = state.grid[y];
      if (!row) continue;
      for (let x = 0; x < state.width; x++) {
        const val = row[x];
        const px = x * s;
        const py = y * s;

        if (val === 1) drawWall(px, py, s);
        else if (val === 4) drawTarget(px, py, s);
        else if (val === 2 || val === 3 || val === 5) drawFloor(px, py, s);
      }
    }

    // 2. Boxes & Player
    if (dynamicPlayer && dynamicBoxes) {
      dynamicBoxes.forEach(key => {
        const [bx, by] = key.split(',').map(Number);
        const onTarget = state.grid[by] && state.grid[by][bx] === 4;
        drawBox(bx * s, by * s, s, onTarget);
      });
      drawPlayer(dynamicPlayer[0] * s, dynamicPlayer[1] * s, s, dynamicDir);
    } else {
      for (let y = 0; y < state.height; y++) {
        const row = state.grid[y];
        if (!row) continue;
        for (let x = 0; x < state.width; x++) {
          const val = row[x];
          if (val === 3) drawBox(x * s, y * s, s, false);
          else if (val === 5) drawPlayer(x * s, y * s, s, 'U');
        }
      }
    }

    // 3. Internal Grid Lines
    if (state.gridMode) {
      ctx.strokeStyle = canvasGrid;
      ctx.lineWidth = 1 / state.camera.zoom;
      ctx.beginPath();
      for (let x = 1; x < state.width; x++) {
        ctx.moveTo(x * s, 0);
        ctx.lineTo(x * s, boardH);
      }
      for (let y = 1; y < state.height; y++) {
        ctx.moveTo(0, y * s);
        ctx.lineTo(boardW, y * s);
      }
      ctx.stroke();
    }

    // 4. Outward Outer Boundary Frame
    const outerThickness = Math.max(8, 10 / state.camera.zoom);
    const halfThick = outerThickness / 2;

    ctx.strokeStyle = frameBand;
    ctx.lineWidth = outerThickness;
    ctx.strokeRect(-halfThick, -halfThick, boardW + outerThickness, boardH + outerThickness);

    ctx.strokeStyle = frameOuter;
    ctx.lineWidth = Math.max(2, 2.5 / state.camera.zoom);
    ctx.strokeRect(-outerThickness, -outerThickness, boardW + outerThickness * 2, boardH + outerThickness * 2);

    ctx.strokeStyle = 'rgba(241, 203, 89, 0.55)';
    ctx.lineWidth = Math.max(1.5, 1.5 / state.camera.zoom);
    ctx.strokeRect(-0.75 / state.camera.zoom, -0.75 / state.camera.zoom, boardW + 1.5 / state.camera.zoom, boardH + 1.5 / state.camera.zoom);

    // 5. Hover Cell Highlight (Edit Mode)
    if (!playtest.active && !playback.active &&
        hoverCell.x >= 0 && hoverCell.x < state.width &&
        hoverCell.y >= 0 && hoverCell.y < state.height) {
      ctx.strokeStyle = '#f1cb59';
      ctx.lineWidth = 2.5 / state.camera.zoom;
      ctx.strokeRect(hoverCell.x * s + 1, hoverCell.y * s + 1, s - 2, s - 2);
      ctx.fillStyle = 'rgba(241, 203, 89, 0.14)';
      ctx.fillRect(hoverCell.x * s, hoverCell.y * s, s, s);
    }

    ctx.restore();
  }

  // =========================================================================
  // 12. EDITING & TOOL INTERACTIONS
  // =========================================================================
  function setTool(toolId) {
    state.activeTool = toolId;
    toolButtons.forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.tool) === toolId);
    });
    saveStateToStorage();
  }

  function paintCell(gx, gy) {
    if (gx < 0 || gx >= state.width || gy < 0 || gy >= state.height) return;
    const currentVal = state.grid[gy][gx];
    const newVal = state.activeTool;
    if (currentVal === newVal) return;

    if (!strokeSnapshotTaken) {
      pushUndoSnapshot();
      strokeSnapshotTaken = true;
    }

    if (newVal === 5) {
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          if (state.grid[y][x] === 5) {
            state.grid[y][x] = 2;
          }
        }
      }
    }

    state.grid[gy][gx] = newVal;
    onMapChanged();
  }

  function applyGridSize() {
    const newW = Math.max(4, Math.min(25, parseInt(gridWidthInput.value, 10) || 10));
    const newH = Math.max(4, Math.min(25, parseInt(gridHeightInput.value, 10) || 10));
    gridWidthInput.value = newW;
    gridHeightInput.value = newH;

    if (newW === state.width && newH === state.height) return;

    stopPlayback(true);
    exitPlaytest(false);
    pushUndoSnapshot();

    const nextGrid = createEmptyGrid(newW, newH);
    for (let y = 0; y < Math.min(state.height, newH); y++) {
      for (let x = 0; x < Math.min(state.width, newW); x++) {
        nextGrid[y][x] = state.grid[y][x];
      }
    }
    state.width = newW;
    state.height = newH;
    state.grid = nextGrid;
    centerCamera();
    onMapChanged();
    showToast(t('toastGridApplied')(newW, newH));
  }

  function setZoom(newZoom, pivotX, pivotY) {
    const clamped = Math.max(0.35, Math.min(2.5, newZoom));
    const rect = canvas.getBoundingClientRect();
    const px = pivotX !== undefined ? pivotX : rect.width / 2;
    const py = pivotY !== undefined ? pivotY : rect.height / 2;

    const wx = (px - state.camera.x) / state.camera.zoom;
    const wy = (py - state.camera.y) / state.camera.zoom;

    state.camera.zoom = clamped;
    state.camera.x = px - wx * clamped;
    state.camera.y = py - wy * clamped;

    zoomDisplay.textContent = `${Math.round(clamped * 100)}%`;
    renderCanvas();
  }

  // =========================================================================
  // 13. EVENT LISTENERS
  // =========================================================================
  gridModeToggle.addEventListener('change', () => {
    state.gridMode = gridModeToggle.checked;
    saveStateToStorage();
    renderCanvas();
  });

  applyGridSizeBtn.addEventListener('click', applyGridSize);
  gridWidthInput.addEventListener('keydown', e => { if (e.key === 'Enter') applyGridSize(); });
  gridHeightInput.addEventListener('keydown', e => { if (e.key === 'Enter') applyGridSize(); });

  toolButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      exitPlaytest(false);
      stopPlayback(true);
      setTool(Number(btn.dataset.tool));
    });
  });

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

  resetMapBtn.addEventListener('click', () => {
    stopPlayback(true);
    exitPlaytest(false);
    pushUndoSnapshot();
    state.grid = createEmptyGrid(state.width, state.height);
    onMapChanged();
    showToast(t('toastMapReset'));
  });

  restorePresetsBtn.addEventListener('click', () => {
    stopPlayback(true);
    exitPlaytest(false);
    pushUndoSnapshot();
    state.presets = buildDefaultPresets();
    loadPresetIntoGrid(state.activePresetIndex, true);
    showToast(t('toastPresetsRestored'));
  });

  zoomInBtn.addEventListener('click', () => setZoom(state.camera.zoom + 0.15));
  zoomOutBtn.addEventListener('click', () => setZoom(state.camera.zoom - 0.15));
  resetViewBtn.addEventListener('click', centerCamera);

  // Hotkeys Popover
  hotkeysBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    settingsPanel.classList.add('hidden');
    settingsBtn.classList.remove('active');
    const isHidden = hotkeysPanel.classList.toggle('hidden');
    hotkeysBtn.classList.toggle('active', !isHidden);
    if (isHidden) {
      listeningHotkeyAction = null;
    } else {
      renderHotkeySettingsList();
    }
  });

  closeHotkeysBtn.addEventListener('click', () => {
    hotkeysPanel.classList.add('hidden');
    hotkeysBtn.classList.remove('active');
    listeningHotkeyAction = null;
  });

  resetHotkeysBtn.addEventListener('click', resetDefaultHotkeys);

  // Settings Popover & Theme / Language
  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hotkeysPanel.classList.add('hidden');
    hotkeysBtn.classList.remove('active');
    listeningHotkeyAction = null;
    const isHidden = settingsPanel.classList.toggle('hidden');
    settingsBtn.classList.toggle('active', !isHidden);
  });

  closeSettingsBtn.addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
    settingsBtn.classList.remove('active');
  });

  document.addEventListener('click', (e) => {
    if (!settingsPanel.classList.contains('hidden') &&
        !settingsPanel.contains(e.target) &&
        !settingsBtn.contains(e.target)) {
      settingsPanel.classList.add('hidden');
      settingsBtn.classList.remove('active');
    }
    if (!hotkeysPanel.classList.contains('hidden') &&
        !hotkeysPanel.contains(e.target) &&
        !hotkeysBtn.contains(e.target)) {
      hotkeysPanel.classList.add('hidden');
      hotkeysBtn.classList.remove('active');
      listeningHotkeyAction = null;
    }
  });

  themeToggle.addEventListener('change', () => {
    state.theme = themeToggle.checked ? 'dark' : 'light';
    saveStateToStorage();
    applyTheme();
  });

  langButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const lang = btn.dataset.lang;
      if (I18N[lang]) {
        state.lang = lang;
        saveStateToStorage();
        applyLanguage();
      }
    });
  });

  // Solver, Playtest & Playback
  testSolveBtn.addEventListener('click', triggerManualSolve);

  playtestBtn.addEventListener('click', () => {
    if (playtest.active) exitPlaytest(true);
    else startPlaytest();
  });

  resetPlaytestBtn.addEventListener('click', () => {
    if (playtest.active) resetPlaytestState();
  });

  playPauseBtn.addEventListener('click', togglePlayPause);
  prevStepBtn.addEventListener('click', stepBackward);
  nextStepBtn.addEventListener('click', stepForward);
  resetPlaybackBtn.addEventListener('click', () => stopPlayback(true));

  speedSlider.addEventListener('input', () => {
    state.speedMs = Number(speedSlider.value);
    speedLabelEl.textContent = `${state.speedMs}ms`;
    saveStateToStorage();
    if (playback.playing) {
      clearInterval(playback.timer);
      playback.timer = setInterval(() => {
        if (playback.stepIndex < playback.frames.length - 1) {
          playback.stepIndex++;
          updatePlaybackUI();
          renderCanvas();
        } else {
          stopPlayback(false);
        }
      }, state.speedMs);
    }
  });

  // JSON Export
  copyJsonBtn.addEventListener('click', () => {
    try {
      jsonOutput.select();
      jsonOutput.setSelectionRange(0, 999999);
      const ok = document.execCommand('copy');
      window.getSelection().removeAllRanges();
      showToast(ok ? t('toastCopied') : t('toastCopyFail'));
    } catch (err) {
      showToast(t('toastCopyFail'));
    }
  });

  downloadJsonBtn.addEventListener('click', () => {
    const blob = new Blob([jsonOutput.value], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sokoban_map_${state.activePresetIndex + 1}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t('toastDownloaded'));
  });

  // Canvas Mouse Events
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 1 || e.shiftKey || e.ctrlKey || e.metaKey) {
      isPanning = true;
      panStart = { x: e.clientX, y: e.clientY, camX: state.camera.x, camY: state.camera.y };
      canvas.className = 'cursor-grabbing';
      e.preventDefault();
      return;
    }
    if (e.button === 0 && !playtest.active) {
      if (playback.active) stopPlayback(true);
      isPainting = true;
      strokeSnapshotTaken = false;
      const { gx, gy } = screenToGrid(e.clientX, e.clientY);
      paintCell(gx, gy);
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (isPanning) {
      state.camera.x = panStart.camX + (e.clientX - panStart.x);
      state.camera.y = panStart.camY + (e.clientY - panStart.y);
      renderCanvas();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (e.clientX >= rect.left && e.clientX <= rect.right &&
        e.clientY >= rect.top && e.clientY <= rect.bottom) {
      const { gx, gy } = screenToGrid(e.clientX, e.clientY);
      if (gx !== hoverCell.x || gy !== hoverCell.y) {
        hoverCell = { x: gx, y: gy };
        if (gx >= 0 && gx < state.width && gy >= 0 && gy < state.height) {
          coordDisplay.textContent = `${t('posPrefix')}: (${gx}, ${gy})`;
        } else {
          coordDisplay.textContent = `${t('posPrefix')}: (-, -)`;
        }
        renderCanvas();
      }
      if (isPainting && !playtest.active) {
        paintCell(gx, gy);
      }
    }
  });

  window.addEventListener('mouseup', () => {
    isPainting = false;
    strokeSnapshotTaken = false;
    if (isPanning) {
      isPanning = false;
      updateModeBadge();
    }
  });

  canvas.addEventListener('mouseleave', () => {
    hoverCell = { x: -1, y: -1 };
    coordDisplay.textContent = `${t('posPrefix')}: (-, -)`;
    renderCanvas();
  });

  // Ctrl + Wheel Zoom
  canvas.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setZoom(state.camera.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
    }
  }, { passive: false });

  // Touch Support
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (playtest.active) {
      touchSwipeStart = { x: touch.clientX, y: touch.clientY };
    } else {
      if (playback.active) stopPlayback(true);
      isPainting = true;
      strokeSnapshotTaken = false;
      const { gx, gy } = screenToGrid(touch.clientX, touch.clientY);
      paintCell(gx, gy);
    }
  }, { passive: true });

  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1) return;
    if (!playtest.active && isPainting) {
      const touch = e.touches[0];
      const { gx, gy } = screenToGrid(touch.clientX, touch.clientY);
      paintCell(gx, gy);
    }
  }, { passive: true });

  canvas.addEventListener('touchend', (e) => {
    if (playtest.active && touchSwipeStart && e.changedTouches.length > 0) {
      const touch = e.changedTouches[0];
      const dx = touch.clientX - touchSwipeStart.x;
      const dy = touch.clientY - touchSwipeStart.y;
      if (Math.hypot(dx, dy) > 24) {
        if (Math.abs(dx) > Math.abs(dy)) movePlaytest(dx > 0 ? 1 : -1, 0);
        else movePlaytest(0, dy > 0 ? 1 : -1);
      }
      touchSwipeStart = null;
    }
    isPainting = false;
    strokeSnapshotTaken = false;
  });

  // Keyboard Shortcuts & Custom Hotkey Capture
  window.addEventListener('keydown', (e) => {
    // 1. Hotkey rebinding mode
    if (listeningHotkeyAction) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        listeningHotkeyAction = null;
        renderHotkeySettingsList();
        return;
      }
      // Ignore pure modifiers and navigation keys reserved for playtest
      const ignored = ['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (ignored.includes(e.key)) return;
      assignHotkey(listeningHotkeyAction, e.key);
      return;
    }

    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea') return;

    const lower = e.key.toLowerCase();

    // 2. Playtest Mode Controls
    if (playtest.active) {
      if (e.key === 'ArrowUp') { e.preventDefault(); movePlaytest(0, -1); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); movePlaytest(0, 1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); movePlaytest(-1, 0); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); movePlaytest(1, 0); return; }
      if (e.key === 'Escape' || (!e.ctrlKey && !e.metaKey && !e.altKey && lower === state.hotkeys.exitPlaytest)) {
        e.preventDefault();
        exitPlaytest(true);
        return;
      }
      return;
    }

    // Grab cursor hint when holding Shift / Ctrl
    if ((e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') && !isPanning) {
      canvas.className = 'cursor-grab';
    }

    // Undo / Redo
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (lower === 'y') {
        e.preventDefault();
        redo();
        return;
      }
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // 3. Start Playtest Hotkey (Default: O)
    if (lower === state.hotkeys.playtest) {
      e.preventDefault();
      startPlaytest();
      return;
    }

    // 4. Tool Hotkeys (Configurable)
    for (const item of HOTKEY_META) {
      if (item.toolId !== null && lower === state.hotkeys[item.action]) {
        e.preventDefault();
        if (playback.active) stopPlayback(true);
        setTool(item.toolId);
        return;
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if ((e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') && !isPanning) {
      updateModeBadge();
    }
  });

  window.addEventListener('resize', resizeCanvas);

  // =========================================================================
  // 14. INITIALIZATION
  // =========================================================================
  window.onload = function () {
    loadStateFromStorage();
    syncInputsToState();
    applyTheme();
    updateHistoryButtons();
    applyLanguage();
    resizeCanvas();
    centerCamera();
    updateJsonOutput();
    initSolverWorker();
  };
})();
