(() => {
  'use strict';

  const TILE = 40;
  let THEMES = {};
  let LEVELS = [];
  let currentIdx = 0;
  let zoom = 0.85;
  let showGrid = true;
  let tool = 'solid';
  let selected = null; // { kind: 'enemy'|'moving'|'block'|'oneWay'|'ice'|'hazard', index: number }

  let undoStack = [];
  let redoStack = [];
  let isPanning = false;
  let spaceHeld = false;
  let panStart = { x: 0, y: 0, sl: 0, st: 0 };

  let dragStart = null; // { col, row }
  let hoverTile = { col: 0, row: 0 };
  let isMouseDown = false;
  let mouseBtn = 0;
  let lastPaintedKey = '';

  const workspace = document.getElementById('workspace');
  const canvas = document.getElementById('editorCanvas');
  const ctx = canvas.getContext('2d');
  const levelSelect = document.getElementById('level-select');
  const metaCode = document.getElementById('meta-code');
  const metaName = document.getElementById('meta-name');
  const metaTheme = document.getElementById('meta-theme');
  const metaCols = document.getElementById('meta-cols');
  const metaRows = document.getElementById('meta-rows');
  const inspector = document.getElementById('inspector');
  const auditResults = document.getElementById('audit-results');
  const zoomLabel = document.getElementById('zoom-label');
  const statusLeft = document.getElementById('status-left');
  const statusCenter = document.getElementById('status-center');
  const toastEl = document.getElementById('toast');

  const TOOL_GROUPS = [
    {
      title: 'Edit',
      items: [
        { id: 'select', label: 'Select / Inspect', icon: '⬚', color: '#475569' },
        { id: 'erase', label: 'Eraser', icon: '✕', color: '#a6342b' }
      ]
    },
    {
      title: 'Terrain',
      items: [
        { id: 'solid', label: 'Solid Ground (drag)', icon: '', color: '#6b4a2e' },
        { id: 'oneWay', label: 'One-Way Ledge (drag)', icon: '═', color: '#b87a3d' },
        { id: 'moving', label: 'Moving Platform', icon: '⇄', color: '#d99a4e' },
        { id: 'ice', label: 'Slippery Ice (drag)', icon: '❄', color: '#8bd8fa' },
        { id: 'hazard', label: 'Brambles / Spikes', icon: '▲', color: '#587836' }
      ]
    },
    {
      title: 'Blocks & Items',
      items: [
        { id: 'block_pecan', label: '? Block (Pecan)', icon: '?', color: '#f2aa2c' },
        { id: 'block_multi', label: '? Block (Multi)', icon: '3', color: '#d98a1e' },
        { id: 'block_cola', label: '★ Block (Cola)', icon: '★', color: '#e04f3d' },
        { id: 'pecan', label: 'Pecan (+10)', icon: '●', color: '#9c5c29' },
        { id: 'cola', label: 'Cola Bottle (+100)', icon: '▮', color: '#d93829' }
      ]
    },
    {
      title: 'Critters',
      items: [
        { id: 'squirrel', label: 'Squirrel', icon: 'S', color: '#c97134' },
        { id: 'grackle', label: 'Grackle (Flying)', icon: 'G', color: '#2b244d' },
        { id: 'raccoon', label: 'Raccoon', icon: 'R', color: '#7d8287' },
        { id: 'armadillo', label: 'Armadillo (Shell)', icon: 'A', color: '#9e8f7c' }
      ]
    },
    {
      title: 'Markers',
      items: [
        { id: 'spawn', label: 'Chicken Spawn', icon: '🐔', color: '#ffffff' },
        { id: 'checkpoint', label: 'Checkpoint', icon: '⚑', color: '#e03124' },
        { id: 'goal', label: 'Goal Coop', icon: '⌂', color: '#c83428' }
      ]
    }
  ];

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  function cur() {
    return LEVELS[currentIdx];
  }

  function themeOf(lvl) {
    return THEMES[lvl.theme] || Object.values(THEMES)[0] || {
      skyTop: '#4cb5f5', skyMid: '#96d8ff', skyBottom: '#eef8ff',
      groundTop: '#56b34b', groundTopHi: '#85df69', groundBody: '#8a5a36',
      groundDark: '#674023', oneWayTop: '#b87a3d', oneWayBottom: '#7e4f24',
      hazardType: 'bramble'
    };
  }

  function cloneLevel(lvl) {
    return JSON.parse(JSON.stringify(lvl));
  }

  function pushUndo() {
    undoStack.push(cloneLevel(cur()));
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
    updateUndoBtns();
  }

  function updateUndoBtns() {
    document.getElementById('btn-undo').disabled = undoStack.length === 0;
    document.getElementById('btn-redo').disabled = redoStack.length === 0;
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(cloneLevel(cur()));
    LEVELS[currentIdx] = undoStack.pop();
    selected = null;
    syncMetaInputs();
    renderInspector();
    resizeCanvas();
    draw();
    updateUndoBtns();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(cloneLevel(cur()));
    LEVELS[currentIdx] = redoStack.pop();
    selected = null;
    syncMetaInputs();
    renderInspector();
    resizeCanvas();
    draw();
    updateUndoBtns();
  }

  // Build left tool palette
  function buildPalette() {
    const pal = document.getElementById('palette');
    pal.innerHTML = '';
    for (const grp of TOOL_GROUPS) {
      const wrap = document.createElement('div');
      const h = document.createElement('div');
      h.className = 'group-title';
      h.textContent = grp.title;
      wrap.appendChild(h);
      const grid = document.createElement('div');
      grid.className = 'tool-grid';
      for (const item of grp.items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tool-btn' + (item.id === tool ? ' active' : '');
        btn.dataset.tool = item.id;
        btn.innerHTML = `<span class="swatch" style="background:${item.color};color:${item.id === 'spawn' ? '#222' : '#fff'}">${item.icon}</span><span>${item.label}</span>`;
        btn.addEventListener('click', () => {
          tool = item.id;
          pal.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
          statusCenter.innerHTML = `Tool: <strong>${item.label}</strong>`;
          if (tool !== 'select') { selected = null; renderInspector(); draw(); }
        });
        grid.appendChild(btn);
      }
      wrap.appendChild(grid);
      pal.appendChild(wrap);
    }
  }

  function syncLevelDropdown() {
    levelSelect.innerHTML = '';
    LEVELS.forEach((l, i) => {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `${l.code} — ${l.name}`;
      if (i === currentIdx) opt.selected = true;
      levelSelect.appendChild(opt);
    });
  }

  function syncThemeDropdown() {
    metaTheme.innerHTML = '';
    for (const [id, t] of Object.entries(THEMES)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = t.name || id;
      metaTheme.appendChild(opt);
    }
  }

  function syncMetaInputs() {
    const l = cur();
    if (!l) return;
    metaCode.value = l.code || '';
    metaName.value = l.name || '';
    metaTheme.value = l.theme || 'backyard';
    metaCols.value = l.cols || 100;
    metaRows.value = l.rows || 24;
  }

  function resizeCanvas() {
    const l = cur();
    if (!l) return;
    canvas.width = Math.round(l.cols * TILE * zoom);
    canvas.height = Math.round(l.rows * TILE * zoom);
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
  }

  function buildSolidGrid(lvl) {
    const g = Array.from({ length: lvl.rows }, () => new Uint8Array(lvl.cols));
    for (const [x, y, w, h] of (lvl.solids || [])) {
      for (let r = y; r < y + h; r++) {
        for (let c = x; c < x + w; c++) {
          if (r >= 0 && r < lvl.rows && c >= 0 && c < lvl.cols) g[r][c] = 1;
        }
      }
    }
    return g;
  }

  function rebuildSolidsFromGrid(lvl, g) {
    // Merge contiguous horizontal runs per row into tidy rectangles
    const rects = [];
    for (let r = 0; r < lvl.rows; r++) {
      let c = 0;
      while (c < lvl.cols) {
        if (g[r][c] === 1) {
          const start = c;
          while (c < lvl.cols && g[r][c] === 1) c++;
          rects.push([start, r, c - start, 1]);
        } else {
          c++;
        }
      }
    }
    // Vertically merge identical horizontal spans
    const merged = [];
    for (const rect of rects) {
      const prev = merged.find(m => m[0] === rect[0] && m[2] === rect[2] && m[1] + m[3] === rect[1]);
      if (prev) prev[3] += 1;
      else merged.push(rect);
    }
    lvl.solids = merged;
  }

  // Hit test for Select & Erase
  function hitTest(lvl, col, row) {
    const ei = (lvl.enemies || []).findIndex(e => Math.round(e.x) === col && Math.round(e.y) === row);
    if (ei !== -1) return { kind: 'enemy', index: ei };
    const bi = (lvl.blocks || []).findIndex(b => b.x === col && b.y === row);
    if (bi !== -1) return { kind: 'block', index: bi };
    const mi = (lvl.moving || []).findIndex(m => col >= m.x && col < m.x + (m.w || 3) && row === m.y);
    if (mi !== -1) return { kind: 'moving', index: mi };
    const ci = (lvl.colas || []).findIndex(([x, y]) => x === col && y === row);
    if (ci !== -1) return { kind: 'cola', index: ci };
    const pi = (lvl.pecans || []).findIndex(([x, y]) => x === col && y === row);
    if (pi !== -1) return { kind: 'pecan', index: pi };
    const ii = (lvl.ice || []).findIndex(([x, y, w]) => row === y && col >= x && col < x + w);
    if (ii !== -1) return { kind: 'ice', index: ii };
    const hi = (lvl.hazards || []).findIndex(([x, y, w]) => row === y && col >= x && col < x + w);
    if (hi !== -1) return { kind: 'hazard', index: hi };
    const oi = (lvl.oneWays || []).findIndex(([x, y, w]) => row === y && col >= x && col < x + w);
    if (oi !== -1) return { kind: 'oneWay', index: oi };
    return null;
  }

  function eraseAt(col, row) {
    const lvl = cur();
    const g = buildSolidGrid(lvl);
    const hit = hitTest(lvl, col, row);
    if (hit) {
      pushUndo();
      if (hit.kind === 'enemy') lvl.enemies.splice(hit.index, 1);
      else if (hit.kind === 'block') lvl.blocks.splice(hit.index, 1);
      else if (hit.kind === 'moving') lvl.moving.splice(hit.index, 1);
      else if (hit.kind === 'cola') lvl.colas.splice(hit.index, 1);
      else if (hit.kind === 'pecan') lvl.pecans.splice(hit.index, 1);
      else if (hit.kind === 'ice') lvl.ice.splice(hit.index, 1);
      else if (hit.kind === 'hazard') lvl.hazards.splice(hit.index, 1);
      else if (hit.kind === 'oneWay') lvl.oneWays.splice(hit.index, 1);
      if (selected && selected.kind === hit.kind && selected.index === hit.index) {
        selected = null;
        renderInspector();
      }
      draw();
      return;
    }
    if (g[row] && g[row][col] === 1) {
      pushUndo();
      g[row][col] = 0;
      rebuildSolidsFromGrid(lvl, g);
      draw();
    }
  }

  function placeSingle(col, row, t) {
    const lvl = cur();
    if (col < 0 || row < 0 || col >= lvl.cols || row >= lvl.rows) return;
    if (t === 'pecan') {
      lvl.pecans = lvl.pecans || [];
      if (!lvl.pecans.some(([x, y]) => x === col && y === row)) {
        pushUndo();
        lvl.pecans.push([col, row]);
      }
    } else if (t === 'cola') {
      lvl.colas = lvl.colas || [];
      if (!lvl.colas.some(([x, y]) => x === col && y === row)) {
        pushUndo();
        lvl.colas.push([col, row]);
      }
    } else if (t === 'block_pecan' || t === 'block_multi' || t === 'block_cola') {
      lvl.blocks = lvl.blocks || [];
      const reward = t === 'block_cola' ? 'cola' : t === 'block_multi' ? 'multi' : 'pecan';
      pushUndo();
      lvl.blocks = lvl.blocks.filter(b => !(b.x === col && b.y === row));
      lvl.blocks.push({ x: col, y: row, reward });
    } else if (t === 'moving') {
      lvl.moving = lvl.moving || [];
      pushUndo();
      const idx = lvl.moving.push({ x: col, y: row, w: 3, dx: 0, dy: -3, speed: 1.3 }) - 1;
      selected = { kind: 'moving', index: idx };
      renderInspector();
    } else if (t === 'squirrel' || t === 'raccoon' || t === 'armadillo') {
      lvl.enemies = lvl.enemies || [];
      pushUndo();
      const obj = { type: t, x: col, y: row, minX: Math.max(0, col - 4), maxX: Math.min(lvl.cols - 1, col + 4) };
      if (t === 'raccoon') obj.speed = 98;
      if (t === 'armadillo') obj.speed = 72;
      const idx = lvl.enemies.push(obj) - 1;
      selected = { kind: 'enemy', index: idx };
      renderInspector();
    } else if (t === 'grackle') {
      lvl.enemies = lvl.enemies || [];
      pushUndo();
      const idx = lvl.enemies.push({ type: 'grackle', x: col, y: row, range: 5, speed: 135, amp: 20 }) - 1;
      selected = { kind: 'enemy', index: idx };
      renderInspector();
    } else if (t === 'spawn') {
      pushUndo();
      lvl.spawn = [col, row];
    } else if (t === 'checkpoint') {
      pushUndo();
      lvl.checkpoint = [col, row];
    } else if (t === 'goal') {
      pushUndo();
      lvl.goal = [col, row];
    }
    draw();
  }

  function applyRectTool(a, b, t) {
    const lvl = cur();
    const x0 = Math.max(0, Math.min(a.col, b.col));
    const x1 = Math.min(lvl.cols - 1, Math.max(a.col, b.col));
    const y0 = Math.max(0, Math.min(a.row, b.row));
    const y1 = Math.min(lvl.rows - 1, Math.max(a.row, b.row));
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;

    pushUndo();
    if (t === 'solid') {
      const g = buildSolidGrid(lvl);
      for (let r = y0; r <= y1; r++) {
        for (let c = x0; c <= x1; c++) g[r][c] = 1;
      }
      rebuildSolidsFromGrid(lvl, g);
    } else if (t === 'oneWay') {
      lvl.oneWays = lvl.oneWays || [];
      lvl.oneWays.push([x0, a.row, w]);
    } else if (t === 'ice') {
      lvl.ice = lvl.ice || [];
      lvl.ice.push([x0, a.row, w]);
    } else if (t === 'hazard') {
      lvl.hazards = lvl.hazards || [];
      lvl.hazards.push([x0, a.row, w]);
    }
    draw();
  }

  // Rendering
  function draw() {
    const lvl = cur();
    if (!lvl) return;
    const t = themeOf(lvl);
    ctx.save();
    ctx.scale(zoom, zoom);

    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, lvl.rows * TILE);
    sky.addColorStop(0, t.skyTop);
    sky.addColorStop(0.55, t.skyMid);
    sky.addColorStop(1, t.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, lvl.cols * TILE, lvl.rows * TILE);

    // Grid overlay
    if (showGrid) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 0; c <= lvl.cols; c++) {
        ctx.moveTo(c * TILE, 0);
        ctx.lineTo(c * TILE, lvl.rows * TILE);
      }
      for (let r = 0; r <= lvl.rows; r++) {
        ctx.moveTo(0, r * TILE);
        ctx.lineTo(lvl.cols * TILE, r * TILE);
      }
      ctx.stroke();
    }

    // Solid tiles
    const g = buildSolidGrid(lvl);
    for (let r = 0; r < lvl.rows; r++) {
      for (let c = 0; c < lvl.cols; c++) {
        if (g[r][c] !== 1) continue;
        const x = c * TILE;
        const y = r * TILE;
        ctx.fillStyle = (c + r) % 2 === 0 ? t.groundBody : t.groundDark;
        ctx.fillRect(x, y, TILE, TILE);
        if (r === 0 || g[r - 1][c] === 0) {
          ctx.fillStyle = t.groundTop;
          ctx.fillRect(x, y, TILE, 11);
          ctx.fillStyle = t.groundTopHi;
          ctx.fillRect(x, y, TILE, 4);
        }
      }
    }

    // Ice patches
    for (let i = 0; i < (lvl.ice || []).length; i++) {
      const [x, y, w] = lvl.ice[i];
      ctx.fillStyle = 'rgba(145, 224, 255, 0.88)';
      ctx.fillRect(x * TILE, y * TILE - 3, w * TILE, 10);
      if (selected && selected.kind === 'ice' && selected.index === i) outlineRect(x * TILE, y * TILE - 3, w * TILE, 10);
    }

    // One-way ledges
    for (let i = 0; i < (lvl.oneWays || []).length; i++) {
      const [x, y, w] = lvl.oneWays[i];
      ctx.fillStyle = t.oneWayBottom;
      ctx.fillRect(x * TILE, y * TILE + 4, w * TILE, 10);
      ctx.fillStyle = t.oneWayTop;
      ctx.fillRect(x * TILE - 2, y * TILE, w * TILE + 4, 8);
      if (selected && selected.kind === 'oneWay' && selected.index === i) outlineRect(x * TILE, y * TILE, w * TILE, 14);
    }

    // Moving platforms + travel path preview!
    for (let i = 0; i < (lvl.moving || []).length; i++) {
      const m = lvl.moving[i];
      const mw = (m.w || 3) * TILE;
      ctx.strokeStyle = 'rgba(255, 232, 130, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(m.x * TILE + mw / 2, m.y * TILE + 7);
      ctx.lineTo((m.x + (m.dx || 0)) * TILE + mw / 2, (m.y + (m.dy || 0)) * TILE + 7);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#d99a4e';
      ctx.fillRect(m.x * TILE, m.y * TILE, mw, 14);
      ctx.strokeStyle = '#3b2412';
      ctx.lineWidth = 2;
      ctx.strokeRect(m.x * TILE, m.y * TILE, mw, 14);
      if (selected && selected.kind === 'moving' && selected.index === i) outlineRect(m.x * TILE, m.y * TILE, mw, 14);
    }

    // Hazards
    for (let i = 0; i < (lvl.hazards || []).length; i++) {
      const [x, y, w] = lvl.hazards[i];
      ctx.fillStyle = t.hazardType === 'spikes' ? '#cfd8e3' : '#3e6b27';
      for (let c = 0; c < w; c++) {
        const bx = (x + c) * TILE;
        const by = y * TILE;
        ctx.beginPath();
        ctx.moveTo(bx + 2, by + TILE);
        ctx.lineTo(bx + TILE / 2, by + 12);
        ctx.lineTo(bx + TILE - 2, by + TILE);
        ctx.fill();
      }
      if (selected && selected.kind === 'hazard' && selected.index === i) outlineRect(x * TILE, y * TILE, w * TILE, TILE);
    }

    // Blocks
    for (let i = 0; i < (lvl.blocks || []).length; i++) {
      const b = lvl.blocks[i];
      ctx.fillStyle = b.reward === 'cola' ? '#e04f3d' : b.reward === 'multi' ? '#d98a1e' : '#f2aa2c';
      ctx.fillRect(b.x * TILE + 2, b.y * TILE + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = '#3a2414';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(b.x * TILE + 2, b.y * TILE + 2, TILE - 4, TILE - 4);
      ctx.fillStyle = '#fff8dc';
      ctx.font = '900 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.reward === 'cola' ? '★' : b.reward === 'multi' ? '3' : '?', b.x * TILE + TILE / 2, b.y * TILE + TILE / 2 + 1);
      if (selected && selected.kind === 'block' && selected.index === i) outlineRect(b.x * TILE, b.y * TILE, TILE, TILE);
    }

    // Pecans
    for (const [x, y] of (lvl.pecans || [])) {
      ctx.fillStyle = '#9c5c29';
      ctx.strokeStyle = '#3b210e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x * TILE + TILE / 2, y * TILE + TILE / 2, 9, 12, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Cola bottles
    for (const [x, y] of (lvl.colas || [])) {
      const cx = x * TILE + TILE / 2;
      const cy = y * TILE + TILE / 2;
      ctx.fillStyle = '#3d160e';
      ctx.strokeStyle = '#2a1d14';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - 7, cy - 13, 14, 26, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e02424';
      ctx.fillRect(cx - 7, cy - 2, 14, 8);
      ctx.fillRect(cx - 4, cy - 16, 8, 4);
    }

    // Markers
    if (lvl.spawn) {
      drawMarker(lvl.spawn[0], lvl.spawn[1], '#fffdf8', '#2a1d14', 'SPAWN');
    }
    if (lvl.checkpoint) {
      drawMarker(lvl.checkpoint[0], lvl.checkpoint[1], '#e03124', '#fff', 'FLAG');
    }
    if (lvl.goal) {
      const gx = lvl.goal[0] * TILE;
      const gy = lvl.goal[1] * TILE;
      ctx.fillStyle = '#c83428';
      ctx.strokeStyle = '#2f1b0f';
      ctx.lineWidth = 3;
      ctx.fillRect(gx + 6, gy + 6, 74, 58);
      ctx.strokeRect(gx + 6, gy + 6, 74, 58);
      ctx.fillStyle = '#4f3524';
      ctx.beginPath();
      ctx.moveTo(gx - 6, gy + 10);
      ctx.lineTo(gx + 43, gy - 32);
      ctx.lineTo(gx + 92, gy + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff8e7';
      ctx.font = '900 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('COOP', gx + 43, gy + 38);
    }

    // Enemies + patrol range guides!
    for (let i = 0; i < (lvl.enemies || []).length; i++) {
      const e = lvl.enemies[i];
      const ex = e.x * TILE + TILE / 2;
      const ey = e.y * TILE + TILE / 2;
      const isSel = selected && selected.kind === 'enemy' && selected.index === i;

      // Range guide line
      ctx.strokeStyle = isSel ? '#ffd54f' : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = isSel ? 3 : 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (e.type === 'grackle') {
        const r = (e.range || 5) * TILE;
        ctx.moveTo(ex - r, ey);
        ctx.lineTo(ex + r, ey);
      } else if (e.minX !== undefined && e.maxX !== undefined) {
        ctx.moveTo(e.minX * TILE + 8, ey + 14);
        ctx.lineTo(e.maxX * TILE + TILE - 8, ey + 14);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const col = e.type === 'grackle' ? '#2b244d' : e.type === 'raccoon' ? '#7d8287' : e.type === 'armadillo' ? '#9e8f7c' : '#c97134';
      ctx.fillStyle = col;
      ctx.strokeStyle = '#1d1612';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '900 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.type[0].toUpperCase(), ex, ey + 1);
      if (isSel) outlineRect(e.x * TILE, e.y * TILE, TILE, TILE);
    }

    // Active drag preview rectangle
    if (dragStart && ['solid', 'oneWay', 'ice', 'hazard'].includes(tool)) {
      const x0 = Math.min(dragStart.col, hoverTile.col) * TILE;
      const x1 = (Math.max(dragStart.col, hoverTile.col) + 1) * TILE;
      const y0 = (tool === 'solid' ? Math.min(dragStart.row, hoverTile.row) : dragStart.row) * TILE;
      const y1 = (tool === 'solid' ? Math.max(dragStart.row, hoverTile.row) + 1 : dragStart.row + 1) * TILE;
      ctx.fillStyle = 'rgba(245, 182, 59, 0.32)';
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 2.5;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }

    // Hover tile reticle
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(hoverTile.col * TILE + 1, hoverTile.row * TILE + 1, TILE - 2, TILE - 2);

    ctx.restore();
  }

  function outlineRect(x, y, w, h) {
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
  }

  function drawMarker(col, row, bg, fg, label) {
    const x = col * TILE;
    const y = row * TILE;
    ctx.fillStyle = bg;
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 2, TILE - 4, TILE - 4, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.font = '900 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + TILE / 2, y + TILE / 2);
  }

  // Inspector Panel
  function renderInspector() {
    if (!selected) {
      inspector.innerHTML = `<div class="empty-hint">Use <strong>Select</strong> to click any moving platform, block, or critter to inspect and tweak its properties.<br /><br /><strong>Right-click</strong> anywhere to erase quickly. Hold <strong>Space</strong> + drag to pan.</div>`;
      return;
    }
    const lvl = cur();
    const listMap = { enemy: lvl.enemies, moving: lvl.moving, block: lvl.blocks, oneWay: lvl.oneWays, ice: lvl.ice, hazard: lvl.hazards };
    const obj = listMap[selected.kind] && listMap[selected.kind][selected.index];
    if (!obj) { selected = null; renderInspector(); return; }

    inspector.innerHTML = '';
    const title = document.createElement('div');
    title.style.cssText = 'font-weight:800;margin-bottom:8px;color:#ffe399;text-transform:capitalize;';
    title.textContent = `${selected.kind}${obj.type ? ' • ' + obj.type : ''}`;
    inspector.appendChild(title);

    const addNum = (label, val, step, onChange) => {
      const row = document.createElement('div');
      row.className = 'prop-row';
      row.innerHTML = `<label>${label}</label><input type="number" step="${step}" value="${val}" />`;
      row.querySelector('input').addEventListener('change', (e) => {
        pushUndo();
        onChange(parseFloat(e.target.value));
        draw();
      });
      inspector.appendChild(row);
    };

    if (selected.kind === 'enemy') {
      addNum('Tile X', obj.x, 0.5, v => obj.x = v);
      addNum('Tile Y', obj.y, 0.1, v => obj.y = v);
      addNum('Speed', obj.speed || (obj.type === 'grackle' ? 125 : 78), 5, v => obj.speed = v);
      if (obj.type === 'grackle') {
        addNum('Range (tiles)', obj.range || 5, 1, v => obj.range = Math.max(1, v));
        addNum('Bob Amp (px)', obj.amp !== undefined ? obj.amp : 22, 1, v => obj.amp = Math.max(0, v));
      } else {
        addNum('Min X', obj.minX !== undefined ? obj.minX : 0, 1, v => obj.minX = v);
        addNum('Max X', obj.maxX !== undefined ? obj.maxX : lvl.cols - 1, 1, v => obj.maxX = v);
      }
    } else if (selected.kind === 'moving') {
      addNum('Start X', obj.x, 1, v => obj.x = v);
      addNum('Start Y', obj.y, 1, v => obj.y = v);
      addNum('Width (tiles)', obj.w || 3, 1, v => obj.w = Math.max(1, v));
      addNum('Move DX', obj.dx || 0, 1, v => obj.dx = v);
      addNum('Move DY', obj.dy || 0, 1, v => obj.dy = v);
      addNum('Speed', obj.speed || 1.2, 0.1, v => obj.speed = Math.max(0.2, v));
    } else if (selected.kind === 'block') {
      const row = document.createElement('div');
      row.className = 'prop-row';
      row.innerHTML = `<label>Reward</label><select><option value="pecan">Pecan</option><option value="multi">Multi (3)</option><option value="cola">Cola (+100)</option></select>`;
      const sel = row.querySelector('select');
      sel.value = obj.reward || 'pecan';
      sel.addEventListener('change', () => { pushUndo(); obj.reward = sel.value; draw(); });
      inspector.appendChild(row);
    } else if (Array.isArray(obj)) {
      addNum('X', obj[0], 1, v => obj[0] = v);
      addNum('Y', obj[1], 1, v => obj[1] = v);
      addNum('Width', obj[2], 1, v => obj[2] = Math.max(1, v));
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'btn danger';
    delBtn.style.cssText = 'width:100%;margin-top:8px;';
    delBtn.textContent = 'Delete Selected';
    delBtn.addEventListener('click', () => {
      pushUndo();
      listMap[selected.kind].splice(selected.index, 1);
      selected = null;
      renderInspector();
      draw();
    });
    inspector.appendChild(delBtn);
  }

  // Automated Level Audit (same checks used during polishing!)
  function runAudit() {
    const lvl = cur();
    const g = buildSolidGrid(lvl);
    const has = (c, r) => r >= 0 && r < lvl.rows && c >= 0 && c < lvl.cols && g[r][c] === 1;
    const blockSet = new Set((lvl.blocks || []).map(b => `${b.x},${b.y}`));
    const hazSet = new Set();
    for (const [x, y, w] of (lvl.hazards || [])) for (let c = x; c < x + w; c++) hazSet.add(`${c},${y}`);
    const found = [];

    for (const [x, y] of (lvl.pecans || [])) {
      if (has(x, y)) found.push({ msg: `Pecan inside solid (${x},${y})`, col: x, row: y });
      else if (blockSet.has(`${x},${y}`)) found.push({ msg: `Pecan inside block (${x},${y})`, col: x, row: y });
      else if (hazSet.has(`${x},${y}`)) found.push({ msg: `Pecan inside hazard (${x},${y})`, col: x, row: y });
    }
    for (const [x, y] of (lvl.colas || [])) {
      if (has(x, y) || blockSet.has(`${x},${y}`)) found.push({ msg: `Cola blocked (${x},${y})`, col: x, row: y });
    }
    for (const e of (lvl.enemies || [])) {
      if (e.type === 'grackle') continue;
      if (has(Math.round(e.x), Math.round(e.y))) found.push({ msg: `${e.type} inside solid (${e.x},${e.y})`, col: e.x, row: e.y });
      if (!has(Math.round(e.x), Math.round(e.y) + 1)) found.push({ msg: `${e.type} floating (${e.x},${e.y})`, col: e.x, row: e.y });
      for (const [hx, hy, hw] of (lvl.hazards || [])) {
        if (hy === e.y && e.minX < hx + hw && e.maxX > hx) {
          found.push({ msg: `${e.type} patrols over hazard (${e.x},${e.y})`, col: e.x, row: e.y });
        }
      }
    }
    for (const [x, y, w] of (lvl.ice || [])) {
      for (let c = x; c < x + w; c++) {
        if (!has(c, y)) { found.push({ msg: `Ice patch over air (${c},${y})`, col: c, row: y }); break; }
      }
    }
    if (lvl.checkpoint && !has(lvl.checkpoint[0], lvl.checkpoint[1] + 1)) {
      found.push({ msg: `Checkpoint floating (${lvl.checkpoint[0]},${lvl.checkpoint[1]})`, col: lvl.checkpoint[0], row: lvl.checkpoint[1] });
    }

    auditResults.innerHTML = '';
    if (!found.length) {
      auditResults.innerHTML = `<div class="audit-item ok">✓ All clean! No overlaps or floating items found.</div>`;
    } else {
      for (const it of found) {
        const div = document.createElement('div');
        div.className = 'audit-item';
        div.textContent = `⚠ ${it.msg}`;
        div.addEventListener('click', () => {
          workspace.scrollLeft = Math.max(0, it.col * TILE * zoom - workspace.clientWidth / 2);
          workspace.scrollTop = Math.max(0, it.row * TILE * zoom - workspace.clientHeight / 2);
        });
        auditResults.appendChild(div);
      }
    }
  }

  // Pointer & Pan Events
  function eventTile(e) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / zoom;
    const y = (e.clientY - rect.top) / zoom;
    return {
      col: Math.max(0, Math.min(cur().cols - 1, Math.floor(x / TILE))),
      row: Math.max(0, Math.min(cur().rows - 1, Math.floor(y / TILE)))
    };
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 1 || spaceHeld) {
      isPanning = true;
      workspace.classList.add('panning');
      panStart = { x: e.clientX, y: e.clientY, sl: workspace.scrollLeft, st: workspace.scrollTop };
      return;
    }
    const t = eventTile(e);
    hoverTile = t;
    isMouseDown = true;
    mouseBtn = e.button;
    lastPaintedKey = `${t.col},${t.row}`;

    if (e.button === 2 || tool === 'erase') {
      eraseAt(t.col, t.row);
      return;
    }
    if (tool === 'select') {
      selected = hitTest(cur(), t.col, t.row);
      renderInspector();
      draw();
      return;
    }
    if (['solid', 'oneWay', 'ice', 'hazard'].includes(tool)) {
      dragStart = t;
      draw();
      return;
    }
    placeSingle(t.col, t.row, tool);
  });

  window.addEventListener('pointermove', (e) => {
    if (isPanning) {
      workspace.scrollLeft = panStart.sl - (e.clientX - panStart.x);
      workspace.scrollTop = panStart.st - (e.clientY - panStart.y);
      return;
    }
    if (!cur()) return;
    const t = eventTile(e);
    if (t.col !== hoverTile.col || t.row !== hoverTile.row) {
      hoverTile = t;
      statusLeft.innerHTML = `Tile: <strong>${t.col}, ${t.row}</strong>`;
      if (isMouseDown && `${t.col},${t.row}` !== lastPaintedKey) {
        lastPaintedKey = `${t.col},${t.row}`;
        if (mouseBtn === 2 || tool === 'erase') eraseAt(t.col, t.row);
        else if (tool === 'pecan') placeSingle(t.col, t.row, 'pecan');
      }
      draw();
    }
  });

  window.addEventListener('pointerup', () => {
    if (isPanning) {
      isPanning = false;
      workspace.classList.remove('panning');
    }
    if (dragStart && ['solid', 'oneWay', 'ice', 'hazard'].includes(tool)) {
      applyRectTool(dragStart, hoverTile, tool);
      dragStart = null;
    }
    isMouseDown = false;
  });

  workspace.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoom = Math.max(0.35, Math.min(2.0, zoom + (e.deltaY < 0 ? 0.1 : -0.1)));
    resizeCanvas();
    draw();
  }, { passive: false });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); spaceHeld = true; }
    if (e.code === 'KeyG') { showGrid = !showGrid; draw(); }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) { e.preventDefault(); redo(); }
    if ((e.code === 'Delete' || e.code === 'Backspace') && selected) {
      const btn = inspector.querySelector('button.danger');
      if (btn) btn.click();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') spaceHeld = false;
  });

  // Toolbar bindings
  levelSelect.addEventListener('change', () => {
    currentIdx = parseInt(levelSelect.value, 10) || 0;
    undoStack = [];
    redoStack = [];
    selected = null;
    syncMetaInputs();
    renderInspector();
    resizeCanvas();
    draw();
    updateUndoBtns();
  });

  metaCode.addEventListener('change', () => { pushUndo(); cur().code = metaCode.value.trim() || '1-X'; syncLevelDropdown(); });
  metaName.addEventListener('change', () => { pushUndo(); cur().name = metaName.value.trim() || 'Untitled'; syncLevelDropdown(); });
  metaTheme.addEventListener('change', () => { pushUndo(); cur().theme = metaTheme.value; draw(); });
  metaCols.addEventListener('change', () => { pushUndo(); cur().cols = Math.max(30, Math.min(240, parseInt(metaCols.value, 10) || 100)); resizeCanvas(); draw(); });
  metaRows.addEventListener('change', () => { pushUndo(); cur().rows = Math.max(16, Math.min(50, parseInt(metaRows.value, 10) || 24)); resizeCanvas(); draw(); });

  document.getElementById('btn-undo').addEventListener('click', undo);
  document.getElementById('btn-redo').addEventListener('click', redo);
  document.getElementById('btn-grid').addEventListener('click', () => { showGrid = !showGrid; draw(); });
  document.getElementById('btn-zoom-in').addEventListener('click', () => { zoom = Math.min(2.0, zoom + 0.15); resizeCanvas(); draw(); });
  document.getElementById('btn-zoom-out').addEventListener('click', () => { zoom = Math.max(0.35, zoom - 0.15); resizeCanvas(); draw(); });
  document.getElementById('btn-audit').addEventListener('click', runAudit);

  document.getElementById('btn-new-level').addEventListener('click', () => {
    const n = LEVELS.length + 1;
    LEVELS.push({
      code: `1-${n}`,
      name: `New Stage ${n}`,
      theme: Object.keys(THEMES)[0] || 'backyard',
      cols: 80,
      rows: 24,
      spawn: [3, 18],
      checkpoint: [40, 19],
      goal: [72, 16],
      solids: [[0, 20, 80, 4]],
      oneWays: [],
      moving: [],
      blocks: [],
      hazards: [],
      pecans: [[6, 19], [7, 19], [8, 19]],
      colas: [[12, 15]],
      enemies: []
    });
    currentIdx = LEVELS.length - 1;
    syncLevelDropdown();
    syncMetaInputs();
    resizeCanvas();
    draw();
    toast(`Created 1-${n}`);
  });

  document.getElementById('btn-dup-level').addEventListener('click', () => {
    const copy = cloneLevel(cur());
    copy.code = `${copy.code}-copy`;
    copy.name = `${copy.name} Copy`;
    LEVELS.push(copy);
    currentIdx = LEVELS.length - 1;
    syncLevelDropdown();
    syncMetaInputs();
    resizeCanvas();
    draw();
    toast('Duplicated level');
  });

  document.getElementById('btn-del-level').addEventListener('click', () => {
    if (LEVELS.length <= 1) { toast('Must keep at least one level'); return; }
    if (!confirm(`Delete ${cur().code} ${cur().name}?`)) return;
    LEVELS.splice(currentIdx, 1);
    currentIdx = Math.max(0, currentIdx - 1);
    syncLevelDropdown();
    syncMetaInputs();
    resizeCanvas();
    draw();
    toast('Deleted level');
  });

  document.getElementById('btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(LEVELS, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'levels.json';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Downloaded levels.json! Replace ChickenGame/data/levels.json.');
  });

  document.getElementById('btn-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(LEVELS, null, 2) + '\n');
      toast('Copied levels.json to clipboard!');
    } catch {
      toast('Clipboard unavailable — use Export instead.');
    }
  });

  const importFile = document.getElementById('import-file');
  document.getElementById('btn-import').addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', async () => {
    const f = importFile.files[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (!Array.isArray(parsed) || !parsed.length) throw new Error('Expected non-empty array');
      LEVELS = parsed;
      currentIdx = 0;
      syncLevelDropdown();
      syncMetaInputs();
      resizeCanvas();
      draw();
      toast(`Imported ${parsed.length} level(s)!`);
    } catch (err) {
      toast(`Import failed: ${err.message}`);
    }
    importFile.value = '';
  });

  // Boot editor from data/*.json
  async function boot() {
    buildPalette();
    const [themes, levels] = await Promise.all([
      fetch('data/themes.json').then(r => r.json()),
      fetch('data/levels.json').then(r => r.json())
    ]);
    THEMES = themes;
    LEVELS = levels;
    syncThemeDropdown();
    syncLevelDropdown();
    syncMetaInputs();
    resizeCanvas();
    updateUndoBtns();
    draw();
  }
  boot().catch(err => {
    console.error(err);
    toast('Serve via local HTTP server (e.g. npx serve ChickenGame) to load data/*.json');
  });
})();
