(() => {
  'use strict';


  // =========================================================================
  // 1. CONSTANTS & VIEWPORT
  // =========================================================================
  const canvas = document.getElementById('gameCanvas');
  const isTouchCapable = Boolean(
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  );
  const isFirefoxMobile = isTouchCapable && (
    /Firefox|FxiOS/i.test(navigator.userAgent) ||
    (/Android/i.test(navigator.userAgent) && /Gecko\/\d/i.test(navigator.userAgent))
  );
  let backCanvas = null;
  let displayCtx = null;
  let ctx;
  if (isFirefoxMobile) {
    // Render the entire frame synchronously into an offscreen software-Skia canvas,
    // then blit once onto the onscreen canvas so Firefox Mobile never composites
    // mid-frame or thrashes DrawTargetWebgl's path atlas around moving objects.
    displayCtx = canvas.getContext('2d');
    backCanvas = document.createElement('canvas');
    backCanvas.width = canvas.width;
    backCanvas.height = canvas.height;
    ctx = backCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
    // Trigger a 1x1 readback once to guarantee Gecko backs backCanvas with CPU Skia.
    try { ctx.getImageData(0, 0, 1, 1); } catch {}
  } else {
    ctx = canvas.getContext('2d', { alpha: false });
  }
  function presentFrame() {
    if (!displayCtx || !backCanvas) return;
    displayCtx.setTransform(1, 0, 0, 1, 0, 0);
    displayCtx.globalAlpha = 1;
    displayCtx.drawImage(backCanvas, 0, 0);
  }
  let VW = 960;
  let VH = 540;
  let TILE = 40;

  // Tuned Super Mario World-inspired platformer physics
    let PHYSICS = {};

  // =========================================================================
  // 2. SOUND ENGINE loaded from js/sound.js

  // 3. THEMES & LEVEL BUILDER HELPERS
  //    Each level is data-driven so adding more levels later is effortless!
  // =========================================================================
    let THEMES = {};

  /**
   * Compact declarative builder so creating new levels is clean and readable.
   * Coordinates are in tile units (col, row), where row increases downward.
   */
  function createLevelData(def) {
    const {
      code, name, theme, cols, rows, spawn, goal, checkpoint,
      checkpoints = [], christmasRange = null, lunarRange = null, props = [],
      solids = [], oneWays = [], moving = [],
      blocks = [], hazards = [], pecans = [], colas = [], enemies = [],
      ice = []
    } = def;

    const xmasStartCol = christmasRange ? christmasRange[0] : Infinity;

    // Build tile map for fast collision & crisp autotiling borders
    const grid = Array.from({ length: rows }, () => new Uint8Array(cols));
    for (const [x, y, w, h] of solids) {
      for (let r = y; r < y + h; r++) {
        for (let c = x; c < x + w; c++) {
          if (r >= 0 && r < rows && c >= 0 && c < cols) grid[r][c] = 1;
        }
      }
    }

    const oneWayList = oneWays.map(([x, y, w]) => ({
      x: x * TILE,
      y: y * TILE,
      w: w * TILE,
      h: 12,
      col: x,
      row: y,
      tileW: w
    }));

    const hazardList = hazards.map(([x, y, w]) => ({
      x: x * TILE,
      y: y * TILE + 14,
      w: w * TILE,
      h: TILE - 14
    }));

    const movingList = moving.map(m => ({
      x: m.x * TILE,
      y: m.y * TILE,
      startX: m.x * TILE,
      startY: m.y * TILE,
      w: (m.w || 3) * TILE,
      h: 14,
      dx: (m.dx || 0) * TILE,
      dy: (m.dy || 0) * TILE,
      speed: m.speed || 1.2,
      phase: m.phase || 0,
      vx: 0,
      vy: 0
    }));

    const iceList = ice.map(([x, y, w]) => ({
      x: x * TILE,
      y: y * TILE - 3,
      w: w * TILE,
      h: 10
    }));

    const blockList = blocks.map(b => ({
      x: b.x * TILE,
      y: b.y * TILE,
      w: TILE,
      h: TILE,
      reward: b.reward || 'pecan', // 'pecan' | 'cola' | 'multi'
      uses: b.reward === 'multi' ? 3 : 1,
      used: false,
      bumpY: 0,
      bumpV: 0
    }));

    const itemList = [];
    for (const [x, y] of pecans) {
      itemList.push({
        type: 'pecan',
        x: x * TILE + TILE / 2,
        y: y * TILE + TILE / 2,
        baseY: y * TILE + TILE / 2,
        phase: (x * 0.7 + y * 1.1) % (Math.PI * 2),
        collected: false
      });
    }
    for (const [x, y] of colas) {
      itemList.push({
        type: 'cola',
        x: x * TILE + TILE / 2,
        y: y * TILE + TILE / 2,
        baseY: y * TILE + TILE / 2,
        phase: (x * 0.5 + y * 0.9) % (Math.PI * 2),
        collected: false
      });
    }

    const enemyList = enemies.map(e => {
      const ex = e.x * TILE + TILE / 2;
      const ey = e.y * TILE + TILE / 2;
      const isFestive = e.x >= xmasStartCol + 22;
      if (e.type === 'grackle') {
        return {
          type: 'grackle',
          x: ex,
          y: ey,
          startX: ex,
          startY: ey,
          w: 38,
          h: 24,
          dir: e.dir || -1,
          speed: e.speed || 115,
          range: (e.range || 5) * TILE,
          amp: e.amp !== undefined ? e.amp : 22,
          phase: Math.random() * Math.PI * 2,
          alive: true,
          squashTimer: 0,
          isFestive
        };
      }
      if (e.type === 'raccoon') {
        return {
          type: 'raccoon',
          x: ex,
          y: e.y * TILE + TILE - 17,
          w: 42,
          h: 34,
          vx: (e.dir || -1) * (e.speed || 95),
          vy: 0,
          speed: e.speed || 95,
          minX: e.minX !== undefined ? e.minX * TILE : 0,
          maxX: e.maxX !== undefined ? e.maxX * TILE : cols * TILE,
          alive: true,
          squashTimer: 0,
          isFestive
        };
      }
      if (e.type === 'armadillo') {
        return {
          type: 'armadillo',
          x: ex,
          y: e.y * TILE + TILE - 15,
          w: 38,
          h: 30,
          vx: (e.dir || -1) * (e.speed || 70),
          vy: 0,
          speed: e.speed || 70,
          minX: e.minX !== undefined ? e.minX * TILE : 0,
          maxX: e.maxX !== undefined ? e.maxX * TILE : cols * TILE,
          alive: true,
          squashTimer: 0,
          armState: 'walk', // 'walk' | 'shell' | 'rolling'
          shellGrace: 0,
          spinAngle: 0,
          combo: 0,
          isFestive
        };
      }
      // Default: squirrel
      return {
        type: 'squirrel',
        x: ex,
        y: e.y * TILE + TILE - 15,
        w: 34,
        h: 30,
        vx: (e.dir || -1) * (e.speed || 78),
        vy: 0,
        speed: e.speed || 78,
        minX: e.minX !== undefined ? e.minX * TILE : 0,
        maxX: e.maxX !== undefined ? e.maxX * TILE : cols * TILE,
        alive: true,
        squashTimer: 0,
        isFestive
      };
    });

    const cpCoords = [];
    if (checkpoint) cpCoords.push(checkpoint);
    for (const c of checkpoints) cpCoords.push(c);
    const checkpointList = cpCoords.map(([cx, cy]) => ({
      x: cx * TILE,
      y: cy * TILE,
      activated: false
    }));

    return {
      code,
      name,
      themeId: theme,
      theme: THEMES[theme],
      cols,
      rows,
      width: cols * TILE,
      height: rows * TILE,
      christmasRange,
      lunarRange,
      props,
      grid,
      spawn: { x: spawn[0] * TILE, y: spawn[1] * TILE },
      goal: { x: goal[0] * TILE, y: goal[1] * TILE },
      checkpoint: checkpointList[0] || null,
      checkpoints: checkpointList,
      oneWays: oneWayList,
      moving: movingList,
      ice: iceList,
      blocks: blockList,
      hazards: hazardList,
      items: itemList,
      enemies: enemyList,
      totalPecans: pecans.length + blocks.reduce((acc, b) => acc + (b.reward === 'multi' ? 3 : b.reward === 'pecan' ? 1 : 0), 0),
      totalColas: colas.length + blocks.reduce((acc, b) => acc + (b.reward === 'cola' ? 1 : 0), 0)
    };
  }

  // Helper to generate pecan arcs or rows cleanly
  function rowPecans(x, y, count, step = 1) {
    const out = [];
    for (let i = 0; i < count; i++) out.push([x + i * step, y]);
    return out;
  }
  function arcPecans(cx, peakY, halfW) {
    const out = [];
    for (let dx = -halfW; dx <= halfW; dx++) {
      const y = peakY + Math.round((dx * dx) * 0.45);
      out.push([cx + dx, y]);
    }
    return out;
  }

  // =========================================================================
  // 4. THREE HANDCRAFTED, MULTI-VERTICAL-TIER LEVELS
  //    (Adding Level 4+ is simply adding another object to LEVEL_DEFS!)
  // =========================================================================
    let LEVEL_DEFS = [];

  // =========================================================================
  // 5. INPUT HANDLING
  // =========================================================================
  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    jumpJustPressed: false,
    run: false,
    crowJustPressed: false
  };

  function setKey(code, pressed) {
    if (pressed) sfx.unlock();
    if (code === 'ArrowLeft' || code === 'KeyA') keys.left = pressed;
    if (code === 'ArrowRight' || code === 'KeyD') keys.right = pressed;
    if (code === 'ArrowUp' || code === 'KeyW') keys.up = pressed;
    if (code === 'ArrowDown' || code === 'KeyS') keys.down = pressed;
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyZ' || code === 'KeyX') keys.run = pressed;
    if (code === 'Space') {
      if (pressed && !keys.jump) keys.jumpJustPressed = true;
      keys.jump = pressed;
    }
    if (pressed && (code === 'KeyC' || code === 'KeyE' || code === 'KeyF')) {
      keys.crowJustPressed = true;
    }
  }

  window.addEventListener('keydown', (e) => {
    const isRangeInput = e.target && e.target.tagName === 'INPUT';
    if (!isRangeInput && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (soundMenuOpen) {
      if ((e.code === 'KeyM' || e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        e.preventDefault();
        closeSoundMenu();
      }
      return;
    }
    if (e.code === 'KeyM' && !e.repeat) {
      openSoundMenu();
      return;
    }
    if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
      if (state === 'playing' || state === 'paused') togglePause();
      else if (state === 'chicken') openOverworldMap(mapState.currentNode);
      else if (state === 'victory') openOverworldMap(currentLevelIdx);
      else if (state === 'levels' || state === 'map') {
        state = 'title';
        setOverlay('overlay-title');
      }
      return;
    }
    if (state === 'map' && !e.repeat) {
      if (e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'KeyD' || e.code === 'KeyW') {
        sfx.unlock();
        walkToMapNode(mapState.currentNode + 1);
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowDown' || e.code === 'KeyA' || e.code === 'KeyS') {
        sfx.unlock();
        walkToMapNode(mapState.currentNode - 1);
        return;
      }
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyX') {
        enterSelectedMapLevel();
        return;
      }
      return;
    }
    if (state !== 'playing') {
      if (!e.repeat) {
        if (e.code === 'ArrowRight' || e.code === 'ArrowDown' || e.code === 'KeyD' || e.code === 'KeyS') {
          sfx.unlock();
          moveMenuFocus(1);
          return;
        }
        if (e.code === 'ArrowLeft' || e.code === 'ArrowUp' || e.code === 'KeyA' || e.code === 'KeyW') {
          sfx.unlock();
          moveMenuFocus(-1);
          return;
        }
        if (e.code === 'KeyX' || e.code === 'Enter' || e.code === 'Space') {
          sfx.unlock();
          activateFocusedMenuButton();
          return;
        }
      }
    }
    if (e.code === 'KeyR' && !e.repeat && (state === 'playing' || state === 'paused')) {
      startLevel(currentLevelIdx, false);
      return;
    }
    setKey(e.code, true);
  }, { passive: false });

  window.addEventListener('keyup', (e) => setKey(e.code, false));

  // Mobile / Touch device detection (shows onscreen controls automatically during gameplay & map)
  const isTouchDevice = Boolean(
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  );
  const touchControlsEl = document.getElementById('touch-controls');

  // True multi-touch handler: independent circular thumbstick + simultaneous action buttons!
  const touchStickEl = document.getElementById('touch-stick');
  const touchKnobEl = document.getElementById('touch-stick-knob');
  let stickTouchId = null;
  let stickMapDir = 0;
  const touchStick = {
    x: 0, // signed analog horizontal throttle in [-1, 1] after deadzone & edge scaling
    up: false,
    down: false
  };

  const touchButtonMap = [
    { id: 'touch-special', key: 'special' },
    { id: 'touch-jump', key: 'jump' }
  ];
  const prevTouchState = { special: false, jump: false };

  function setStickOutput(dx, dy, maxR) {
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const ang = dist > 0 ? Math.atan2(dy, dx) : 0;
    const kx = dist > 0 ? Math.cos(ang) * clamped : 0;
    const ky = dist > 0 ? Math.sin(ang) * clamped : 0;
    if (touchKnobEl) {
      touchKnobEl.style.transform = `translate(${kx}px, ${ky}px)`;
    }
    const nx = maxR > 0 ? kx / maxR : 0;
    const ny = maxR > 0 ? ky / maxR : 0;
    const deadX = 0.14;
    const fullX = 0.85;
    const deadY = 0.55;

    const u = ny < -deadY;
    const d = ny > deadY;
    const absX = Math.abs(nx);
    // Keep straight up/down presses from causing unintended horizontal drift
    const effDeadX = (u || d) ? 0.28 : deadX;
    const magX = absX > effDeadX ? Math.min(1, (absX - effDeadX) / (fullX - effDeadX)) : 0;

    touchStick.x = magX > 0 ? Math.sign(nx) * magX : 0;
    touchStick.up = u;
    touchStick.down = d;

    if (touchStickEl) {
      touchStickEl.classList.toggle('running', magX >= 0.9 && state === 'playing');
    }

    // One-step node walking when sliding thumb on the World Map
    if (state === 'map') {
      const mDir = (touchStick.x > 0.25 || u) ? 1 : (touchStick.x < -0.25 || d) ? -1 : 0;
      if (mDir !== 0 && mDir !== stickMapDir) {
        walkToMapNode(mapState.currentNode + mDir);
      }
      stickMapDir = mDir;
    } else {
      stickMapDir = 0;
    }
  }

  function resetStick() {
    stickTouchId = null;
    stickMapDir = 0;
    if (touchStickEl) {
      touchStickEl.classList.remove('active');
      touchStickEl.classList.remove('running');
    }
    if (touchKnobEl) touchKnobEl.style.transform = 'translate(0px, 0px)';
    touchStick.x = 0;
    touchStick.up = false;
    touchStick.down = false;
  }

  function applyTouchState(activeSet) {
    for (const item of touchButtonMap) {
      const el = document.getElementById(item.id);
      const isNow = activeSet.has(item.key);
      const was = prevTouchState[item.key];
      if (el) el.classList.toggle('pressed', isNow);

      if (item.key === 'special') {
        if (isNow && !was && state === 'playing') keys.crowJustPressed = true;
      } else if (item.key === 'jump') {
        if (isNow && !was) {
          if (state === 'map') enterSelectedMapLevel();
          else keys.jumpJustPressed = true;
        }
        keys.jump = isNow;
      }
      prevTouchState[item.key] = isNow;
    }
  }

  function handleTouchEvent(e) {
    if (!touchControlsEl || !touchControlsEl.classList.contains('visible')) return;
    if (e.target && e.target.closest && e.target.closest('#hud-controls, .overlay.active, #rotate-overlay')) return;
    const activeSet = new Set();
    let hitAnyControl = false;
    let stickStillDown = false;
    const padPx = 24;

    // 1. Update virtual circular thumbstick (tracks its own finger ID with generous grab radius!)
    if (touchStickEl) {
      const sr = touchStickEl.getBoundingClientRect();
      const scx = sr.left + sr.width / 2;
      const scy = sr.top + sr.height / 2;
      const maxR = Math.max(24, sr.width * 0.34);
      const grabR = sr.width * 0.85;

      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        if (t.target && t.target.closest && t.target.closest('#hud-controls')) continue;
        if (stickTouchId !== null && t.identifier === stickTouchId) {
          stickStillDown = true;
          hitAnyControl = true;
          setStickOutput(t.clientX - scx, t.clientY - scy, maxR);
        } else if (stickTouchId === null && e.type === 'touchstart') {
          if (Math.hypot(t.clientX - scx, t.clientY - scy) <= grabR) {
            stickTouchId = t.identifier;
            stickStillDown = true;
            hitAnyControl = true;
            touchStickEl.classList.add('active');
            setStickOutput(t.clientX - scx, t.clientY - scy, maxR);
          }
        }
      }
      if (stickTouchId !== null && !stickStillDown) {
        resetStick();
      }
    }

    // 2. Check all remaining active fingers against right-side action buttons (generous circular hitboxes)
    for (let i = 0; i < e.touches.length; i++) {
      const t = e.touches[i];
      if (t.identifier === stickTouchId) continue;
      if (t.target && t.target.closest && t.target.closest('#hud-controls')) continue;
      let bestKey = null;
      let bestDist = Infinity;
      for (const item of touchButtonMap) {
        const el = document.getElementById(item.id);
        if (!el || el.style.display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hitR = Math.max(r.width, r.height) / 2 + padPx;
        const dist = Math.hypot(t.clientX - cx, t.clientY - cy);
        if (dist <= hitR && dist < bestDist) {
          bestDist = dist;
          bestKey = item.key;
        }
      }
      if (bestKey) {
        activeSet.add(bestKey);
        hitAnyControl = true;
      }
    }

    if (hitAnyControl || e.type === 'touchend' || e.type === 'touchcancel') {
      sfx.unlock();
      if (hitAnyControl) e.preventDefault();
      applyTouchState(activeSet);
    }
  }

  const touchSurfaceEl = document.getElementById('game-wrap') || touchControlsEl;
  if (touchSurfaceEl) {
    touchSurfaceEl.addEventListener('touchstart', handleTouchEvent, { passive: false });
    touchSurfaceEl.addEventListener('touchmove', handleTouchEvent, { passive: false });
    touchSurfaceEl.addEventListener('touchend', handleTouchEvent, { passive: false });
    touchSurfaceEl.addEventListener('touchcancel', handleTouchEvent, { passive: false });
  }
  // Fallback mouse drag for testing thumbstick & action buttons on desktop DevTools
  if (touchStickEl) {
    let mouseStick = false;
    touchStickEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
      sfx.unlock();
      mouseStick = true;
      touchStickEl.classList.add('active');
      const sr = touchStickEl.getBoundingClientRect();
      setStickOutput(e.clientX - (sr.left + sr.width / 2), e.clientY - (sr.top + sr.height / 2), Math.max(24, sr.width * 0.34));
    });
    window.addEventListener('mousemove', (e) => {
      if (!mouseStick) return;
      const sr = touchStickEl.getBoundingClientRect();
      setStickOutput(e.clientX - (sr.left + sr.width / 2), e.clientY - (sr.top + sr.height / 2), Math.max(24, sr.width * 0.34));
    });
    window.addEventListener('mouseup', () => {
      if (!mouseStick) return;
      mouseStick = false;
      resetStick();
    });
  }
  for (const item of touchButtonMap) {
    const el = document.getElementById(item.id);
    if (!el) continue;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      sfx.unlock();
      const s = new Set();
      s.add(item.key);
      applyTouchState(s);
    });
    el.addEventListener('mouseup', () => applyTouchState(new Set()));
    el.addEventListener('mouseleave', () => {
      if (prevTouchState[item.key]) applyTouchState(new Set());
    });
  }

  // USB Controller / Gamepad API support
  const pad = {
    connected: false,
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    jumpJustPressed: false,
    run: false,
    prevJump: false,
    prevStart: false,
    prevSelect: false,
    prevConfirm: false,
    prevBack: false,
    prevCrow: false,
    crowJustPressed: false,
    prevNavDir: 0,
    navRepeatAt: 0
  };
  const padIndicator = document.getElementById('pad-indicator');

  function setPadIndicator(gp) {
    if (!padIndicator) return;
    if (gp) {
      padIndicator.style.display = 'flex';
      padIndicator.title = `Controller connected: ${gp.id}`;
    } else {
      padIndicator.style.display = 'none';
    }
  }

  window.addEventListener('gamepadconnected', (e) => {
    pad.connected = true;
    setPadIndicator(e.gamepad);
  });

  window.addEventListener('gamepaddisconnected', () => {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const remaining = Array.from(pads).find(Boolean);
    pad.connected = Boolean(remaining);
    setPadIndicator(remaining || null);
    if (!pad.connected) {
      pad.left = false;
      pad.right = false;
      pad.up = false;
      pad.down = false;
      pad.jump = false;
      pad.jumpJustPressed = false;
      pad.run = false;
    }
  });

  function btnPressed(gp, idx) {
    const b = gp.buttons && gp.buttons[idx];
    return Boolean(b && (b.pressed || b.value > 0.45));
  }

  function pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let gp = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) { gp = pads[i]; break; }
    }
    if (!gp) {
      if (pad.connected) {
        pad.connected = false;
        pad.left = pad.right = pad.jump = pad.jumpJustPressed = pad.run = false;
        setPadIndicator(null);
      }
      return;
    }
    if (!pad.connected) {
      pad.connected = true;
      setPadIndicator(gp);
    }

    const deadzone = 0.28;
    const axisX = gp.axes && gp.axes.length > 0 ? gp.axes[0] : 0;
    const axisY = gp.axes && gp.axes.length > 1 ? gp.axes[1] : 0;
    const dpadLeft = btnPressed(gp, 14);
    const dpadRight = btnPressed(gp, 15);
    const dpadUp = btnPressed(gp, 12);
    const dpadDown = btnPressed(gp, 13);

    pad.left = dpadLeft || axisX < -deadzone;
    pad.right = dpadRight || axisX > deadzone;
    pad.up = dpadUp || axisY < -0.55;
    pad.down = dpadDown || axisY > 0.55;

    const jumpNow = btnPressed(gp, 0); // A/Cross only (Up looks up, Y/Triangle crows!)
    pad.jumpJustPressed = jumpNow && !pad.prevJump;
    if (pad.jumpJustPressed || pad.left || pad.right) sfx.unlock();
    pad.jump = jumpNow;
    pad.prevJump = jumpNow;

    // B/Circle, X/Square, LB/RB, LT/RT for Dash/Run
    pad.run = btnPressed(gp, 1) || btnPressed(gp, 2) ||
              btnPressed(gp, 4) || btnPressed(gp, 5) ||
              btnPressed(gp, 6) || btnPressed(gp, 7);

    // Y/Triangle (btn 3) or LB/RB (4/5) triggers Ginger's Crow Stun!
    const crowNow = btnPressed(gp, 3) || btnPressed(gp, 4) || btnPressed(gp, 5);
    pad.crowJustPressed = crowNow && !pad.prevCrow;
    pad.prevCrow = crowNow;

    // Menu actions (edge-triggered)
    const startNow = btnPressed(gp, 9);
    const selectNow = btnPressed(gp, 8);
    const confirmNow = btnPressed(gp, 0) || btnPressed(gp, 2); // A/Cross or X/Square selects highlighted button
    const backNow = btnPressed(gp, 1);

    const startJust = startNow && !pad.prevStart;
    const selectJust = selectNow && !pad.prevSelect;
    const confirmJust = confirmNow && !pad.prevConfirm;
    const backJust = backNow && !pad.prevBack;

    pad.prevStart = startNow;
    pad.prevSelect = selectNow;
    pad.prevConfirm = confirmNow;
    pad.prevBack = backNow;

    if (soundMenuOpen) {
      if (startJust || backJust || confirmJust) {
        sfx.unlock();
        closeSoundMenu();
      }
      pad.prevNavDir = 0;
      return;
    }

    if (startJust) {
      sfx.unlock();
      if (state === 'playing' || state === 'paused') togglePause();
      else if (state === 'map') enterSelectedMapLevel();
      else activateFocusedMenuButton();
    } else if (selectJust && (state === 'playing' || state === 'paused')) {
      sfx.unlock();
      startLevel(currentLevelIdx, false);
    // Remove duplicate axisY/dpadDown declarations in map/menu branches
    } else if (state === 'map') {
      let navDir = 0;
      if (dpadRight || dpadUp || axisX > 0.5 || axisY < -0.5) navDir = 1;
      else if (dpadLeft || dpadDown || axisX < -0.5 || axisY > 0.5) navDir = -1;

      const nowMs = performance.now();
      if (navDir !== 0 && (navDir !== pad.prevNavDir || nowMs >= pad.navRepeatAt)) {
        sfx.unlock();
        walkToMapNode(mapState.currentNode + navDir);
        pad.navRepeatAt = nowMs + 340;
      }
      pad.prevNavDir = navDir;

      if (confirmJust) {
        enterSelectedMapLevel();
      } else if (backJust) {
        state = 'title';
        setOverlay('overlay-title');
      }
    } else if (state !== 'playing') {
      let navDir = 0;
      if (dpadRight || dpadDown || axisX > 0.5 || axisY > 0.5) navDir = 1;
      else if (dpadLeft || dpadUp || axisX < -0.5 || axisY < -0.5) navDir = -1;

      const nowMs = performance.now();
      if (navDir !== 0 && (navDir !== pad.prevNavDir || nowMs >= pad.navRepeatAt)) {
        sfx.unlock();
        moveMenuFocus(navDir);
        pad.navRepeatAt = nowMs + (navDir !== pad.prevNavDir ? 320 : 140);
      }
      pad.prevNavDir = navDir;

      if (confirmJust) {
        sfx.unlock();
        activateFocusedMenuButton();
      } else if (backJust) {
        if (state === 'chicken') {
          openOverworldMap(mapState.currentNode);
        } else if (state === 'victory') {
          openOverworldMap(currentLevelIdx);
        } else if (state === 'levels') {
          state = 'title';
          setOverlay('overlay-title');
        } else if (state === 'paused') {
          togglePause();
        }
      }
    } else {
      pad.prevNavDir = 0;
    }
  }

  // =========================================================================
  // 6. GAME STATE & ENTITIES
  // =========================================================================
  let state = 'title'; // 'title' | 'levels' | 'map' | 'playing' | 'paused' | 'clear' | 'gameover'
  let soundMenuOpen = false;
  let soundMenuPausedGame = false;
  let currentLevelIdx = 0;
  let clearedLevels = new Set();
  let levelStats = {}; // idx -> { pecans, colas, cleared }
  let level = null;
  let score = 0;
  let lives = 4;
  let pecansCollected = 0;
  let colasCollected = 0;
  let totalPecansRun = 0;
  let stompsThisLevel = 0;
  let cam = { x: 0, y: 0, shake: 0 };
  let time = 0;

  // =========================================================================
  // 6b. SUPER MARIO WORLD-STYLE SCROLLING OVERWORLD MAP
  //     Nodes & winding paths generate dynamically from LEVEL_DEFS!
  // =========================================================================
  let MAP_W = 5075;
  let MAP_H = 760;
  let MAP_NODE_PRESETS = [];
  let THEME_MUSIC = 'audio/theme.mp3';

  function playThemeMusic() {
    sfx.playMusic(THEME_MUSIC, { restart: false });
  }
  const mapState = {
    nodes: [],
    currentNode: 0,
    targetNode: 0,
    walking: false,
    walkT: 0,
    walkFrom: null,
    walkTo: null,
    walkerX: 265,
    walkerY: 465,
    facing: 1,
    hopPhase: 0,
    camX: 0,
    camY: 110,
    unlockFlash: -1,
    unlockFlashTimer: 0
  };

  function buildOverworldNodes() {
    // Scenic handcrafted anchors for the themed regions,
    // and auto-extended horizontally/vertically for any additional stages!
    const presets = MAP_NODE_PRESETS;
    mapState.nodes = LEVEL_DEFS.map((def, i) => {
      const pos = presets[i] || {
        x: 265 + i * 345,
        y: i % 2 === 0 ? 455 : 300
      };
      return {
        idx: i,
        code: def.code,
        name: def.name,
        theme: def.theme,
        x: pos.x,
        y: pos.y
      };
    });
    const cur = mapState.nodes[mapState.currentNode] || mapState.nodes[0];
    if (cur) {
      mapState.walkerX = cur.x;
      mapState.walkerY = cur.y;
    }
  }
  function isNodeUnlocked(idx) {
    if (idx === 0) return true;
    return clearedLevels.has(idx - 1);
  }

  function getPathControl(a, b) {
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const first = a.idx < b.idx ? a : b;
    const curve = first.idx % 2 === 0 ? -75 : 70;
    return { x: mx, y: my + curve };
  }

  function evalQuad(a, c, b, t) {
    const u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y
    };
  }

  function openOverworldMap(focusIdx = null, flashUnlockedIdx = -1) {
    if (focusIdx !== null && focusIdx >= 0 && focusIdx < mapState.nodes.length) {
      mapState.currentNode = focusIdx;
      mapState.targetNode = focusIdx;
    }
    const n = mapState.nodes[mapState.currentNode] || mapState.nodes[0];
    mapState.walking = false;
    mapState.walkT = 0;
    mapState.walkerX = n.x;
    mapState.walkerY = n.y;
    mapState.camX = Math.max(0, Math.min(MAP_W - VW, n.x - VW * 0.5));
    mapState.camY = Math.max(0, Math.min(MAP_H - VH, n.y - VH * 0.52));
    if (flashUnlockedIdx >= 0) {
      mapState.unlockFlash = flashUnlockedIdx;
      mapState.unlockFlashTimer = 1.8;
      sfx.checkpoint();
    }
    playThemeMusic();
    state = 'map';
    setOverlay(null);
  }

  function walkToMapNode(idx) {
    if (idx < 0 || idx >= mapState.nodes.length) return;
    if (idx === mapState.currentNode && !mapState.walking) return;
    if (!isNodeUnlocked(idx)) {
      sfx.bump();
      addPopup(mapState.nodes[idx].x, mapState.nodes[idx].y - 36, 'LOCKED', '#ffd1c4', 14);
      return;
    }
    // Step one node at a time along the curved path so walking feels like SMW!
    const stepIdx = idx > mapState.currentNode ? mapState.currentNode + 1 : mapState.currentNode - 1;
    if (!isNodeUnlocked(stepIdx)) {
      sfx.bump();
      return;
    }
    const from = mapState.nodes[mapState.currentNode];
    const to = mapState.nodes[stepIdx];
    mapState.walkFrom = from;
    mapState.walkTo = to;
    mapState.targetNode = stepIdx;
    mapState.walking = true;
    mapState.walkT = 0;
    mapState.facing = to.x >= from.x ? 1 : -1;
    sfx.jump();
  }

    let CHICKENS = {};
  let selectedChicken = 'salt';
  let pendingLevelIdx = 0;

  function getActiveChicken() {
    return CHICKENS[selectedChicken] || CHICKENS.salt;
  }

  function openChickenSelect(idx) {
    pendingLevelIdx = idx;
    const def = LEVEL_DEFS[idx];
    const sub = document.getElementById('chicken-stage-subtitle');
    if (sub && def) sub.textContent = `${def.code}  •  ${def.name}`;
    playThemeMusic();
    state = 'chicken';
    setOverlay('overlay-chicken');
    // Default highlight to whichever chicken the player last picked
    menuFocusIdx = selectedChicken === 'piquin' ? 4 : selectedChicken === 'ginger' ? 3 : selectedChicken === 'nutmeg' ? 2 : selectedChicken === 'pepper' ? 1 : 0;
    requestAnimationFrame(applyMenuFocus);
  }

  function enterSelectedMapLevel() {
    if (mapState.walking) return;
    if (!isNodeUnlocked(mapState.currentNode)) {
      sfx.bump();
      return;
    }
    sfx.unlock();
    openChickenSelect(mapState.currentNode);
  }

  // Click or tap unlocked nodes directly on the map canvas
  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'map') return;
    sfx.unlock();
    const rect = canvas.getBoundingClientRect();
    const scaleX = VW / rect.width;
    const scaleY = VH / rect.height;
    const wx = (e.clientX - rect.left) * scaleX + mapState.camX;
    const wy = (e.clientY - rect.top) * scaleY + mapState.camY;
    for (const node of mapState.nodes) {
      if (Math.hypot(wx - node.x, wy - node.y) <= 44) {
        if (node.idx === mapState.currentNode && !mapState.walking) {
          enterSelectedMapLevel();
        } else {
          walkToMapNode(node.idx);
        }
        return;
      }
    }
  });

  let particles = [];
  let popups = [];
  let ambient = [];
  let crowWaves = [];

  const player = {
    x: 120,
    y: 400,
    w: 28,
    h: 34,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: false,
    coyote: 0,
    jumpBuffer: 0,
    flutterTime: 0,
    isFluttering: false,
    runFrame: 0,
    invuln: 0,
    hp: 2,
    maxHp: 2,
    respawnX: 120,
    respawnY: 400,
    ridingPlatform: null,
    winPose: false
  };

  function spawnAmbient() {
    ambient = [];
    const count = 28;
    for (let i = 0; i < count; i++) {
      ambient.push({
        x: Math.random() * VW,
        y: Math.random() * VH,
        vx: -12 - Math.random() * 20,
        vy: 14 + Math.random() * 22,
        size: 2.5 + Math.random() * 3.5,
        phase: Math.random() * Math.PI * 2,
        color: i % 2 === 0 ? '#e3963e' : '#d65d28'
      });
    }
  }

  function addPopup(x, y, text, color = '#fff8e7', size = 16) {
    popups.push({ x, y, text, color, size, vy: -58, life: 0.9, maxLife: 0.9 });
  }

  function spawnParticles(x, y, count, color, speed = 130, life = 0.45, gravity = 320, size = 4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.4 + Math.random() * 0.8) * speed;
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 40,
        size: size * (0.6 + Math.random() * 0.7),
        color,
        life: life * (0.7 + Math.random() * 0.6),
        maxLife: life,
        gravity
      });
    }
  }

  function startLevel(idx, resetAllScore = false, charId = null) {
    if (charId && CHICKENS[charId]) selectedChicken = charId;
    const ch = getActiveChicken();
    currentLevelIdx = idx;
    level = createLevelData(LEVEL_DEFS[idx]);
    if (resetAllScore) {
      score = 0;
      lives = 4;
      totalPecansRun = 0;
    }
    pecansCollected = 0;
    colasCollected = 0;
    stompsThisLevel = 0;
    particles = [];
    popups = [];
    crowWaves = [];
    spawnAmbient();

    player.w = ch.w;
    player.h = ch.h;
    player.character = ch.id;
    player.x = level.spawn.x;
    player.y = level.spawn.y + (34 - ch.h);
    player.respawnX = player.x;
    player.respawnY = player.y;
    player.vx = 0;
    player.vy = 0;
    player.facing = 1;
    player.grounded = false;
    player.coyote = 0;
    player.jumpBuffer = 0;
    player.flutterTime = 0;
    player.isFluttering = false;
    player.isPlopping = false;
    player.isCrouching = false;
    player.lookUpHold = 0;
    player.lookDownHold = 0;
    player.usedDoubleJump = false;
    player.crowAnim = 0;
    player.crowCooldown = 0;
    player.ouuuhTimer = 0;
    player.ouuuhCharge = 1; // Starts 100% charged each level!
    player.invuln = 0.6;
    cam.lookOffsetY = 0;
    player.hp = player.maxHp;
    player.ridingPlatform = null;
    player.winPose = false;

    cam.x = Math.max(0, Math.min(level.width - VW, player.x - VW * 0.35));
    cam.y = Math.max(0, Math.min(level.height - VH, player.y - VH * 0.58));
    cam.shake = 0;

    setOverlay(null);
    state = 'playing';
    const musicSrc = (level.theme && level.theme.music) || (level.themeId ? `audio/${level.themeId}.mp3` : null);
    const musicFallback = (level.theme && level.theme.musicFallback) || null;
    sfx.playMusic(musicSrc, { restart: true, fallback: musicFallback });
  }

  function respawnAtCheckpoint() {
    player.x = player.respawnX;
    player.y = player.respawnY;
    player.vx = 0;
    player.vy = 0;
    player.hp = player.maxHp;
    player.invuln = 1.6;
    player.isFluttering = false;
    player.isPlopping = false;
    player.flutterTime = 0;
    player.ridingPlatform = null;
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 14, '#ffffff', 120, 0.5, 160, 5);
  }

  function damagePlayer(fromFall = false) {
    if (!fromFall && (player.invuln > 0 || (player.ouuuhTimer || 0) > 0)) return;
    sfx.hurt();
    cam.shake = 8;

    if (!fromFall && player.hp > 1) {
      player.hp -= 1;
      player.invuln = 1.6;
      player.vy = -340;
      player.vx = -player.facing * 200;
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 10, '#fff', 140, 0.45, 220, 4.5);
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 6, '#1c1d22', 130, 0.45, 220, 4);
      addPopup(player.x + player.w / 2, player.y - 10, 'OUCH!', '#ff8c7a', 15);
      return;
    }

    lives -= 1;
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 16, '#ffffff', 160, 0.6, 260, 5);
    if (lives <= 0) {
      sfx.stopMusic();
      document.getElementById('go-level').textContent = `${level.code} ${level.name}`;
      document.getElementById('go-score').textContent = score.toLocaleString();
      state = 'gameover';
      setOverlay('overlay-gameover');
    } else {
      respawnAtCheckpoint();
      addPopup(player.x + player.w / 2, player.y - 16, `${lives} LEFT`, '#ffe082', 16);
    }
  }

  function awardPecan(x, y) {
    score += 10;
    pecansCollected += 1;
    totalPecansRun += 1;
    sfx.pecan();
    spawnParticles(x, y, 7, '#f5c26b', 95, 0.38, 120, 3.5);
    addPopup(x, y - 10, '+10', '#ffe49e', 14);
    if (totalPecansRun > 0 && totalPecansRun % 25 === 0) {
      lives += 1;
      sfx.oneUp();
      addPopup(x, y - 30, '1-UP! 🐔', '#7dff8b', 18);
    }
  }

  function awardCola(x, y) {
    score += 100;
    colasCollected += 1;
    sfx.cola();
    spawnParticles(x, y, 14, '#ff4b3e', 155, 0.55, 110, 4.5);
    spawnParticles(x, y, 10, '#fff7cc', 140, 0.5, 90, 3.5);
    addPopup(x, y - 16, '+100!', '#ffea7a', 20);
  }

  // =========================================================================
  // 7. COLLISION & UPDATE LOOP
  // =========================================================================
  function isSolidAt(col, row) {
    if (col < 0 || col >= level.cols) return true; // Keep inside horizontal bounds
    if (row < 0) return false;
    if (row >= level.rows) return false;
    return level.grid[row][col] === 1;
  }

  function rectOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function update(dt) {
    time += dt;

    // Animate background preview even on title screen (pan across the World Map!)
    if (state !== 'playing') {
      if (state === 'title') {
        const panX = (Math.sin(time * 0.055 - 1.1) * 0.5 + 0.5) * Math.max(0, MAP_W - VW);
        const panY = (Math.sin(time * 0.042) * 0.5 + 0.5) * Math.max(0, MAP_H - VH);
        mapState.camX = panX;
        mapState.camY = panY;
      } else if (state === 'map') {
        updateOverworldMap(dt);
      } else if (state === 'victory') {
        updateVictoryScene(dt);
      }
      return;
    }

    if (cam.shake > 0) cam.shake = Math.max(0, cam.shake - dt * 28);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    // 1. Update Moving Platforms
    for (const m of level.moving) {
      const prevX = m.x;
      const prevY = m.y;
      m.phase += dt * m.speed;
      const wave = Math.sin(m.phase);
      m.x = m.startX + m.dx * (wave * 0.5 + 0.5);
      m.y = m.startY + m.dy * (wave * 0.5 + 0.5);
      m.vx = (m.x - prevX) / dt;
      m.vy = (m.y - prevY) / dt;
    }

    // Carry player if standing on a moving platform
    if (player.ridingPlatform) {
      const m = player.ridingPlatform;
      player.x += m.vx * dt;
      player.y += m.vy * dt;
      // Clear riding if walked off horizontally
      if (player.x + player.w <= m.x + 2 || player.x >= m.x + m.w - 2) {
        player.ridingPlatform = null;
      }
    }

    // 2. Player Horizontal Movement (Keyboard + Touch + USB Controller)
    const digitalLeft = keys.left || pad.left;
    const digitalRight = keys.right || pad.right;
    const inputUp = keys.up || pad.up || touchStick.up;
    const inputDown = keys.down || pad.down || touchStick.down;
    const inputRun = keys.run || pad.run;
    const inputJump = keys.jump || pad.jump;
    const inputJumpJust = keys.jumpJustPressed || pad.jumpJustPressed;

    const ch = getActiveChicken();
    const starBoost = (player.ouuuhTimer || 0) > 0 ? 1.18 : 1;
    const digitalDir = (digitalRight ? 1 : 0) - (digitalLeft ? 1 : 0);
    const useTouchAnalog = digitalDir === 0 && touchStick.x !== 0;
    const moveDir = digitalDir !== 0 ? digitalDir : Math.sign(touchStick.x);

    // Check Slippery Ice contact
    let onIce = false;
    if (player.grounded && level.ice) {
      const feetY = player.y + player.h;
      const midX = player.x + player.w / 2;
      for (const ic of level.ice) {
        if (midX >= ic.x && midX <= ic.x + ic.w && Math.abs(feetY - (ic.y + 3)) <= 10) {
          onIce = true;
          break;
        }
      }
    }

    let maxSpeed;
    if (useTouchAnalog) {
      const minWalkSpeed = ch.walkSpeed * 0.18;
      const speedCurve = Math.pow(Math.abs(touchStick.x), 1.3);
      maxSpeed = (minWalkSpeed + (ch.runSpeed - minWalkSpeed) * speedCurve) * starBoost;
    } else {
      maxSpeed = (inputRun ? ch.runSpeed : ch.walkSpeed) * starBoost;
    }
    const accel = (player.grounded ? PHYSICS.groundAccel : PHYSICS.airAccel) * (onIce ? 0.22 : 1);

    // Crouch when holding Down on ground (prevents walking while crouched)
    player.isCrouching = player.grounded && inputDown && !player.isPlopping;

    if (player.isPlopping) {
      // No horizontal movement during Nutmeg's downward plop attack!
      player.vx = 0;
    } else if (player.isCrouching) {
      const drag = PHYSICS.groundFriction * (onIce ? 0.2 : 1.15);
      if (Math.abs(player.vx) <= drag * dt) player.vx = 0;
      else player.vx -= Math.sign(player.vx) * drag * dt;
    } else if (moveDir !== 0) {
      player.facing = moveDir;
      const targetVx = moveDir * maxSpeed;
      if (onIce && Math.sign(player.vx) !== moveDir && Math.random() < dt * 16) {
        spawnParticles(player.x + player.w / 2, player.y + player.h, 1, '#e8f9ff', 45, 0.28, 60, 2.8);
      }
      if (moveDir > 0 ? player.vx < targetVx : player.vx > targetVx) {
        player.vx += moveDir * accel * dt;
        if (moveDir > 0 ? player.vx > targetVx : player.vx < targetVx) {
          player.vx = targetVx;
        }
      } else if (Math.abs(player.vx) > maxSpeed) {
        player.vx += (targetVx - player.vx) * Math.min(1, dt * (onIce ? 4 : 12));
      }
    } else {
      const drag = (player.grounded ? PHYSICS.groundFriction : PHYSICS.airDrag) * (onIce ? 0.16 : 1);
      if (Math.abs(player.vx) <= drag * dt) player.vx = 0;
      else player.vx -= Math.sign(player.vx) * drag * dt;
    }

    // 3. Jump Buffer, Coyote Time, Flutter & Nutmeg's Downward Plop!
    if (inputJumpJust) {
      if (ch.hasPlop && !player.grounded && !player.isPlopping && player.coyote <= 0) {
        player.isPlopping = true;
        player.isFluttering = false;
        player.vx = 0;
        player.vy = Math.max(player.vy, 340);
        player.jumpBuffer = 0;
        sfx.plopDrop();
        spawnParticles(player.x + player.w / 2, player.y + player.h / 2, 7, '#d9dce0', 95, 0.35, 80, 3.8);
      } else if (ch.hasDoubleJump && !player.grounded && player.coyote <= 0 && !player.usedDoubleJump) {
        player.usedDoubleJump = true;
        player.vy = ch.doubleJumpVel;
        player.flutterTime = ch.flutterDuration;
        player.isFluttering = false;
        player.jumpBuffer = 0;
        sfx.jump();
        sfx.flutter();
        spawnParticles(player.x + player.w / 2, player.y + player.h, 8, '#f0c45e', 110, 0.36, 90, 3.6);
        spawnParticles(player.x + player.w / 2, player.y + player.h, 4, '#24201c', 95, 0.3, 80, 2.8);
      } else {
        player.jumpBuffer = PHYSICS.jumpBuffer;
      }
      keys.jumpJustPressed = false;
      pad.jumpJustPressed = false;
    } else if (player.jumpBuffer > 0) {
      player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
    }

    if (player.grounded) {
      player.coyote = PHYSICS.coyoteTime;
      player.flutterTime = ch.flutterDuration;
      player.isFluttering = false;
      player.isPlopping = false;
      player.usedDoubleJump = false;
    } else if (player.coyote > 0) {
      player.coyote = Math.max(0, player.coyote - dt);
    }

    if (player.jumpBuffer > 0 && player.coyote > 0) {
      player.vy = ch.jumpVel;
      player.grounded = false;
      player.coyote = 0;
      player.jumpBuffer = 0;
      player.ridingPlatform = null;
      sfx.jump();
      spawnParticles(player.x + player.w / 2, player.y + player.h, 5, '#ffffff', 65, 0.3, 60, 3.5);
    }

    // Variable jump height cut when releasing jump early (skip while plopping)
    if (!player.isPlopping && !inputJump && player.vy < -180) {
      player.vy *= Math.pow(PHYSICS.jumpCut, dt * 14);
    }

    // Wing Flutter Glide OR Nutmeg's Rapid Downward Plop!
    if (player.isPlopping) {
      player.isFluttering = false;
      player.vy = Math.min(1150, player.vy + 3200 * dt);
      if (Math.random() < dt * 16) {
        particles.push({
          x: player.x + player.w / 2 + (Math.random() - 0.5) * 20,
          y: player.y + 4,
          vx: (Math.random() - 0.5) * 40,
          vy: -40 - Math.random() * 40,
          size: 3.5,
          color: Math.random() > 0.5 ? '#2c2f36' : '#e5e7eb',
          life: 0.25,
          maxLife: 0.25,
          gravity: -20
        });
      }
    } else if (!player.grounded && inputJump && player.vy > 20 && player.flutterTime > 0) {
      if (!player.isFluttering) {
        player.isFluttering = true;
        sfx.flutter();
      }
      player.flutterTime = Math.max(0, player.flutterTime - dt);
      player.vy = Math.min(player.vy + PHYSICS.gravity * 0.25 * dt, PHYSICS.flutterFall);
      if (Math.random() < dt * 10) {
        particles.push({
          x: player.x + player.w / 2 + (Math.random() - 0.5) * 18,
          y: player.y + player.h * 0.6,
          vx: (Math.random() - 0.5) * 35,
          vy: 20 + Math.random() * 25,
          size: 3.5,
          color: Math.random() > 0.4 ? '#1e2028' : '#fff',
          life: 0.35,
          maxLife: 0.35,
          gravity: 40
        });
      }
    } else {
      player.isFluttering = false;
      player.vy = Math.min(PHYSICS.maxFall, player.vy + PHYSICS.gravity * dt);
    }

    // 4. Move X & Resolve Solid Tile/Block Collisions
    player.x += player.vx * dt;
    if (player.x < 0) { player.x = 0; player.vx = 0; }
    if (player.x + player.w > level.width) { player.x = level.width - player.w; player.vx = 0; }

    let rStart = Math.floor(player.y / TILE);
    let rEnd = Math.floor((player.y + player.h - 0.01) / TILE);
    if (player.vx > 0) {
      const c = Math.floor((player.x + player.w) / TILE);
      for (let r = rStart; r <= rEnd; r++) {
        if (isSolidAt(c, r)) {
          player.x = c * TILE - player.w;
          player.vx = 0;
          break;
        }
      }
    } else if (player.vx < 0) {
      const c = Math.floor(player.x / TILE);
      for (let r = rStart; r <= rEnd; r++) {
        if (isSolidAt(c, r)) {
          player.x = (c + 1) * TILE;
          player.vx = 0;
          break;
        }
      }
    }
    // Block X collisions
    for (const b of level.blocks) {
      if (rectOverlap(player.x, player.y, player.w, player.h, b.x, b.y, b.w, b.h)) {
        if (player.vx > 0) { player.x = b.x - player.w; player.vx = 0; }
        else if (player.vx < 0) { player.x = b.x + b.w; player.vx = 0; }
      }
    }

    // 5. Move Y & Resolve Solid / One-Way / Moving / Block Collisions
    const prevBottom = player.y + player.h;
    const prevTop = player.y;
    player.y += player.vy * dt;
    player.grounded = false;
    player.ridingPlatform = null;

    const cStart = Math.floor(player.x / TILE);
    const cEnd = Math.floor((player.x + player.w - 0.01) / TILE);
    if (player.vy >= 0) {
      const r = Math.floor((player.y + player.h) / TILE);
      for (let c = cStart; c <= cEnd; c++) {
        if (isSolidAt(c, r)) {
          player.y = r * TILE - player.h;
          player.vy = 0;
          player.grounded = true;
          break;
        }
      }
    } else {
      const r = Math.floor(player.y / TILE);
      for (let c = cStart; c <= cEnd; c++) {
        if (isSolidAt(c, r)) {
          player.y = (r + 1) * TILE;
          player.vy = 0;
          break;
        }
      }
    }

    // Surprise Coop Blocks Y collision (hitting from below pops goodies!)
    for (const b of level.blocks) {
      if (b.bumpY !== 0 || b.bumpV !== 0) {
        b.bumpY += b.bumpV * dt;
        b.bumpV += 900 * dt;
        if (b.bumpY >= 0) { b.bumpY = 0; b.bumpV = 0; }
      }
      if (rectOverlap(player.x, player.y, player.w, player.h, b.x, b.y, b.w, b.h)) {
        if (player.vy >= 0 && prevBottom <= b.y + 12) {
          player.y = b.y - player.h;
          player.vy = 0;
          player.grounded = true;
        } else if (player.vy < 0 && prevTop >= b.y + b.h - 14) {
          player.y = b.y + b.h;
          player.vy = 20;
          b.bumpV = -220;
          if (!b.used) {
            b.uses -= 1;
            if (b.uses <= 0) b.used = true;
            if (b.reward === 'cola') awardCola(b.x + b.w / 2, b.y - 8);
            else awardPecan(b.x + b.w / 2, b.y - 8);
          } else {
            sfx.bump();
          }
        }
      }
    }

    // One-way pass-through platforms
    if (player.vy >= 0) {
      for (const p of level.oneWays) {
        if (
          player.x + player.w > p.x + 2 &&
          player.x < p.x + p.w - 2 &&
          prevBottom <= p.y + 10 &&
          player.y + player.h >= p.y
        ) {
          player.y = p.y - player.h;
          player.vy = 0;
          player.grounded = true;
          break;
        }
      }
    }

    // Moving platforms (one-way landing)
    if (player.vy >= 0) {
      for (const m of level.moving) {
        if (
          player.x + player.w > m.x + 2 &&
          player.x < m.x + m.w - 2 &&
          prevBottom <= m.y + 14 &&
          player.y + player.h >= m.y
        ) {
          player.y = m.y - player.h;
          player.vy = 0;
          player.grounded = true;
          player.ridingPlatform = m;
          break;
        }
      }
    }

    // Nutmeg's plop shockwave when landing on a solid/one-way/moving surface
    if (player.isPlopping && player.grounded) {
      player.isPlopping = false;
      sfx.plopLand();
      cam.shake = 6;
      spawnParticles(player.x + player.w / 2, player.y + player.h, 14, '#f2e3c6', 180, 0.45, 220, 4.8);
      spawnParticles(player.x + player.w / 2, player.y + player.h - 4, 6, '#2c2f36', 120, 0.38, 160, 3.6);
      addPopup(player.x + player.w / 2, player.y - 10, 'PLOP!', '#ffe082', 16);
    }

    // Pit fall check
    if (player.y > level.height + 120) {
      damagePlayer(true);
    }

    // Hazards (brambles / alley spikes)
    for (const h of level.hazards) {
      if (rectOverlap(player.x + 3, player.y + 4, player.w - 6, player.h - 6, h.x + 4, h.y + 4, h.w - 8, h.h - 4)) {
        damagePlayer(false);
      }
    }

    // Animation timer
    if (player.grounded && Math.abs(player.vx) > 20) {
      player.runFrame += dt * (Math.abs(player.vx) / 24);
    } else if (!player.grounded) {
      player.runFrame += dt * 10;
    }

    // 6. Collectibles (Pecans & Cola Bottles)
    const px = player.x + player.w / 2;
    const py = player.y + player.h / 2;
    for (const item of level.items) {
      if (item.collected) continue;
      item.y = item.baseY + Math.sin(time * 3.2 + item.phase) * 5;
      const dist = Math.hypot(px - item.x, py - item.y);
      const hitR = item.type === 'cola' ? 28 : 24;
      if (dist < hitR) {
        item.collected = true;
        if (item.type === 'cola') awardCola(item.x, item.y);
        else awardPecan(item.x, item.y);
      }
    }

    // 7. Checkpoints (Red Mailbox Flags)
    if (level.checkpoints) {
      for (const cp of level.checkpoints) {
        if (!cp.activated && rectOverlap(player.x, player.y, player.w, player.h, cp.x - 10, cp.y - 40, 44, 80)) {
          cp.activated = true;
          player.respawnX = cp.x;
          player.respawnY = cp.y - player.h;
          sfx.checkpoint();
          spawnParticles(cp.x + 12, cp.y - 10, 14, '#ffeb70', 130, 0.55, 110, 4);
          addPopup(cp.x + 10, cp.y - 36, 'CHECKPOINT!', '#fff29c', 16);
        }
      }
    }

    // Salt's "Ouuuuuuh!" Invincibility Shield (slowly recharges between uses!)
    if (ch.hasOuuuh) {
      if (player.ouuuhTimer > 0) {
        player.ouuuhTimer = Math.max(0, player.ouuuhTimer - dt);
        if (Math.random() < dt * 22) {
          const colors = ['#ffe066', '#ff6b6b', '#69db7c', '#74c0fc', '#da77f2', '#fff8dc'];
          particles.push({
            x: player.x + player.w / 2 + (Math.random() - 0.5) * 28,
            y: player.y + player.h / 2 + (Math.random() - 0.5) * 30,
            vx: (Math.random() - 0.5) * 55,
            vy: -30 - Math.random() * 45,
            size: 3.4 + Math.random() * 2.2,
            color: colors[Math.floor(Math.random() * colors.length)],
            life: 0.38,
            maxLife: 0.38,
            gravity: -25
          });
        }
      } else if (player.ouuuhCharge < 1) {
        player.ouuuhCharge = Math.min(1, player.ouuuhCharge + dt / ch.ouuuhRecharge);
        if (player.ouuuhCharge >= 1) {
          sfx.checkpoint();
          addPopup(player.x + player.w / 2, player.y - 16, 'OUUUUH READY!', '#ffe066', 14);
        }
      }
    }

    // Ginger's Crow Stun OR Salt's "Ouuuuuuh!" Star Shield (C / E / F or Controller Y / LB / RB)
    if (player.crowAnim > 0) player.crowAnim = Math.max(0, player.crowAnim - dt);
    if (player.crowCooldown > 0) player.crowCooldown = Math.max(0, player.crowCooldown - dt);
    const inputCrowJust = keys.crowJustPressed || pad.crowJustPressed;
    if (inputCrowJust) {
      keys.crowJustPressed = false;
      pad.crowJustPressed = false;
      if (ch.hasOuuuh && player.ouuuhCharge >= 1 && player.ouuuhTimer <= 0) {
        player.ouuuhTimer = ch.ouuuhDuration;
        player.ouuuhCharge = 0;
        sfx.ouuuuh();
        cam.shake = 4.5;
        const sx = player.x + player.w / 2;
        const sy = player.y + player.h / 2;
        crowWaves.push({ x: sx, y: sy, r: 14, maxR: 170, life: 0.45, maxLife: 0.45 });
        spawnParticles(sx, sy, 18, '#ffe066', 180, 0.55, 80, 4.5);
        addPopup(sx, player.y - 22, 'OUUUUUUH!', '#fff3a1', 20);
      } else if (ch.hasCrow && player.grounded && player.crowCooldown <= 0) {
        player.crowAnim = 0.72;
        player.crowCooldown = 3.2;
        sfx.crow();
        cam.shake = 5;
        const cx = player.x + player.w / 2;
        const cy = player.y + 10;
        crowWaves.push({ x: cx, y: cy, r: 16, maxR: 560, life: 0.65, maxLife: 0.65 });
        crowWaves.push({ x: cx, y: cy, r: 4, maxR: 460, life: 0.55, maxLife: 0.55 });
        let stunnedCount = 0;
        for (const e of level.enemies) {
          if (!e.alive) continue;
          if (Math.hypot(e.x - cx, e.y - cy) <= 560) {
            e.stunTimer = 3.4;
            stunnedCount++;
            spawnParticles(e.x, e.y - 14, 6, '#ffe066', 90, 0.4, 60, 3.2);
          }
        }
        addPopup(cx, player.y - 20, stunnedCount > 0 ? 'COCK-A-DOODLE-DOO!' : 'CROW!', '#ffe066', 17);
      }
    }

    // Animate expanding crow sound-wave rings
    for (let i = crowWaves.length - 1; i >= 0; i--) {
      const w = crowWaves[i];
      w.life -= dt;
      if (w.life <= 0) { crowWaves.splice(i, 1); continue; }
      const prog = 1 - w.life / w.maxLife;
      w.r = 16 + (w.maxR - 16) * (1 - Math.pow(1 - prog, 2.2));
    }

    // 8. Enemies (Squirrels, Grackles, Raccoons, Armadillos)
    for (const e of level.enemies) {
      if (!e.alive) {
        e.squashTimer = Math.max(0, e.squashTimer - dt);
        continue;
      }

      if (e.shellGrace > 0) e.shellGrace = Math.max(0, e.shellGrace - dt);

      if (e.type === 'armadillo' && e.armState === 'shell') {
        // Resting curled armadillo shell stays put (even if kicked off a ledge, falls smoothly)
        e.vx = 0;
        const feetRow = Math.floor((e.y + e.h / 2 + 2) / TILE);
        const col = Math.floor(e.x / TILE);
        if (!isSolidAt(col, feetRow)) {
          e.vy = Math.min(620, e.vy + 1400 * dt);
          e.y += e.vy * dt;
          const nr = Math.floor((e.y + e.h / 2) / TILE);
          if (isSolidAt(col, nr)) {
            e.y = nr * TILE - e.h / 2;
            e.vy = 0;
          }
        }
      } else if (e.type === 'armadillo' && e.armState === 'rolling') {
        // Bowling armadillo ball rolls fast, bounces off walls, drops off ledges, & flattens enemies!
        e.x += e.vx * dt;
        e.spinAngle += (e.vx / 14) * dt;
        const dir = Math.sign(e.vx) || 1;
        const aheadCol = Math.floor((e.x + dir * (e.w * 0.55)) / TILE);
        if (isSolidAt(aheadCol, Math.floor(e.y / TILE)) || e.x < 18 || e.x > level.width - 18) {
          e.vx = -e.vx;
          e.x += Math.sign(e.vx) * 4;
          sfx.bump();
          spawnParticles(e.x, e.y, 4, '#d9c5a3', 90, 0.25, 160, 3);
        }
        const feetRow = Math.floor((e.y + e.h / 2 + 2) / TILE);
        const col = Math.floor(e.x / TILE);
        if (!isSolidAt(col, feetRow)) {
          e.vy = Math.min(680, e.vy + 1500 * dt);
          e.y += e.vy * dt;
          const nr = Math.floor((e.y + e.h / 2) / TILE);
          if (isSolidAt(col, nr)) {
            e.y = nr * TILE - e.h / 2;
            e.vy = 0;
          }
        } else {
          e.vy = 0;
        }
        if (e.y > level.height + 120) { e.alive = false; continue; }
        // Knock out every other enemy in its path!
        for (const other of level.enemies) {
          if (other === e || !other.alive) continue;
          if (rectOverlap(e.x - e.w / 2, e.y - e.h / 2, e.w, e.h, other.x - other.w / 2, other.y - other.h / 2, other.w, other.h)) {
            other.alive = false;
            other.squashTimer = 0.45;
            stompsThisLevel += 1;
            e.combo = Math.min(4, (e.combo || 0) + 1);
            const comboPts = [200, 400, 800, 1000][e.combo - 1];
            score += comboPts;
            sfx.stomp();
            cam.shake = 5;
            spawnParticles(other.x, other.y, 12, '#ffe066', 170, 0.44, 180, 4.4);
            addPopup(other.x, other.y - 16, `+${comboPts}`, '#ffe066', 17);
          }
        }
      } else if (e.stunTimer > 0) {
        e.stunTimer = Math.max(0, e.stunTimer - dt);
        // Gently bob/daze while stunned instead of patrolling or swooping!
        if (e.type === 'grackle') {
          e.phase += dt * 4.5;
          e.y += Math.sin(e.phase) * 0.45;
        }
      } else if (e.type === 'grackle') {
        e.x += e.dir * e.speed * dt;
        e.phase += dt * 3.2;
        e.y = e.startY + Math.sin(e.phase) * e.amp;
        if (e.x < e.startX - e.range) { e.x = e.startX - e.range; e.dir = 1; }
        if (e.x > e.startX + e.range) { e.x = e.startX + e.range; e.dir = -1; }
      } else {
        // Ground patrollers: squirrel & raccoon (ledge-aware!)
        e.x += e.vx * dt;
        const feetRow = Math.floor((e.y + e.h / 2 + 2) / TILE);
        const dir = Math.sign(e.vx) || 1;
        const aheadCol = Math.floor((e.x + dir * (e.w * 0.55)) / TILE);
        const wallAhead = isSolidAt(aheadCol, Math.floor(e.y / TILE));
        const floorAhead = isSolidAt(aheadCol, feetRow);
        if (wallAhead || !floorAhead || e.x < e.minX + 16 || e.x > e.maxX - 16) {
          e.vx = -e.vx;
          e.x += Math.sign(e.vx) * 2;
        }
      }

      // Check player-enemy interaction
      const ex = e.x - e.w / 2;
      const ey = e.y - e.h / 2;
      const crouchTop = player.isCrouching ? Math.round(player.h * 0.44) : 0;
      const plopPad = player.isPlopping ? 10 : 0;
      if (rectOverlap(player.x + 2 - plopPad, player.y + 2 + crouchTop, player.w - 4 + plopPad * 2, player.h - 2 - crouchTop, ex + 2, ey + 2, e.w - 4, e.h - 4)) {
        const starHit = (player.ouuuhTimer || 0) > 0;
        const fallingOnto = player.isPlopping || (player.vy > 0 && (player.y + player.h - player.vy * dt) <= ey + e.h * 0.62);
        if (starHit) {
          e.alive = false;
          e.squashTimer = 0.45;
          stompsThisLevel += 1;
          const pts = (e.type === 'raccoon' ? 200 : e.type === 'grackle' ? 150 : 100) + 50;
          score += pts;
          sfx.stomp();
          cam.shake = 5;
          spawnParticles(e.x, e.y, 14, '#ffe066', 180, 0.48, 160, 4.8);
          addPopup(e.x, e.y - 16, `+${pts}`, '#ffe066', 17);
        } else if (e.type === 'armadillo' && e.armState === 'shell') {
          // Push / kick the curled armadillo ball to bowl into enemies!
          const kickDir = (player.x + player.w / 2 <= e.x) ? 1 : -1;
          e.armState = 'rolling';
          e.vx = kickDir * 440;
          e.combo = 0;
          e.shellGrace = 0.28;
          if (fallingOnto) player.vy = PHYSICS.stompBounce * 0.85;
          sfx.stomp();
          spawnParticles(e.x, e.y, 8, '#e6d2b3', 130, 0.35, 160, 3.8);
          addPopup(e.x, e.y - 14, 'ROLL!', '#ffe082', 14);
        } else if (e.type === 'armadillo' && e.armState === 'rolling') {
          if (fallingOnto && e.shellGrace <= 0) {
            // Stomp a rolling armadillo to stop it neatly back into a ball
            e.armState = 'shell';
            e.vx = 0;
            e.shellGrace = 0.25;
            player.vy = PHYSICS.stompBounce;
            sfx.stomp();
          } else if (e.shellGrace <= 0 && (!e.stunTimer || e.stunTimer <= 0)) {
            damagePlayer(false);
          }
        } else if (fallingOnto) {
          if (e.type === 'armadillo' && e.armState === 'walk') {
            // Stomp curls the armadillo into a pushable ball!
            e.armState = 'shell';
            e.vx = 0;
            e.shellGrace = 0.28;
            player.vy = inputJump ? PHYSICS.stompHighBounce : PHYSICS.stompBounce;
            player.usedDoubleJump = false;
            player.isPlopping = false;
            player.flutterTime = ch.flutterDuration;
            sfx.stomp();
            cam.shake = 4;
            spawnParticles(e.x, e.y, 8, '#d9c5a3', 120, 0.35, 160, 3.8);
            addPopup(e.x, e.y - 14, 'CURLED!', '#fff2c2', 14);
          } else {
            const wasPlop = player.isPlopping;
            player.isPlopping = false;
            e.alive = false;
            e.squashTimer = 0.45;
            stompsThisLevel += 1;
            const basePts = e.type === 'raccoon' ? 200 : e.type === 'grackle' ? 150 : 100;
            const pts = wasPlop ? basePts * 2 : basePts;
            score += pts;
            player.vy = wasPlop ? PHYSICS.stompHighBounce : (inputJump ? PHYSICS.stompHighBounce : PHYSICS.stompBounce);
            player.usedDoubleJump = false;
            player.flutterTime = ch.flutterDuration;
            if (wasPlop) sfx.plopLand();
            sfx.stomp();
            cam.shake = wasPlop ? 7.5 : 4.5;
            spawnParticles(e.x, e.y, wasPlop ? 16 : 10, '#fff4d6', wasPlop ? 200 : 140, 0.48, 220, wasPlop ? 5.2 : 4.5);
            addPopup(e.x, e.y - 16, wasPlop ? `PLOP! +${pts}` : `+${pts}`, wasPlop ? '#ffe066' : '#ffffff', wasPlop ? 18 : 16);
          }
        } else if (!e.stunTimer || e.stunTimer <= 0) {
          damagePlayer(false);
        }
      }
    }

    // 9. Goal (Chicken Coop!)
    if (rectOverlap(player.x, player.y, player.w, player.h, level.goal.x + 12, level.goal.y - 24, 72, 104)) {
      player.winPose = true;
      sfx.stopMusic();
      sfx.clear();
      spawnParticles(level.goal.x + 48, level.goal.y, 26, '#ffea70', 210, 0.9, 140, 5.5);
      showLevelClear();
      return;
    }

    // 10. Particles, Popups & Ambient
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.life -= dt;
      if (p.life <= 0) { popups.splice(i, 1); continue; }
      p.y += p.vy * dt;
      p.vy *= 0.94;
    }

    updateAmbient(dt);

    // 11. Smooth Horizontal & Vertical Camera with Look-Ahead & Up/Down Peek!
    player.isLookingUp = player.grounded && inputUp && !inputDown && Math.abs(player.vx) < 25;
    if (player.isLookingUp) {
      player.lookUpHold = (player.lookUpHold || 0) + dt;
      player.lookDownHold = 0;
    } else if (player.isCrouching) {
      player.lookDownHold = (player.lookDownHold || 0) + dt;
      player.lookUpHold = 0;
    } else {
      player.lookUpHold = 0;
      player.lookDownHold = 0;
    }
    const desiredLookY = player.lookUpHold >= 0.25 ? -145 : player.lookDownHold >= 0.42 ? 155 : 0;
    cam.lookOffsetY = (cam.lookOffsetY || 0) + (desiredLookY - (cam.lookOffsetY || 0)) * Math.min(1, dt * 5.0);

    const lookAheadX = player.facing * 75;
    const targetX = player.x + player.w / 2 + lookAheadX - VW * 0.46;
    const targetY = player.y + player.h / 2 - VH * 0.56 + cam.lookOffsetY;
    cam.x += (targetX - cam.x) * Math.min(1, dt * 6.5);
    cam.y += (targetY - cam.y) * Math.min(1, dt * 5.2);
    cam.x = Math.max(0, Math.min(level.width - VW, cam.x));
    cam.y = Math.max(0, Math.min(level.height - VH, cam.y));
  }

  function updateAmbient(dt) {
    for (const a of ambient) {
      a.phase += dt * 1.8;
      a.x += (a.vx + Math.sin(a.phase) * 18) * dt;
      a.y += a.vy * dt;
      if (level && level.theme.ambientType === 'fireflies') {
        a.y += Math.cos(a.phase * 1.3) * 14 * dt - a.vy * dt;
      }
      if (a.x < -20) a.x = VW + 20;
      if (a.x > VW + 20) a.x = -20;
      if (a.y > VH + 20) a.y = -20;
      if (a.y < -20) a.y = VH + 20;
    }
  }

  function updateOverworldMap(dt) {
    if (mapState.unlockFlashTimer > 0) {
      mapState.unlockFlashTimer = Math.max(0, mapState.unlockFlashTimer - dt);
    }

    if (mapState.walking && mapState.walkFrom && mapState.walkTo) {
      mapState.walkT += dt * 1.45;
      mapState.hopPhase += dt * 18;
      if (mapState.walkT >= 1) {
        mapState.walkT = 1;
        mapState.walking = false;
        mapState.currentNode = mapState.targetNode;
        mapState.walkerX = mapState.walkTo.x;
        mapState.walkerY = mapState.walkTo.y;
        mapState.hopPhase = 0;
        sfx.pecan();
      } else {
        const ctrl = getPathControl(mapState.walkFrom, mapState.walkTo);
        const pos = evalQuad(mapState.walkFrom, ctrl, mapState.walkTo, mapState.walkT);
        mapState.facing = pos.x >= mapState.walkerX ? 1 : -1;
        mapState.walkerX = pos.x;
        mapState.walkerY = pos.y;
      }
    } else {
      mapState.hopPhase = 0;
    }

    // Update floating map popups (e.g., LOCKED)
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.life -= dt;
      if (p.life <= 0) { popups.splice(i, 1); continue; }
      p.y += p.vy * dt;
      p.vy *= 0.94;
    }

    // Smooth horizontal & vertical scrolling camera following the chicken
    const targetCamX = Math.max(0, Math.min(MAP_W - VW, mapState.walkerX - VW * 0.5));
    const targetCamY = Math.max(0, Math.min(MAP_H - VH, mapState.walkerY - VH * 0.52));
    mapState.camX += (targetCamX - mapState.camX) * Math.min(1, dt * 6.5);
    mapState.camY += (targetCamY - mapState.camY) * Math.min(1, dt * 6.5);
  }

  // =========================================================================
  // 8. RENDERING (Crisp, Expressive Backyard Art)
  // =========================================================================
  function drawChickenPreviews() {
    const sc = document.getElementById('preview-salt');
    const pc = document.getElementById('preview-pepper');
    const nc = document.getElementById('preview-nutmeg');
    const gc = document.getElementById('preview-ginger');
    const pqc = document.getElementById('preview-piquin');
    if (sc) {
      const sctx = sc.getContext('2d');
      sctx.clearRect(0, 0, sc.width, sc.height);
      sctx.save();
      sctx.translate(22, 12);
      sctx.scale(1.38, 1.38);
      drawChicken({
        character: 'salt',
        x: 6, y: 12, w: 28, h: 34,
        vx: 0, facing: 1, grounded: true, runFrame: 0, isFluttering: false, invuln: 0
      }, sctx);
      sctx.restore();
    }
    if (pc) {
      const pctx = pc.getContext('2d');
      pctx.clearRect(0, 0, pc.width, pc.height);
      pctx.save();
      pctx.translate(24, 10);
      pctx.scale(1.36, 1.36);
      drawChicken({
        character: 'pepper',
        x: 6, y: 10, w: 25, h: 40,
        vx: 0, facing: 1, grounded: true, runFrame: 0, isFluttering: false, invuln: 0
      }, pctx);
      pctx.restore();
    }
    if (nc) {
      const nctx = nc.getContext('2d');
      nctx.clearRect(0, 0, nc.width, nc.height);
      nctx.save();
      nctx.translate(22, 11);
      nctx.scale(1.3, 1.3);
      drawChicken({
        character: 'nutmeg',
        x: 4, y: 11, w: 34, h: 38,
        vx: 0, facing: 1, grounded: true, runFrame: 0, isFluttering: false, isPlopping: false, invuln: 0
      }, nctx);
      nctx.restore();
    }
    if (gc) {
      const gctx = gc.getContext('2d');
      gctx.clearRect(0, 0, gc.width, gc.height);
      gctx.save();
      gctx.translate(22, 8);
      gctx.scale(1.16, 1.16);
      drawChicken({
        character: 'ginger',
        x: 4, y: 8, w: 36, h: 48,
        vx: 0, facing: 1, grounded: true, runFrame: 0, isFluttering: false, crowAnim: 0, invuln: 0
      }, gctx);
      gctx.restore();
    }
    if (pqc) {
      const pqctx = pqc.getContext('2d');
      pqctx.clearRect(0, 0, pqc.width, pqc.height);
      pqctx.save();
      pqctx.translate(24, 13);
      pqctx.scale(1.4, 1.4);
      drawChicken({
        character: 'piquin',
        x: 6, y: 12, w: 24, h: 33,
        vx: 0, facing: 1, grounded: true, runFrame: 0, isFluttering: false, invuln: 0
      }, pqctx);
      pqctx.restore();
    }
  }

  function render() {
    if (state === 'victory') {
      renderVictoryScene();
      presentFrame();
      return;
    }
    if (state === 'map' || state === 'title' || state === 'chicken') {
      renderOverworldMap(state === 'title');
      if (state === 'chicken') drawChickenPreviews();
      presentFrame();
      return;
    }
    if (!level) return;
    const t = level.theme;
    const xmasMix = getChristmasMix(cam.x + VW * 0.5);
    const lunarMix = getLunarMix(cam.x + VW * 0.5);

    // Guarantee a clean Canvas2D state at the start of every frame
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    // 1. Sky Gradient (progressively transitions into Christmas Eve or Korean Lunar New Year night!)
    let skyTopCol = t.skyTop;
    let skyMidCol = t.skyMid;
    let skyBotCol = t.skyBottom;
    if (xmasMix > 0) {
      skyTopCol = lerpHex(t.skyTop, '#0a1636', xmasMix);
      skyMidCol = lerpHex(t.skyMid, '#193266', xmasMix);
      skyBotCol = lerpHex(t.skyBottom, '#3b2b5e', xmasMix);
    } else if (lunarMix > 0) {
      skyTopCol = lerpHex(t.skyTop, '#0b112e', lunarMix);
      skyMidCol = lerpHex(t.skyMid, '#201a4a', lunarMix);
      skyBotCol = lerpHex(t.skyBottom, '#5c2244', lunarMix);
    }
    const sky = ctx.createLinearGradient(0, 0, 0, VH);
    sky.addColorStop(0, skyTopCol);
    sky.addColorStop(0.55, skyMidCol);
    sky.addColorStop(1, skyBotCol);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VW, VH);

    // Stars at night OR fading in during Christmas / Seollal twilight
    const starAlpha = t.isNight ? 1 : Math.max(xmasMix, lunarMix);
    if (starAlpha > 0.02) {
      ctx.fillStyle = '#fff9d6';
      for (let i = 0; i < 52; i++) {
        const sx = (i * 173.7 + 40) % VW;
        const sy = (i * 67.3 + 16) % (VH * 0.56);
        const tw = 0.45 + 0.55 * Math.sin(time * 2.5 + i);
        ctx.globalAlpha = tw * starAlpha;
        ctx.fillRect(sx, sy, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 3 : 2);
      }
      ctx.globalAlpha = 1;
    }

    // Magical Northern Lights & Santa Sleigh (Christmas) OR Floating Wish Lanterns & Fireworks (Seollal)!
    if (xmasMix > 0.12) {
      drawChristmasSkyMagic(xmasMix);
    }
    if (lunarMix > 0.12) {
      drawLunarSkyMagic(lunarMix);
    }

    // Sun / Crescent Moon / Radiant Christmas Eve Moon / Seollal Full Moon (Boreumdal)
    const nightMix = Math.max(xmasMix, lunarMix);
    const sunX = t.isNight ? 770 : (nightMix > 0 ? 185 + nightMix * 565 : 185);
    const sunY = t.isNight ? 96 : (102 - nightMix * 12);
    ctx.fillStyle = nightMix > 0.25 ? `rgba(255, 240, 175, ${0.22 + nightMix * 0.18})` : t.sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 72 + nightMix * 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = nightMix > 0.25 ? lerpHex(t.sunColor, '#fff6cc', nightMix) : t.sunColor;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 36 - xmasMix * 4 + lunarMix * 4, 0, Math.PI * 2);
    ctx.fill();
    if (t.isNight) {
      ctx.fillStyle = t.skyTop;
      ctx.beginPath();
      ctx.arc(sunX + 12, sunY - 6, 30, 0, Math.PI * 2);
      ctx.fill();
    } else if (xmasMix > 0.25) {
      // Radiant Christmas Star shimmer rays beside the moon
      const starX = 215;
      const starY = 86;
      const pulse = 0.85 + 0.15 * Math.sin(time * 3.4);
      ctx.save();
      ctx.globalAlpha = Math.min(1, (xmasMix - 0.25) / 0.55);
      ctx.fillStyle = 'rgba(255, 240, 160, 0.24)';
      ctx.beginPath();
      ctx.arc(starX, starY, 34 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.moveTo(starX, starY - 26 * pulse);
      ctx.lineTo(starX + 4, starY - 4);
      ctx.lineTo(starX + 26 * pulse, starY);
      ctx.lineTo(starX + 4, starY + 4);
      ctx.lineTo(starX, starY + 26 * pulse);
      ctx.lineTo(starX - 4, starY + 4);
      ctx.lineTo(starX - 26 * pulse, starY);
      ctx.lineTo(starX - 4, starY - 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (lunarMix > 0.4) {
      // Subtle full-moon lunar craters for Seollal Boreumdal!
      ctx.save();
      ctx.globalAlpha = Math.min(0.22, (lunarMix - 0.4) * 0.36);
      ctx.fillStyle = '#d9b977';
      ctx.beginPath();
      ctx.arc(sunX - 11, sunY - 7, 8, 0, Math.PI * 2);
      ctx.arc(sunX + 9, sunY + 6, 10, 0, Math.PI * 2);
      ctx.arc(sunX - 4, sunY + 13, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Drifting Clouds (parallax 0.14)
    ctx.fillStyle = xmasMix > 0
      ? `rgba(215, 228, 255, ${0.92 - xmasMix * 0.62})`
      : lunarMix > 0
        ? `rgba(245, 200, 218, ${0.92 - lunarMix * 0.64})`
        : t.cloudColor;
    for (let i = 0; i < 8; i++) {
      const cx = ((i * 220 + time * 12 - cam.x * 0.14) % (VW + 240) + (VW + 240)) % (VW + 240) - 120;
      const cy = 65 + (i % 3) * 52;
      drawCloud(cx, cy, 0.8 + (i % 3) * 0.2);
    }

    // Distant Hills / Skyline Parallax
    drawParallaxBackdrop(t, xmasMix, lunarMix);

    // Apply Camera + subtle screen shake
    const sx = cam.shake ? (Math.random() - 0.5) * cam.shake : 0;
    const sy = cam.shake ? (Math.random() - 0.5) * cam.shake : 0;
    ctx.save();
    ctx.translate(-Math.round(cam.x + sx), -Math.round(cam.y + sy));

    // Visible tile range
    const c0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
    const c1 = Math.min(level.cols - 1, Math.ceil((cam.x + VW) / TILE) + 1);
    const r0 = Math.max(0, Math.floor(cam.y / TILE) - 1);
    const r1 = Math.min(level.rows - 1, Math.ceil((cam.y + VH) / TILE) + 1);

    // Custom Background Christmas Props (gingerbread houses, big trees, streetlamps, candy canes, snowmen)
    if (level.props && level.props.length > 0) {
      drawChristmasProps('back');
    }

    // Solid Terrain Tiles (direct crisp draw of only visible tiles, with batched grass/snow arcs)
    const isRooftop = t.id === 'rooftop';
    const hasXmas = !!level.christmasRange;
    const hasLunar = !!level.lunarRange;
    const grassBumps = [];
    const lunarGrassBumps = [];
    for (let r = r0; r <= r1; r++) {
      const row = level.grid[r];
      const y = r * TILE;
      for (let c = c0; c <= c1; c++) {
        if (row[c] !== 1) continue;
        const x = c * TILE;
        const exposedTop = r === 0 || level.grid[r - 1][c] === 0;
        const localXmas = hasXmas ? getChristmasMix(x) : 0;
        const localLunar = hasLunar ? getLunarMix(x) : 0;
        if (localXmas > 0.35) {
          ctx.fillStyle = ((c + r) & 1) === 0 ? '#5c3c4c' : '#462c3b';
        } else if (localLunar > 0.35) {
          // Warm Korean courtyard stonewall (doldam) bricks in Seollal festival zone
          ctx.fillStyle = ((c + r) & 1) === 0 ? '#69535c' : '#523e48';
        } else {
          ctx.fillStyle = ((c + r) & 1) === 0 ? t.groundBody : t.groundDark;
        }
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = localXmas > 0.35 ? '#7a5264' : localLunar > 0.35 ? '#856b74' : t.groundSpeck;
        ctx.fillRect(x + 6, y + 10, 6, 5);
        ctx.fillRect(x + 24, y + 22, 8, 6);
        if (isRooftop || localLunar > 0.35) {
          ctx.strokeStyle = localLunar > 0.35 ? 'rgba(255,215,170,0.14)' : 'rgba(0,0,0,0.22)';
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, TILE, TILE / 2);
          ctx.strokeRect(x, y + TILE / 2, TILE, TILE / 2);
        }
        if (exposedTop) {
          if (localLunar > 0.35) {
            // Traditional dark slate giwa stone coping with crimson trim
            ctx.fillStyle = '#3a4254';
            ctx.fillRect(x, y, TILE, 11);
            ctx.fillStyle = '#606d85';
            ctx.fillRect(x, y, TILE, 3);
            ctx.fillStyle = '#c42b38';
            ctx.fillRect(x, y + 10, TILE, 3);
            lunarGrassBumps.push(x, y);
          } else {
            ctx.fillStyle = t.groundTop;
            ctx.fillRect(x, y, TILE, 12);
            ctx.fillStyle = t.groundTopHi;
            ctx.fillRect(x, y, TILE, 4);
            grassBumps.push(x, y);
          }
        }
      }
    }
    if (grassBumps.length > 0) {
      ctx.fillStyle = t.groundTop;
      ctx.beginPath();
      for (let i = 0; i < grassBumps.length; i += 2) {
        const bx = grassBumps[i];
        const by = grassBumps[i + 1] + 11;
        for (let g = 0; g < 4; g++) {
          const gx = bx + 5 + g * 10;
          ctx.moveTo(gx + 5.5, by);
          ctx.arc(gx, by, 5.5, 0, Math.PI);
        }
      }
      ctx.fill();
      // Scattered fallen pink cherry petals on blossom meadow turf!
      if (t.id === 'blossom') {
        ctx.fillStyle = '#ffc4dc';
        for (let i = 0; i < grassBumps.length; i += 2) {
          const bx = grassBumps[i];
          const by = grassBumps[i + 1];
          const colIdx = Math.floor(bx / TILE);
          if (colIdx % 2 === 0) {
            ctx.fillRect(bx + 8 + (colIdx % 3) * 7, by + 3, 5, 3);
            ctx.fillRect(bx + 26 - (colIdx % 3) * 4, by + 6, 4, 2.5);
          }
        }
      }
    }
    if (lunarGrassBumps.length > 0) {
      // Subtle scalloped giwa roof-tile edge under stonewall coping
      ctx.fillStyle = '#2b3242';
      ctx.beginPath();
      for (let i = 0; i < lunarGrassBumps.length; i += 2) {
        const bx = lunarGrassBumps[i];
        const by = lunarGrassBumps[i + 1] + 11;
        for (let g = 0; g < 4; g++) {
          const gx = bx + 5 + g * 10;
          ctx.moveTo(gx + 5, by);
          ctx.arc(gx, by, 4.2, 0, Math.PI);
        }
      }
      ctx.fill();
    }

    // One-Way Platforms (branches / deck rails / festive Christmas OR Korean Hanok Dancheong bridges!)
    const bulbPalette = ['#ff4d5a', '#ffd94a', '#4de880', '#5cd6ff'];
    for (const p of level.oneWays) {
      if (p.x + p.w < cam.x - 20 || p.x > cam.x + VW + 20) continue;
      const pXmas = hasXmas ? getChristmasMix(p.x + p.w * 0.5) : 0;
      const pLunar = hasLunar ? getLunarMix(p.x + p.w * 0.5) : 0;
      if (pXmas > 0.25) {
        // Festive Evergreen & Candy-Cane Bridge with twinkling string bulbs!
        ctx.fillStyle = '#1f5e3b';
        ctx.fillRect(p.x, p.y + 4, p.w, p.h - 1);
        ctx.fillStyle = '#fff9f2';
        ctx.fillRect(p.x - 2, p.y, p.w + 4, 7);
        // Peppermint crimson stripes across top trim
        ctx.fillStyle = '#d92b3a';
        for (let sx = p.x + 2; sx < p.x + p.w - 6; sx += 18) {
          ctx.fillRect(sx, p.y, 8, 7);
        }
        // Subtle snow sheen
        ctx.fillStyle = 'rgba(255,255,255,0.42)';
        ctx.fillRect(p.x, p.y, p.w, 2);
        // Hanging twinkling Christmas bulbs underneath
        if (pXmas > 0.45) {
          let bi = Math.floor(p.col + p.row);
          for (let lx = p.x + 14; lx < p.x + p.w - 10; lx += 24) {
            const col = bulbPalette[bi % bulbPalette.length];
            const glow = 0.65 + 0.35 * Math.sin(time * 4.5 + bi * 1.3);
            ctx.fillStyle = col;
            ctx.globalAlpha = glow * 0.32;
            ctx.beginPath();
            ctx.arc(lx, p.y + 15, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(lx, p.y + 15, 3, 0, Math.PI * 2);
            ctx.fill();
            bi++;
          }
        }
      } else if (pLunar > 0.25) {
        // Korean Hanok Pavilion Dancheong Bridge with upturned dark-slate eaves & hanging red lanterns!
        ctx.fillStyle = '#9e1c28';
        ctx.fillRect(p.x, p.y + 5, p.w, p.h - 1);
        // Dancheong jade-green & gold accent band
        ctx.fillStyle = '#26786b';
        ctx.fillRect(p.x + 2, p.y + 6, p.w - 4, 4);
        ctx.fillStyle = '#f5c74c';
        ctx.fillRect(p.x, p.y + 10, p.w, 2);
        // Curved giwa tiled top edge with subtly upturned ends
        ctx.fillStyle = '#363f52';
        ctx.beginPath();
        ctx.moveTo(p.x - 7, p.y - 2);
        ctx.quadraticCurveTo(p.x - 1, p.y + 2, p.x + 6, p.y);
        ctx.lineTo(p.x + p.w - 6, p.y);
        ctx.quadraticCurveTo(p.x + p.w + 1, p.y + 2, p.x + p.w + 7, p.y - 2);
        ctx.lineTo(p.x + p.w + 3, p.y + 6);
        ctx.lineTo(p.x - 3, p.y + 6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#62708c';
        ctx.fillRect(p.x + 2, p.y, p.w - 4, 2);
        // Hanging glowing red silk lanterns underneath!
        if (pLunar > 0.4) {
          let li = Math.floor(p.col + p.row);
          for (let lx = p.x + 22; lx < p.x + p.w - 14; lx += 44) {
            const sway = Math.sin(time * 2.6 + li * 1.1) * 1.8;
            const ly = p.y + 20;
            const pulse = 0.85 + 0.15 * Math.sin(time * 3.8 + li);
            ctx.strokeStyle = '#d9a43b';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(lx, p.y + 12);
            ctx.lineTo(lx + sway, ly - 5);
            ctx.stroke();
            ctx.fillStyle = `rgba(255, 86, 72, ${0.28 * pulse})`;
            ctx.beginPath();
            ctx.arc(lx + sway, ly, 11, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#e02434';
            ctx.beginPath();
            ctx.ellipse(lx + sway, ly, 5.5, 6.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffd95e';
            ctx.fillRect(lx + sway - 3, ly - 7, 6, 2);
            ctx.fillRect(lx + sway - 3, ly + 5, 6, 2);
            ctx.fillRect(lx + sway - 1, ly + 7, 2, 4);
            li++;
          }
        }
      } else {
        ctx.fillStyle = t.oneWayBottom;
        ctx.fillRect(p.x, p.y + 4, p.w, p.h - 2);
        ctx.fillStyle = t.oneWayTop;
        ctx.fillRect(p.x - 2, p.y, p.w + 4, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(p.x, p.y + 1, p.w, 2);
        ctx.fillStyle = '#3a2414';
        ctx.fillRect(p.x + 8, p.y + 4, 3, 3);
        ctx.fillRect(p.x + p.w - 11, p.y + 4, 3, 3);
      }
    }

    // Moving Platforms (Christmas Sleighs OR Korean Seollal Crimson Lantern Gondolas!)
    for (const m of level.moving) {
      if (m.x + m.w < cam.x - 40 || m.x > cam.x + VW + 40) continue;
      const mXmas = hasXmas ? getChristmasMix(m.x + m.w * 0.5) : 0;
      const mLunar = hasLunar ? getLunarMix(m.x + m.w * 0.5) : 0;
      if (mXmas > 0.25) {
        // Golden sleigh runners
        ctx.strokeStyle = '#f5c542';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x - 6, m.y + 14);
        ctx.quadraticCurveTo(m.x - 10, m.y + 8, m.x - 4, m.y + 4);
        ctx.moveTo(m.x - 4, m.y + 16);
        ctx.lineTo(m.x + m.w + 4, m.y + 16);
        ctx.quadraticCurveTo(m.x + m.w + 10, m.y + 12, m.x + m.w + 6, m.y + 4);
        ctx.stroke();
        // Crimson & gold sleigh body
        ctx.fillStyle = '#b81d2c';
        ctx.fillRect(m.x, m.y + 2, m.w, m.h - 1);
        ctx.fillStyle = '#f8d264';
        ctx.fillRect(m.x - 2, m.y, m.w + 4, 5);
        ctx.fillStyle = '#fff5cc';
        ctx.fillRect(m.x + 4, m.y + 1, m.w - 8, 2);
        // Holly berries in center
        const midX = m.x + m.w * 0.5;
        ctx.fillStyle = '#2c8a4b';
        ctx.beginPath();
        ctx.ellipse(midX - 6, m.y + 9, 5, 2.5, -0.3, 0, Math.PI * 2);
        ctx.ellipse(midX + 6, m.y + 9, 5, 2.5, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff4d5a';
        ctx.beginPath();
        ctx.arc(midX, m.y + 9, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (mLunar > 0.25) {
        // Ornate Crimson & Gold Seollal Lantern Ferry with upturned wooden prows & twin hanging red lanterns
        ctx.fillStyle = '#a81927';
        ctx.fillRect(m.x, m.y + 3, m.w, m.h - 1);
        ctx.fillStyle = '#237568';
        ctx.fillRect(m.x + 6, m.y + 6, m.w - 12, 4);
        ctx.fillStyle = '#f7ca4d';
        ctx.beginPath();
        ctx.moveTo(m.x - 8, m.y - 3);
        ctx.quadraticCurveTo(m.x - 2, m.y + 3, m.x + 5, m.y);
        ctx.lineTo(m.x + m.w - 5, m.y);
        ctx.quadraticCurveTo(m.x + m.w + 2, m.y + 3, m.x + m.w + 8, m.y - 3);
        ctx.lineTo(m.x + m.w + 4, m.y + 5);
        ctx.lineTo(m.x - 4, m.y + 5);
        ctx.closePath();
        ctx.fill();
        // Twin hanging mini red lanterns on each end
        for (const lx of [m.x + 8, m.x + m.w - 8]) {
          ctx.fillStyle = 'rgba(255, 86, 72, 0.32)';
          ctx.beginPath();
          ctx.arc(lx, m.y + 20, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e02434';
          ctx.beginPath();
          ctx.ellipse(lx, m.y + 20, 4.5, 5.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffd95e';
          ctx.fillRect(lx - 2.5, m.y + 14, 5, 2);
          ctx.fillRect(lx - 2.5, m.y + 24, 5, 2);
        }
      } else {
        ctx.fillStyle = '#4f331d';
        ctx.fillRect(m.x, m.y + 4, m.w, m.h - 2);
        ctx.fillStyle = '#d99a4e';
        ctx.fillRect(m.x - 2, m.y, m.w + 4, 7);
        ctx.fillStyle = '#ffe2a6';
        ctx.fillRect(m.x + 4, m.y + 1, m.w - 8, 2);
        ctx.fillStyle = '#3b2412';
        ctx.beginPath();
        ctx.arc(m.x + 10, m.y + 8, 3, 0, Math.PI * 2);
        ctx.arc(m.x + m.w - 10, m.y + 8, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Hazards (brambles / icicle spikes)
    for (const h of level.hazards) {
      if (h.x + h.w < cam.x - 20 || h.x > cam.x + VW + 20) continue;
      const spikes = Math.max(2, Math.floor(h.w / 16));
      for (let i = 0; i < spikes; i++) {
        const bx = h.x + i * (h.w / spikes);
        const bw = h.w / spikes;
        if (t.hazardType === 'spikes') {
          ctx.fillStyle = t.id === 'winter' ? '#cdeeff' : '#b9c2d1';
          ctx.beginPath();
          ctx.moveTo(bx + 1, h.y + h.h);
          ctx.lineTo(bx + bw / 2, h.y - 2);
          ctx.lineTo(bx + bw - 1, h.y + h.h);
          ctx.fill();
        } else {
          ctx.fillStyle = '#385723';
          ctx.beginPath();
          ctx.moveTo(bx, h.y + h.h);
          ctx.lineTo(bx + bw / 2, h.y - 2);
          ctx.lineTo(bx + bw, h.y + h.h);
          ctx.fill();
          ctx.fillStyle = '#d93829';
          ctx.beginPath();
          ctx.arc(bx + bw / 2, h.y + 11, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Slippery Ice Patches (shimmering glazed blue caps)
    if (level.ice) {
      for (const ic of level.ice) {
        if (ic.x + ic.w < cam.x - 20 || ic.x > cam.x + VW + 20) continue;
        ctx.fillStyle = 'rgba(155, 228, 255, 0.85)';
        ctx.fillRect(ic.x, ic.y, ic.w, ic.h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.fillRect(ic.x + 2, ic.y, ic.w - 4, 3);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        for (let sx = ic.x + 12; sx < ic.x + ic.w - 16; sx += 38) {
          ctx.beginPath();
          ctx.moveTo(sx, ic.y + ic.h);
          ctx.lineTo(sx + 8, ic.y);
          ctx.lineTo(sx + 16, ic.y);
          ctx.lineTo(sx + 8, ic.y + ic.h);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Surprise Coop Blocks (Festive Gift Blocks in Christmas zone OR Lucky Red & Gold Seollal Blocks!)
    for (const b of level.blocks) {
      if (b.x + b.w < cam.x - 20 || b.x > cam.x + VW + 20) continue;
      const by = b.y + b.bumpY;
      const bXmas = hasXmas ? getChristmasMix(b.x) : 0;
      const bLunar = hasLunar ? getLunarMix(b.x) : 0;
      if (bXmas > 0.25 && !b.used) {
        ctx.fillStyle = b.reward === 'cola' ? '#1f7a44' : '#cc2233';
        ctx.beginPath();
        ctx.roundRect(b.x + 1, by + 1, b.w - 2, b.h - 2, 6);
        ctx.fill();
        // Golden gift ribbon cross
        ctx.fillStyle = '#ffd64d';
        ctx.fillRect(b.x + b.w / 2 - 4, by + 2, 8, b.h - 4);
        ctx.fillRect(b.x + 2, by + b.h / 2 - 4, b.w - 4, 8);
        // Little ribbon bow on top
        ctx.strokeStyle = '#ffd64d';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(b.x + b.w / 2 - 6, by - 2, 5, 3, -0.35, 0, Math.PI * 2);
        ctx.ellipse(b.x + b.w / 2 + 6, by - 2, 5, 3, 0.35, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#3a2414';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(b.x + 1, by + 1, b.w - 2, b.h - 2, 6);
        ctx.stroke();
        ctx.fillStyle = '#2a1d14';
        ctx.font = '900 20px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.reward === 'cola' ? '★' : '?', b.x + b.w / 2, by + b.h / 2 + 1);
      } else if (bLunar > 0.25 && !b.used) {
        // Lucky Crimson/Jade Seollal Silk Block with golden brocade frame & knot!
        ctx.fillStyle = b.reward === 'cola' ? '#1f7a68' : '#c91f30';
        ctx.beginPath();
        ctx.roundRect(b.x + 1, by + 1, b.w - 2, b.h - 2, 6);
        ctx.fill();
        ctx.strokeStyle = '#ffd659';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(b.x + 5, by + 5, b.w - 10, b.h - 10);
        // Corner gold dots
        ctx.fillStyle = '#ffd659';
        for (const [dx, dy] of [[6, 6], [b.w - 6, 6], [6, b.h - 6], [b.w - 6, b.h - 6]]) {
          ctx.beginPath();
          ctx.arc(b.x + dx, by + dy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = '#381519';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(b.x + 1, by + 1, b.w - 2, b.h - 2, 6);
        ctx.stroke();
        ctx.fillStyle = '#fff5c4';
        ctx.font = '900 21px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.reward === 'cola' ? '★' : '?', b.x + b.w / 2, by + b.h / 2 + 1);
      } else {
        ctx.fillStyle = b.used ? '#8c7560' : '#f2aa2c';
        ctx.beginPath();
        ctx.roundRect(b.x + 1, by + 1, b.w - 2, b.h - 2, 6);
        ctx.fill();
        ctx.strokeStyle = '#3a2414';
        ctx.lineWidth = 3;
        ctx.stroke();
        if (!b.used) {
          ctx.fillStyle = '#fff8dc';
          ctx.font = '900 22px "Trebuchet MS", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.reward === 'cola' ? '★' : '?', b.x + b.w / 2, by + b.h / 2 + 1);
        }
      }
    }

    // Foreground/Mid Christmas Props (presents, garlands, North Pole signposts)
    if (level.props && level.props.length > 0) {
      drawChristmasProps('mid');
    }

    // Checkpoint Mailboxes
    if (level.checkpoints) {
      for (const cp of level.checkpoints) {
        if (cp.x < cam.x - 60 || cp.x > cam.x + VW + 60) continue;
        drawCheckpoint(cp);
      }
    }

    // Goal Chicken Coop
    drawCoopGoal(level.goal.x, level.goal.y);

    // Collectibles: Pecans & Cola Bottles
    for (const item of level.items) {
      if (item.collected) continue;
      if (item.x < cam.x - 40 || item.x > cam.x + VW + 40) continue;
      if (item.type === 'cola') drawColaBottle(item.x, item.y);
      else drawPecan(item.x, item.y);
    }

    // Enemies
    for (const e of level.enemies) {
      if (!e.alive && e.squashTimer <= 0) continue;
      if (e.x < cam.x - 60 || e.x > cam.x + VW + 60) continue;
      if (e.type === 'squirrel') drawSquirrel(e);
      else if (e.type === 'grackle') drawGrackle(e);
      else if (e.type === 'raccoon') drawRaccoon(e);
      else if (e.type === 'armadillo') drawArmadillo(e);
      if (e.alive && e.isFestive && !(e.type === 'armadillo' && e.armState !== 'walk')) {
        drawTinySantaHat(e);
      }
      if (e.alive && e.stunTimer > 0) {
        // Spinning golden dazed stars overhead!
        const sy = e.y - e.h / 2 - 12;
        for (let s = 0; s < 3; s++) {
          const ang = time * 5.2 + (s * Math.PI * 2) / 3;
          const sx = e.x + Math.cos(ang) * 14;
          const sOffY = sy + Math.sin(ang) * 4;
          ctx.fillStyle = s % 2 === 0 ? '#ffe066' : '#fff7c2';
          ctx.strokeStyle = '#6b4714';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(sx, sOffY, 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // Expanding golden crow sound-wave rings
    for (const w of crowWaves) {
      const alpha = Math.max(0, w.life / w.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.78;
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 6 * alpha + 1.5;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Player (Salt, Pepper, Nutmeg, Ginger, or Piquin!) with crouch squash
    if (player.isCrouching) {
      const fx = player.x + player.w / 2;
      const fy = player.y + player.h;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1.12, 0.72);
      ctx.translate(-fx, -fy);
      drawChicken(player);
      ctx.restore();
    } else {
      drawChicken(player);
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Pop-up Score Text
    ctx.textAlign = 'center';
    for (const p of popups) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.font = `900 ${p.size}px "Trebuchet MS", sans-serif`;
      ctx.strokeStyle = '#2a1d14';
      ctx.lineWidth = 4;
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Ambient Foreground Particles (dandelion seeds / autumn leaves / fireflies / snow + golden Christmas sparkles)
    for (let ai = 0; ai < ambient.length; ai++) {
      const a = ambient[ai];
      if (t.ambientType === 'leaves') {
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(a.phase);
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, a.size * 1.3, a.size * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (t.ambientType === 'fireflies') {
        const glow = 0.4 + 0.6 * Math.sin(a.phase * 2.2);
        ctx.fillStyle = `rgba(255, 244, 140, ${glow})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
      } else if (t.ambientType === 'snow') {
        if (xmasMix > 0.35 && ai % 4 === 0) {
          const tw = 0.55 + 0.45 * Math.sin(time * 4 + ai);
          ctx.fillStyle = `rgba(255, 232, 130, ${tw * xmasMix})`;
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.size * 0.92, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.size * 0.78, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (t.ambientType === 'petals') {
        if (lunarMix > 0.35 && ai % 4 === 0) {
          // Warm golden festival embers drifting in the Seollal night!
          const tw = 0.55 + 0.45 * Math.sin(time * 4.2 + ai);
          ctx.fillStyle = `rgba(255, 218, 118, ${tw * lunarMix})`;
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.size * 0.9, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Delicate tumbling pink & blush cherry blossom petals!
          ctx.save();
          ctx.translate(a.x, a.y);
          ctx.rotate(a.phase * 1.15);
          ctx.fillStyle = ai % 3 === 0 ? 'rgba(255, 240, 246, 0.9)' : ai % 2 === 0 ? 'rgba(255, 182, 212, 0.88)' : 'rgba(255, 148, 192, 0.85)';
          ctx.beginPath();
          ctx.ellipse(0, 0, a.size * 1.25, a.size * 0.68, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else if (t.ambientType === 'sand') {
        ctx.fillStyle = 'rgba(245, 210, 145, 0.65)';
        ctx.beginPath();
        ctx.ellipse(a.x, a.y, a.size * 1.4, a.size * 0.45, -0.1, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Draw crisp in-canvas HUD when playing / paused
    if (state === 'playing' || state === 'paused') drawHUD();
    presentFrame();
  }

  function lerpHex(hexA, hexB, t) {
    const k = Math.max(0, Math.min(1, t));
    const a = parseInt(hexA.slice(1), 16);
    const b = parseInt(hexB.slice(1), 16);
    const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * k);
    const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * k);
    const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * k);
    return `rgb(${r},${g},${bl})`;
  }

  function getChristmasMix(worldX) {
    if (!level || !level.christmasRange) return 0;
    const x0 = level.christmasRange[0] * TILE;
    const x1 = level.christmasRange[1] * TILE;
    if (worldX <= x0) return 0;
    if (worldX >= x1) return 1;
    const u = (worldX - x0) / Math.max(1, x1 - x0);
    return u * u * (3 - 2 * u); // smoothstep
  }

  function getLunarMix(worldX) {
    if (!level || !level.lunarRange) return 0;
    const x0 = level.lunarRange[0] * TILE;
    const x1 = level.lunarRange[1] * TILE;
    if (worldX <= x0) return 0;
    if (worldX >= x1) return 1;
    const u = (worldX - x0) / Math.max(1, x1 - x0);
    return u * u * (3 - 2 * u);
  }

  function drawLunarSkyMagic(lunarMix) {
    ctx.save();
    // Warm crimson-gold festival lantern glow along the lower horizon
    const horizAlpha = Math.min(0.32, lunarMix * 0.32);
    const hg = ctx.createLinearGradient(0, VH * 0.55, 0, VH);
    hg.addColorStop(0, 'rgba(210, 56, 78, 0)');
    hg.addColorStop(1, `rgba(218, 68, 72, ${horizAlpha})`);
    ctx.fillStyle = hg;
    ctx.fillRect(0, VH * 0.55, VW, VH * 0.45);

    // Floating glowing wish sky lanterns (Pungdeung / 풍등) rising gently across the night sky!
    const lanternAlpha = Math.min(1, (lunarMix - 0.12) / 0.55);
    const lanternCount = 12;
    for (let i = 0; i < lanternCount; i++) {
      const lx = (((i * 97 + 42 - cam.x * 0.08 + Math.sin(time * 0.65 + i * 1.7) * 26) % (VW + 80)) + (VW + 80)) % (VW + 80) - 40;
      const ly = VH - (((time * (14 + (i % 4) * 3.5) + i * 73) % (VH + 90))) + 35;
      const s = 0.65 + (i % 3) * 0.22;
      const glow = 0.8 + 0.2 * Math.sin(time * 4 + i * 2.1);
      ctx.globalAlpha = lanternAlpha * 0.26 * glow;
      ctx.fillStyle = '#ff9c54';
      ctx.beginPath();
      ctx.arc(lx, ly, 16 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = lanternAlpha * 0.9;
      ctx.fillStyle = i % 3 === 0 ? '#f03e47' : '#ff6b4a';
      ctx.beginPath();
      ctx.roundRect(lx - 5.5 * s, ly - 7 * s, 11 * s, 13 * s, [5 * s, 5 * s, 2 * s, 2 * s]);
      ctx.fill();
      ctx.fillStyle = '#fff0a8';
      ctx.beginPath();
      ctx.arc(lx, ly + 2.5 * s, 3 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Celebratory Seollal Fireworks Show — ramps up dramatically as you near the Hanok Coop finale!
    const goalDistTiles = level && level.goal ? Math.max(0, (level.goal.x - (cam.x + VW * 0.5)) / TILE) : 999;
    const finaleBoost = goalDistTiles < 60 ? Math.min(1, (60 - goalDistTiles) / 42) : 0;
    if (lunarMix > 0.42 || finaleBoost > 0.05) {
      const fwStrength = Math.max(Math.min(1, (lunarMix - 0.42) / 0.45) * 0.55, finaleBoost);
      const fwSlots = [
        { xFrac: 0.18, yFrac: 0.26, period: 3.1, offset: 0.2, colA: '#ff4258', colB: '#ffe066', rays: 14, r: 58, minBoost: 0.0 },
        { xFrac: 0.78, yFrac: 0.22, period: 3.4, offset: 1.5, colA: '#ffd84d', colB: '#fff6cc', rays: 16, r: 66, minBoost: 0.0 },
        { xFrac: 0.48, yFrac: 0.20, period: 2.8, offset: 0.9, colA: '#ff8cc6', colB: '#ffe6f2', rays: 14, r: 62, minBoost: 0.15 },
        { xFrac: 0.32, yFrac: 0.31, period: 2.6, offset: 2.1, colA: '#4ef2c2', colB: '#c2fff0', rays: 12, r: 52, minBoost: 0.3 },
        { xFrac: 0.64, yFrac: 0.27, period: 2.5, offset: 0.4, colA: '#ff5c4d', colB: '#ffd659', rays: 16, r: 70, minBoost: 0.35 },
        { xFrac: 0.86, yFrac: 0.34, period: 2.9, offset: 1.9, colA: '#ff70a6', colB: '#ffe066', rays: 14, r: 56, minBoost: 0.45 },
        { xFrac: 0.12, yFrac: 0.35, period: 2.4, offset: 1.1, colA: '#ffd94a', colB: '#ff4d5a', rays: 12, r: 54, minBoost: 0.55 },
        { xFrac: 0.55, yFrac: 0.16, period: 2.3, offset: 1.7, colA: '#ff3b4e', colB: '#fff5b8', rays: 18, r: 76, minBoost: 0.65 }
      ];
      for (let fi = 0; fi < fwSlots.length; fi++) {
        const fw = fwSlots[fi];
        if (finaleBoost < fw.minBoost && fw.minBoost > 0) continue;
        const cycle = (time + fw.offset) % fw.period;
        const cycleIdx = Math.floor((time + fw.offset) / fw.period);
        const phase = cycle / fw.period; // 0..0.24 rocket ascent, 0.24..0.86 bloom & sparkle
        const driftX = (((cycleIdx * 73 + fi * 41) % 90) - 45);
        const driftY = (((cycleIdx * 37 + fi * 29) % 44) - 22);
        const bx = fw.xFrac * VW + driftX;
        const by = fw.yFrac * VH + driftY;
        const slotAlpha = fw.minBoost > 0 ? Math.min(1, (finaleBoost - fw.minBoost) / 0.25 + 0.35) : fwStrength;

        if (phase < 0.22) {
          // Rising golden firework rocket trail
          const u = phase / 0.22;
          const ry = VH * 0.88 - (VH * 0.88 - by) * (1 - (1 - u) * (1 - u));
          ctx.strokeStyle = `rgba(255, 232, 150, ${0.7 * slotAlpha * (1 - u * 0.3)})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(bx, ry + 26);
          ctx.lineTo(bx, ry);
          ctx.stroke();
          ctx.fillStyle = `rgba(255, 250, 210, ${slotAlpha})`;
          ctx.beginPath();
          ctx.arc(bx, ry, 2.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (phase < 0.88) {
          // Blooming peony / chrysanthemum starburst with cascading gravity droop!
          const u = (phase - 0.22) / 0.66;
          const ease = 1 - Math.pow(1 - u, 2.6);
          const fade = u < 0.55 ? 1 : Math.max(0, 1 - (u - 0.55) / 0.45);
          const alpha = fade * slotAlpha;
          const droop = u * u * 26;

          // Center flash halo right on detonation
          if (u < 0.28) {
            ctx.fillStyle = `rgba(255, 248, 210, ${(1 - u / 0.28) * 0.45 * slotAlpha})`;
            ctx.beginPath();
            ctx.arc(bx, by, 18 + u * 48, 0, Math.PI * 2);
            ctx.fill();
          }

          // Outer spark rays + inner gold ring
          ctx.lineCap = 'round';
          for (let ri = 0; ri < fw.rays; ri++) {
            const ang = (ri / fw.rays) * Math.PI * 2 + (cycleIdx % 3) * 0.15;
            const dist = fw.r * ease;
            const tailDist = fw.r * Math.max(0, ease - 0.28);
            const sx = bx + Math.cos(ang) * dist;
            const sy = by + Math.sin(ang) * dist + droop;
            const tx = bx + Math.cos(ang) * tailDist;
            const ty = by + Math.sin(ang) * tailDist + droop * 0.65;
            ctx.strokeStyle = ri % 2 === 0 ? fw.colA : fw.colB;
            ctx.globalAlpha = alpha * 0.88;
            ctx.lineWidth = 2.4 * (1 - u * 0.45);
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(sx, sy);
            ctx.stroke();
            // Twinkling tip ember
            ctx.fillStyle = '#fff9e0';
            ctx.globalAlpha = alpha * (0.65 + 0.35 * Math.sin(time * 26 + ri * 2));
            ctx.beginPath();
            ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          // Inner sparkling core burst
          for (let ri = 0; ri < 8; ri++) {
            const ang = (ri / 8) * Math.PI * 2 + 0.2;
            const dist = fw.r * 0.46 * ease;
            const sx = bx + Math.cos(ang) * dist;
            const sy = by + Math.sin(ang) * dist + droop * 0.55;
            ctx.fillStyle = fw.colB;
            ctx.globalAlpha = alpha * 0.9;
            ctx.beginPath();
            ctx.arc(sx, sy, 2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
    }
    ctx.restore();
  }

  function drawChristmasSkyMagic(xmasMix) {
    ctx.save();
    // Shimmering Northern Lights (Aurora Borealis) flowing across the Christmas Eve sky
    const aurAlpha = Math.min(1, (xmasMix - 0.12) / 0.65);
    const bands = [
      { y: 122, amp: 24, freq: 0.0065, speed: 0.55, color: `rgba(74, 242, 168, ${0.22 * aurAlpha})`, h: 62 },
      { y: 152, amp: 18, freq: 0.0085, speed: -0.42, color: `rgba(110, 224, 255, ${0.18 * aurAlpha})`, h: 48 },
      { y: 98, amp: 20, freq: 0.0052, speed: 0.35, color: `rgba(255, 138, 212, ${0.14 * aurAlpha})`, h: 42 }
    ];
    for (const band of bands) {
      ctx.fillStyle = band.color;
      ctx.beginPath();
      ctx.moveTo(0, band.y + band.h);
      for (let x = 0; x <= VW; x += 32) {
        const y = band.y + Math.sin(x * band.freq + time * band.speed + cam.x * 0.0005) * band.amp;
        ctx.lineTo(x, y);
      }
      for (let x = VW; x >= 0; x -= 32) {
        const y = band.y + band.h + Math.cos(x * band.freq * 0.8 + time * band.speed) * (band.amp * 0.6);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Distant Santa's Sleigh & 3 Reindeer (with glowing Rudolph nose!) gliding across the starry sky!
    if (xmasMix > 0.55) {
      const sleighAlpha = Math.min(0.88, (xmasMix - 0.55) / 0.35);
      const sx = ((time * 26) % (VW + 360)) - 180;
      const sy = 128 + Math.sin(time * 1.1) * 14;
      ctx.globalAlpha = sleighAlpha;
      ctx.strokeStyle = 'rgba(255, 232, 150, 0.55)';
      ctx.lineWidth = 1.4;
      // Sleigh silhouette
      ctx.fillStyle = '#1b1026';
      ctx.beginPath();
      ctx.moveTo(sx - 28, sy + 6);
      ctx.lineTo(sx - 10, sy + 6);
      ctx.quadraticCurveTo(sx, sy + 6, sx + 4, sy - 4);
      ctx.lineTo(sx - 8, sy - 2);
      ctx.lineTo(sx - 12, sy - 9);
      ctx.lineTo(sx - 26, sy - 7);
      ctx.closePath();
      ctx.fill();
      // Santa hat dot & sack
      ctx.fillStyle = '#d92b3a';
      ctx.beginPath();
      ctx.arc(sx - 16, sy - 10, 4, 0, Math.PI * 2);
      ctx.fill();
      // Golden runner & reins
      ctx.beginPath();
      ctx.moveTo(sx - 30, sy + 9);
      ctx.lineTo(sx + 6, sy + 9);
      ctx.moveTo(sx + 2, sy - 2);
      ctx.lineTo(sx + 66, sy - 3);
      ctx.stroke();
      // 3 miniature flying reindeer
      ctx.fillStyle = '#1b1026';
      for (let r = 0; r < 3; r++) {
        const rx = sx + 24 + r * 20;
        const ry = sy - 1 + Math.sin(time * 5 + r * 1.4) * 3;
        ctx.fillRect(rx - 5, ry - 3, 10, 5);
        ctx.fillRect(rx + 3, ry - 7, 3, 5);
        // Antler flicker
        ctx.fillRect(rx + 4, ry - 10, 2, 3);
        if (r === 2) {
          // Rudolph's glowing red nose!
          ctx.fillStyle = 'rgba(255, 70, 70, 0.45)';
          ctx.beginPath();
          ctx.arc(rx + 8, ry - 5, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ff3844';
          ctx.beginPath();
          ctx.arc(rx + 8, ry - 5, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1b1026';
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawStar5(cx, cy, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawChristmasProps(layer) {
    const bulbCols = ['#ff4a57', '#ffe052', '#4be884', '#5ad4ff'];
    for (const pr of level.props) {
      const isBack =
        pr.type === 'christmasTree' || pr.type === 'gingerbreadHouse' || pr.type === 'lantern' ||
        pr.type === 'candyCane' || pr.type === 'snowman' ||
        pr.type === 'blossomTree' || pr.type === 'hanokHouse' || pr.type === 'hanokGate' ||
        pr.type === 'redLanternPost' || pr.type === 'fireworkLauncher';
      if ((layer === 'back') !== isBack) continue;

      if (pr.type === 'lanternGarland') {
        const x1 = pr.x1 * TILE + TILE * 0.5;
        const y1 = pr.y1 * TILE;
        const x2 = pr.x2 * TILE + TILE * 0.5;
        const y2 = pr.y2 * TILE;
        if (Math.max(x1, x2) < cam.x - 60 || Math.min(x1, x2) > cam.x + VW + 60) continue;
        // Grounded Korean festival support poles at both ends so lantern strings never float
        const findGroundY = (col, startRow) => {
          const c = Math.max(0, Math.min(level.cols - 1, Math.floor(col)));
          for (let r = Math.max(0, Math.floor(startRow)); r < level.rows; r++) {
            if (level.grid[r][c] === 1) return r * TILE;
          }
          return null;
        };
        const poleEnds = [
          { x: x1, y: y1, gy: pr.baseY1 !== undefined ? pr.baseY1 * TILE : findGroundY(pr.x1, pr.y1) },
          { x: x2, y: y2, gy: pr.baseY2 !== undefined ? pr.baseY2 * TILE : findGroundY(pr.x2, pr.y2) }
        ];
        for (const pe of poleEnds) {
          if (pe.gy === null || pe.gy <= pe.y) continue;
          const h = pe.gy - pe.y;
          // Stone plinth base
          ctx.fillStyle = '#6f6973';
          ctx.strokeStyle = '#261e29';
          ctx.lineWidth = 2;
          ctx.fillRect(pe.x - 10, pe.gy - 10, 20, 10);
          ctx.strokeRect(pe.x - 10, pe.gy - 10, 20, 10);
          // Tall dark-wood & crimson timber pole
          ctx.fillStyle = '#4a2322';
          ctx.fillRect(pe.x - 4.5, pe.y - 6, 9, h - 4);
          ctx.fillStyle = '#9e1c28';
          ctx.fillRect(pe.x - 3, pe.y - 4, 6, h - 8);
          // Gold tie collar where the silk lantern cord attaches
          ctx.fillStyle = '#ffd95e';
          ctx.fillRect(pe.x - 6.5, pe.y - 3, 13, 5);
          // Miniature curved giwa cap crowning the pole
          ctx.fillStyle = '#31394a';
          ctx.strokeStyle = '#1b202b';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(pe.x - 14, pe.y - 7);
          ctx.quadraticCurveTo(pe.x, pe.y - 19, pe.x + 14, pe.y - 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5 + (pr.sag || 28);
        // Crimson silk festival cord
        ctx.strokeStyle = '#991b26';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();
        const steps = Math.max(4, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 48));
        for (let i = 1; i < steps; i++) {
          const u = i / steps;
          const inv = 1 - u;
          const bx = inv * inv * x1 + 2 * inv * u * mx + u * u * x2;
          const by = inv * inv * y1 + 2 * inv * u * my + u * u * y2;
          const sway = Math.sin(time * 2.4 + i * 1.2) * 2.2;
          const ly = by + 13;
          const pulse = 0.85 + 0.15 * Math.sin(time * 3.6 + i);
          const isCheongsa = i % 3 === 0;
          // Warm lantern halo
          ctx.fillStyle = isCheongsa ? `rgba(255, 196, 110, ${0.24 * pulse})` : `rgba(255, 82, 68, ${0.3 * pulse})`;
          ctx.beginPath();
          ctx.arc(bx + sway, ly, 15, 0, Math.PI * 2);
          ctx.fill();
          // Lantern body (red Seollal silk OR traditional Korean Cheongsachorong blue-top / red-bottom!)
          if (isCheongsa) {
            ctx.fillStyle = '#204f9e';
            ctx.beginPath();
            ctx.ellipse(bx + sway, ly - 2.5, 6.5, 5, 0, Math.PI, 0, false);
            ctx.fill();
            ctx.fillStyle = '#dc2434';
            ctx.beginPath();
            ctx.ellipse(bx + sway, ly + 2.5, 6.5, 5, 0, 0, Math.PI, false);
            ctx.fill();
            ctx.fillStyle = '#fff1b8';
            ctx.fillRect(bx + sway - 6, ly - 3, 12, 6);
          } else {
            ctx.fillStyle = '#e02434';
            ctx.beginPath();
            ctx.ellipse(bx + sway, ly, 7, 8.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 214, 96, 0.65)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(bx + sway, ly, 3.2, 8.2, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          // Gold caps & swaying tassel
          ctx.fillStyle = '#ffd95e';
          ctx.fillRect(bx + sway - 4, ly - 9.5, 8, 2.5);
          ctx.fillRect(bx + sway - 4, ly + 7, 8, 2.5);
          ctx.fillStyle = '#f2b830';
          ctx.fillRect(bx + sway - 1, ly + 9.5, 2, 6);
        }
        continue;
      }

      if (pr.type === 'garland') {
        const x1 = pr.x1 * TILE;
        const y1 = pr.y1 * TILE;
        const x2 = pr.x2 * TILE;
        const y2 = pr.y2 * TILE;
        if (Math.max(x1, x2) < cam.x - 40 || Math.min(x1, x2) > cam.x + VW + 40) continue;
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5 + (pr.sag || 26);
        // Thick pine garland swags
        ctx.strokeStyle = '#1b5e35';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();
        ctx.strokeStyle = '#2d8a4e';
        ctx.lineWidth = 4;
        ctx.stroke();
        // Twinkling bulbs along the garland curve
        const steps = Math.max(4, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 28));
        for (let i = 1; i < steps; i++) {
          const u = i / steps;
          const inv = 1 - u;
          const bx = inv * inv * x1 + 2 * inv * u * mx + u * u * x2;
          const by = inv * inv * y1 + 2 * inv * u * my + u * u * y2 + 4;
          const col = bulbCols[i % bulbCols.length];
          const tw = 0.65 + 0.35 * Math.sin(time * 4.2 + i * 1.4);
          ctx.fillStyle = col;
          ctx.globalAlpha = tw * 0.34;
          ctx.beginPath();
          ctx.arc(bx, by, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(bx, by, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      const px = pr.x * TILE;
      const py = pr.y * TILE; // base ground top Y
      if (px < cam.x - 220 || px > cam.x + VW + 220) continue;

      if (pr.type === 'candyCane') {
        const s = pr.scale || 1;
        const flip = pr.flip ? -1 : 1;
        ctx.save();
        ctx.translate(px + TILE * 0.5, py);
        ctx.scale(flip * s, s);
        ctx.lineCap = 'round';
        // Crisp dark outline
        ctx.strokeStyle = '#3a1a1d';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -54);
        ctx.arc(13, -54, 13, Math.PI, 0, false);
        ctx.stroke();
        // Pure white peppermint base
        ctx.strokeStyle = '#fff9f5';
        ctx.lineWidth = 10;
        ctx.stroke();
        // Bold red peppermint stripes
        ctx.strokeStyle = '#dc2638';
        ctx.lineWidth = 10;
        ctx.setLineDash([8, 9]);
        ctx.stroke();
        ctx.setLineDash([]);
        // Snow puff at base
        ctx.fillStyle = '#eef8ff';
        ctx.beginPath();
        ctx.ellipse(0, 0, 12, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (pr.type === 'lantern') {
        const cx = px + TILE * 0.5;
        // Wrought-iron North Pole lamppost
        ctx.fillStyle = '#252c3b';
        ctx.fillRect(cx - 4, py - 88, 8, 88);
        ctx.fillRect(cx - 10, py - 8, 20, 8);
        ctx.fillRect(cx - 12, py - 76, 24, 4);
        // Festive red bow & evergreen sprig on post
        ctx.fillStyle = '#237343';
        ctx.beginPath();
        ctx.ellipse(cx - 8, py - 68, 7, 3.5, -0.4, 0, Math.PI * 2);
        ctx.ellipse(cx + 8, py - 68, 7, 3.5, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e02939';
        ctx.beginPath();
        ctx.arc(cx, py - 70, 4, 0, Math.PI * 2);
        ctx.fill();
        // Warm golden lantern halo glow (fast layered alpha circles)
        const glowPulse = 0.88 + 0.12 * Math.sin(time * 3.1 + pr.x);
        ctx.fillStyle = `rgba(255, 224, 120, ${0.14 * glowPulse})`;
        ctx.beginPath();
        ctx.arc(cx, py - 98, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 234, 150, ${0.26 * glowPulse})`;
        ctx.beginPath();
        ctx.arc(cx, py - 98, 24, 0, Math.PI * 2);
        ctx.fill();
        // Lantern glass box & snow cap
        ctx.fillStyle = '#fff3b8';
        ctx.strokeStyle = '#252c3b';
        ctx.lineWidth = 2.5;
        ctx.fillRect(cx - 9, py - 108, 18, 20);
        ctx.strokeRect(cx - 9, py - 108, 18, 20);
        ctx.fillStyle = '#252c3b';
        ctx.beginPath();
        ctx.moveTo(cx - 13, py - 108);
        ctx.lineTo(cx, py - 120);
        ctx.lineTo(cx + 13, py - 108);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f2faff';
        ctx.beginPath();
        ctx.moveTo(cx - 9, py - 112);
        ctx.lineTo(cx, py - 121);
        ctx.lineTo(cx + 9, py - 112);
        ctx.closePath();
        ctx.fill();
      } else if (pr.type === 'christmasTree') {
        const s = pr.scale || 1;
        const cx = px + TILE * 0.5;
        ctx.save();
        ctx.translate(cx, py);
        ctx.scale(s, s);
        // Tree trunk
        ctx.fillStyle = '#5c3822';
        ctx.fillRect(-10, -22, 20, 22);
        // 3 lush evergreen tiers with snowy tips
        const tiers = [
          { y0: -20, y1: -68, hw: 52 },
          { y0: -52, y1: -102, hw: 42 },
          { y0: -84, y1: -136, hw: 30 }
        ];
        for (const tr of tiers) {
          ctx.fillStyle = '#195e36';
          ctx.strokeStyle = '#0e3820';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, tr.y1);
          ctx.lineTo(-tr.hw, tr.y0);
          ctx.lineTo(tr.hw, tr.y0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Soft snow trim on bough edges
          ctx.fillStyle = 'rgba(240, 250, 255, 0.78)';
          ctx.beginPath();
          ctx.moveTo(0, tr.y1);
          ctx.lineTo(-tr.hw * 0.42, tr.y1 + (tr.y0 - tr.y1) * 0.36);
          ctx.lineTo(tr.hw * 0.42, tr.y1 + (tr.y0 - tr.y1) * 0.36);
          ctx.closePath();
          ctx.fill();
        }
        // Golden garland swoops
        ctx.strokeStyle = 'rgba(255, 218, 96, 0.72)';
        ctx.lineWidth = 2.4;
        for (const [gy, gw] of [[-34, 38], [-64, 29], [-92, 18]]) {
          ctx.beginPath();
          ctx.moveTo(-gw, gy - 4);
          ctx.quadraticCurveTo(0, gy + 10, gw, gy - 4);
          ctx.stroke();
        }
        // Twinkling ornaments & fairy lights
        const orns = [
          [-24, -30], [0, -26], [26, -32], [-16, -48], [14, -46],
          [-22, -62], [4, -64], [20, -68], [-12, -88], [10, -90], [0, -108]
        ];
        for (let oi = 0; oi < orns.length; oi++) {
          const [ox, oy] = orns[oi];
          const col = bulbCols[(oi + Math.floor(pr.x)) % bulbCols.length];
          const tw = 0.65 + 0.35 * Math.sin(time * 4 + oi * 1.1 + pr.x);
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.3 * tw;
          ctx.beginPath();
          ctx.arc(ox, oy, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(ox, oy, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
        // Radiant Golden 5-Point Star Topper!
        const starGlow = 0.8 + 0.2 * Math.sin(time * 3.8 + pr.x);
        ctx.fillStyle = `rgba(255, 232, 110, ${0.34 * starGlow})`;
        ctx.beginPath();
        ctx.arc(0, -142, 19, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe45e';
        drawStar5(0, -142, 12, 5.2);
        ctx.restore();
      } else if (pr.type === 'presents') {
        const bx = px + 4;
        const boxes = [
          { dx: 0, w: 22, h: 20, col: '#d92b3a', rib: '#ffd84d' },
          { dx: 20, w: 18, h: 16, col: '#228a4e', rib: '#ff4d5a' },
          { dx: 9, w: 16, h: 14, col: '#2d72d9', rib: '#fff3c4', dy: -20 }
        ];
        for (const g of boxes) {
          const gx = bx + g.dx;
          const gy = py - g.h + (g.dy || 0);
          ctx.fillStyle = g.col;
          ctx.strokeStyle = '#2d1a14';
          ctx.lineWidth = 2;
          ctx.fillRect(gx, gy, g.w, g.h);
          ctx.strokeRect(gx, gy, g.w, g.h);
          ctx.fillStyle = g.rib;
          ctx.fillRect(gx + g.w / 2 - 2.5, gy + 1, 5, g.h - 2);
          ctx.fillRect(gx + 1, gy + g.h / 2 - 2, g.w - 2, 4);
          // Bow loops
          ctx.beginPath();
          ctx.arc(gx + g.w / 2 - 3, gy - 2, 3, 0, Math.PI * 2);
          ctx.arc(gx + g.w / 2 + 3, gy - 2, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (pr.type === 'snowman') {
        const cx = px + TILE * 0.5;
        ctx.save();
        ctx.translate(cx, py);
        // Stick arms
        ctx.strokeStyle = '#5c3c22';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-14, -34); ctx.lineTo(-28, -44);
        ctx.moveTo(14, -34); ctx.lineTo(28, -42);
        ctx.stroke();
        // 3 Snowballs
        ctx.fillStyle = '#f2f9ff';
        ctx.strokeStyle = '#6f8ea6';
        ctx.lineWidth = 2;
        for (const [ry, r] of [[-14, 16], [-34, 12], [-50, 9]]) {
          ctx.beginPath();
          ctx.arc(0, ry, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        // Cozy red knitted scarf
        ctx.fillStyle = '#dc2638';
        ctx.fillRect(-10, -43, 20, 5);
        ctx.fillRect(4, -40, 5, 13);
        // Carrot nose & coal eyes/buttons
        ctx.fillStyle = '#f27d24';
        ctx.beginPath();
        ctx.moveTo(2, -50); ctx.lineTo(13, -48); ctx.lineTo(2, -46);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#1f2430';
        ctx.beginPath();
        ctx.arc(-3, -52, 1.8, 0, Math.PI * 2);
        ctx.arc(3, -52, 1.8, 0, Math.PI * 2);
        ctx.arc(0, -35, 2, 0, Math.PI * 2);
        ctx.arc(0, -28, 2, 0, Math.PI * 2);
        ctx.fill();
        // Top hat with crimson band & holly berry
        ctx.fillStyle = '#1f232e';
        ctx.fillRect(-11, -59, 22, 3.5);
        ctx.fillRect(-7, -71, 14, 12);
        ctx.fillStyle = '#dc2638';
        ctx.fillRect(-7, -62, 14, 3);
        ctx.restore();
      } else if (pr.type === 'northPoleSign') {
        const cx = px + TILE * 0.5;
        // Candy-cane striped pole
        ctx.fillStyle = '#fff9f2';
        ctx.strokeStyle = '#3a1a1d';
        ctx.lineWidth = 2;
        ctx.fillRect(cx - 5, py - 74, 10, 74);
        ctx.strokeRect(cx - 5, py - 74, 10, 74);
        ctx.fillStyle = '#dc2638';
        for (let sy = py - 70; sy < py - 6; sy += 14) {
          ctx.fillRect(cx - 4, sy, 8, 6);
        }
        // Glowing golden finial ball
        ctx.fillStyle = '#ffd64d';
        ctx.beginPath();
        ctx.arc(cx, py - 79, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Arrow sign board
        ctx.fillStyle = '#b81d2c';
        ctx.beginPath();
        ctx.moveTo(cx - 34, py - 62);
        ctx.lineTo(cx + 28, py - 62);
        ctx.lineTo(cx + 42, py - 51);
        ctx.lineTo(cx + 28, py - 40);
        ctx.lineTo(cx - 34, py - 40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff8e7';
        ctx.font = '900 10px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pr.label || 'NORTH POLE', cx + 1, py - 51);
      } else if (pr.type === 'gingerbreadHouse') {
        const cx = px + TILE * 0.5;
        ctx.save();
        ctx.translate(cx, py);
        // Chimney + gentle smoke puffs
        ctx.fillStyle = '#8a3932';
        ctx.fillRect(26, -124, 18, 36);
        ctx.fillStyle = 'rgba(240, 248, 255, 0.45)';
        for (let sm = 0; sm < 3; sm++) {
          const lift = ((time * 16 + sm * 18) % 44);
          ctx.beginPath();
          ctx.arc(35 + Math.sin(time + sm) * 5, -130 - lift, 5 + lift * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
        // Cozy gingerbread cabin body
        ctx.fillStyle = '#9c5a36';
        ctx.strokeStyle = '#3d2014';
        ctx.lineWidth = 3;
        ctx.fillRect(-58, -76, 116, 76);
        ctx.strokeRect(-58, -76, 116, 76);
        // Candy-cane corner pillars
        ctx.fillStyle = '#fff8f2';
        ctx.fillRect(-58, -76, 8, 76);
        ctx.fillRect(50, -76, 8, 76);
        ctx.fillStyle = '#dc2638';
        for (let sy = -72; sy < -4; sy += 12) {
          ctx.fillRect(-58, sy, 8, 5);
          ctx.fillRect(50, sy, 8, 5);
        }
        // Snow-iced gable roof
        ctx.fillStyle = '#b81d2c';
        ctx.beginPath();
        ctx.moveTo(-70, -72);
        ctx.lineTo(0, -126);
        ctx.lineTo(70, -72);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Thick frosting snow eaves
        ctx.fillStyle = '#f2faff';
        ctx.beginPath();
        ctx.moveTo(-66, -72);
        ctx.lineTo(0, -122);
        ctx.lineTo(66, -72);
        ctx.lineTo(54, -68);
        ctx.lineTo(0, -110);
        ctx.lineTo(-54, -68);
        ctx.closePath();
        ctx.fill();
        // Glowing warm paned windows
        ctx.fillStyle = '#ffe27a';
        ctx.fillRect(-42, -52, 22, 22);
        ctx.fillRect(20, -52, 22, 22);
        ctx.strokeStyle = '#4a2818';
        ctx.lineWidth = 2;
        ctx.strokeRect(-42, -52, 22, 22);
        ctx.strokeRect(20, -52, 22, 22);
        ctx.beginPath();
        ctx.moveTo(-31, -52); ctx.lineTo(-31, -30);
        ctx.moveTo(-42, -41); ctx.lineTo(-20, -41);
        ctx.moveTo(31, -52); ctx.lineTo(31, -30);
        ctx.moveTo(20, -41); ctx.lineTo(42, -41);
        ctx.stroke();
        // Arched festive doorway + holly wreath
        ctx.fillStyle = '#5c2c1d';
        ctx.beginPath();
        ctx.roundRect(-13, -44, 26, 44, [12, 12, 0, 0]);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#227a43';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, -60, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#e02939';
        ctx.beginPath();
        ctx.arc(0, -52, 3, 0, Math.PI * 2);
        ctx.fill();
        // Roof eave twinkling lights
        for (let li = -4; li <= 4; li++) {
          const lx = li * 14;
          const ly = -72 - (4 - Math.abs(li)) * 11;
          ctx.fillStyle = bulbCols[(li + 8) % bulbCols.length];
          ctx.beginPath();
          ctx.arc(lx, ly + 4, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (pr.type === 'blossomTree') {
        const s = pr.scale || 1;
        const flip = pr.flip ? -1 : 1;
        const cx = px + TILE * 0.5;
        const localLunar = getLunarMix(cx);
        ctx.save();
        ctx.translate(cx, py);
        ctx.scale(flip * s, s);
        // Gnarled cherry bark trunk & spreading branches
        ctx.strokeStyle = '#472a28';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-5, -36, 4, -76);
        ctx.stroke();
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(0, -48);
        ctx.quadraticCurveTo(-24, -66, -42, -82);
        ctx.moveTo(3, -58);
        ctx.quadraticCurveTo(26, -74, 44, -88);
        ctx.stroke();
        // Lush billowing layered cherry blossom canopy
        const puffs = [
          [-38, -88, 28, '#ff9cc4'], [38, -92, 26, '#ff9cc4'], [0, -112, 34, '#ffa8cc'],
          [-18, -98, 28, '#ffc2dc'], [20, -100, 27, '#ffc2dc'], [-44, -78, 19, '#ffd6e8'],
          [42, -80, 18, '#ffd6e8'], [2, -90, 24, '#ffe8f2']
        ];
        for (const [bx, by, br, col] of puffs) {
          ctx.fillStyle = localLunar > 0.35 ? lerpHex(col, '#78466a', localLunar * 0.55) : col;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
        // Hanging glowing red lanterns from the blossom boughs once in Seollal twilight!
        if (localLunar > 0.25 || pr.lanterns) {
          const la = pr.lanterns ? 1 : Math.min(1, (localLunar - 0.25) / 0.4);
          ctx.globalAlpha = la;
          for (const [lx, ly] of [[-36, -64], [36, -68]]) {
            const sway = Math.sin(time * 2.5 + pr.x + lx) * 1.8;
            ctx.fillStyle = 'rgba(255, 86, 72, 0.32)';
            ctx.beginPath();
            ctx.arc(lx + sway, ly, 14, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#e02434';
            ctx.beginPath();
            ctx.ellipse(lx + sway, ly, 6.5, 8, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffd95e';
            ctx.fillRect(lx + sway - 3.5, ly - 9, 7, 2);
            ctx.fillRect(lx + sway - 3.5, ly + 7, 7, 2);
            ctx.fillRect(lx + sway - 1, ly + 9, 2, 5);
          }
          ctx.globalAlpha = 1;
        }
        ctx.restore();
      } else if (pr.type === 'hanokHouse') {
        const s = pr.scale || 1;
        const cx = px + TILE * 0.5;
        ctx.save();
        ctx.translate(cx, py);
        ctx.scale(s, s);
        // Stone gidan foundation & elevated wooden maru veranda
        ctx.fillStyle = '#756f78';
        ctx.strokeStyle = '#2b2430';
        ctx.lineWidth = 2.5;
        ctx.fillRect(-74, -14, 148, 14);
        ctx.strokeRect(-74, -14, 148, 14);
        ctx.fillStyle = '#9c6238';
        ctx.fillRect(-68, -22, 136, 9);
        ctx.strokeRect(-68, -22, 136, 9);
        // Warm cream hanji walls & dark timber pillars
        ctx.fillStyle = '#f5e6cf';
        ctx.fillRect(-62, -74, 124, 52);
        ctx.strokeRect(-62, -74, 124, 52);
        // Glowing warm hanji paper lattice sliding doors (changhoji)
        const winRects = [[-48, -64, 28, 34], [-14, -64, 28, 38], [20, -64, 28, 34]];
        for (const [wx, wy, ww, wh] of winRects) {
          ctx.fillStyle = '#ffe285';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.strokeStyle = '#5c341d';
          ctx.lineWidth = 1.8;
          ctx.strokeRect(wx, wy, ww, wh);
          ctx.beginPath();
          ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh);
          ctx.moveTo(wx, wy + wh * 0.35); ctx.lineTo(wx + ww, wy + wh * 0.35);
          ctx.moveTo(wx, wy + wh * 0.7); ctx.lineTo(wx + ww, wy + wh * 0.7);
          ctx.stroke();
        }
        // Crimson wooden pillars & dancheong jade/red eaves frieze
        ctx.fillStyle = '#9e1c28';
        for (const pxCol of [-64, -18, 14, 58]) {
          ctx.fillRect(pxCol, -74, 6, 52);
        }
        ctx.fillStyle = '#1f7063';
        ctx.fillRect(-66, -78, 132, 7);
        ctx.fillStyle = '#f5c74c';
        ctx.fillRect(-66, -72, 132, 2.5);
        // Iconic Korean curved dark slate-grey giwa tiled roof with upturned cheoma eaves!
        ctx.fillStyle = '#31394a';
        ctx.strokeStyle = '#1b202b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-88, -82);
        ctx.quadraticCurveTo(-56, -76, -34, -118);
        ctx.lineTo(34, -118);
        ctx.quadraticCurveTo(56, -76, 88, -82);
        ctx.quadraticCurveTo(64, -66, 60, -72);
        ctx.lineTo(-60, -72);
        ctx.quadraticCurveTo(-64, -66, -88, -82);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Curved giwa roof tile ribs
        ctx.strokeStyle = 'rgba(130, 148, 178, 0.35)';
        ctx.lineWidth = 1.6;
        for (let ti = -5; ti <= 5; ti++) {
          ctx.beginPath();
          ctx.moveTo(ti * 6.5, -117);
          ctx.quadraticCurveTo(ti * 10, -94, ti * 13.5, -73);
          ctx.stroke();
        }
        // Decorative yongmaru ridge beam with upturned end caps
        ctx.fillStyle = '#4e5970';
        ctx.beginPath();
        ctx.moveTo(-40, -124);
        ctx.quadraticCurveTo(0, -116, 40, -124);
        ctx.lineTo(36, -116);
        ctx.quadraticCurveTo(0, -112, -36, -116);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#1b202b';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Twin glowing red lanterns hanging under both upturned eaves!
        for (const lx of [-72, 72]) {
          const sway = Math.sin(time * 2.7 + pr.x + lx) * 1.8;
          ctx.strokeStyle = '#d9a43b';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(lx, -74);
          ctx.lineTo(lx + sway, -61);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 86, 72, 0.32)';
          ctx.beginPath();
          ctx.arc(lx + sway, -54, 15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e02434';
          ctx.beginPath();
          ctx.ellipse(lx + sway, -54, 6.5, 8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffd95e';
          ctx.fillRect(lx + sway - 3.5, -62.5, 7, 2);
          ctx.fillRect(lx + sway - 3.5, -46.5, 7, 2);
          ctx.fillRect(lx + sway - 1, -44.5, 2, 5);
        }
        ctx.restore();
      } else if (pr.type === 'hanokGate') {
        const cx = px + TILE * 0.5;
        ctx.save();
        ctx.translate(cx, py);
        // Stone column plinths
        ctx.fillStyle = '#7e7882';
        ctx.strokeStyle = '#251e29';
        ctx.lineWidth = 2.5;
        ctx.fillRect(-52, -14, 18, 14);
        ctx.strokeRect(-52, -14, 18, 14);
        ctx.fillRect(34, -14, 18, 14);
        ctx.strokeRect(34, -14, 18, 14);
        // Tall crimson wooden gate pillars
        ctx.fillStyle = '#b01c2a';
        ctx.fillRect(-48, -104, 11, 90);
        ctx.strokeRect(-48, -104, 11, 90);
        ctx.fillRect(37, -104, 11, 90);
        ctx.strokeRect(37, -104, 11, 90);
        // Dancheong jade & crimson lintel + golden nameplate plaque
        ctx.fillStyle = '#1f7063';
        ctx.fillRect(-58, -106, 116, 14);
        ctx.strokeRect(-58, -106, 116, 14);
        ctx.fillStyle = '#b01c2a';
        ctx.fillRect(-54, -92, 108, 6);
        ctx.fillStyle = '#241826';
        ctx.strokeStyle = '#ffd95e';
        ctx.lineWidth = 2;
        ctx.fillRect(-20, -104, 40, 14);
        ctx.strokeRect(-20, -104, 40, 14);
        ctx.fillStyle = '#ffe585';
        ctx.font = '900 9px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pr.label || '설날', 0, -96.5);
        // Sweeping upturned giwa gate roof
        ctx.fillStyle = '#31394a';
        ctx.strokeStyle = '#1a1f2b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-78, -114);
        ctx.quadraticCurveTo(-48, -108, -28, -140);
        ctx.lineTo(28, -140);
        ctx.quadraticCurveTo(48, -108, 78, -114);
        ctx.quadraticCurveTo(56, -100, 52, -104);
        ctx.lineTo(-52, -104);
        ctx.quadraticCurveTo(-56, -100, -78, -114);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Ridge beam
        ctx.fillStyle = '#505c75';
        ctx.beginPath();
        ctx.moveTo(-34, -145);
        ctx.quadraticCurveTo(0, -138, 34, -145);
        ctx.lineTo(30, -138);
        ctx.quadraticCurveTo(0, -134, -30, -138);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Twin swaying glowing red lanterns hanging from gate eaves
        for (const lx of [-62, 62]) {
          const sway = Math.sin(time * 2.5 + pr.x + lx) * 2;
          ctx.strokeStyle = '#ffd95e';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(lx, -106);
          ctx.lineTo(lx + sway, -91);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 86, 72, 0.34)';
          ctx.beginPath();
          ctx.arc(lx + sway, -82, 17, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e02434';
          ctx.beginPath();
          ctx.ellipse(lx + sway, -82, 7.5, 9.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffd95e';
          ctx.fillRect(lx + sway - 4, -92, 8, 2.5);
          ctx.fillRect(lx + sway - 4, -73, 8, 2.5);
          ctx.fillRect(lx + sway - 1, -70.5, 2, 6);
        }
        ctx.restore();
      } else if (pr.type === 'redLanternPost') {
        const cx = px + TILE * 0.5;
        const flip = pr.flip ? -1 : 1;
        ctx.save();
        ctx.translate(cx, py);
        ctx.scale(flip, 1);
        // Dark timber post + curved wooden lantern arm
        ctx.fillStyle = '#4a2622';
        ctx.fillRect(-4, -96, 8, 96);
        ctx.fillRect(-10, -8, 20, 8);
        ctx.strokeStyle = '#4a2622';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -88);
        ctx.quadraticCurveTo(18, -98, 26, -86);
        ctx.stroke();
        // Little upturned giwa post cap
        ctx.fillStyle = '#31394a';
        ctx.beginPath();
        ctx.moveTo(-12, -96);
        ctx.lineTo(0, -106);
        ctx.lineTo(12, -96);
        ctx.closePath();
        ctx.fill();
        // Swaying glowing red silk lantern
        const sway = Math.sin(time * 2.6 + pr.x) * 2.2;
        const lx = 26 + sway;
        const ly = -70;
        const glowPulse = 0.86 + 0.14 * Math.sin(time * 3.4 + pr.x);
        ctx.strokeStyle = '#ffd95e';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(26, -86);
        ctx.lineTo(lx, ly - 10);
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 86, 68, ${0.18 * glowPulse})`;
        ctx.beginPath();
        ctx.arc(lx, ly, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 130, 88, ${0.32 * glowPulse})`;
        ctx.beginPath();
        ctx.arc(lx, ly, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e02434';
        ctx.strokeStyle = '#5c1018';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 9.5, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 218, 108, 0.65)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 4.5, 11.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffd95e';
        ctx.fillRect(lx - 5, ly - 13, 10, 3);
        ctx.fillRect(lx - 5, ly + 10, 10, 3);
        ctx.fillRect(lx - 1.2, ly + 13, 2.4, 8);
        ctx.restore();
      } else if (pr.type === 'fireworkLauncher') {
        const cx = px + TILE * 0.5;
        // Festive crimson & gold firework drum pot
        ctx.fillStyle = '#b81d2c';
        ctx.strokeStyle = '#2e1216';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect(cx - 12, py - 24, 24, 24, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffd95e';
        ctx.fillRect(cx - 12, py - 19, 24, 4);
        ctx.fillRect(cx - 12, py - 9, 24, 4);
        // Periodic rising launch sparks shooting skyward!
        for (let si = 0; si < 3; si++) {
          const u = ((time * 1.15 + pr.x * 0.37 + si * 0.33) % 1);
          const sy = py - 26 - u * 115;
          const sx = cx + Math.sin(u * 8 + si) * 5;
          ctx.fillStyle = si % 2 === 0 ? '#ffe066' : '#ff5c6c';
          ctx.globalAlpha = Math.max(0, 1 - u);
          ctx.beginPath();
          ctx.arc(sx, sy, 3.2 * (1 - u * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  function drawTinySantaHat(e) {
    ctx.save();
    let hx = e.x;
    let hy = e.y - e.h * 0.5 - 2;
    const facing = e.type === 'grackle' ? (e.dir || -1) : (e.vx >= 0 ? 1 : -1);
    if (e.type === 'squirrel') { hx += facing * 5; hy -= 1; }
    else if (e.type === 'raccoon') { hx += facing * 8; hy -= 1; }
    else if (e.type === 'armadillo') { hx += facing * 13; hy += 11; }
    else if (e.type === 'grackle') { hx += facing * 6; hy -= 1; }
    ctx.translate(hx, hy);
    ctx.scale(facing, 1);
    // Red cap cone
    ctx.fillStyle = '#df2636';
    ctx.strokeStyle = '#4a1016';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.quadraticCurveTo(-2, -13, -10, -10);
    ctx.quadraticCurveTo(3, -15, 7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fluffy white brim & pom-pom
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-8, -2, 16, 4.5, 2.5);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-10, -10, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCloud(x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, 22 * s, 0, Math.PI * 2);
    ctx.arc(x + 22 * s, y - 10 * s, 26 * s, 0, Math.PI * 2);
    ctx.arc(x + 48 * s, y, 21 * s, 0, Math.PI * 2);
    ctx.arc(x + 24 * s, y + 8 * s, 22 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawParallaxBackdrop(t, xmasMix = 0, lunarMix = 0) {
    // Far rolling hills
    ctx.fillStyle = xmasMix > 0
      ? lerpHex(t.hillFar, '#24355e', xmasMix)
      : lunarMix > 0
        ? lerpHex(t.hillFar, '#261c42', lunarMix)
        : t.hillFar;
    ctx.beginPath();
    ctx.moveTo(0, VH);
    for (let x = 0; x <= VW; x += 24) {
      const worldX = x + cam.x * 0.16;
      const h = 340 + Math.sin(worldX * 0.0045) * 42 + Math.cos(worldX * 0.009) * 18;
      ctx.lineTo(x, h);
    }
    ctx.lineTo(VW, VH);
    ctx.closePath();
    ctx.fill();

    // Theme-specific midground parallax
    if (t.hasFence) {
      // Near green hill
      ctx.fillStyle = t.hillNear;
      ctx.beginPath();
      ctx.moveTo(0, VH);
      for (let x = 0; x <= VW; x += 24) {
        const worldX = x + cam.x * 0.32;
        const h = 408 + Math.sin(worldX * 0.006 + 1.2) * 28;
        ctx.lineTo(x, h);
      }
      ctx.lineTo(VW, VH);
      ctx.closePath();
      ctx.fill();

      // White picket fence silhouettes (batched into a single path fill)
      const offset = -(cam.x * 0.36) % 44;
      ctx.fillStyle = 'rgba(255, 250, 238, 0.72)';
      ctx.fillRect(0, 442, VW, 7);
      ctx.fillRect(0, 464, VW, 7);
      ctx.beginPath();
      for (let x = offset - 44; x < VW + 44; x += 22) {
        ctx.moveTo(x, 488);
        ctx.lineTo(x, 434);
        ctx.lineTo(x + 7, 424);
        ctx.lineTo(x + 14, 434);
        ctx.lineTo(x + 14, 488);
        ctx.closePath();
      }
      ctx.fill();
    } else if (t.hasTrees) {
      // Layered Pecan Grove Trunks
      const step = 160;
      const off = -(cam.x * 0.28) % step;
      for (let x = off - step; x < VW + step; x += step) {
        ctx.fillStyle = 'rgba(72, 42, 24, 0.55)';
        ctx.fillRect(x + 56, 120, 32, VH - 120);
        ctx.fillStyle = 'rgba(130, 82, 34, 0.32)';
        ctx.beginPath();
        ctx.arc(x + 72, 145, 78, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (t.hasCity) {
      // Dusk Rooftop Skyline (stable world indices so buildings never jump & windows stay lit!)
      const step = 140;
      const scroll = cam.x * 0.25;
      const firstIdx = Math.floor(scroll / step) - 1;
      const lastIdx = firstIdx + Math.ceil(VW / step) + 3;
      for (let wi = firstIdx; wi <= lastIdx; wi++) {
        const bx = wi * step - scroll;
        const idxPos = ((wi % 1000) + 1000) % 1000;
        const bh = 160 + ((idxPos * 53 + 120) % 110);
        const by = VH - bh;
        ctx.fillStyle = (idxPos % 2 === 0) ? '#232544' : '#2d2848';
        ctx.fillRect(bx, by, 118, bh);
        // Warm glowing windows (permanently on, no distracting flashing)
        ctx.fillStyle = 'rgba(255, 224, 130, 0.72)';
        for (let wy = by + 22; wy < VH - 45; wy += 32) {
          for (let ox = 16; ox < 92; ox += 26) {
            ctx.fillRect(bx + ox, wy, 12, 16);
          }
        }
      }
    } else if (t.hasPines) {
      // Snowy evergreen pine silhouettes — evolving into lit Christmas trees & cozy cottages!
      const step = 135;
      const scroll = cam.x * 0.28;
      const firstIdx = Math.floor(scroll / step) - 1;
      const lastIdx = firstIdx + Math.ceil(VW / step) + 3;
      const bulbCols = ['#ff525e', '#ffe052', '#4be884', '#63d7ff'];
      for (let wi = firstIdx; wi <= lastIdx; wi++) {
        const x = wi * step - scroll;
        const h = 165 + ((Math.abs(wi) % 2) ? 28 : 0);
        // Distant cozy Christmas village cottage every 3rd pine once in Christmas zone!
        if (xmasMix > 0.4 && Math.abs(wi) % 3 === 1) {
          const cx = x + 14;
          const cy = VH - 88;
          ctx.fillStyle = 'rgba(72, 42, 54, 0.78)';
          ctx.fillRect(cx, cy, 68, 56);
          ctx.fillStyle = 'rgba(220, 236, 255, 0.85)';
          ctx.beginPath();
          ctx.moveTo(cx - 8, cy + 2);
          ctx.lineTo(cx + 34, cy - 30);
          ctx.lineTo(cx + 76, cy + 2);
          ctx.closePath();
          ctx.fill();
          // Warm glowing village windows
          ctx.fillStyle = `rgba(255, 222, 118, ${0.85 * Math.min(1, (xmasMix - 0.4) / 0.4)})`;
          ctx.fillRect(cx + 12, cy + 16, 14, 16);
          ctx.fillRect(cx + 42, cy + 16, 14, 16);
          continue;
        }
        ctx.fillStyle = xmasMix > 0.25 ? 'rgba(24, 72, 58, 0.82)' : 'rgba(55, 92, 118, 0.6)';
        ctx.beginPath();
        ctx.moveTo(x + 50, VH - h);
        ctx.lineTo(x + 10, VH - 40);
        ctx.lineTo(x + 90, VH - 40);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = xmasMix > 0.4 ? 'rgba(220, 240, 255, 0.76)' : 'rgba(245, 252, 255, 0.82)';
        ctx.beginPath();
        ctx.moveTo(x + 50, VH - h);
        ctx.lineTo(x + 33, VH - h + 42);
        ctx.lineTo(x + 67, VH - h + 42);
        ctx.closePath();
        ctx.fill();
        // Gradually add twinkling fairy lights & golden star toppers to background pines!
        if (xmasMix > 0.18) {
          const lightAlpha = Math.min(1, (xmasMix - 0.18) / 0.55);
          ctx.globalAlpha = lightAlpha;
          const pts = [[50, 48], [38, 74], [60, 80], [30, 108], [52, 114], [70, 110]];
          for (let li = 0; li < pts.length; li++) {
            const [ox, oy] = pts[li];
            ctx.fillStyle = xmasMix > 0.5 ? bulbCols[(li + Math.abs(wi)) % bulbCols.length] : '#ffe27a';
            ctx.beginPath();
            ctx.arc(x + ox, VH - h + oy, 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
          if (xmasMix > 0.52) {
            ctx.fillStyle = '#ffe45e';
            drawStar5(x + 50, VH - h - 4, 7, 3);
          }
          ctx.globalAlpha = 1;
        }
      }
    } else if (t.hasBlossoms) {
      // Near spring blossom meadow ridge (deepens into moonlit Korean hanok hillside in Seollal zone!)
      ctx.fillStyle = lunarMix > 0 ? lerpHex(t.hillNear, '#1d1936', lunarMix) : t.hillNear;
      ctx.beginPath();
      ctx.moveTo(0, VH);
      for (let x = 0; x <= VW; x += 24) {
        const worldX = x + cam.x * 0.30;
        const h = 422 + Math.sin(worldX * 0.0055 + 0.8) * 24;
        ctx.lineTo(x, h);
      }
      ctx.lineTo(VW, VH);
      ctx.closePath();
      ctx.fill();

      // Repeating midground cherry blossom trees + distant Korean Hanok village rooftops in Seollal zone!
      const step = 165;
      const scroll = cam.x * 0.27;
      const firstIdx = Math.floor(scroll / step) - 1;
      const lastIdx = firstIdx + Math.ceil(VW / step) + 3;
      for (let wi = firstIdx; wi <= lastIdx; wi++) {
        const x = wi * step - scroll;
        const idxPos = ((wi % 1000) + 1000) % 1000;
        // Distant Korean Hanok pavilion silhouette with sweeping giwa roof & glowing hanji windows!
        if (lunarMix > 0.25 && idxPos % 2 === 1) {
          const hx = x + 22;
          const hy = VH - 84;
          const ha = Math.min(1, (lunarMix - 0.25) / 0.45);
          ctx.save();
          ctx.globalAlpha = 0.88 * ha;
          ctx.fillStyle = '#2d1c30';
          ctx.fillRect(hx, hy, 88, 58);
          // Warm glowing hanji windows
          ctx.fillStyle = `rgba(255, 224, 125, ${0.88 * ha})`;
          ctx.fillRect(hx + 12, hy + 16, 16, 18);
          ctx.fillRect(hx + 36, hy + 16, 16, 20);
          ctx.fillRect(hx + 60, hy + 16, 16, 18);
          // Iconic curved upturned giwa tiled roof
          ctx.fillStyle = '#1b2136';
          ctx.beginPath();
          ctx.moveTo(hx - 18, hy - 2);
          ctx.quadraticCurveTo(hx + 6, hy + 4, hx + 20, hy - 28);
          ctx.lineTo(hx + 68, hy - 28);
          ctx.quadraticCurveTo(hx + 82, hy + 4, hx + 106, hy - 2);
          ctx.quadraticCurveTo(hx + 88, hy + 12, hx + 84, hy + 6);
          ctx.lineTo(hx + 4, hy + 6);
          ctx.quadraticCurveTo(hx, hy + 12, hx - 18, hy - 2);
          ctx.closePath();
          ctx.fill();
          // Tiny glowing red lanterns hanging under the distant hanok eaves
          for (const lx of [hx - 8, hx + 96]) {
            ctx.fillStyle = 'rgba(255, 86, 72, 0.35)';
            ctx.beginPath();
            ctx.arc(lx, hy + 12, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#e82c3c';
            ctx.beginPath();
            ctx.arc(lx, hy + 12, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          continue;
        }

        // Blooming cherry blossom tree silhouette
        const tx = x + 68;
        const th = 148 + (idxPos % 2) * 26;
        ctx.fillStyle = lunarMix > 0.3 ? 'rgba(42, 24, 34, 0.72)' : 'rgba(86, 52, 48, 0.58)';
        ctx.fillRect(tx - 8, VH - th + 48, 16, th - 48);
        const canopyCol = lunarMix > 0.25 ? lerpHex('#ffb8d4', '#6b3b64', lunarMix * 0.7) : '#ffb8d4';
        const hiCol = lunarMix > 0.25 ? lerpHex('#ffe4f0', '#965884', lunarMix * 0.65) : '#ffe4f0';
        ctx.fillStyle = canopyCol;
        ctx.beginPath();
        ctx.arc(tx, VH - th + 28, 44, 0, Math.PI * 2);
        ctx.arc(tx - 34, VH - th + 44, 30, 0, Math.PI * 2);
        ctx.arc(tx + 36, VH - th + 42, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = hiCol;
        ctx.beginPath();
        ctx.arc(tx - 10, VH - th + 16, 26, 0, Math.PI * 2);
        ctx.arc(tx + 22, VH - th + 26, 22, 0, Math.PI * 2);
        ctx.fill();
        if (lunarMix > 0.22) {
          const la = Math.min(1, (lunarMix - 0.22) / 0.45);
          ctx.globalAlpha = la;
          for (const [ox, oy] of [[-28, 68], [30, 66]]) {
            ctx.fillStyle = 'rgba(255, 86, 72, 0.35)';
            ctx.beginPath();
            ctx.arc(tx + ox, VH - th + oy, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#e82c3c';
            ctx.beginPath();
            ctx.arc(tx + ox, VH - th + oy, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
    } else if (t.hasMesas) {
      // Distant desert flat-top mesas & saguaro cacti (stable world indices!)
      const step = 240;
      const scroll = cam.x * 0.22;
      const firstIdx = Math.floor(scroll / step) - 1;
      const lastIdx = firstIdx + Math.ceil(VW / step) + 3;
      for (let wi = firstIdx; wi <= lastIdx; wi++) {
        const mx = wi * step - scroll;
        const idxPos = ((wi % 1000) + 1000) % 1000;
        const mh = 135 + ((idxPos * 37 + 90) % 70);
        ctx.fillStyle = 'rgba(181, 95, 52, 0.58)';
        ctx.beginPath();
        ctx.moveTo(mx, VH);
        ctx.lineTo(mx + 28, VH - mh);
        ctx.lineTo(mx + 148, VH - mh);
        ctx.lineTo(mx + 186, VH);
        ctx.closePath();
        ctx.fill();
        // Little saguaro cactus silhouette
        const cx = mx + 204;
        const cy = VH - 82;
        ctx.fillStyle = 'rgba(92, 118, 56, 0.68)';
        ctx.fillRect(cx, cy, 10, 82);
        ctx.fillRect(cx - 12, cy + 20, 12, 8);
        ctx.fillRect(cx - 12, cy + 8, 8, 18);
        ctx.fillRect(cx + 10, cy + 32, 12, 8);
        ctx.fillRect(cx + 14, cy + 16, 8, 22);
      }
    }
  }

  // -------------------------------------------------------------------------
  // PLAYER: Salt (Silver Lakenvelder), Pepper (Easter Egger), Nutmeg (Barred Rock)
  // -------------------------------------------------------------------------
  function drawBarredStripes(c, x, y, w, h, step = 4.6) {
    // Organic staggered scalloped feather barring (avoids stiff straight referee stripes)
    c.strokeStyle = '#e7e2d6';
    c.lineCap = 'round';
    let row = 0;
    for (let sy = y; sy < y + h; sy += step) {
      const xOff = (row % 2) * 3.8;
      c.lineWidth = step * 0.34;
      for (let sx = x - 8 + xOff; sx < x + w + 8; sx += 7.6) {
        c.beginPath();
        c.moveTo(sx, sy);
        c.quadraticCurveTo(sx + 2.4, sy + 1.5, sx + 4.8, sy + 0.2);
        c.stroke();
      }
      row++;
    }
  }

  function drawNutmegChicken(p, c = ctx) {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const blink = p.invuln > 0 && Math.floor(time * 18) % 2 === 0;
    if (blink) c.globalAlpha = 0.45;

    c.save();
    c.translate(cx, cy + 2);
    // Juicy horizontal puff & vertical drop squash during Plop Attack!
    if (p.isPlopping) {
      c.scale(p.facing * 1.14, 0.88);
    } else {
      c.scale(p.facing, 1);
    }

    const running = p.grounded && Math.abs(p.vx) > 20;
    const bob = running ? Math.abs(Math.sin(p.runFrame * 1.1)) * -3.5 : Math.sin(time * 3.5) * 1.2;
    const legSwing = running ? Math.sin(p.runFrame * 1.4) * 6 : 0;

    // Bright golden-yellow sturdy legs (classic Barred Rock!)
    c.strokeStyle = '#e8a224';
    c.lineWidth = 3.6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4.5, 11 + bob);
    c.lineTo(-4.5 + legSwing, 18.5);
    c.lineTo(1.5 + legSwing, 18.5);
    c.moveTo(4.5, 11 + bob);
    c.lineTo(4.5 - legSwing, 18.5);
    c.lineTo(10.5 - legSwing, 18.5);
    c.stroke();

    // Plump barred tail feathers
    c.save();
    c.beginPath();
    c.moveTo(-12, 2 + bob);
    c.quadraticCurveTo(-26, -7 + bob, -20.5, -18 + bob);
    c.quadraticCurveTo(-13.5, -13 + bob, -10.5, -4 + bob);
    c.closePath();
    c.fillStyle = '#25272c';
    c.fill();
    c.clip();
    drawBarredStripes(c, -28, -22 + bob, 20, 28, 4.4);
    c.restore();
    c.strokeStyle = '#18191d';
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(-12, 2 + bob);
    c.quadraticCurveTo(-26, -7 + bob, -20.5, -18 + bob);
    c.quadraticCurveTo(-13.5, -13 + bob, -10.5, -4 + bob);
    c.closePath();
    c.stroke();

    // Big, plump round Barred Rock body with crisp horizontal B&W barring!
    c.save();
    c.beginPath();
    c.ellipse(-1, 3.5 + bob, 16.5, 13.5, -0.04, 0, Math.PI * 2);
    c.fillStyle = '#26282e';
    c.fill();
    c.clip();
    drawBarredStripes(c, -20, -12 + bob, 40, 34, 4.6);
    c.restore();
    c.strokeStyle = '#17181c';
    c.lineWidth = 2.1;
    c.beginPath();
    c.ellipse(-1, 3.5 + bob, 16.5, 13.5, -0.04, 0, Math.PI * 2);
    c.stroke();

    // Thick barred neck
    c.save();
    c.beginPath();
    c.ellipse(6.5, -6 + bob, 8.6, 10.5, -0.15, 0, Math.PI * 2);
    c.fillStyle = '#25272c';
    c.fill();
    c.clip();
    drawBarredStripes(c, -4, -18 + bob, 22, 24, 4.0);
    c.restore();
    c.strokeStyle = '#17181c';
    c.lineWidth = 1.5;
    c.beginPath();
    c.ellipse(6.5, -6 + bob, 8.6, 10.5, -0.15, 0, Math.PI * 2);
    c.stroke();

    // Dark barred head crown + warm rosy face skin (tilts up when looking up!)
    c.save();
    if (p.isLookingUp) {
      c.translate(8.5, -13 + bob);
      c.rotate(-0.46);
      c.translate(-8.5, 13 - bob);
    }
    c.fillStyle = '#2d3036';
    c.strokeStyle = '#17181c';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(8.5, -13 + bob, 7.6, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#cc585e';
    c.beginPath();
    c.ellipse(11.4, -12 + bob, 4.2, 4, -0.1, 0, Math.PI * 2);
    c.fill();

    // Tall, slightly forward-tilted bright red serrated single comb (just like Nutmeg!)
    c.fillStyle = '#e62e3a';
    c.strokeStyle = '#7d161d';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(4, -19.2 + bob);
    c.lineTo(4.2, -25.2 + bob);
    c.lineTo(7, -21 + bob);
    c.lineTo(8.8, -26 + bob);
    c.lineTo(10.8, -21.2 + bob);
    c.lineTo(13, -25 + bob);
    c.lineTo(14.1, -20.4 + bob);
    c.lineTo(16.2, -21.5 + bob);
    c.lineTo(15.2, -17 + bob);
    c.closePath();
    c.fill();
    c.stroke();

    // Sturdy golden-amber beak
    c.fillStyle = '#f0a629';
    c.strokeStyle = '#3b2512';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(14.5, -13.6 + bob);
    c.lineTo(21.2, -11.2 + bob);
    c.lineTo(14.5, -8.8 + bob);
    c.closePath();
    c.fill();
    c.stroke();

    // Full bright red double wattles
    c.fillStyle = '#e02935';
    c.strokeStyle = '#7d161d';
    c.lineWidth = 0.9;
    c.beginPath();
    c.ellipse(13.8, -6.5 + bob, 2.5, 4.0, 0.2, 0, Math.PI * 2);
    c.ellipse(16.2, -7 + bob, 2.1, 3.6, -0.08, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Warm amber-brown eye
    c.fillStyle = '#8c5327';
    c.beginPath();
    c.arc(11.4, -13.4 + bob, 2.2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#141414';
    c.beginPath();
    c.arc(11.7, -13.4 + bob, 1.3, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(12.2, -14 + bob, 0.7, 0, Math.PI * 2);
    c.fill();
    c.restore(); // end Nutmeg head tilt

    // Plump barred wing
    const wingAngle = p.isPlopping
      ? -0.95
      : (!p.grounded ? -0.35 : (running ? Math.sin(p.runFrame * 1.4) * 0.2 : 0.08));
    c.save();
    c.translate(-1, 2.5 + bob);
    c.rotate(wingAngle);
    c.beginPath();
    c.ellipse(-4, 2, 10.6, 5.8, -0.14, 0, Math.PI * 2);
    c.fillStyle = '#25272c';
    c.fill();
    c.clip();
    drawBarredStripes(c, -16, -5, 24, 15, 4.1);
    c.restore();
    c.save();
    c.translate(-1, 2.5 + bob);
    c.rotate(wingAngle);
    c.strokeStyle = '#17181c';
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(-4, 2, 10.6, 5.8, -0.14, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    c.restore();
    c.globalAlpha = 1;
  }

  function drawPepperChicken(p, c = ctx) {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const blink = p.invuln > 0 && Math.floor(time * 18) % 2 === 0;
    if (blink) c.globalAlpha = 0.45;

    c.save();
    c.translate(cx, cy + 3);
    c.scale(p.facing, 1);

    const running = p.grounded && Math.abs(p.vx) > 20;
    const bob = running ? Math.abs(Math.sin(p.runFrame * 1.1)) * -3.5 : Math.sin(time * 3.5) * 1.2;
    const legSwing = running ? Math.sin(p.runFrame * 1.4) * 6 : 0;

    // Olive/willow-slate green legs (like the real Pepper!)
    c.strokeStyle = '#6d7a64';
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-3.5, 9 + bob);
    c.lineTo(-3.5 + legSwing, 18.5);
    c.lineTo(1.5 + legSwing, 18.5);
    c.moveTo(3.5, 9 + bob);
    c.lineTo(3.5 - legSwing, 18.5);
    c.lineTo(8.5 - legSwing, 18.5);
    c.stroke();

    // Tall upright dark-brown/charcoal laced tail feathers
    c.fillStyle = '#2d2622';
    c.strokeStyle = '#1a1412';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-8, 1 + bob);
    c.quadraticCurveTo(-24, -10 + bob, -16, -21 + bob);
    c.quadraticCurveTo(-9, -15 + bob, -7, -4 + bob);
    c.fill();
    c.stroke();
    // Layered warm brown inner tail feathers with fine cream lacing
    c.fillStyle = '#63432c';
    c.beginPath();
    c.moveTo(-7, 2 + bob);
    c.quadraticCurveTo(-19, -7 + bob, -12.5, -16 + bob);
    c.quadraticCurveTo(-8, -11 + bob, -6.5, -2 + bob);
    c.fill();
    c.strokeStyle = '#d4b88c';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-14.5, -14 + bob);
    c.lineTo(-10, -4 + bob);
    c.moveTo(-11.5, -11 + bob);
    c.lineTo(-8, -2 + bob);
    c.stroke();

    // Slimmer, taller laced brown body
    c.fillStyle = '#69472f';
    c.strokeStyle = '#261810';
    c.lineWidth = 1.9;
    c.beginPath();
    c.ellipse(-1, 2 + bob, 12.2, 11.4, -0.08, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Fluffy pale-buff / warm tan lower belly & thigh fluff
    c.fillStyle = '#e0be96';
    c.beginPath();
    c.ellipse(0.5, 8 + bob, 10.2, 5.2, -0.04, 0, Math.PI * 2);
    c.fill();
    // Subtle dark-brown/gold laced feather markings across the back
    c.fillStyle = '#2b1e16';
    c.beginPath();
    c.ellipse(-6, 0.5 + bob, 2.3, 1.3, 0.35, 0, Math.PI * 2);
    c.ellipse(-2, -2 + bob, 2.4, 1.2, 0.25, 0, Math.PI * 2);
    c.ellipse(-5, 4 + bob, 2.1, 1.2, 0.25, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#e2c598';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-8, 1 + bob);
    c.lineTo(-3, 2.2 + bob);
    c.moveTo(-4, -2.5 + bob);
    c.lineTo(1, -1 + bob);
    c.moveTo(-7, 4.5 + bob);
    c.lineTo(-2, 5 + bob);
    c.stroke();

    // SIGNATURE: Flared / "flanged" ginger-copper neck fluff & hackle collar!
    // Outer sweeping flared neck silhouette (wider along the back & front throat)
    c.fillStyle = '#b8683a';
    c.strokeStyle = '#3b2114';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(0, -14 + bob);
    c.quadraticCurveTo(-5, -7 + bob, -4.5, 0 + bob); // flared back ruff
    c.lineTo(0.5, 3 + bob);
    c.quadraticCurveTo(6, 7.5 + bob, 12.5, 3.5 + bob); // flanged forward chest/beard fluff!
    c.quadraticCurveTo(15.5, -1.5 + bob, 13, -7 + bob);
    c.quadraticCurveTo(11, -12 + bob, 8.5, -16 + bob);
    c.closePath();
    c.fill();
    c.stroke();

    // Pointed ginger-gold hackle feathers with dark black centers at lower collar
    c.fillStyle = '#1f1916';
    c.beginPath();
    c.moveTo(-3, -3 + bob);
    c.lineTo(-1, 2.5 + bob);
    c.lineTo(1.2, -1.5 + bob);
    c.lineTo(3, 3.5 + bob);
    c.lineTo(5, -1 + bob);
    c.lineTo(6.8, 3 + bob);
    c.lineTo(8.5, -2 + bob);
    c.closePath();
    c.fill();
    c.strokeStyle = '#df9a58';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(-2, -4 + bob);
    c.lineTo(-1, 2 + bob);
    c.moveTo(2, -4 + bob);
    c.lineTo(3, 2.8 + bob);
    c.moveTo(6, -4 + bob);
    c.lineTo(6.8, 2.5 + bob);
    c.stroke();

    // Forward-flared cinnamon beard tuft (classic flanged look from the photo!)
    c.fillStyle = '#cc7a45';
    c.beginPath();
    c.moveTo(7.5, -9 + bob);
    c.quadraticCurveTo(16.5, -6 + bob, 14.5, 1 + bob);
    c.quadraticCurveTo(9, 0.5 + bob, 6.5, -4 + bob);
    c.closePath();
    c.fill();
    c.strokeStyle = '#5e321a';
    c.lineWidth = 1.2;
    c.stroke();

    // Tiny peek of pinkish-red wattle tucked under beard fluff
    c.fillStyle = '#d96e68';
    c.beginPath();
    c.ellipse(9.5, -2.5 + bob, 1.5, 2.8, 0.25, 0, Math.PI * 2);
    c.fill();

    // Ginger-brown head crown (tilts up when looking up!)
    c.save();
    if (p.isLookingUp) {
      c.translate(6.8, -14.8 + bob);
      c.rotate(-0.46);
      c.translate(-6.8, 14.8 - bob);
    }
    c.fillStyle = '#b96c3e';
    c.strokeStyle = '#2f1b0f';
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(6.8, -14.8 + bob, 6.8, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Soft pale-cream cheek tuft flaring back past the eye (just like Pepper!)
    c.fillStyle = '#f2dec2';
    c.beginPath();
    c.moveTo(4, -13.5 + bob);
    c.quadraticCurveTo(10.5, -14 + bob, 11.5, -9.8 + bob);
    c.quadraticCurveTo(6.5, -8.8 + bob, 1.5, -10.5 + bob);
    c.closePath();
    c.fill();

    // Small neat pinkish-red Pea Comb
    c.fillStyle = '#de6268';
    c.strokeStyle = '#782c31';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(7.6, -21 + bob, 2.0, 0, Math.PI * 2);
    c.arc(10.1, -20.2 + bob, 2.3, 0, Math.PI * 2);
    c.arc(12.2, -18.8 + bob, 1.7, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Horn-grey / charcoal beak (with tiny pale lower edge)
    c.fillStyle = '#5a5f66';
    c.strokeStyle = '#1f2226';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(12.4, -15.4 + bob);
    c.lineTo(18.8, -13 + bob);
    c.lineTo(12.4, -10.9 + bob);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#c9be99';
    c.beginPath();
    c.moveTo(12.8, -12.1 + bob);
    c.lineTo(17.2, -12.6 + bob);
    c.lineTo(12.8, -11.2 + bob);
    c.closePath();
    c.fill();

    // Expressive dark amber-black eye
    c.fillStyle = '#241812';
    c.beginPath();
    c.arc(9.4, -15.6 + bob, 2.1, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(10, -16.2 + bob, 0.75, 0, Math.PI * 2);
    c.fill();
    c.restore(); // end Pepper head tilt

    // Dark laced mottled brown wing (graceful long flutter!)
    const wingAngle = !p.grounded
      ? (p.isFluttering ? Math.sin(time * 40) * 0.95 - 0.55 : -0.45)
      : (running ? Math.sin(p.runFrame * 1.4) * 0.22 : 0.08);
    c.save();
    c.translate(-1, 1 + bob);
    c.rotate(wingAngle);
    c.fillStyle = '#593c28';
    c.strokeStyle = '#261810';
    c.lineWidth = 1.5;
    c.beginPath();
    c.ellipse(-4, 2, 10.2, 5.2, -0.15, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Cream-gold feather lacing lines across the wing
    c.strokeStyle = '#dfc195';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(-4, 1, 5.8, 0.25, Math.PI - 0.45);
    c.moveTo(-9, 1.5);
    c.lineTo(-4.5, 3);
    c.moveTo(-6, -1);
    c.lineTo(-1, 0.5);
    c.stroke();
    c.restore();

    c.restore();
    c.globalAlpha = 1;
  }

  function drawGingerChicken(p, c = ctx) {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const blink = p.invuln > 0 && Math.floor(time * 18) % 2 === 0;
    if (blink) c.globalAlpha = 0.45;

    c.save();
    c.translate(cx, cy + 4);
    c.scale(p.facing, 1);

    const running = p.grounded && Math.abs(p.vx) > 20;
    const crowing = (p.crowAnim || 0) > 0;
    const bob = running ? Math.abs(Math.sin(p.runFrame * 1.1)) * -3.5 : Math.sin(time * 3.0) * 1.1;
    const legSwing = running ? Math.sin(p.runFrame * 1.4) * 6.5 : 0;
    const neckLift = crowing ? -4.5 : 0;

    // Long sturdy golden-yellow rooster legs (traditional Rhode Island Red!)
    c.strokeStyle = '#dfbd74';
    c.lineWidth = 3.8;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4.5, 10 + bob);
    c.lineTo(-4.5 + legSwing, 20.5);
    c.lineTo(1.5 + legSwing, 20.5);
    c.moveTo(4.5, 10 + bob);
    c.lineTo(4.5 - legSwing, 20.5);
    c.lineTo(10.5 - legSwing, 20.5);
    c.stroke();

    // Sweeping glossy emerald-black rooster sickle tail feathers
    c.fillStyle = '#121d1c';
    c.strokeStyle = '#080e0d';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(-11, 0 + bob);
    c.quadraticCurveTo(-30, -14 + bob, -29, 7 + bob);
    c.quadraticCurveTo(-24, -4 + bob, -13, 3 + bob);
    c.closePath();
    c.fill();
    c.stroke();
    // Secondary arched emerald-black sickle plume
    c.beginPath();
    c.moveTo(-10, 2 + bob);
    c.quadraticCurveTo(-26, -8 + bob, -23, 12 + bob);
    c.quadraticCurveTo(-20, 0 + bob, -11, 5 + bob);
    c.closePath();
    c.fill();
    // Deep mahogany saddle feathers cascading down back toward tail
    c.fillStyle = '#5c2014';
    c.beginPath();
    c.moveTo(-6, -4 + bob);
    c.quadraticCurveTo(-18, -8 + bob, -19, 4 + bob);
    c.quadraticCurveTo(-12, 0 + bob, -6, 4 + bob);
    c.closePath();
    c.fill();
    // Subtle dark-teal rooster sheen on sickle tail
    c.strokeStyle = '#2d6361';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(-15, -4 + bob);
    c.quadraticCurveTo(-25, -5 + bob, -27, 4 + bob);
    c.stroke();

    // Classic horizontal brick-shaped deep mahogany-red Rhode Island Red body
    c.fillStyle = '#5c1f14';
    c.strokeStyle = '#260d08';
    c.lineWidth = 2.0;
    c.beginPath();
    c.ellipse(-1, 3 + bob, 16, 12.2, -0.06, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Rich dark-chestnut breast & rounded fluffy thigh feathers
    c.fillStyle = '#73291a';
    c.beginPath();
    c.ellipse(5.5, 3 + bob, 9.2, 9.8, -0.08, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#692416';
    c.beginPath();
    c.ellipse(1.5, 10 + bob, 7.2, 5.2, 0, 0, Math.PI * 2);
    c.fill();

    // Glossy cascading dark-copper / black hackle cape draped broadly over chest & shoulders
    c.fillStyle = '#24130f';
    c.strokeStyle = '#140a07';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-5, -4 + bob);
    c.quadraticCurveTo(-3, -13 + bob + neckLift * 0.5, 3.5, -18.5 + bob + neckLift);
    c.lineTo(11, -17.5 + bob + neckLift);
    c.quadraticCurveTo(14.5, -9 + bob + neckLift * 0.3, 13.5, 1 + bob);
    c.lineTo(9.5, 4 + bob);
    c.lineTo(6.5, 0.5 + bob);
    c.lineTo(3, 4.2 + bob);
    c.lineTo(-0.5, 0 + bob);
    c.lineTo(-3, 2.5 + bob);
    c.closePath();
    c.fill();
    c.stroke();
    // Fine glossy bronze-copper hackle feather streaks
    c.strokeStyle = '#9e4c2a';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(1.5, -14.5 + bob + neckLift * 0.6);
    c.lineTo(-1, -2.5 + bob);
    c.moveTo(4.8, -15.5 + bob + neckLift * 0.7);
    c.lineTo(3.2, -1 + bob);
    c.moveTo(8, -15 + bob + neckLift * 0.7);
    c.lineTo(7.4, -0.5 + bob);
    c.moveTo(10.6, -13.5 + bob + neckLift * 0.6);
    c.lineTo(11.2, 0.5 + bob);
    c.stroke();

    // Head (calm stately upright stance when standing, proud tilt back when crowing!)
    c.save();
    c.translate(8, -17.5 + bob + neckLift);
    c.rotate(crowing ? -0.45 : (p.isLookingUp ? -0.46 : 0));

    c.fillStyle = '#5c1f14';
    c.strokeStyle = '#260d08';
    c.lineWidth = 1.7;
    c.beginPath();
    c.arc(0, 0, 7.1, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Crimson red rooster face & ear patch
    c.fillStyle = '#cc3749';
    c.beginPath();
    c.ellipse(2.5, 0.8, 4.4, 4.1, -0.05, 0, Math.PI * 2);
    c.fill();

    // Large upright crimson serrated single comb (with authentic dark-plum rear tip!)
    c.fillStyle = '#d63348';
    c.strokeStyle = '#5e1421';
    c.lineWidth = 1.0;
    c.beginPath();
    c.moveTo(-6.2, -4.5);
    c.lineTo(-7.2, -11.5);
    c.lineTo(-3.6, -8.2);
    c.lineTo(-2.2, -13.8);
    c.lineTo(0.3, -8.8);
    c.lineTo(2.4, -14);
    c.lineTo(4.2, -8.6);
    c.lineTo(6.4, -12.4);
    c.lineTo(7, -6.5);
    c.lineTo(5.6, -3.5);
    c.closePath();
    c.fill();
    c.stroke();
    // Subtle dark purplish-black tip on the rear blade of the comb (just like Ginger!)
    c.fillStyle = '#402633';
    c.beginPath();
    c.moveTo(-6.2, -4.5);
    c.lineTo(-7.2, -11.5);
    c.lineTo(-4.2, -8.8);
    c.lineTo(-3.2, -5.2);
    c.closePath();
    c.fill();

    // Beak (compact horn beak, opens wide when crowing!)
    c.fillStyle = '#c9974b';
    c.strokeStyle = '#3b2512';
    c.lineWidth = 1.25;
    if (crowing) {
      c.beginPath();
      c.moveTo(6, -1.6);
      c.lineTo(13.2, -4.0);
      c.lineTo(6.5, 1.0);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(6, 1.0);
      c.lineTo(12.6, 4.0);
      c.lineTo(6.2, 2.8);
      c.closePath();
      c.fill();
      c.stroke();
    } else {
      c.beginPath();
      c.moveTo(6, -1.2);
      c.lineTo(12.4, 0.8);
      c.lineTo(6, 2.6);
      c.closePath();
      c.fill();
      c.stroke();
    }

    // Full hanging bright crimson double wattles
    c.fillStyle = '#cf2d42';
    c.strokeStyle = '#6e1623';
    c.lineWidth = 0.9;
    c.beginPath();
    c.ellipse(5, 6.4, 2.7, 4.8, 0.14, 0, Math.PI * 2);
    c.ellipse(7.5, 5.8, 2.2, 4.1, -0.06, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Bright alert amber-red rooster eye
    c.fillStyle = '#e08926';
    c.beginPath();
    c.arc(2.5, -0.9, 2.1, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#141414';
    c.beginPath();
    c.arc(2.9, -0.9, 1.2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(3.3, -1.5, 0.65, 0, Math.PI * 2);
    c.fill();

    c.restore(); // end head

    // Glossy deep mahogany-bronze rooster wing
    const wingAngle = !p.grounded
      ? (p.isFluttering ? Math.sin(time * 40) * 0.85 - 0.45 : -0.35)
      : (crowing ? -0.25 : running ? Math.sin(p.runFrame * 1.4) * 0.2 : 0.06);
    c.save();
    c.translate(-1.5, 2.5 + bob);
    c.rotate(wingAngle);
    c.fillStyle = '#4f1b11';
    c.strokeStyle = '#1c0a06';
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(-3.5, 2.0, 11.4, 5.8, -0.1, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.strokeStyle = '#994726';
    c.lineWidth = 1.3;
    c.beginPath();
    c.arc(-3.5, 1.0, 6.2, 0.25, Math.PI - 0.45);
    c.stroke();
    c.restore();

    c.restore();
    c.globalAlpha = 1;
  }

  function drawButtercupSpots(c, x, y, w, h) {
    // Organic black spangled dots characteristic of Sicilian Buttercup plumage!
    c.fillStyle = '#1d1a17';
    let row = 0;
    for (let sy = y; sy < y + h; sy += 4.2) {
      const xOff = (row % 2) * 2.5;
      for (let sx = x + xOff; sx < x + w; sx += 5.0) {
        c.beginPath();
        c.ellipse(sx, sy, 1.55, 1.05, ((row + sx) % 3 - 1) * 0.2, 0, Math.PI * 2);
        c.fill();
      }
      row++;
    }
  }

  function drawPiquinChicken(p, c = ctx) {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const blink = p.invuln > 0 && Math.floor(time * 18) % 2 === 0;
    if (blink) c.globalAlpha = 0.45;

    c.save();
    c.translate(cx, cy + 2);
    c.scale(p.facing, 1);

    const running = p.grounded && Math.abs(p.vx) > 20;
    const bob = running ? Math.abs(Math.sin(p.runFrame * 1.1)) * -3.5 : Math.sin(time * 3.8) * 1.2;
    const legSwing = running ? Math.sin(p.runFrame * 1.4) * 6 : 0;

    // Slender willow / slate-green legs (authentic Sicilian Buttercup!)
    c.strokeStyle = '#6f8776';
    c.lineWidth = 2.8;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-3.5, 9 + bob);
    c.lineTo(-3.5 + legSwing, 16.5);
    c.lineTo(1.5 + legSwing, 16.5);
    c.moveTo(3.5, 9 + bob);
    c.lineTo(3.5 - legSwing, 16.5);
    c.lineTo(8.5 - legSwing, 16.5);
    c.stroke();

    // Tall dark charcoal outer tail framing gold-spangled inner tail
    c.fillStyle = '#262422';
    c.strokeStyle = '#141210';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(-9, 2 + bob);
    c.quadraticCurveTo(-24, -8 + bob, -18, -19 + bob);
    c.quadraticCurveTo(-11, -14 + bob, -8.5, -3 + bob);
    c.closePath();
    c.fill();
    c.stroke();
    c.save();
    c.beginPath();
    c.moveTo(-8, 2.5 + bob);
    c.quadraticCurveTo(-20, -6 + bob, -14, -15 + bob);
    c.quadraticCurveTo(-9, -11 + bob, -7, -2 + bob);
    c.closePath();
    c.fillStyle = '#d9a452';
    c.fill();
    c.clip();
    drawButtercupSpots(c, -21, -17 + bob, 16, 22);
    c.restore();
    c.strokeStyle = '#2a1d14';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(-8, 2.5 + bob);
    c.quadraticCurveTo(-20, -6 + bob, -14, -15 + bob);
    c.quadraticCurveTo(-9, -11 + bob, -7, -2 + bob);
    c.closePath();
    c.stroke();

    // Dainty golden-buff body with crisp black spangling
    c.save();
    c.beginPath();
    c.ellipse(-1, 2.5 + bob, 12.2, 10.2, -0.05, 0, Math.PI * 2);
    c.fillStyle = '#e0ae5c';
    c.fill();
    c.clip();
    drawButtercupSpots(c, -14, -9 + bob, 28, 22);
    c.restore();
    c.strokeStyle = '#2f1b0f';
    c.lineWidth = 1.9;
    c.beginPath();
    c.ellipse(-1, 2.5 + bob, 12.2, 10.2, -0.05, 0, Math.PI * 2);
    c.stroke();

    // Clean smooth golden-amber neck (signature Buttercup contrast!)
    c.fillStyle = '#e69f42';
    c.strokeStyle = '#4a2b12';
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(5.5, -6 + bob, 5.8, 8.8, -0.16, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Petite golden-buff head (tilts up when looking up!)
    c.save();
    if (p.isLookingUp) {
      c.translate(6.8, -12.5 + bob);
      c.rotate(-0.46);
      c.translate(-6.8, 12.5 - bob);
    }
    c.fillStyle = '#e6a549';
    c.strokeStyle = '#2f1b0f';
    c.lineWidth = 1.7;
    c.beginPath();
    c.arc(6.8, -12.5 + bob, 6.4, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Rosy red face skin
    c.fillStyle = '#e05862';
    c.beginPath();
    c.ellipse(9.2, -12 + bob, 3.6, 3.4, -0.1, 0, Math.PI * 2);
    c.fill();

    // Crisp bright WHITE ear lobe (distinctive in Piquin's photo!)
    c.fillStyle = '#f8f5f2';
    c.strokeStyle = '#b8a89e';
    c.lineWidth = 0.8;
    c.beginPath();
    c.ellipse(5.8, -9.8 + bob, 2.2, 1.8, 0.2, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // SIGNATURE: Bright red cup-shaped Buttercup crown comb!
    c.fillStyle = '#e62e3d';
    c.strokeStyle = '#7d161d';
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(3.5, -17.5 + bob);
    c.lineTo(3.0, -21.8 + bob);
    c.lineTo(5.0, -19.2 + bob);
    c.lineTo(6.5, -22.4 + bob);
    c.lineTo(8.2, -19.2 + bob);
    c.lineTo(9.8, -22.0 + bob);
    c.lineTo(11.0, -18.5 + bob);
    c.lineTo(12.2, -20.2 + bob);
    c.lineTo(11.6, -16.6 + bob);
    c.closePath();
    c.fill();
    c.stroke();

    // Small neat bright red double wattles
    c.fillStyle = '#de2c3a';
    c.beginPath();
    c.ellipse(10.8, -7.8 + bob, 1.8, 2.8, 0.2, 0, Math.PI * 2);
    c.fill();

    // Horn-tan beak
    c.fillStyle = '#d9be8a';
    c.strokeStyle = '#3b2d22';
    c.lineWidth = 1.25;
    c.beginPath();
    c.moveTo(12.0, -13.2 + bob);
    c.lineTo(17.8, -11.0 + bob);
    c.lineTo(12.0, -8.9 + bob);
    c.closePath();
    c.fill();
    c.stroke();

    // Bright dark eye
    c.fillStyle = '#1a1614';
    c.beginPath();
    c.arc(9.4, -13.0 + bob, 1.85, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(9.9, -13.5 + bob, 0.65, 0, Math.PI * 2);
    c.fill();
    c.restore(); // end Piquin head tilt

    // Golden-spangled wing (nimble high-flier flap!)
    const wingAngle = !p.grounded
      ? (p.isFluttering ? Math.sin(time * 44) * 0.9 - 0.5 : (p.usedDoubleJump ? Math.sin(time * 32) * 0.6 - 0.45 : -0.4))
      : (running ? Math.sin(p.runFrame * 1.4) * 0.24 : 0.08);
    c.save();
    c.translate(-1, 1.8 + bob);
    c.rotate(wingAngle);
    c.beginPath();
    c.ellipse(-3.5, 1.8, 8.8, 4.6, -0.14, 0, Math.PI * 2);
    c.fillStyle = '#e0aa54';
    c.fill();
    c.clip();
    drawButtercupSpots(c, -13, -4, 20, 12);
    c.restore();
    c.save();
    c.translate(-1, 1.8 + bob);
    c.rotate(wingAngle);
    c.strokeStyle = '#2f1b0f';
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(-3.5, 1.8, 8.8, 4.6, -0.14, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    c.restore();
    c.globalAlpha = 1;
  }

  function drawChicken(p, c = ctx) {
    const chId = p.character || selectedChicken;
    if (chId === 'pepper') {
      drawPepperChicken(p, c);
      return;
    }
    if (chId === 'nutmeg') {
      drawNutmegChicken(p, c);
      return;
    }
    if (chId === 'ginger') {
      drawGingerChicken(p, c);
      return;
    }
    if (chId === 'piquin') {
      drawPiquinChicken(p, c);
      return;
    }
    const prevCtx = ctx;
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const blink = p.invuln > 0 && Math.floor(time * 18) % 2 === 0;
    if (blink) c.globalAlpha = 0.45;
    // Shimmering Mario-Star rainbow aura during Salt's "Ouuuuuuh!" shield!
    if ((p.ouuuhTimer || 0) > 0) {
      const pulse = 1 + Math.sin(time * 18) * 0.12;
      const hue = (time * 360) % 360;
      c.save();
      c.globalAlpha = p.ouuuhTimer < 1.2 && Math.floor(time * 14) % 2 === 0 ? 0.35 : 0.72;
      c.strokeStyle = `hsl(${hue}, 95%, 65%)`;
      c.lineWidth = 4;
      c.beginPath();
      c.ellipse(cx, cy, 24 * pulse, 26 * pulse, 0, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = `hsla(${(hue + 60) % 360}, 95%, 75%, 0.25)`;
      c.fill();
      c.restore();
    }
    const _useCustom = c !== ctx;
    if (_useCustom) {
      // Redirect Salt drawing smoothly onto preview canvas when needed
      ctx = c;
    }

    ctx.save();
    ctx.translate(cx, cy + 2);
    ctx.scale(p.facing, 1);

    const running = p.grounded && Math.abs(p.vx) > 20;
    const bob = running ? Math.abs(Math.sin(p.runFrame * 1.1)) * -3.5 : Math.sin(time * 3.5) * 1.2;
    const legSwing = running ? Math.sin(p.runFrame * 1.4) * 6 : 0;

    // Slate-grey legs (like the real Salt!)
    ctx.strokeStyle = '#687378';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 10 + bob);
    ctx.lineTo(-4 + legSwing, 16);
    ctx.lineTo(1 + legSwing, 16);
    ctx.moveTo(4, 10 + bob);
    ctx.lineTo(4 - legSwing, 16);
    ctx.lineTo(9 - legSwing, 16);
    ctx.stroke();

    // Black-edged outer tail framing fluffy white tail feathers
    ctx.fillStyle = '#181a21';
    ctx.strokeStyle = '#101216';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-12, 2 + bob);
    ctx.quadraticCurveTo(-26, -7 + bob, -20.5, -17 + bob);
    ctx.quadraticCurveTo(-13.5, -13 + bob, -10.5, -3 + bob);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fffdf7';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-10, 3 + bob);
    ctx.quadraticCurveTo(-22, -4 + bob, -17, -13.5 + bob);
    ctx.quadraticCurveTo(-11.5, -10 + bob, -8.5, -2 + bob);
    ctx.fill();
    ctx.stroke();

    // Plump Fluffy WHITE Body
    ctx.fillStyle = '#fffdf8';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-1, 3 + bob, 14.5, 11.5, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // SIGNATURE: Streaked Black-and-Cream Hackle Collar draping over white breast!
    ctx.fillStyle = '#181a21';
    ctx.beginPath();
    ctx.moveTo(-1, -6 + bob);
    ctx.quadraticCurveTo(-4, 0 + bob, -2.5, 6 + bob);
    ctx.lineTo(0.5, 3 + bob);
    ctx.lineTo(2.8, 7.2 + bob);
    ctx.lineTo(5.6, 3.2 + bob);
    ctx.lineTo(8.5, 6.8 + bob);
    ctx.lineTo(11, 2.5 + bob);
    ctx.lineTo(13, 5.2 + bob);
    ctx.quadraticCurveTo(13.5, -3 + bob, 10.5, -10.5 + bob);
    ctx.quadraticCurveTo(5, -12 + bob, -1, -6 + bob);
    ctx.closePath();
    ctx.fill();
    // Soft cream/white feather streaking across upper neck (just like the photo!)
    ctx.fillStyle = '#f2ede1';
    ctx.beginPath();
    ctx.ellipse(6.5, -8 + bob, 6.2, 5.2, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#181a21';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(2.2, -10 + bob);
    ctx.lineTo(0.8, -1.5 + bob);
    ctx.moveTo(4.6, -11 + bob);
    ctx.lineTo(3.8, 0 + bob);
    ctx.moveTo(7.1, -10.5 + bob);
    ctx.lineTo(6.8, -1 + bob);
    ctx.moveTo(9.5, -9.5 + bob);
    ctx.lineTo(9.8, -2 + bob);
    ctx.stroke();

    // White Head Crown + soft rosy red face skin (tilts up when looking up!)
    ctx.save();
    if (p.isLookingUp) {
      ctx.translate(8, -11.5 + bob);
      ctx.rotate(-0.46);
      ctx.translate(-8, 11.5 - bob);
    }
    ctx.fillStyle = '#fffdf8';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(8, -11.5 + bob, 7.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e56f73';
    ctx.beginPath();
    ctx.ellipse(10.8, -10.8 + bob, 4.4, 4.2, -0.1, 0, Math.PI * 2);
    ctx.fill();
    // Tiny pale ear lobe
    ctx.fillStyle = '#f5d7db';
    ctx.beginPath();
    ctx.ellipse(6.8, -8.5 + bob, 1.9, 1.6, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Tall Upright Bright Red Serrated Single Comb
    ctx.fillStyle = '#e0313d';
    ctx.strokeStyle = '#801720';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(3, -17.5 + bob);
    ctx.lineTo(4, -22 + bob);
    ctx.lineTo(6.4, -19.2 + bob);
    ctx.lineTo(7.8, -24 + bob);
    ctx.lineTo(10, -19.8 + bob);
    ctx.lineTo(11.8, -23.5 + bob);
    ctx.lineTo(13.2, -19 + bob);
    ctx.lineTo(15, -20.5 + bob);
    ctx.lineTo(14.5, -16 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pale horn-beige beak (matches real Salt!)
    ctx.fillStyle = '#dfd0b8';
    ctx.strokeStyle = '#3b2d22';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(14.2, -12.4 + bob);
    ctx.lineTo(20.6, -10.2 + bob);
    ctx.lineTo(14.2, -7.8 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Fuller Bright Red Double Wattles
    ctx.fillStyle = '#de2c38';
    ctx.strokeStyle = '#801720';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(13.5, -5.8 + bob, 2.2, 3.6, 0.22, 0, Math.PI * 2);
    ctx.ellipse(15.6, -6.2 + bob, 1.9, 3.2, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Expressive Eye
    ctx.fillStyle = '#181a21';
    ctx.beginPath();
    ctx.arc(11.2, -12 + bob, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(11.8, -12.6 + bob, 0.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore(); // end Salt head tilt

    // White outer wing with crisp black-and-white inner tip peeking underneath!
    const wingAngle = !p.grounded
      ? (p.isFluttering ? Math.sin(time * 42) * 0.9 - 0.5 : -0.45)
      : (running ? Math.sin(p.runFrame * 1.4) * 0.22 : 0.08);
    ctx.save();
    ctx.translate(-1, 2 + bob);
    ctx.rotate(wingAngle);
    // Dark inner primary feather edge peeking out
    ctx.fillStyle = '#1b1d24';
    ctx.beginPath();
    ctx.ellipse(-4.5, 4, 8.8, 3.8, -0.15, 0, Math.PI * 2);
    ctx.fill();
    // Fluffy white outer wing coverts
    ctx.fillStyle = '#fffdf8';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(-3.5, 1.8, 9.5, 5, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.globalAlpha = 1;
    if (_useCustom) ctx = prevCtx;
  }

  // -------------------------------------------------------------------------
  // COLLECTIBLES: PECANS & COLA BOTTLES
  // -------------------------------------------------------------------------
  function drawPecan(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 2.5 + x * 0.05) * 0.14);

    // Subtle warm aura
    ctx.fillStyle = 'rgba(255, 214, 120, 0.28)';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();

    // Pecan shell (rich golden-brown oval with pointed tips)
    ctx.fillStyle = '#9c5c29';
    ctx.strokeStyle = '#3b210e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 12, 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Lighter shell highlight & ridge lines
    ctx.fillStyle = '#c88342';
    ctx.beginPath();
    ctx.ellipse(-2.5, -2, 3.6, 6.5, 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5a3113';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.quadraticCurveTo(2, 0, -1, 10);
    ctx.stroke();

    // Glint
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(-3.5, -4.5, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawColaBottle(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(time * 2.8 + x * 0.03) * 0.1);

    // Sparkling halo to signify high-value bonus!
    const pulse = 1 + Math.sin(time * 5 + y) * 0.12;
    ctx.fillStyle = 'rgba(255, 224, 130, 0.36)';
    ctx.beginPath();
    ctx.arc(0, 0, 19 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Contoured classic glass bottle silhouette
    ctx.fillStyle = '#d9f2ee';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-4, -15);
    ctx.lineTo(4, -15);
    ctx.lineTo(4.5, -7);
    ctx.quadraticCurveTo(9, -2, 8.5, 4);
    ctx.quadraticCurveTo(6.5, 8, 8, 13);
    ctx.quadraticCurveTo(8, 16, 0, 16);
    ctx.quadraticCurveTo(-8, 16, -8, 13);
    ctx.quadraticCurveTo(-6.5, 8, -8.5, 4);
    ctx.quadraticCurveTo(-9, -2, -4.5, -7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dark caramel cola liquid inside
    ctx.fillStyle = '#3d160e';
    ctx.beginPath();
    ctx.moveTo(-6, -2);
    ctx.lineTo(6, -2);
    ctx.quadraticCurveTo(7.5, 4, 6.2, 12.5);
    ctx.quadraticCurveTo(0, 14.5, -6.2, 12.5);
    ctx.quadraticCurveTo(-7.5, 4, -6, -2);
    ctx.fill();

    // Iconic red band label
    ctx.fillStyle = '#e02424';
    ctx.fillRect(-7.2, 1, 14.4, 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-5, 3.8, 10, 1.5); // crisp white script ribbon

    // Silver/red cap
    ctx.fillStyle = '#e02424';
    ctx.fillRect(-4.5, -17, 9, 4);
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-4.5, -17, 9, 4);

    // Glass shine
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(-3.8, -6, 2, 16);

    // Twinkle star
    if (Math.sin(time * 6 + x) > 0.35) {
      ctx.fillStyle = '#fff9c4';
      ctx.fillRect(10, -13, 2, 7);
      ctx.fillRect(7.5, -10.5, 7, 2);
    }

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // ENEMIES: SQUIRREL, GRACKLE & RACCOON
  // -------------------------------------------------------------------------
  function drawSquirrel(e) {
    ctx.save();
    ctx.translate(e.x, e.y + (e.alive ? 0 : 8));
    const dir = e.vx >= 0 ? 1 : -1;
    ctx.scale(dir, e.alive ? 1 : 0.35);

    const hop = e.alive ? Math.abs(Math.sin(time * 12 + e.x * 0.05)) * -3 : 0;

    // Big fluffy curved tail
    ctx.fillStyle = '#b5612a';
    ctx.strokeStyle = '#3a2010';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, 6 + hop);
    ctx.bezierCurveTo(-24, 2 + hop, -26, -18 + hop, -10, -16 + hop);
    ctx.bezierCurveTo(-4, -15 + hop, -12, -2 + hop, -4, 4 + hop);
    ctx.fill();
    ctx.stroke();

    // Body
    ctx.fillStyle = '#c97134';
    ctx.beginPath();
    ctx.ellipse(0, 4 + hop, 11, 9, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cream belly
    ctx.fillStyle = '#f5dec0';
    ctx.beginPath();
    ctx.ellipse(4, 6 + hop, 5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head + pointy ears
    ctx.fillStyle = '#c97134';
    ctx.beginPath();
    ctx.arc(8, -6 + hop, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(4, -11 + hop);
    ctx.lineTo(3, -18 + hop);
    ctx.lineTo(9, -12 + hop);
    ctx.fill();
    ctx.stroke();

    // Eye & nose
    ctx.fillStyle = '#181412';
    ctx.beginPath();
    ctx.arc(10.5, -7 + hop, 2, 0, Math.PI * 2);
    ctx.arc(15, -4.5 + hop, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawGrackle(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.scale(e.dir, e.alive ? 1 : 0.35);

    const flap = Math.sin(time * 16 + e.phase) * 0.65;

    // Long slender tail
    ctx.fillStyle = '#161b26';
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-26, -3);
    ctx.lineTo(-24, 5);
    ctx.closePath();
    ctx.fill();

    // Sleek iridescent black/purple-teal body (cached gradient avoids per-frame alloc)
    if (!drawGrackle._bodyGrad) {
      const g = ctx.createLinearGradient(-12, -8, 12, 8);
      g.addColorStop(0, '#121826');
      g.addColorStop(0.5, '#2b244d');
      g.addColorStop(1, '#14383b');
      drawGrackle._bodyGrad = g;
    }
    ctx.fillStyle = drawGrackle._bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 8, -0.05, 0, Math.PI * 2);
    ctx.fill();

    // Flapping iridescent wing
    ctx.save();
    ctx.rotate(flap);
    ctx.fillStyle = '#1c2638';
    ctx.beginPath();
    ctx.moveTo(-4, -2);
    ctx.quadraticCurveTo(-8, -18, 6, -16);
    ctx.lineTo(8, -2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Head + sharp dark beak + piercing yellow grackle eye!
    ctx.fillStyle = '#14383b';
    ctx.beginPath();
    ctx.arc(11, -3, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b1d24';
    ctx.beginPath();
    ctx.moveTo(16, -5);
    ctx.lineTo(24, -2.5);
    ctx.lineTo(16, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe033';
    ctx.beginPath();
    ctx.arc(13, -4, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(13.5, -4, 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawRaccoon(e) {
    ctx.save();
    ctx.translate(e.x, e.y + (e.alive ? 0 : 10));
    const dir = e.vx >= 0 ? 1 : -1;
    ctx.scale(dir, e.alive ? 1 : 0.35);

    const waddle = e.alive ? Math.sin(time * 11 + e.x * 0.04) * 2.5 : 0;

    // Striped bushy tail
    ctx.fillStyle = '#6f7378';
    ctx.strokeStyle = '#26282b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-16, 2 + waddle * 0.4, 10, 5.5, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#26282b';
    ctx.fillRect(-19, -3, 3.5, 10);
    ctx.fillRect(-13, -2, 3.5, 9);

    // Chubby grey body
    ctx.fillStyle = '#7d8287';
    ctx.beginPath();
    ctx.ellipse(-1, 5 + waddle * 0.5, 14, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Head
    ctx.fillStyle = '#8b9096';
    ctx.beginPath();
    ctx.arc(10, -4 + waddle * 0.5, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Classic Bandit Mask
    ctx.fillStyle = '#1e2024';
    ctx.beginPath();
    ctx.ellipse(12.5, -4 + waddle * 0.5, 6.5, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(13.5, -4.5 + waddle * 0.5, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(14, -4.5 + waddle * 0.5, 0.9, 0, Math.PI * 2);
    ctx.fill();

    // Round ears & snout
    ctx.fillStyle = '#5a5e63';
    ctx.beginPath();
    ctx.arc(6, -13 + waddle * 0.5, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.ellipse(18, -2 + waddle * 0.5, 3.5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(20, -2.5 + waddle * 0.5, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawArmadillo(e) {
    ctx.save();
    ctx.translate(e.x, e.y + (e.alive ? 0 : 8));
    if (e.armState === 'shell' || e.armState === 'rolling') {
      // Curled banded armadillo ball! (spins rapidly when kicked!)
      ctx.rotate(e.armState === 'rolling' ? (e.spinAngle || 0) : 0);
      ctx.fillStyle = '#9e8f7c';
      ctx.strokeStyle = '#332b23';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 1, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Segmented armor bands wrapping around the ball
      ctx.strokeStyle = '#5c4e3f';
      ctx.lineWidth = 2.2;
      for (const ang of [-0.65, 0, 0.65]) {
        ctx.beginPath();
        ctx.arc(0, 1, 11.5, ang - 0.9, ang + 0.9);
        ctx.stroke();
      }
      ctx.fillStyle = '#cbbca6';
      ctx.beginPath();
      ctx.arc(-4, -3, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const dir = e.vx >= 0 ? 1 : -1;
    ctx.scale(dir, e.alive ? 1 : 0.35);
    const bob = e.alive ? Math.sin(time * 10 + e.x * 0.06) * 1.4 : 0;

    // Armored tapering tail
    ctx.fillStyle = '#8a7b69';
    ctx.strokeStyle = '#332b23';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-14, 6 + bob);
    ctx.lineTo(-27, 10 + bob);
    ctx.lineTo(-14, 11 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Little sturdy claws
    ctx.fillStyle = '#6b5c4d';
    ctx.fillRect(-10, 10, 6, 5);
    ctx.fillRect(4, 10, 6, 5);

    // Classic dome-shaped banded carapace shell
    ctx.fillStyle = '#9e8f7c';
    ctx.strokeStyle = '#332b23';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-2, 4 + bob, 15.5, 11, 0, Math.PI, 0, false);
    ctx.lineTo(13.5, 10 + bob);
    ctx.lineTo(-17.5, 10 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Banded armor ridges across back
    ctx.strokeStyle = '#5c4e3f';
    ctx.lineWidth = 2;
    for (const bx of [-10, -4.5, 1, 6.5]) {
      ctx.beginPath();
      ctx.moveTo(bx, -5.5 + bob);
      ctx.quadraticCurveTo(bx - 2, 2 + bob, bx, 10 + bob);
      ctx.stroke();
    }

    // Soft pale-tan snout, head, eye & cute big ears
    ctx.fillStyle = '#cbbca6';
    ctx.strokeStyle = '#332b23';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(10, 2 + bob);
    ctx.lineTo(23, 6 + bob);
    ctx.lineTo(20, 10 + bob);
    ctx.lineTo(10, 9 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Ear
    ctx.fillStyle = '#b5a38b';
    ctx.beginPath();
    ctx.ellipse(10.5, -3 + bob, 2.8, 5.2, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Eye & nose tip
    ctx.fillStyle = '#1d1916';
    ctx.beginPath();
    ctx.arc(14.5, 4.5 + bob, 1.8, 0, Math.PI * 2);
    ctx.arc(22.5, 6.4 + bob, 1.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // CHECKPOINT MAILBOX & COOP GOAL
  // -------------------------------------------------------------------------
  function drawCheckpoint(cp) {
    const x = cp.x + 12;
    const y = cp.y + 40;
    const isXmas = getChristmasMix(cp.x) > 0.35;
    const isLunar = getLunarMix(cp.x) > 0.35;
    if (isXmas) {
      // Candy-cane striped checkpoint post
      ctx.fillStyle = '#fff9f2';
      ctx.fillRect(x - 4, y - 48, 8, 48);
      ctx.fillStyle = '#dc2638';
      for (let sy = y - 46; sy < y - 4; sy += 12) {
        ctx.fillRect(x - 4, sy, 8, 5);
      }
      // Holly sprig & red bow
      ctx.fillStyle = '#227a43';
      ctx.beginPath();
      ctx.ellipse(x - 7, y - 34, 6, 3, -0.4, 0, Math.PI * 2);
      ctx.ellipse(x + 7, y - 34, 6, 3, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e02939';
      ctx.beginPath();
      ctx.arc(x, y - 35, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (isLunar) {
      // Crimson Korean wooden checkpoint post with tiny hanging red lantern
      ctx.fillStyle = '#a81927';
      ctx.fillRect(x - 4, y - 48, 8, 48);
      ctx.fillStyle = '#ffd95e';
      ctx.fillRect(x - 5, y - 46, 10, 3);
      ctx.fillStyle = 'rgba(255, 86, 72, 0.35)';
      ctx.beginPath();
      ctx.arc(x - 12, y - 36, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e02434';
      ctx.beginPath();
      ctx.ellipse(x - 12, y - 36, 4.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#704426';
      ctx.fillRect(x - 4, y - 48, 8, 48);
    }
    // Mailbox body
    ctx.fillStyle = (isXmas || isLunar) ? '#c92a35' : '#dce3eb';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - 14, y - 62, 28, 18, 6);
    ctx.fill();
    ctx.stroke();
    if (isXmas) {
      // Snow cap on festive mailbox
      ctx.fillStyle = '#f2faff';
      ctx.beginPath();
      ctx.roundRect(x - 13, y - 64, 26, 5, 3);
      ctx.fill();
    } else if (isLunar) {
      // Miniature curved giwa roof cap on Seollal checkpoint!
      ctx.fillStyle = '#31394a';
      ctx.beginPath();
      ctx.moveTo(x - 19, y - 60);
      ctx.quadraticCurveTo(x, y - 72, x + 19, y - 60);
      ctx.lineTo(x + 14, y - 57);
      ctx.lineTo(x - 14, y - 57);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Red/Gold flag flips up when activated!
    ctx.save();
    ctx.translate(x + 10, y - 50);
    ctx.rotate(cp.activated ? 0 : Math.PI * 0.48);
    ctx.fillStyle = (isXmas || isLunar) ? (cp.activated ? '#ffd64d' : '#c99b2a') : (cp.activated ? '#e03124' : '#9c2d23');
    ctx.fillRect(0, -18, 3, 18);
    ctx.fillRect(0, -20, 12, 8);
    ctx.restore();
  }

  function drawCoopGoal(x, y) {
    const isXmas = getChristmasMix(x) > 0.35;
    const isLunar = getLunarMix(x) > 0.35;

    // Charming Red Backyard Chicken Coop (Christmas Coop OR Korean Hanok Seollal Coop!)
    ctx.fillStyle = isLunar ? '#6b6570' : '#8c5a32';
    ctx.fillRect(x + 10, y + 60, 10, 20);
    ctx.fillRect(x + 66, y + 60, 10, 20);

    // Coop house walls
    ctx.fillStyle = isXmas ? '#b81d2c' : isLunar ? '#f4e4cb' : '#c83428';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 3;
    ctx.fillRect(x + 6, y + 6, 74, 58);
    ctx.strokeRect(x + 6, y + 6, 74, 58);

    // Corner pillars / trim
    if (isLunar) {
      // Crimson Korean hanok corner pillars & dancheong jade/gold frieze
      ctx.fillStyle = '#b01c2a';
      ctx.fillRect(x + 6, y + 6, 8, 58);
      ctx.fillRect(x + 72, y + 6, 8, 58);
      ctx.fillStyle = '#1f7063';
      ctx.fillRect(x + 6, y + 6, 74, 8);
      ctx.fillStyle = '#ffd95e';
      ctx.fillRect(x + 6, y + 14, 74, 2.5);
    } else {
      ctx.fillStyle = '#fff8e7';
      ctx.fillRect(x + 6, y + 6, 6, 58);
      ctx.fillRect(x + 74, y + 6, 6, 58);
      if (isXmas) {
        ctx.fillStyle = '#dc2638';
        for (let sy = y + 10; sy < y + 60; sy += 12) {
          ctx.fillRect(x + 6, sy, 6, 5);
          ctx.fillRect(x + 74, sy, 6, 5);
        }
      }
    }

    // Roof (Iconic curved upturned Korean giwa roof in Seollal zone!)
    if (isLunar) {
      ctx.fillStyle = '#31394a';
      ctx.strokeStyle = '#1b202b';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(x - 18, y + 4);
      ctx.quadraticCurveTo(x + 6, y + 10, x + 22, y - 30);
      ctx.lineTo(x + 64, y - 30);
      ctx.quadraticCurveTo(x + 80, y + 10, x + 104, y + 4);
      ctx.quadraticCurveTo(x + 86, y + 18, x + 80, y + 11);
      ctx.lineTo(x + 6, y + 11);
      ctx.quadraticCurveTo(x, y + 18, x - 18, y + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Subtle giwa tile rib lines
      ctx.strokeStyle = 'rgba(145, 164, 196, 0.38)';
      ctx.lineWidth = 1.6;
      for (let ti = -3; ti <= 3; ti++) {
        ctx.beginPath();
        ctx.moveTo(x + 43 + ti * 6, y - 29);
        ctx.quadraticCurveTo(x + 43 + ti * 10, y - 10, x + 43 + ti * 14, y + 10);
        ctx.stroke();
      }
      // Upturned yongmaru ridge beam
      ctx.fillStyle = '#525f7a';
      ctx.strokeStyle = '#1b202b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 16, y - 35);
      ctx.quadraticCurveTo(x + 43, y - 27, x + 70, y - 35);
      ctx.lineTo(x + 66, y - 28);
      ctx.quadraticCurveTo(x + 43, y - 24, x + 20, y - 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Twin glowing swaying red lanterns hanging from upturned eaves!
      for (const lx of [x - 6, x + 92]) {
        const sway = Math.sin(time * 2.8 + lx) * 2;
        ctx.strokeStyle = '#ffd95e';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(lx, y + 12);
        ctx.lineTo(lx + sway, y + 23);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 86, 72, 0.36)';
        ctx.beginPath();
        ctx.arc(lx + sway, y + 32, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e02434';
        ctx.beginPath();
        ctx.ellipse(lx + sway, y + 32, 7, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd95e';
        ctx.fillRect(lx + sway - 4, y + 22, 8, 2.5);
        ctx.fillRect(lx + sway - 4, y + 40, 8, 2.5);
        ctx.fillRect(lx + sway - 1, y + 42.5, 2, 6);
      }
    } else {
      // Classic gable roof
      ctx.fillStyle = isXmas ? '#1c5e37' : '#4f3524';
      ctx.beginPath();
      ctx.moveTo(x - 6, y + 10);
      ctx.lineTo(x + 43, y - 34);
      ctx.lineTo(x + 92, y + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (isXmas) {
        // Fluffy snow blanket over the gable roof
        ctx.fillStyle = '#f2faff';
        ctx.beginPath();
        ctx.moveTo(x - 4, y + 8);
        ctx.lineTo(x + 43, y - 33);
        ctx.lineTo(x + 90, y + 8);
        ctx.lineTo(x + 76, y + 10);
        ctx.lineTo(x + 43, y - 20);
        ctx.lineTo(x + 10, y + 10);
        ctx.closePath();
        ctx.fill();
        // Twinkling Christmas lights along the roof eaves!
        const bulbCols = ['#ff4d5a', '#ffe052', '#4be884', '#5cd6ff'];
        for (let i = 0; i < 7; i++) {
          const lx = x + 6 + i * 12.5;
          const col = bulbCols[i % bulbCols.length];
          const tw = 0.65 + 0.35 * Math.sin(time * 4.8 + i);
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.32 * tw;
          ctx.beginPath();
          ctx.arc(lx, y + 13, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(lx, y + 13, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Door & wooden ramp
    ctx.fillStyle = (isXmas || isLunar) ? '#ffdf85' : '#2f1b0f';
    ctx.beginPath();
    ctx.roundRect(x + 28, y + 26, 30, 38, [12, 12, 0, 0]);
    ctx.fill();
    if (isXmas) {
      // Warm cozy interior glow + holly wreath above door
      ctx.strokeStyle = '#2f1b0f';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = '#1f7a44';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(x + 43, y + 15, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e02939';
      ctx.beginPath();
      ctx.arc(x + 43, y + 22, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (isLunar) {
      // Glowing hanji lattice bars on Hanok coop door
      ctx.strokeStyle = '#5c341d';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 43, y + 26); ctx.lineTo(x + 43, y + 64);
      ctx.moveTo(x + 28, y + 40); ctx.lineTo(x + 58, y + 40);
      ctx.moveTo(x + 28, y + 52); ctx.lineTo(x + 58, y + 52);
      ctx.stroke();
    }
    ctx.fillStyle = isLunar ? '#b0713c' : '#d49a52';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 30, y + 64);
    ctx.lineTo(x + 56, y + 64);
    ctx.lineTo(x + 64, y + 80);
    ctx.lineTo(x + 22, y + 80);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (isXmas) {
      // Radiant Golden Christmas Star Topper on the Coop peak!
      const glow = 0.8 + 0.2 * Math.sin(time * 3.8);
      ctx.fillStyle = `rgba(255, 232, 110, ${0.34 * glow})`;
      ctx.beginPath();
      ctx.arc(x + 43, y - 46, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe45e';
      drawStar5(x + 43, y - 46, 13, 5.6);
    } else if (isLunar) {
      // Radiant Golden Seollal Sun/Moon Medallion Finial above the Hanok roof ridge!
      const glow = 0.8 + 0.2 * Math.sin(time * 3.8);
      ctx.fillStyle = `rgba(255, 224, 110, ${0.34 * glow})`;
      ctx.beginPath();
      ctx.arc(x + 43, y - 44, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd95e';
      ctx.strokeStyle = '#5c2814';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + 43, y - 44, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#dc2434';
      ctx.beginPath();
      ctx.arc(x + 43, y - 44, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Waving pennant flag on top!
      ctx.fillStyle = '#3a2414';
      ctx.fillRect(x + 41, y - 68, 4, 38);
      ctx.fillStyle = '#f8c54c';
      ctx.beginPath();
      ctx.moveTo(x + 45, y - 66);
      ctx.lineTo(x + 74, y - 56 + Math.sin(time * 5) * 3);
      ctx.lineTo(x + 45, y - 46);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // -------------------------------------------------------------------------
  // HUD
  // -------------------------------------------------------------------------
  function drawHUD() {
    ctx.save();
    // Rounded cream pill banner (top-left)
    ctx.fillStyle = 'rgba(255, 248, 231, 0.9)';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(14, 12, 470, 52, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#2f1b0f';
    ctx.font = '900 16px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    // Stage badge
    ctx.fillStyle = '#d93829';
    ctx.beginPath();
    ctx.roundRect(24, 21, 52, 34, 8);
    ctx.fill();
    ctx.fillStyle = '#fff8e7';
    ctx.textAlign = 'center';
    ctx.fillText(level.code, 50, 39);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#2f1b0f';
    ctx.font = '900 14px "Trebuchet MS", sans-serif';
    ctx.fillText(`SCORE`, 90, 27);
    ctx.font = '900 19px "Trebuchet MS", sans-serif';
    ctx.fillText(score.toLocaleString(), 90, 46);

    // Pecans
    drawMiniPecan(194, 38);
    ctx.fillStyle = '#5a3113';
    ctx.font = '900 18px "Trebuchet MS", sans-serif';
    ctx.fillText(`${pecansCollected}`, 210, 39);

    // Cola Bottles
    drawMiniCola(266, 38);
    ctx.fillStyle = '#c72d20';
    ctx.fillText(`${colasCollected}`, 280, 39);

    // Lives & Hearts
    ctx.fillStyle = '#2f1b0f';
    ctx.font = '900 15px "Trebuchet MS", sans-serif';
    ctx.fillText(`x${lives}`, 356, 39);
    // Tiny chicken badge (matches Salt, Pepper, Nutmeg, Ginger, or Piquin!)
    const isPep = selectedChicken === 'pepper';
    const isNut = selectedChicken === 'nutmeg';
    const isGin = selectedChicken === 'ginger';
    const isPiq = selectedChicken === 'piquin';
    ctx.fillStyle = isPiq ? '#e0ae5c' : isGin ? '#6b2718' : isNut ? '#2c2f36' : isPep ? '#cfa373' : '#fffdf8';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(340, 38, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (isNut) {
      ctx.fillStyle = '#e8e5dc';
      ctx.fillRect(333, 36, 14, 2);
      ctx.fillRect(334, 41, 12, 2);
    } else if (isPiq) {
      ctx.fillStyle = '#1d1a17';
      ctx.fillRect(334, 38, 3, 2);
      ctx.fillRect(338, 42, 3, 2);
    }
    ctx.fillStyle = isPep ? '#d14338' : '#e0313d';
    ctx.fillRect(337, isPep ? 26.5 : 25, 6, isPep ? 3 : 4);
    ctx.fillStyle = isPep ? '#2f1b0f' : (isNut || isGin) ? '#f0a629' : '#181a21';
    ctx.fillRect(341, 35, 3, 3);

    // Hearts (HP pips)
    for (let i = 0; i < player.maxHp; i++) {
      ctx.fillStyle = i < player.hp ? '#e03124' : 'rgba(47,27,15,0.2)';
      ctx.beginPath();
      const hx = 408 + i * 24;
      const hy = 37;
      ctx.arc(hx - 4, hy - 2, 5, 0, Math.PI * 2);
      ctx.arc(hx + 4, hy - 2, 5, 0, Math.PI * 2);
      ctx.moveTo(hx - 8.5, hy);
      ctx.lineTo(hx, hy + 10);
      ctx.lineTo(hx + 8.5, hy);
      ctx.fill();
    }

    // Salt's "OUUUUH!" Invincibility Recharge Meter (right beside HUD pill)
    if (selectedChicken === 'salt') {
      const mx = 496;
      const my = 12;
      const mw = 148;
      const mh = 52;
      ctx.fillStyle = 'rgba(255, 248, 231, 0.9)';
      ctx.strokeStyle = '#2f1b0f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(mx, my, mw, mh, 14);
      ctx.fill();
      ctx.stroke();

      const active = (player.ouuuhTimer || 0) > 0;
      const pct = active
        ? Math.max(0, player.ouuuhTimer / CHICKENS.salt.ouuuhDuration)
        : Math.max(0, Math.min(1, player.ouuuhCharge !== undefined ? player.ouuuhCharge : 1));
      const ready = !active && pct >= 1;

      ctx.font = '900 11px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = active ? '#c72d20' : ready ? '#1f4b82' : '#6b4628';
      ctx.fillText(active ? 'OUUUUH! ACTIVE' : ready ? 'OUUUUH! READY' : `RECHARGING ${Math.round(pct * 100)}%`, mx + mw / 2, my + 17);

      // Bar track
      const bx = mx + 12;
      const by = my + 27;
      const bw = mw - 24;
      const bh = 14;
      ctx.fillStyle = 'rgba(47, 27, 15, 0.16)';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 7);
      ctx.fill();

      // Bar fill (rainbow while active, golden-blue when ready, slate-blue while charging)
      if (pct > 0) {
        if (active) {
          ctx.fillStyle = `hsl(${(time * 360) % 360}, 92%, 58%)`;
        } else if (ready) {
          const g = ctx.createLinearGradient(bx, by, bx + bw, by);
          g.addColorStop(0, '#4dabf7');
          g.addColorStop(0.5, '#ffe066');
          g.addColorStop(1, '#ff8787');
          ctx.fillStyle = g;
        } else {
          ctx.fillStyle = '#5c9ce6';
        }
        ctx.beginPath();
        ctx.roundRect(bx, by, Math.max(8, bw * pct), bh, 7);
        ctx.fill();
      }
      ctx.strokeStyle = '#2f1b0f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 7);
      ctx.stroke();
    }

    // Subtle level name ribbon bottom-left
    const ribbonText = `${level.code}  •  ${level.name}`;
    ctx.font = '700 12px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    const ribbonW = Math.max(190, Math.ceil(ctx.measureText(ribbonText).width) + 24);
    ctx.fillStyle = 'rgba(47, 27, 15, 0.58)';
    ctx.beginPath();
    ctx.roundRect(14, VH - 34, ribbonW, 22, 8);
    ctx.fill();
    ctx.fillStyle = '#fff8e7';
    ctx.fillText(ribbonText, 24, VH - 22.5);

    ctx.restore();
  }

  function drawMiniPecan(x, y) {
    ctx.fillStyle = '#9c5c29';
    ctx.strokeStyle = '#3b210e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, y, 7, 9.5, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function drawMiniCola(x, y) {
    ctx.fillStyle = '#3d160e';
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 5.5, y - 9, 11, 20, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e02424';
    ctx.fillRect(x - 5.5, y - 1, 11, 6);
    ctx.fillStyle = '#e02424';
    ctx.fillRect(x - 3, y - 12, 6, 3.5);
  }

  // =========================================================================
  // 8b. SUPER MARIO WORLD-STYLE SCROLLING OVERWORLD MAP RENDERER
  // =========================================================================
  function renderOverworldMap(isTitlePreview = false) {
    ctx.save();
    // Base grassy/warm island map ocean backdrop
    ctx.fillStyle = '#4fa8d6';
    ctx.fillRect(0, 0, VW, VH);

    ctx.save();
    // Sub-pixel camera coordinates keep slow panning silky smooth
    ctx.translate(-mapState.camX, -mapState.camY);

    // Subtle ocean wave ripples
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 46; i++) {
      const wx = ((i * 190 + time * 14) % MAP_W);
      const wy = 40 + ((i * 83) % (MAP_H - 80));
      ctx.beginPath();
      ctx.arc(wx, wy, 18, Math.PI * 0.1, Math.PI * 0.9);
      ctx.stroke();
    }

    // Static island landmass, 6 biomes, scenery & paths cached on an offscreen canvas!
    const cacheKey = `${mapState.nodes.length}|${Array.from(clearedLevels).sort((a, b) => a - b).join(',')}`;
    if (!renderOverworldMap._bgCanvas || renderOverworldMap._bgKey !== cacheKey) {
      const bgCanvas = renderOverworldMap._bgCanvas || document.createElement('canvas');
      bgCanvas.width = MAP_W;
      bgCanvas.height = MAP_H;
      const bctx = bgCanvas.getContext('2d');
      bctx.clearRect(0, 0, MAP_W, MAP_H);
      const prevCtx = ctx;
      ctx = bctx;

    // Main sculpted island landmass with thick coastal sand border
    ctx.fillStyle = '#f2dca2';
    ctx.beginPath();
    ctx.roundRect(70, 95, MAP_W - 140, MAP_H - 190, 150);
    ctx.fill();

    // Clip themed biomes inside the island
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(92, 117, MAP_W - 184, MAP_H - 234, 134);
    ctx.clip();

    // Biome 1: Sunny Backyard meadow (92..787)
    const b1 = ctx.createLinearGradient(0, 110, 0, MAP_H - 110);
    b1.addColorStop(0, '#78cf63');
    b1.addColorStop(1, '#58b14b');
    ctx.fillStyle = b1;
    ctx.fillRect(80, 100, 720, MAP_H - 200);

    // Biome 2: Shady Pecan Grove (787..1482, warm autumn amber/olive)
    const b2 = ctx.createLinearGradient(780, 110, 1485, MAP_H - 110);
    b2.addColorStop(0, '#d89b49');
    b2.addColorStop(0.5, '#b67d39');
    b2.addColorStop(1, '#8d6e35');
    ctx.fillStyle = b2;
    ctx.fillRect(787, 100, 710, MAP_H - 200);

    // Biome 3: Twilight Alley & Rooftops (1482..2177)
    const b3 = ctx.createLinearGradient(1480, 110, 2180, MAP_H - 110);
    b3.addColorStop(0, '#443c6b');
    b3.addColorStop(1, '#26254a');
    ctx.fillStyle = b3;
    ctx.fillRect(1482, 100, 710, MAP_H - 200);

    // Biome 4: Frosty Backyard & Starlight Christmas Wonderland (2177..3232)
    const b4 = ctx.createLinearGradient(2175, 110, 3235, MAP_H - 110);
    b4.addColorStop(0, '#e3f4ff');
    b4.addColorStop(0.58, '#c7e5f7');
    b4.addColorStop(0.84, '#92b8e0');
    b4.addColorStop(1, '#5b72ad');
    ctx.fillStyle = b4;
    ctx.fillRect(2177, 100, 1070, MAP_H - 200);

    // Biome 5: Cherry Blossom Valley & Seollal Lunar New Year Festival (3232..4287)
    const b5 = ctx.createLinearGradient(3230, 110, 4290, MAP_H - 110);
    b5.addColorStop(0, '#f7d4e2');
    b5.addColorStop(0.56, '#eeb3cb');
    b5.addColorStop(0.8, '#8f4772');
    b5.addColorStop(1, '#3d2458');
    ctx.fillStyle = b5;
    ctx.fillRect(3232, 100, 1070, MAP_H - 200);

    // Biome 6: Sunbaked Desert (4287..4983, golden dunes & terracotta)
    const b6 = ctx.createLinearGradient(4285, 110, MAP_W - 80, MAP_H - 110);
    b6.addColorStop(0, '#f2c574');
    b6.addColorStop(0.55, '#df9c54');
    b6.addColorStop(1, '#c4753d');
    ctx.fillStyle = b6;
    ctx.fillRect(4287, 100, MAP_W - 4275, MAP_H - 200);

    // Soft rolling biome transitions
    ctx.fillStyle = 'rgba(120, 207, 99, 0.55)';
    ctx.beginPath();
    ctx.ellipse(787, 380, 82, 290, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(141, 110, 53, 0.5)';
    ctx.beginPath();
    ctx.ellipse(1482, 380, 82, 290, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(205, 232, 248, 0.55)';
    ctx.beginPath();
    ctx.ellipse(2177, 380, 82, 290, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(247, 212, 226, 0.58)';
    ctx.beginPath();
    ctx.ellipse(3232, 380, 82, 290, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(232, 185, 106, 0.55)';
    ctx.beginPath();
    ctx.ellipse(4287, 380, 82, 290, 0, 0, Math.PI * 2);
    ctx.fill();

    // Decorative Backyard Scenery (picket fence, garden pond, bushes)
    ctx.fillStyle = '#5ebce0';
    ctx.beginPath();
    ctx.ellipse(565, 530, 88, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Little white picket fence strip in Backyard biome
    ctx.fillStyle = '#fff9ec';
    ctx.fillRect(195, 290, 210, 6);
    for (let fx = 199; fx < 401; fx += 18) {
      ctx.fillRect(fx, 276, 7, 24);
    }

    // Scenic trees & autumn foliage framing both nodes in Regions 1 & 2
    const trees = [
      [175, 365, '#3e8c3f'], [220, 565, '#4ca347'], [425, 255, '#3c853b'], [700, 415, '#50ad4b'], [715, 240, '#3e8c3f'],
      [855, 255, '#c96f2d'], [845, 520, '#e3963e'], [1095, 260, '#d65d28'], [1140, 525, '#c96f2d'],
      [1390, 455, '#e3963e'], [1415, 245, '#a65726'], [1045, 380, '#d67e2c']
    ];
    for (const [tx, ty, col] of trees) {
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath();
      ctx.ellipse(tx, ty + 20, 22, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6b4426';
      ctx.fillRect(tx - 5, ty, 10, 20);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(tx, ty - 6, 22, 0, Math.PI * 2);
      ctx.arc(tx - 14, ty + 2, 14, 0, Math.PI * 2);
      ctx.arc(tx + 14, ty + 2, 14, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scenic miniature rooftops & warm lit windows in Twilight biome
    const roofs = [
      [1555, 225, 95, 72], [1780, 210, 105, 80], [1775, 515, 110, 74], [2025, 495, 100, 72]
    ];
    for (const [rx, ry, rw, rh] of roofs) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(rx + 6, ry + 8, rw, rh);
      ctx.fillStyle = '#2d2948';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = '#9e4c3b';
      ctx.fillRect(rx - 4, ry, rw + 8, 18);
      ctx.fillStyle = '#ffe082';
      ctx.fillRect(rx + 16, ry + 32, 14, 18);
      ctx.fillRect(rx + 42, ry + 32, 14, 18);
      ctx.fillRect(rx + 68, ry + 32, 14, 18);
    }

    // Scenic Winter icy pond, snowy pines & Festive Christmas Wonderland trees around 4-3!
    ctx.fillStyle = '#9cd7f5';
    ctx.beginPath();
    ctx.ellipse(2660, 535, 92, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.stroke();
    const pines = [[2265, 265], [2245, 520], [2490, 260], [2495, 525], [2825, 245], [2835, 445]];
    for (const [px, py] of pines) {
      ctx.fillStyle = '#526f82';
      ctx.fillRect(px - 4, py + 8, 8, 16);
      ctx.fillStyle = '#386e6c';
      ctx.beginPath();
      ctx.moveTo(px, py - 28);
      ctx.lineTo(px - 19, py + 12);
      ctx.lineTo(px + 19, py + 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2faff';
      ctx.beginPath();
      ctx.moveTo(px, py - 28);
      ctx.lineTo(px - 9, py - 9);
      ctx.lineTo(px + 9, py - 9);
      ctx.closePath();
      ctx.fill();
    }
    // Festive miniature decorated Christmas trees framing 4-3 Starlight Wonderland!
    const xmasTrees = [[2955, 285], [3135, 275], [2950, 535], [3150, 520]];
    const mapOrns = ['#ff4d5a', '#ffe052', '#4be884', '#5cd6ff'];
    for (let ti = 0; ti < xmasTrees.length; ti++) {
      const [px, py] = xmasTrees[ti];
      ctx.fillStyle = '#5c3822';
      ctx.fillRect(px - 4, py + 8, 8, 16);
      ctx.fillStyle = '#1b663b';
      ctx.beginPath();
      ctx.moveTo(px, py - 32);
      ctx.lineTo(px - 22, py + 12);
      ctx.lineTo(px + 22, py + 12);
      ctx.closePath();
      ctx.fill();
      // Tiny glowing ornaments
      for (const [ox, oy, ci] of [[-7, -4, 0], [8, 2, 1], [-10, 7, 2], [2, -14, 3], [11, 8, 0]]) {
        ctx.fillStyle = mapOrns[(ci + ti) % mapOrns.length];
        ctx.beginPath();
        ctx.arc(px + ox, py + oy, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Golden star topper
      ctx.fillStyle = '#ffe45e';
      drawStar5(px, py - 35, 7, 3);
    }

    // Scenic Cherry Blossom pond, blooming sakura trees, Korean Hanok roofs & Seollal lanterns around 5-3!
    ctx.fillStyle = '#7ec8e8';
    ctx.beginPath();
    ctx.ellipse(3425, 520, 86, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 236, 245, 0.8)';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Floating pink blossom petals on the garden pond
    ctx.fillStyle = '#ffd1e3';
    for (const [px, py] of [[3385, 514], [3418, 526], [3455, 512], [3472, 524]]) {
      ctx.beginPath();
      ctx.ellipse(px, py, 4.5, 2.5, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    const sakuraTrees = [
      [3305, 395, false], [3315, 245, false], [3560, 260, false],
      [3585, 525, false], [3885, 260, false], [3905, 525, true], [4220, 250, true]
    ];
    for (const [tx, ty, withLantern] of sakuraTrees) {
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath();
      ctx.ellipse(tx, ty + 20, 22, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5c3834';
      ctx.fillRect(tx - 4.5, ty, 9, 20);
      ctx.fillStyle = withLantern ? '#d98cb0' : '#ff9ec4';
      ctx.beginPath();
      ctx.arc(tx, ty - 7, 21, 0, Math.PI * 2);
      ctx.arc(tx - 14, ty + 1, 14, 0, Math.PI * 2);
      ctx.arc(tx + 14, ty + 1, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = withLantern ? '#f2bfd8' : '#ffe3ef';
      ctx.beginPath();
      ctx.arc(tx - 5, ty - 12, 11, 0, Math.PI * 2);
      ctx.arc(tx + 9, ty - 4, 9, 0, Math.PI * 2);
      ctx.fill();
      if (withLantern) {
        ctx.fillStyle = '#e02434';
        ctx.beginPath();
        ctx.arc(tx - 13, ty + 9, 3.8, 0, Math.PI * 2);
        ctx.arc(tx + 13, ty + 9, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Miniature Korean Hanok pavilions with curved giwa roofs & red lanterns framing 5-3 Seollal Lantern Festival!
    const mapHanoks = [[4025, 485], [4185, 460]];
    for (const [hx, hy] of mapHanoks) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(hx, hy + 26, 42, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f2e0c4';
      ctx.fillRect(hx - 28, hy - 8, 56, 30);
      ctx.fillStyle = '#b01c2a';
      ctx.fillRect(hx - 28, hy - 8, 5, 30);
      ctx.fillRect(hx + 23, hy - 8, 5, 30);
      ctx.fillStyle = '#ffe07d';
      ctx.fillRect(hx - 16, hy, 12, 14);
      ctx.fillRect(hx + 4, hy, 12, 14);
      // Curved giwa roof
      ctx.fillStyle = '#2c3447';
      ctx.beginPath();
      ctx.moveTo(hx - 40, hy - 10);
      ctx.quadraticCurveTo(hx - 24, hy - 6, hx - 16, hy - 26);
      ctx.lineTo(hx + 16, hy - 26);
      ctx.quadraticCurveTo(hx + 24, hy - 6, hx + 40, hy - 10);
      ctx.quadraticCurveTo(hx + 30, hy - 1, hx + 28, hy - 5);
      ctx.lineTo(hx - 28, hy - 5);
      ctx.quadraticCurveTo(hx - 30, hy - 1, hx - 40, hy - 10);
      ctx.closePath();
      ctx.fill();
      // Hanging mini red lanterns
      for (const lx of [hx - 32, hx + 32]) {
        ctx.fillStyle = 'rgba(255, 86, 72, 0.4)';
        ctx.beginPath();
        ctx.arc(lx, hy - 1, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e02434';
        ctx.beginPath();
        ctx.arc(lx, hy - 1, 3.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Tiny celebratory firework starbursts on the map above 5-3!
    for (const [fx, fy, fcol] of [[4005, 228, '#ffd94a'], [4185, 215, '#ff4d5e']]) {
      ctx.strokeStyle = fcol;
      ctx.lineWidth = 2;
      for (let ri = 0; ri < 8; ri++) {
        const ang = (ri / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(fx + Math.cos(ang) * 4, fy + Math.sin(ang) * 4);
        ctx.lineTo(fx + Math.cos(ang) * 14, fy + Math.sin(ang) * 14);
        ctx.stroke();
      }
    }

    // Scenic Desert red-rock mesas & saguaro cacti (shifted +1055px for Cherry Blossom region)
    const mesas = [[4365, 225, 98, 52], [4600, 220, 110, 50], [4585, 525, 104, 46]];
    for (const [mx, my, mw, mh] of mesas) {
      ctx.fillStyle = 'rgba(110, 50, 20, 0.2)';
      ctx.beginPath();
      ctx.ellipse(mx + mw / 2, my + mh + 6, mw * 0.56, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b55f37';
      ctx.beginPath();
      ctx.moveTo(mx, my + mh);
      ctx.lineTo(mx + 14, my);
      ctx.lineTo(mx + mw - 14, my);
      ctx.lineTo(mx + mw, my + mh);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d98a55';
      ctx.fillRect(mx + 14, my, mw - 28, 10);
    }
    const cacti = [[4355, 380], [4570, 365], [4755, 495], [4900, 400]];
    for (const [cx, cy] of cacti) {
      ctx.fillStyle = '#4e7a3a';
      ctx.fillRect(cx - 4, cy - 22, 8, 36);
      ctx.fillRect(cx - 12, cy - 12, 8, 6);
      ctx.fillRect(cx - 12, cy - 20, 5, 10);
      ctx.fillRect(cx + 4, cy - 8, 8, 6);
      ctx.fillRect(cx + 7, cy - 18, 5, 12);
    }

    // Winding dirt paths connecting every level node
    for (let i = 0; i < mapState.nodes.length - 1; i++) {
      const a = mapState.nodes[i];
      const b = mapState.nodes[i + 1];
      const c = getPathControl(a, b);
      const unlocked = isNodeUnlocked(b.idx);

      // Dark border
      ctx.strokeStyle = unlocked ? '#6b4724' : 'rgba(60, 50, 45, 0.45)';
      ctx.lineWidth = 26;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
      ctx.stroke();

      // Inner sandy road / stepping dashes
      ctx.strokeStyle = unlocked ? '#f4d99e' : 'rgba(180, 170, 160, 0.45)';
      ctx.lineWidth = 16;
      ctx.setLineDash(unlocked ? [] : [14, 16]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Tiny stepping dots along unlocked path
      if (unlocked) {
        ctx.fillStyle = '#cfa767';
        for (let step = 0.2; step <= 0.8; step += 0.2) {
          const pt = evalQuad(a, c, b, step);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Region Signposts
    const signs = [
      [440, 215, 'SUNNY BACKYARD'],
      [1135, 212, 'PECAN GROVE'],
      [1830, 212, 'TWILIGHT ROOFTOPS'],
      [2705, 212, 'FROSTY BACKYARD'],
      [3760, 212, 'CHERRY BLOSSOM'],
      [4635, 212, 'SUNBAKED DESERT']
    ];
    ctx.font = '900 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    for (const [sx, sy, label] of signs) {
      ctx.fillStyle = 'rgba(47, 27, 15, 0.72)';
      ctx.beginPath();
      ctx.roundRect(sx - 82, sy - 14, 164, 26, 8);
      ctx.fill();
      ctx.fillStyle = '#fff5dc';
      ctx.fillText(label, sx, sy + 4);
    }

    ctx.restore(); // end island clip

    // Island shoreline rim stroke
    ctx.strokeStyle = '#c9a667';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(92, 117, MAP_W - 184, MAP_H - 234, 134);
    ctx.stroke();

      ctx = prevCtx;
      renderOverworldMap._bgCanvas = bgCanvas;
      renderOverworldMap._bgKey = cacheKey;
    }
    // Blit full cached island canvas directly under the active camera transform (avoids 1px sub-pixel seam flicker)
    ctx.drawImage(renderOverworldMap._bgCanvas, 0, 0);

    // Draw Level Nodes
    for (const node of mapState.nodes) {
      const unlocked = isNodeUnlocked(node.idx);
      const cleared = clearedLevels.has(node.idx);
      const isSelected = node.idx === mapState.currentNode && !mapState.walking;
      const flashing = mapState.unlockFlash === node.idx && mapState.unlockFlashTimer > 0;

      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(node.x, node.y + 10, 34, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pulsing golden halo for current or newly unlocked node
      if (isSelected || flashing) {
        const pulse = 1 + Math.sin(time * 6) * 0.12;
        ctx.strokeStyle = flashing ? '#7dff8b' : '#ffe066';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(node.x, node.y, 40 * pulse, 20 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Node stone pad
      ctx.fillStyle = !unlocked ? '#8a827d' : cleared ? '#f5b63b' : '#d93829';
      ctx.strokeStyle = '#2f1b0f';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(node.x, node.y, 31, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Node center cap
      ctx.fillStyle = !unlocked ? '#635c58' : '#fff8e7';
      ctx.beginPath();
      ctx.ellipse(node.x, node.y - 2, 19, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Little cleared pennant flag
      if (cleared) {
        ctx.fillStyle = '#3a2414';
        ctx.fillRect(node.x + 22, node.y - 36, 3.5, 34);
        ctx.fillStyle = '#48b849';
        ctx.beginPath();
        ctx.moveTo(node.x + 25.5, node.y - 36);
        ctx.lineTo(node.x + 48, node.y - 28 + Math.sin(time * 5 + node.idx) * 2);
        ctx.lineTo(node.x + 25.5, node.y - 20);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Lock badge on locked nodes
      if (!unlocked) {
        ctx.fillStyle = '#2f1b0f';
        ctx.font = '900 18px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔒', node.x, node.y - 10);
      }

      // Node label pill below
      ctx.fillStyle = 'rgba(47, 27, 15, 0.85)';
      ctx.beginPath();
      ctx.roundRect(node.x - 36, node.y + 20, 72, 22, 7);
      ctx.fill();
      ctx.fillStyle = unlocked ? '#fff8e7' : '#c9c2be';
      ctx.font = '900 13px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(node.code, node.x, node.y + 35);
    }

    // Draw the hopping White Chicken (black neck & wings) on the map!
    const hopOffset = mapState.walking ? Math.abs(Math.sin(mapState.hopPhase)) * -14 : Math.abs(Math.sin(time * 3)) * -3;
    const mapPlayer = {
      x: mapState.walkerX - player.w / 2,
      y: mapState.walkerY - player.h - 2 + hopOffset,
      w: player.w,
      h: player.h,
      vx: mapState.walking ? 120 * mapState.facing : 0,
      facing: mapState.facing,
      grounded: !mapState.walking,
      runFrame: mapState.hopPhase,
      isFluttering: mapState.walking,
      invuln: 0
    };
    drawChicken(mapPlayer);

    // Floating map popups (e.g., LOCKED)
    ctx.textAlign = 'center';
    for (const p of popups) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.font = `900 ${p.size}px "Trebuchet MS", sans-serif`;
      ctx.strokeStyle = '#2a1d14';
      ctx.lineWidth = 4;
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore(); // end world camera

    if (isTitlePreview) {
      ctx.restore();
      return;
    }

    // Top-left Map HUD Pill
    ctx.fillStyle = 'rgba(255, 248, 231, 0.92)';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(14, 12, 340, 52, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d93829';
    ctx.beginPath();
    ctx.roundRect(24, 21, 90, 34, 8);
    ctx.fill();
    ctx.fillStyle = '#fff8e7';
    ctx.font = '900 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WORLD MAP', 69, 43);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#2f1b0f';
    ctx.font = '900 14px "Trebuchet MS", sans-serif';
    ctx.fillText(`SCORE: ${score.toLocaleString()}`, 128, 32);
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#6b4628';
    ctx.fillText(`CLEARED: ${clearedLevels.size} / ${LEVEL_DEFS.length}   •   LIVES: ${lives}`, 128, 51);

    // Bottom selected stage info bar
    const sel = mapState.nodes[mapState.currentNode];
    if (sel) {
      const selCleared = clearedLevels.has(sel.idx);
      const st = levelStats[sel.idx];
      ctx.fillStyle = 'rgba(47, 27, 15, 0.88)';
      ctx.strokeStyle = '#f5b63b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(VW / 2 - 265, VH - 76, 530, 62, 14);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff8e7';
      ctx.font = '900 19px "Trebuchet MS", sans-serif';
      const bestText = selCleared && st ? `  ★  Pecans: ${st.pecans}  •  Cola: ${st.colas}` : '';
      ctx.fillText(`${sel.code}  ${sel.name}${bestText}`, VW / 2, VH - 48);

      ctx.fillStyle = '#ffd54f';
      ctx.font = '800 12.5px "Trebuchet MS", sans-serif';
      ctx.fillText('Arrows / Stick: Move   •   Enter / Space / A / X: Play Stage   •   Esc / B: Title', VW / 2, VH - 26);
    }

    ctx.restore();
  }

  // =========================================================================
  // 8c. GRAND FINALE VICTORY CELEBRATION SCENE
  // =========================================================================
  const victoryState = {
    timer: 0,
    confetti: [],
    sparks: [],
    crowRings: [],
    fx: [],
    flock: []
  };

  function spawnVictoryFx(x, y, count, color, speed = 130, life = 0.45, gravity = 280, size = 4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.4 + Math.random() * 0.8) * speed;
      victoryState.fx.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 35,
        size: size * (0.65 + Math.random() * 0.65),
        color,
        life: life * (0.75 + Math.random() * 0.5),
        maxLife: life,
        gravity
      });
    }
  }

  function initVictoryScene() {
    victoryState.timer = 0;
    victoryState.crowRings = [];
    victoryState.fx = [];

    // Colorful fluttering confetti ribbons & cherry blossom petals
    const confCols = ['#ff4d5a', '#ffe066', '#4be884', '#5cd6ff', '#ff9ec4', '#c084fc', '#fff5cc'];
    victoryState.confetti = [];
    for (let i = 0; i < 72; i++) {
      victoryState.confetti.push({
        x: Math.random() * VW,
        y: Math.random() * VH,
        vx: (Math.random() - 0.5) * 42,
        vy: 38 + Math.random() * 58,
        w: 5 + Math.random() * 6,
        h: 3 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 7,
        color: confCols[i % confCols.length],
        isPetal: i % 5 === 0
      });
    }

    // Rising golden festival sparkles
    victoryState.sparks = [];
    for (let i = 0; i < 32; i++) {
      victoryState.sparks.push({
        x: Math.random() * VW,
        y: 200 + Math.random() * (VH - 200),
        vy: -18 - Math.random() * 28,
        size: 1.8 + Math.random() * 2.6,
        phase: Math.random() * Math.PI * 2
      });
    }

    // Arrange all 5 chickens on stage with the winning champion dead-center!
    const allIds = ['salt', 'pepper', 'nutmeg', 'ginger', 'piquin'];
    const heroId = CHICKENS[selectedChicken] ? selectedChicken : 'salt';
    const others = allIds.filter(id => id !== heroId);
    const lineup = [
      { id: others[0], x: 255, facing: 1, phase: 0.4, isHero: false },
      { id: others[1], x: 350, facing: 1, phase: 1.5, isHero: false },
      { id: heroId,    x: 480, facing: 1, phase: 0.0, isHero: true },
      { id: others[2], x: 610, facing: -1, phase: 2.3, isHero: false },
      { id: others[3], x: 705, facing: -1, phase: 3.1, isHero: false }
    ];
    const groundY = 408;
    victoryState.flock = lineup.map(slot => {
      const def = CHICKENS[slot.id] || CHICKENS.salt;
      return {
        character: slot.id,
        baseX: slot.x - def.w / 2,
        groundY: slot.isHero ? groundY - 8 : groundY,
        x: slot.x - def.w / 2,
        y: (slot.isHero ? groundY - 8 : groundY) - def.h,
        w: def.w,
        h: def.h,
        vx: 0,
        vy: 0,
        facing: slot.facing,
        grounded: true,
        runFrame: 0,
        isFluttering: false,
        isPlopping: false,
        plopSquash: 0,
        willPlop: false,
        willDoubleJump: false,
        usedDoubleJump: false,
        jumpCount: 0,
        invuln: 0,
        ouuuhTimer: 0,
        crowAnim: 0,
        phase: slot.phase,
        jumpCooldown: 0.35 + slot.phase * 0.45,
        isHero: slot.isHero
      };
    });
  }

  function updateVictoryScene(dt) {
    victoryState.timer += dt;

    for (const c of victoryState.confetti) {
      c.x += (c.vx + Math.sin(time * 2.2 + c.rot) * 18) * dt;
      c.y += c.vy * dt;
      c.rot += c.vrot * dt;
      if (c.y > VH + 14) {
        c.y = -12;
        c.x = Math.random() * VW;
      }
      if (c.x < -16) c.x = VW + 16;
      if (c.x > VW + 16) c.x = -16;
    }

    for (const sp of victoryState.sparks) {
      sp.y += sp.vy * dt;
      sp.x += Math.sin(time * 2 + sp.phase) * 10 * dt;
      if (sp.y < 80) {
        sp.y = VH - 20;
        sp.x = Math.random() * VW;
      }
    }

    for (let i = victoryState.crowRings.length - 1; i >= 0; i--) {
      const r = victoryState.crowRings[i];
      r.life -= dt;
      r.r += 155 * dt;
      if (r.life <= 0) victoryState.crowRings.splice(i, 1);
    }

    for (let i = victoryState.fx.length - 1; i >= 0; i--) {
      const p = victoryState.fx[i];
      p.life -= dt;
      if (p.life <= 0) { victoryState.fx.splice(i, 1); continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (const f of victoryState.flock) {
      f.runFrame += dt * (f.grounded ? 5.5 : 11);
      if (f.ouuuhTimer > 0) f.ouuuhTimer = Math.max(0, f.ouuuhTimer - dt);
      if (f.crowAnim > 0) f.crowAnim = Math.max(0, f.crowAnim - dt);
      if (f.plopSquash > 0) f.plopSquash = Math.max(0, f.plopSquash - dt);

      if (f.grounded) {
        f.jumpCooldown -= dt;
        // Little celebratory happy waddle
        f.x = f.baseX + Math.sin(time * 3.1 + f.phase) * 8;
        f.vx = Math.cos(time * 3.1 + f.phase) * 35;
        if (f.jumpCooldown <= 0) {
          f.jumpCount += 1;
          f.willPlop = f.character === 'nutmeg' && (f.jumpCount % 2 === 1);
          f.willDoubleJump = f.character === 'piquin' && (f.jumpCount % 2 === 1);
          f.usedDoubleJump = false;
          f.isPlopping = false;
          f.vy = f.willPlop ? -455 : (f.isHero ? -420 : -350 - (f.phase % 1) * 40);
          f.grounded = false;
          f.jumpCooldown = f.isHero ? 1.35 : 1.75 + (f.phase % 1.2);
          if (f.character === 'salt') {
            f.ouuuhTimer = 1.6;
          } else if (f.character === 'ginger') {
            f.crowAnim = 0.65;
            victoryState.crowRings.push({ x: f.x + f.w / 2, y: f.y + f.h * 0.4, r: 12, life: 0.75, maxLife: 0.75 });
          }
        }
      } else {
        // Nutmeg's celebratory Jump-Plop!
        if (f.willPlop && !f.isPlopping && f.vy >= -25) {
          f.isPlopping = true;
          f.vy = Math.max(f.vy, 360);
          spawnVictoryFx(f.x + f.w / 2, f.y + f.h / 2, 6, '#d9dce0', 95, 0.35, 80, 3.6);
        }
        // Piquin's celebratory Double-Jump!
        if (f.willDoubleJump && !f.usedDoubleJump && f.vy >= -35) {
          f.usedDoubleJump = true;
          f.vy = -390;
          spawnVictoryFx(f.x + f.w / 2, f.y + f.h, 8, '#f0c45e', 110, 0.36, 90, 3.6);
          spawnVictoryFx(f.x + f.w / 2, f.y + f.h, 4, '#24201c', 95, 0.3, 80, 2.8);
        }

        if (f.isPlopping) {
          f.isFluttering = false;
          f.vy = Math.min(1080, f.vy + 3000 * dt);
          if (Math.random() < dt * 18) {
            victoryState.fx.push({
              x: f.x + f.w / 2 + (Math.random() - 0.5) * 20,
              y: f.y + 4,
              vx: (Math.random() - 0.5) * 40,
              vy: -40 - Math.random() * 35,
              size: 3.4,
              color: Math.random() > 0.5 ? '#2c2f36' : '#e5e7eb',
              life: 0.25,
              maxLife: 0.25,
              gravity: -20
            });
          }
        } else {
          // Pepper glides gently with flutter feathers!
          const flutter = f.character === 'pepper' && f.vy > 10;
          f.isFluttering = flutter;
          f.vy += (flutter ? 320 : 1220) * dt;
          if (flutter && f.vy > 120) f.vy = 120;
        }

        f.y += f.vy * dt;
        if (f.y + f.h >= f.groundY) {
          const landedPlop = f.isPlopping;
          f.y = f.groundY - f.h;
          f.vy = 0;
          f.grounded = true;
          f.isFluttering = false;
          f.isPlopping = false;
          f.usedDoubleJump = false;
          if (landedPlop) {
            f.plopSquash = 0.2;
            spawnVictoryFx(f.x + f.w / 2, f.groundY, 12, '#f2e3c6', 165, 0.44, 220, 4.4);
            spawnVictoryFx(f.x + f.w / 2, f.groundY - 4, 6, '#2c2f36', 120, 0.36, 180, 3.4);
          }
        }
      }
    }
  }

  function renderVictoryScene() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    // 1. Radiant Twilight-Gold Celebration Sky
    const sky = ctx.createLinearGradient(0, 0, 0, VH);
    sky.addColorStop(0, '#0d153b');
    sky.addColorStop(0.32, '#2a225c');
    sky.addColorStop(0.62, '#8f3f6a');
    sky.addColorStop(0.84, '#f09465');
    sky.addColorStop(1, '#ffe099');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VW, VH);

    // Twinkling celebration stars
    ctx.fillStyle = '#fff9d6';
    for (let i = 0; i < 64; i++) {
      const sx = (i * 157.3 + 24) % VW;
      const sy = (i * 53.7 + 12) % (VH * 0.54);
      const tw = 0.35 + 0.65 * Math.sin(time * 2.8 + i * 1.1);
      ctx.globalAlpha = tw * 0.9;
      ctx.fillRect(sx, sy, i % 4 === 0 ? 3 : 2, i % 4 === 0 ? 3 : 2);
    }
    ctx.globalAlpha = 1;

    // Luminous golden sunset-halo behind the victory coop
    const halo = ctx.createRadialGradient(VW * 0.5, 325, 25, VW * 0.5, 325, 290);
    halo.addColorStop(0, 'rgba(255, 240, 170, 0.55)');
    halo.addColorStop(0.5, 'rgba(255, 190, 110, 0.2)');
    halo.addColorStop(1, 'rgba(255, 170, 100, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 40, VW, 420);

    // 2. Extravagant Multi-Color Fireworks Show across the sky!
    const fwSlots = [
      { x: 125, y: 125, period: 2.7, offset: 0.1, colA: '#ff4258', colB: '#ffe066', rays: 16, r: 68 },
      { x: 835, y: 120, period: 2.9, offset: 1.2, colA: '#5cd6ff', colB: '#fff6cc', rays: 16, r: 72 },
      { x: 255, y: 185, period: 2.5, offset: 0.8, colA: '#ff9ec4', colB: '#fff0f6', rays: 14, r: 58 },
      { x: 705, y: 180, period: 2.6, offset: 1.9, colA: '#4be884', colB: '#ffe066', rays: 14, r: 60 },
      { x: 480, y: 155, period: 3.1, offset: 2.3, colA: '#ffd84d', colB: '#ff5c6c', rays: 18, r: 76 },
      { x: 80,  y: 230, period: 2.4, offset: 1.6, colA: '#c084fc', colB: '#ffe066', rays: 12, r: 50 },
      { x: 880, y: 225, period: 2.8, offset: 0.4, colA: '#ff6b4a', colB: '#fff4b8', rays: 14, r: 54 }
    ];
    ctx.save();
    ctx.lineCap = 'round';
    for (let fi = 0; fi < fwSlots.length; fi++) {
      const fw = fwSlots[fi];
      const cycle = (time + fw.offset) % fw.period;
      const cycleIdx = Math.floor((time + fw.offset) / fw.period);
      const phase = cycle / fw.period;
      const bx = fw.x + (((cycleIdx * 47 + fi * 23) % 56) - 28);
      const by = fw.y + (((cycleIdx * 31 + fi * 17) % 34) - 17);
      if (phase < 0.2) {
        const u = phase / 0.2;
        const ry = 385 - (385 - by) * (1 - (1 - u) * (1 - u));
        ctx.strokeStyle = `rgba(255, 232, 150, ${0.75 * (1 - u * 0.25)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(bx, ry + 24);
        ctx.lineTo(bx, ry);
        ctx.stroke();
      } else if (phase < 0.88) {
        const u = (phase - 0.2) / 0.68;
        const ease = 1 - Math.pow(1 - u, 2.5);
        const alpha = u < 0.55 ? 1 : Math.max(0, 1 - (u - 0.55) / 0.45);
        const droop = u * u * 24;
        if (u < 0.28) {
          ctx.fillStyle = `rgba(255, 248, 210, ${(1 - u / 0.28) * 0.42})`;
          ctx.beginPath();
          ctx.arc(bx, by, 16 + u * 44, 0, Math.PI * 2);
          ctx.fill();
        }
        for (let ri = 0; ri < fw.rays; ri++) {
          const ang = (ri / fw.rays) * Math.PI * 2 + (cycleIdx % 3) * 0.14;
          const dist = fw.r * ease;
          const tail = fw.r * Math.max(0, ease - 0.3);
          const sx = bx + Math.cos(ang) * dist;
          const sy = by + Math.sin(ang) * dist + droop;
          const tx = bx + Math.cos(ang) * tail;
          const ty = by + Math.sin(ang) * tail + droop * 0.65;
          ctx.strokeStyle = ri % 2 === 0 ? fw.colA : fw.colB;
          ctx.globalAlpha = alpha * 0.9;
          ctx.lineWidth = 2.5 * (1 - u * 0.42);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          ctx.fillStyle = '#fff9e0';
          ctx.globalAlpha = alpha * (0.65 + 0.35 * Math.sin(time * 24 + ri * 2));
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();

    // 3. Six-Region Scenic Horizon Panorama (Backyard, Grove, Rooftops, Winter, Blossom/Hanok, Desert)
    // Far mountain/hill ridge
    ctx.fillStyle = '#332959';
    ctx.beginPath();
    ctx.moveTo(0, VH);
    ctx.lineTo(0, 326);
    ctx.quadraticCurveTo(140, 272, 290, 318);
    ctx.quadraticCurveTo(470, 260, 645, 314);
    ctx.quadraticCurveTo(800, 276, VW, 316);
    ctx.lineTo(VW, VH);
    ctx.closePath();
    ctx.fill();

    // Distant Twilight City Skyline (left)
    ctx.fillStyle = '#252048';
    for (const [bx, bw, bh] of [[24, 48, 86], [78, 42, 108], [126, 46, 76]]) {
      ctx.fillRect(bx, 360 - bh, bw, bh);
      ctx.fillStyle = 'rgba(255, 224, 130, 0.65)';
      for (let wy = 360 - bh + 12; wy < 345; wy += 18) {
        ctx.fillRect(bx + 10, wy, 8, 10);
        ctx.fillRect(bx + bw - 18, wy, 8, 10);
      }
      ctx.fillStyle = '#252048';
    }
    // Snowy Winter Pine Silhouettes (mid-left)
    for (const [px, ph] of [[218, 76], [254, 92], [292, 68]]) {
      ctx.fillStyle = '#244a5c';
      ctx.beginPath();
      ctx.moveTo(px, 366 - ph);
      ctx.lineTo(px - 22, 366);
      ctx.lineTo(px + 22, 366);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(235, 248, 255, 0.8)';
      ctx.beginPath();
      ctx.moveTo(px, 366 - ph);
      ctx.lineTo(px - 9, 366 - ph + 24);
      ctx.lineTo(px + 9, 366 - ph + 24);
      ctx.closePath();
      ctx.fill();
    }
    // Cherry Blossom Trees & Korean Hanok Pavilion Silhouette (mid-right)
    const hx = 640, hy = 314;
    ctx.fillStyle = '#36223d';
    ctx.fillRect(hx, hy, 78, 46);
    ctx.fillStyle = 'rgba(255, 224, 125, 0.82)';
    ctx.fillRect(hx + 12, hy + 12, 14, 16);
    ctx.fillRect(hx + 32, hy + 12, 14, 18);
    ctx.fillRect(hx + 52, hy + 12, 14, 16);
    ctx.fillStyle = '#1d243b';
    ctx.beginPath();
    ctx.moveTo(hx - 16, hy - 1);
    ctx.quadraticCurveTo(hx + 6, hy + 4, hx + 18, hy - 24);
    ctx.lineTo(hx + 60, hy - 24);
    ctx.quadraticCurveTo(hx + 72, hy + 4, hx + 94, hy - 1);
    ctx.quadraticCurveTo(hx + 76, hy + 10, hx + 72, hy + 5);
    ctx.lineTo(hx + 6, hy + 5);
    ctx.closePath();
    ctx.fill();
    // Blooming sakura clouds beside hanok
    ctx.fillStyle = 'rgba(255, 174, 210, 0.85)';
    ctx.beginPath();
    ctx.arc(614, 318, 24, 0, Math.PI * 2);
    ctx.arc(600, 326, 16, 0, Math.PI * 2);
    ctx.arc(748, 316, 22, 0, Math.PI * 2);
    ctx.fill();
    // Sunbaked Desert Mesa & Cactus Silhouette (far-right)
    ctx.fillStyle = '#733b42';
    ctx.beginPath();
    ctx.moveTo(785, 366);
    ctx.lineTo(806, 294);
    ctx.lineTo(898, 294);
    ctx.lineTo(926, 366);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#485c3a';
    ctx.fillRect(928, 312, 8, 52);
    ctx.fillRect(918, 326, 10, 6);
    ctx.fillRect(918, 318, 5, 12);
    ctx.fillRect(936, 334, 10, 6);
    ctx.fillRect(941, 322, 5, 16);

    // 4. Backyard Picket Fence & Rolling Celebration Meadow
    ctx.fillStyle = 'rgba(255, 248, 234, 0.85)';
    ctx.fillRect(0, 362, VW, 6);
    ctx.fillRect(0, 380, VW, 6);
    for (let fx = 10; fx < VW; fx += 24) {
      ctx.beginPath();
      ctx.moveTo(fx, 396);
      ctx.lineTo(fx, 352);
      ctx.lineTo(fx + 6.5, 343);
      ctx.lineTo(fx + 13, 352);
      ctx.lineTo(fx + 13, 396);
      ctx.closePath();
      ctx.fill();
    }

    const meadow = ctx.createLinearGradient(0, 382, 0, VH);
    meadow.addColorStop(0, '#6ed45f');
    meadow.addColorStop(0.28, '#4ea644');
    meadow.addColorStop(1, '#2f6d31');
    ctx.fillStyle = meadow;
    ctx.beginPath();
    ctx.moveTo(0, VH);
    ctx.lineTo(0, 396);
    ctx.quadraticCurveTo(VW * 0.5, 372, VW, 396);
    ctx.lineTo(VW, VH);
    ctx.closePath();
    ctx.fill();
    // Sunlit grass highlight arc
    ctx.strokeStyle = '#9bf07f';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 396);
    ctx.quadraticCurveTo(VW * 0.5, 372, VW, 396);
    ctx.stroke();

    // 5. Festive Overhead Bunting Pennants & Twinkling Fairy Lights (anchored to the coop roof peak!)
    const coopX = VW * 0.5 - 43;
    const coopY = 304;
    const coopPeakX = coopX + 43;
    const coopPeakY = coopY - 36;
    const flagCols = ['#ef4444', '#facc15', '#22c55e', '#38bdf8', '#f472b6', '#fb923c'];
    for (const [x1, y1, x2, y2, sag] of [
      [-10, 146, coopPeakX, coopPeakY, 44],
      [coopPeakX, coopPeakY, VW + 10, 146, 44]
    ]) {
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5 + sag;
      ctx.strokeStyle = '#3a2414';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
      const count = 13;
      for (let i = 1; i < count; i++) {
        const u = i / count;
        const inv = 1 - u;
        const px = inv * inv * x1 + 2 * inv * u * mx + u * u * x2;
        const py = inv * inv * y1 + 2 * inv * u * my + u * u * y2;
        ctx.fillStyle = flagCols[i % flagCols.length];
        ctx.beginPath();
        ctx.moveTo(px - 10, py);
        ctx.lineTo(px + 10, py);
        ctx.lineTo(px, py + 20);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#2f1b0f';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // Fairy bulb glow
        const tw = 0.65 + 0.35 * Math.sin(time * 5 + i * 1.3);
        ctx.fillStyle = `rgba(255, 240, 150, ${0.45 * tw})`;
        ctx.beginPath();
        ctx.arc(px, py + 2, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Centerpiece: Grand Golden Victory Chicken Coop!
    ctx.save();
    // Wooden legs & grand barn-red coop
    ctx.fillStyle = '#8c5a32';
    ctx.fillRect(coopX + 10, coopY + 60, 10, 22);
    ctx.fillRect(coopX + 66, coopY + 60, 10, 22);
    ctx.fillStyle = '#d42e28';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 3;
    ctx.fillRect(coopX + 6, coopY + 6, 74, 58);
    ctx.strokeRect(coopX + 6, coopY + 6, 74, 58);
    // Golden corner trim
    ctx.fillStyle = '#ffd95e';
    ctx.fillRect(coopX + 6, coopY + 6, 6, 58);
    ctx.fillRect(coopX + 74, coopY + 6, 6, 58);
    // Warm glowing doorway & ramp
    ctx.fillStyle = '#ffe585';
    ctx.beginPath();
    ctx.roundRect(coopX + 28, coopY + 26, 30, 38, [12, 12, 0, 0]);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d49a52';
    ctx.beginPath();
    ctx.moveTo(coopX + 30, coopY + 64);
    ctx.lineTo(coopX + 56, coopY + 64);
    ctx.lineTo(coopX + 64, coopY + 82);
    ctx.lineTo(coopX + 22, coopY + 82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Festive roof with golden trim
    ctx.fillStyle = '#5c3822';
    ctx.beginPath();
    ctx.moveTo(coopX - 8, coopY + 10);
    ctx.lineTo(coopX + 43, coopY - 36);
    ctx.lineTo(coopX + 94, coopY + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Radiant Golden Victory Star Topper!
    const starPulse = 0.85 + 0.15 * Math.sin(time * 4.2);
    ctx.fillStyle = `rgba(255, 232, 110, ${0.42 * starPulse})`;
    ctx.beginPath();
    ctx.arc(coopX + 43, coopY - 48, 24 * starPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe45e';
    drawStar5(coopX + 43, coopY - 48, 15, 6.5);
    ctx.restore();

    // 7. Treasure Hoard: Pile of Golden Pecans (left) & Golden Trophy Cup + Cola Bottles (right)!
    for (const [px, py] of [
      [148, 396], [166, 398], [184, 396], [202, 398],
      [158, 382], [176, 383], [194, 382], [176, 369]
    ]) {
      drawPecan(px, py);
    }
    drawColaBottle(122, 382 + Math.sin(time * 3) * 3);
    drawColaBottle(834, 382 + Math.sin(time * 3 + 1.4) * 3);

    // Golden Pecan Champion Trophy Cup (right of flock)
    const tx = 792, ty = 398;
    ctx.save();
    ctx.fillStyle = '#5c3822';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 2.5;
    ctx.fillRect(tx - 18, ty - 10, 36, 12);
    ctx.strokeRect(tx - 18, ty - 10, 36, 12);
    ctx.fillStyle = '#ffd64d';
    ctx.fillRect(tx - 5, ty - 24, 10, 14);
    ctx.strokeRect(tx - 5, ty - 24, 10, 14);
    // Cup handles
    ctx.strokeStyle = '#ffd64d';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(tx - 16, ty - 38, 8, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tx + 16, ty - 38, 8, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    // Cup chalice
    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = '#2f1b0f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(tx - 17, ty - 50);
    ctx.lineTo(tx + 17, ty - 50);
    ctx.quadraticCurveTo(tx + 15, ty - 24, tx, ty - 24);
    ctx.quadraticCurveTo(tx - 15, ty - 24, tx - 17, ty - 50);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff9d6';
    drawStar5(tx, ty - 38, 6.5, 3);
    ctx.restore();

    // 8. Raised Golden Winner's Carpet Pad under Center Hero Chicken
    ctx.fillStyle = '#c82832';
    ctx.strokeStyle = '#ffd95e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(VW * 0.5, 404, 48, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Expanding celebratory crow rings from Ginger!
    for (const r of victoryState.crowRings) {
      const a = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = a * 0.7;
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 4.5 * a + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 9. ALL FIVE CHICKENS CELEBRATING TOGETHER ON STAGE!
    for (const f of victoryState.flock) {
      // Soft ground shadow
      const heightAbove = Math.max(0, f.groundY - (f.y + f.h));
      const shadowScale = Math.max(0.45, 1 - heightAbove / 180);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.beginPath();
      ctx.ellipse(f.x + f.w / 2, f.groundY + 1, 18 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();

      if (f.plopSquash > 0) {
        const s = f.plopSquash / 0.2;
        const fx = f.x + f.w / 2;
        const fy = f.groundY;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.scale(1 + 0.24 * s, 1 - 0.24 * s);
        ctx.translate(-fx, -fy);
        drawChicken(f);
        ctx.restore();
      } else {
        drawChicken(f);
      }
    }

    // Celebratory feather & plop-shockwave bursts!
    for (const p of victoryState.fx) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 10. Foreground Showering Confetti, Sakura Petals & Rising Golden Sparkles!
    for (const sp of victoryState.sparks) {
      const tw = 0.45 + 0.55 * Math.sin(time * 5 + sp.phase);
      ctx.fillStyle = `rgba(255, 240, 160, ${tw * 0.85})`;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const c of victoryState.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      if (c.isPetal) {
        ctx.beginPath();
        ctx.ellipse(0, 0, c.w * 0.7, c.h * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      }
      ctx.restore();
    }
  }

  function openVictoryScene() {
    initVictoryScene();
    state = 'victory';

    // Aggregate journey totals across all cleared levels
    let sumPecans = 0;
    let sumColas = 0;
    for (const st of Object.values(levelStats)) {
      sumPecans += st.pecans || 0;
      sumColas += st.colas || 0;
    }
    if (sumPecans === 0) sumPecans = totalPecansRun || pecansCollected;
    if (sumColas === 0) sumColas = colasCollected;

    const ch = getActiveChicken();
    const subEl = document.getElementById('victory-subtitle');
    if (subEl) {
      subEl.textContent = `${ch ? ch.name : 'Your chicken'} & the whole flock conquered all six regions!`;
    }
    const stStages = document.getElementById('vstat-stages');
    const stPecans = document.getElementById('vstat-pecans');
    const stColas = document.getElementById('vstat-colas');
    const stScore = document.getElementById('vstat-score');
    if (stStages) stStages.textContent = `${clearedLevels.size} / ${LEVEL_DEFS.length}`;
    if (stPecans) stPecans.textContent = sumPecans.toLocaleString();
    if (stColas) stColas.textContent = sumColas.toLocaleString();
    if (stScore) stScore.textContent = score.toLocaleString();

    // Play the main theme song on a loop over the grand celebration!
    sfx.playMusic(THEME_MUSIC, { restart: true });
    setOverlay('overlay-victory');
  }

  // =========================================================================
  // 9. UI OVERLAYS & BUTTON WIRING
  // =========================================================================
  const overlays = [
    'overlay-title',
    'overlay-levels',
    'overlay-chicken',
    'overlay-pause',
    'overlay-clear',
    'overlay-victory',
    'overlay-gameover'
  ];

  let activeOverlayId = 'overlay-title';
  let menuFocusIdx = 0;

  function getActiveMenuButtons() {
    if (!activeOverlayId) return [];
    const el = document.getElementById(activeOverlayId);
    if (!el) return [];
    return Array.from(el.querySelectorAll('button.btn, button.level-card, button.chicken-card'))
      .filter(b => b.offsetParent !== null);
  }

  function applyMenuFocus() {
    document.querySelectorAll('.ui-focus').forEach(b => b.classList.remove('ui-focus'));
    const buttons = getActiveMenuButtons();
    if (buttons.length === 0) return;
    menuFocusIdx = ((menuFocusIdx % buttons.length) + buttons.length) % buttons.length;
    const target = buttons[menuFocusIdx];
    target.classList.add('ui-focus');
    target.focus({ preventScroll: true });
  }

  function moveMenuFocus(delta) {
    const buttons = getActiveMenuButtons();
    if (buttons.length === 0) return;
    menuFocusIdx = (menuFocusIdx + delta + buttons.length) % buttons.length;
    applyMenuFocus();
  }

  function activateFocusedMenuButton() {
    const buttons = getActiveMenuButtons();
    if (buttons.length === 0) return;
    const target = buttons[menuFocusIdx] || buttons[0];
    if (target) target.click();
  }

  // Keep keyboard/controller highlight synced with mouse hover
  document.addEventListener('pointerover', (e) => {
    const btn = e.target.closest('button.btn, button.level-card, button.chicken-card');
    if (!btn || !activeOverlayId) return;
    const buttons = getActiveMenuButtons();
    const idx = buttons.indexOf(btn);
    if (idx !== -1 && idx !== menuFocusIdx) {
      menuFocusIdx = idx;
      applyMenuFocus();
    }
  });

  const pauseBtn = document.getElementById('btn-pause');
  const restartBtn = document.getElementById('btn-restart');
  const specBtn = document.getElementById('touch-special');
  let lastHudKey = '';

  function updateHudControls() {
    const inLevel = state === 'playing' || state === 'paused';
    const showTouch = Boolean(touchControlsEl && isTouchDevice && (state === 'playing' || state === 'map'));
    const ch = showTouch && state === 'playing' ? getActiveChicken() : null;
    const hasActiveSpecial = Boolean(ch && (ch.hasOuuuh || ch.hasCrow));
    const hudKey = `${inLevel ? 1 : 0}${showTouch ? 1 : 0}${hasActiveSpecial ? 1 : 0}`;
    if (hudKey === lastHudKey) return;
    lastHudKey = hudKey;

    if (pauseBtn) pauseBtn.style.display = inLevel ? 'flex' : 'none';
    if (restartBtn) restartBtn.style.display = inLevel ? 'flex' : 'none';
    if (touchControlsEl) {
      touchControlsEl.classList.toggle('visible', showTouch);
      if (!showTouch && stickTouchId !== null) resetStick();
      if (specBtn && showTouch) {
        specBtn.style.display = hasActiveSpecial ? 'flex' : 'none';
      }
    }
  }

  function setOverlay(activeId) {
    activeOverlayId = activeId;
    if (activeId === 'overlay-title') {
      playThemeMusic();
      const contBtn = document.getElementById('btn-continue');
      if (contBtn) contBtn.style.display = clearedLevels.size > 0 ? 'inline-block' : 'none';
      const playBtn = document.getElementById('btn-play');
      if (playBtn) playBtn.textContent = clearedLevels.size > 0 ? '↺ New Game' : '▶ Start Game';
    }
    for (const id of overlays) {
      document.getElementById(id).classList.toggle('active', id === activeId);
    }
    menuFocusIdx = 0;
    if (activeId) {
      // Wait a tick for dynamic grids (like level select) to finish populating
      requestAnimationFrame(applyMenuFocus);
    } else {
      document.querySelectorAll('.ui-focus').forEach(b => b.classList.remove('ui-focus'));
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }
  }

  function populateLevelSelect() {
    const grid = document.getElementById('level-grid');
    grid.innerHTML = '';
    LEVEL_DEFS.forEach((def, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `level-card theme-${def.theme}`;
      btn.innerHTML = `<div>${def.code}</div><div style="font-size:1rem;margin-top:2px;">${def.name}</div><small>${def.cols}×${def.rows} tiles</small>`;
      btn.addEventListener('click', () => {
        sfx.unlock();
        startLevel(idx, true);
      });
      grid.appendChild(btn);
    });
  }

  function togglePause() {
    if (soundMenuOpen) {
      const wasSoundPaused = soundMenuPausedGame;
      closeSoundMenu({ resume: false });
      if (wasSoundPaused && state === 'paused') {
        sfx.pauseMusic();
        setOverlay('overlay-pause');
        return;
      }
    }
    if (state === 'playing') {
      state = 'paused';
      sfx.pauseMusic();
      setOverlay('overlay-pause');
    } else if (state === 'paused') {
      state = 'playing';
      sfx.resumeMusic();
      setOverlay(null);
    }
  }

  function showLevelClear() {
    const newlyCleared = !clearedLevels.has(currentLevelIdx);
    clearedLevels.add(currentLevelIdx);
    const prev = levelStats[currentLevelIdx] || { pecans: 0, colas: 0 };
    levelStats[currentLevelIdx] = {
      pecans: Math.max(prev.pecans, pecansCollected),
      colas: Math.max(prev.colas, colasCollected)
    };
    const isFinal = currentLevelIdx >= LEVEL_DEFS.length - 1;
    if (isFinal) {
      openVictoryScene();
      return;
    }
    state = 'clear';
    document.getElementById('clear-title').textContent = 'Stage Clear!';
    document.getElementById('clear-subtitle').textContent =
      `${level.code} ${level.name} complete!${newlyCleared && currentLevelIdx + 1 < LEVEL_DEFS.length ? ' New path unlocked!' : ''}`;
    document.getElementById('stat-pecans').textContent = `${pecansCollected} / ${level.totalPecans}`;
    document.getElementById('stat-colas').textContent = `${colasCollected} / ${level.totalColas}`;
    document.getElementById('stat-stomps').textContent = `${stompsThisLevel}`;
    document.getElementById('stat-score').textContent = score.toLocaleString();
    document.getElementById('btn-next-level').textContent = 'Continue';
    setOverlay('overlay-clear');
  }

  const muteBtnEl = document.getElementById('btn-mute');
  const soundOverlayEl = document.getElementById('overlay-sound');
  const musicSliderEl = document.getElementById('slider-music');
  const sfxSliderEl = document.getElementById('slider-sfx');
  const musicValEl = document.getElementById('val-music');
  const sfxValEl = document.getElementById('val-sfx');
  const musicMuteBtnEl = document.getElementById('btn-toggle-music');
  const sfxMuteBtnEl = document.getElementById('btn-toggle-sfx');
  const soundCloseBtnEl = document.getElementById('btn-sound-close');
  let lastSfxPreviewAt = 0;

  function updateMuteBtn() {
    if (!muteBtnEl) return;
    if (sfx.isMuted()) {
      muteBtnEl.textContent = '🔇';
    } else if (sfx.musicVolume <= 0 || sfx.sfxVolume <= 0 || Math.max(sfx.musicVolume, sfx.sfxVolume) < 0.5) {
      muteBtnEl.textContent = '🔉';
    } else {
      muteBtnEl.textContent = '🔊';
    }
  }

  function syncSoundMenuUI() {
    const mPct = Math.round(sfx.musicVolume * 100);
    const sPct = Math.round(sfx.sfxVolume * 100);
    if (musicSliderEl) musicSliderEl.value = String(mPct);
    if (sfxSliderEl) sfxSliderEl.value = String(sPct);
    if (musicValEl) musicValEl.textContent = `${mPct}%`;
    if (sfxValEl) sfxValEl.textContent = `${sPct}%`;
    if (musicMuteBtnEl) {
      musicMuteBtnEl.textContent = mPct === 0 ? '🔇' : '🎵';
      musicMuteBtnEl.classList.toggle('muted', mPct === 0);
    }
    if (sfxMuteBtnEl) {
      sfxMuteBtnEl.textContent = sPct === 0 ? '🔇' : '🔔';
      sfxMuteBtnEl.classList.toggle('muted', sPct === 0);
    }
    updateMuteBtn();
  }

  function openSoundMenu() {
    if (soundMenuOpen) {
      closeSoundMenu();
      return;
    }
    sfx.unlock();
    soundMenuOpen = true;
    if (state === 'playing') {
      soundMenuPausedGame = true;
      state = 'paused';
      keys.left = keys.right = keys.up = keys.down = keys.jump = keys.run = false;
      if (stickTouchId !== null) resetStick();
      applyTouchState(new Set());
    } else {
      soundMenuPausedGame = false;
    }
    syncSoundMenuUI();
    if (soundCloseBtnEl) {
      soundCloseBtnEl.textContent = soundMenuPausedGame ? 'Resume' : 'Done';
    }
    if (soundOverlayEl) soundOverlayEl.classList.add('active');
    if (soundCloseBtnEl) {
      requestAnimationFrame(() => soundCloseBtnEl.focus({ preventScroll: true }));
    }
  }

  function closeSoundMenu({ resume = true } = {}) {
    if (!soundMenuOpen) return;
    soundMenuOpen = false;
    if (soundOverlayEl) soundOverlayEl.classList.remove('active');
    const shouldResume = resume && soundMenuPausedGame;
    soundMenuPausedGame = false;
    if (shouldResume && state === 'paused' && !isMobilePortrait()) {
      state = 'playing';
      sfx.resumeMusic();
    } else if (activeOverlayId) {
      requestAnimationFrame(applyMenuFocus);
    }
  }

  if (musicSliderEl) {
    musicSliderEl.addEventListener('input', () => {
      sfx.unlock();
      sfx.setMusicVolume(Number(musicSliderEl.value) / 100);
      syncSoundMenuUI();
    });
  }
  if (sfxSliderEl) {
    sfxSliderEl.addEventListener('input', () => {
      sfx.unlock();
      sfx.setSfxVolume(Number(sfxSliderEl.value) / 100);
      syncSoundMenuUI();
      const now = performance.now();
      if (sfx.sfxVolume > 0 && now - lastSfxPreviewAt >= 180) {
        lastSfxPreviewAt = now;
        sfx.previewSfx();
      }
    });
    sfxSliderEl.addEventListener('change', () => {
      const now = performance.now();
      if (sfx.sfxVolume > 0 && now - lastSfxPreviewAt >= 120) {
        lastSfxPreviewAt = now;
        sfx.previewSfx();
      }
    });
  }
  if (musicMuteBtnEl) {
    musicMuteBtnEl.addEventListener('click', () => {
      sfx.unlock();
      sfx.toggleMusicMute();
      syncSoundMenuUI();
    });
  }
  if (sfxMuteBtnEl) {
    sfxMuteBtnEl.addEventListener('click', () => {
      sfx.unlock();
      sfx.toggleSfxMute();
      syncSoundMenuUI();
      if (sfx.sfxVolume > 0) {
        lastSfxPreviewAt = performance.now();
        sfx.previewSfx();
      }
    });
  }
  if (soundCloseBtnEl) {
    soundCloseBtnEl.addEventListener('click', () => {
      sfx.unlock();
      closeSoundMenu();
    });
  }
  if (soundOverlayEl) {
    soundOverlayEl.addEventListener('click', (e) => {
      if (e.target === soundOverlayEl) closeSoundMenu();
    });
  }
  syncSoundMenuUI();

  document.getElementById('btn-play').addEventListener('click', () => {
    sfx.unlock();
    score = 0;
    lives = 4;
    totalPecansRun = 0;
    clearedLevels.clear();
    levelStats = {};
    openOverworldMap(0);
  });
  document.getElementById('btn-continue').addEventListener('click', () => {
    sfx.unlock();
    openOverworldMap(mapState.currentNode);
  });
  document.getElementById('btn-levels-back').addEventListener('click', () => {
    state = 'title';
    setOverlay('overlay-title');
  });
  document.getElementById('pick-salt').addEventListener('click', () => {
    sfx.unlock();
    startLevel(pendingLevelIdx, false, 'salt');
  });
  document.getElementById('pick-pepper').addEventListener('click', () => {
    sfx.unlock();
    startLevel(pendingLevelIdx, false, 'pepper');
  });
  document.getElementById('pick-nutmeg').addEventListener('click', () => {
    sfx.unlock();
    startLevel(pendingLevelIdx, false, 'nutmeg');
  });
  document.getElementById('pick-ginger').addEventListener('click', () => {
    sfx.unlock();
    startLevel(pendingLevelIdx, false, 'ginger');
  });
  document.getElementById('pick-piquin').addEventListener('click', () => {
    sfx.unlock();
    startLevel(pendingLevelIdx, false, 'piquin');
  });
  document.getElementById('btn-chicken-back').addEventListener('click', () => {
    sfx.unlock();
    openOverworldMap(mapState.currentNode);
  });
  document.getElementById('btn-resume').addEventListener('click', togglePause);
  document.getElementById('btn-pause-restart').addEventListener('click', () => startLevel(currentLevelIdx, false));
  document.getElementById('btn-pause-map').addEventListener('click', () => openOverworldMap(currentLevelIdx));
  document.getElementById('btn-next-level').addEventListener('click', () => {
    const unlockIdx = (currentLevelIdx < LEVEL_DEFS.length - 1) ? currentLevelIdx + 1 : -1;
    openOverworldMap(currentLevelIdx, unlockIdx);
  });
  document.getElementById('btn-victory-continue').addEventListener('click', () => {
    sfx.unlock();
    openOverworldMap(currentLevelIdx);
  });
  document.getElementById('btn-victory-title').addEventListener('click', () => {
    sfx.unlock();
    state = 'title';
    setOverlay('overlay-title');
  });
  document.getElementById('btn-retry').addEventListener('click', () => startLevel(currentLevelIdx, true));
  document.getElementById('btn-go-map').addEventListener('click', () => {
    lives = 4;
    openOverworldMap(currentLevelIdx);
  });
  document.getElementById('btn-go-title').addEventListener('click', () => {
    state = 'title';
    setOverlay('overlay-title');
  });

  // Fullscreen & mobile landscape lock — standard + moz/webkit + pseudo-fullscreen fallback
  const fsBtn = document.getElementById('btn-fullscreen');
  const gameWrap = document.getElementById('game-wrap') || document.documentElement;
  const isMobileDevice = Boolean(
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
  function getFsElement() {
    return document.fullscreenElement ||
           document.mozFullScreenElement ||
           document.webkitFullscreenElement ||
           null;
  }
  function isEffectivelyFullscreen() {
    return Boolean(getFsElement()) || document.body.classList.contains('pseudo-fullscreen');
  }
  function tryLockLandscape() {
    if (!isMobileDevice) return;
    try {
      if (screen.orientation && typeof screen.orientation.lock === 'function') {
        const res = screen.orientation.lock('landscape');
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {}
  }
  function tryUnlockOrientation() {
    try {
      if (screen.orientation && typeof screen.orientation.unlock === 'function') {
        screen.orientation.unlock();
      }
    } catch {}
  }
  const ICON_ENTER_FS = '<svg class="hud-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const ICON_EXIT_FS = '<svg class="hud-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  function updateFullscreenIcon() {
    if (!fsBtn) return;
    const isFs = isEffectivelyFullscreen();
    fsBtn.innerHTML = isFs ? ICON_EXIT_FS : ICON_ENTER_FS;
    const label = isFs ? 'Exit Fullscreen' : 'Enter Fullscreen';
    fsBtn.title = label;
    fsBtn.setAttribute('aria-label', label);
  }
  function enterFullscreen() {
    const req = gameWrap.requestFullscreen ||
                gameWrap.mozRequestFullScreen ||
                gameWrap.webkitRequestFullscreen;
    if (req) {
      try {
        const p = req.call(gameWrap);
        if (p && typeof p.then === 'function') {
          p.then(() => {
            tryLockLandscape();
            updateFullscreenIcon();
          }).catch(() => {
            // Fallback if browser denies native fullscreen (e.g. mobile Firefox/iOS)
            document.body.classList.add('pseudo-fullscreen');
            tryLockLandscape();
            updateFullscreenIcon();
          });
        } else {
          tryLockLandscape();
          updateFullscreenIcon();
        }
      } catch {
        document.body.classList.add('pseudo-fullscreen');
        tryLockLandscape();
        updateFullscreenIcon();
      }
    } else {
      document.body.classList.add('pseudo-fullscreen');
      tryLockLandscape();
      updateFullscreenIcon();
    }
  }
  function exitFullscreen() {
    if (getFsElement()) {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.mozCancelFullScreen) document.mozCancelFullScreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    }
    document.body.classList.remove('pseudo-fullscreen');
    tryUnlockOrientation();
    updateFullscreenIcon();
  }
  function handleFullscreenChange() {
    if (getFsElement()) tryLockLandscape();
    else tryUnlockOrientation();
    updateFullscreenIcon();
    checkMobileOrientation();
  }
  if (fsBtn) {
    fsBtn.addEventListener('click', () => {
      sfx.unlock();
      if (isEffectivelyFullscreen()) exitFullscreen();
      else enterFullscreen();
    });
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
  }

  // Mobile portrait blocker & one-tap landscape lock button
  const rotateOverlayEl = document.getElementById('rotate-overlay');
  const lockLandscapeBtn = document.getElementById('btn-lock-landscape');
  let pausedByOrientation = false;

  const canLockLandscape = Boolean(
    isMobileDevice &&
    screen.orientation &&
    typeof screen.orientation.lock === 'function' &&
    (gameWrap.requestFullscreen || gameWrap.mozRequestFullScreen || gameWrap.webkitRequestFullscreen)
  );
  if (lockLandscapeBtn && canLockLandscape) {
    lockLandscapeBtn.style.display = 'inline-block';
    lockLandscapeBtn.addEventListener('click', () => {
      sfx.unlock();
      enterFullscreen();
    });
  }

  function isMobilePortrait() {
    return isMobileDevice && window.innerHeight > window.innerWidth;
  }

  function checkMobileOrientation() {
    const portrait = isMobilePortrait();
    if (rotateOverlayEl) {
      rotateOverlayEl.classList.toggle('visible', portrait);
    }
    if (portrait) {
      if (stickTouchId !== null) resetStick();
      applyTouchState(new Set());
      if (state === 'playing') {
        pausedByOrientation = true;
        togglePause();
      }
    } else if (pausedByOrientation) {
      pausedByOrientation = false;
      if (state === 'paused') {
        togglePause();
      }
    }
  }

  window.addEventListener('resize', checkMobileOrientation);
  window.addEventListener('orientationchange', checkMobileOrientation);
  if (screen.orientation && typeof screen.orientation.addEventListener === 'function') {
    screen.orientation.addEventListener('change', checkMobileOrientation);
  }
  checkMobileOrientation();

  document.getElementById('btn-mute').addEventListener('click', () => {
    openSoundMenu();
  });
  document.getElementById('btn-pause').addEventListener('click', () => {
    if (state === 'playing' || state === 'paused') togglePause();
  });
  document.getElementById('btn-restart').addEventListener('click', () => {
    if (soundMenuOpen) closeSoundMenu({ resume: false });
    if (state === 'playing' || state === 'paused') startLevel(currentLevelIdx, false);
  });

  // =========================================================================
  // 10. MAIN LOOP (Fixed-capped delta time for crisp physics)
  // =========================================================================
  async function bootGame() {
    const [settings, themes, chickens, levels] = await Promise.all([
      fetch('data/settings.json').then(r => r.json()),
      fetch('data/themes.json').then(r => r.json()),
      fetch('data/chickens.json').then(r => r.json()),
      fetch('data/levels.json').then(r => r.json())
    ]);
    VW = settings.viewport.width;
    VH = settings.viewport.height;
    if (backCanvas && (backCanvas.width !== VW || backCanvas.height !== VH)) {
      backCanvas.width = VW;
      backCanvas.height = VH;
    }
    TILE = settings.viewport.tileSize;
    MAP_W = settings.map.width;
    MAP_H = settings.map.height;
    MAP_NODE_PRESETS = settings.map.nodePositions || [];
    THEME_MUSIC = (settings.map && settings.map.music) || 'audio/theme.mp3';
    PHYSICS = settings.physics;
    THEMES = themes;
    CHICKENS = chickens;
    LEVEL_DEFS = levels;
    buildOverworldNodes();

    // Load Level 1 behind the title screen as a lively animated preview
  level = createLevelData(LEVEL_DEFS[0]);
  player.x = level.spawn.x;
  player.y = level.spawn.y;
  spawnAmbient();
  applyMenuFocus();

  const urlParams = new URLSearchParams(window.location.search);
  const unlockAll = urlParams.get('unlock') === 'all';
  if (unlockAll) {
    for (let i = 0; i < LEVEL_DEFS.length; i++) clearedLevels.add(i);
  }
  const startChicken = urlParams.get('chicken');
  if (startChicken && CHICKENS[startChicken.toLowerCase()]) {
    selectedChicken = startChicken.toLowerCase();
  }
  const startCode = urlParams.get('level');
  let startedDirectLevel = false;
  if (startCode) {
    const startIdx = LEVEL_DEFS.findIndex(d => d.code === startCode);
    if (startIdx >= 0) {
      startedDirectLevel = true;
      for (let i = 0; i < startIdx; i++) clearedLevels.add(i);
      startLevel(startIdx, false, selectedChicken);
      const startCol = parseFloat(urlParams.get('col'));
      const startRow = parseFloat(urlParams.get('row'));
      if (!Number.isNaN(startCol) && startCol > 0) {
        player.x = Math.min(level.width - TILE * 2, startCol * TILE);
        cam.x = Math.max(0, Math.min(level.width - VW, player.x - VW * 0.4));
      }
      if (!Number.isNaN(startRow) && startRow >= 0) {
        player.y = Math.min(level.height - TILE * 2, startRow * TILE);
        cam.y = Math.max(0, Math.min(level.height - VH, player.y - VH * 0.55));
      }
    }
  }
  if (!startedDirectLevel) {
    if (urlParams.get('victory') === '1') {
      for (let i = 0; i < LEVEL_DEFS.length; i++) clearedLevels.add(i);
      currentLevelIdx = LEVEL_DEFS.length - 1;
      openVictoryScene();
    } else if (unlockAll) {
      const nodeCode = urlParams.get('node');
      const focusIdx = nodeCode ? LEVEL_DEFS.findIndex(d => d.code === nodeCode) : 0;
      openOverworldMap(focusIdx >= 0 ? focusIdx : 0);
    } else {
      playThemeMusic();
    }
  }

  let lastTs = performance.now();
  function loop(ts) {
    const dt = Math.min(0.035, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    pollGamepad();
    updateHudControls();
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
    requestAnimationFrame(loop);
  }
  bootGame().catch((err) => {
    console.error('Failed to load game data JSON:', err);
    const sub = document.querySelector('#overlay-title .subtitle');
    if (sub) sub.textContent = 'Serve over HTTP (e.g. npx serve ChickenGame) to load data/*.json.';
  });
})();
