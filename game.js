(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // UI refs
  const hud = document.getElementById("hud");
  const dialConsole = document.getElementById("dialConsole");
  const startOverlay = document.getElementById("startOverlay");
  const gameOverOverlay = document.getElementById("gameOverOverlay");
  const victoryOverlay = document.getElementById("victoryOverlay");
  const victorySavedEl = document.getElementById("victorySaved");
  const playAgainBtn = document.getElementById("playAgainBtn");
  const startBtn = document.getElementById("startBtn");
  const retryBtn = document.getElementById("retryBtn");
  const launchBtn = document.getElementById("launchBtn");
  const laneABtn = document.getElementById("laneABtn");
  const laneBBtn = document.getElementById("laneBBtn");
  const fineBtn = document.getElementById("fineBtn");
  const fineText = document.getElementById("fineText");
  const calBtn = document.getElementById("calBtn");
  const muteBtn = document.getElementById("muteBtn");
  const muteIcon = document.getElementById("muteIcon");

  const stageVal = document.getElementById("stageVal");
  const livesVal = document.getElementById("livesVal");
  const accVal = document.getElementById("accVal");
  const savedVal = document.getElementById("savedVal");
  const altVal = document.getElementById("altVal");
  const statusText = document.getElementById("statusText");

  const lenVal = document.getElementById("lenVal");
  const hgtVal = document.getElementById("hgtVal");
  const angVal = document.getElementById("angVal");
  const lenKnurl = document.getElementById("lenKnurl");
  const hgtKnurl = document.getElementById("hgtKnurl");
  const angKnurl = document.getElementById("angKnurl");
  const lenDot = document.getElementById("lenDot");
  const hgtDot = document.getElementById("hgtDot");
  const angDot = document.getElementById("angDot");

  const deathReasonEl = document.getElementById("deathReason");
  const finalStageEl = document.getElementById("finalStage");
  const finalSavedEl = document.getElementById("finalSaved");

  const dialModules = Array.from(document.querySelectorAll(".dial-module"));
  const thimbleDrums = Array.from(document.querySelectorAll(".thimble-drum"));
  const nudgeBtns = Array.from(document.querySelectorAll(".nudge-btn"));

  // ---- Audio (Web Audio API) ----
  let audioCtx = null;
  let muted = false;
  let lastTick = 0;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, dur, type = "sine", gain = 0.07, slideTo = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    }
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  let musicTimer = null;
  let musicStep = 0;
  const musicNotes = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 293.66, 349.23, 440.0, 523.25, 440.0, 349.23];

  function startMusicLoop() {
    if (musicTimer) return;
    musicTimer = setInterval(() => {
      if (muted || !audioCtx || state === STATE.MENU || state === STATE.GAMEOVER) return;
      const freq = musicNotes[musicStep % musicNotes.length];
      playTone(freq, 0.22, "triangle", 0.022);
      if (musicStep % 4 === 0) {
        playTone(freq * 0.5, 0.34, "sine", 0.026);
      }
      musicStep += 1;
    }, 290);
  }

  function playTick() {
    const now = performance.now();
    if (now - lastTick < 35) return;
    lastTick = now;
    playTone(620 + Math.random() * 140, 0.025, "triangle", 0.035);
  }

  function playChime() {
    playTone(740, 0.14, "triangle", 0.08);
    setTimeout(() => playTone(1110, 0.24, "sine", 0.08), 60);
  }

  function playFall() {
    playTone(300, 0.4, "sawtooth", 0.06, 70);
  }

  // ---- Game State ----
  const STATE = {
    MENU: "MENU",
    ADJUST: "ADJUST",
    ROLLING: "ROLLING",
    CLEARED: "CLEARED",
    GAMEOVER: "GAMEOVER",
  };

  let W = 1280;
  let H = 720;
  let DPR = 1;
  let state = STATE.MENU;

  let stage = 1;
  let lives = 3;
  let totalSaved = 0;
  let best = Number(localStorage.getItem("crevasse_marble_best") || 0);
  let activeDial = "length";
  let activeLane = 0; // 0 = Lane A, 1 = Lane B
  let fineMode = false;
  let shiftHeld = false;
  const keys = { left: false, right: false };

  // Alpine engineer player on left ledge
  const player = {
    x: 90,
    targetX: null,
    vx: 0,
    stride: 0,
    facing: 1,
  };

  // Trailing shadow hazard that retraces the player's path after a 3-second delay
  let playerHistory = [];
  const shadowHazard = {
    active: false,
    x: 90,
    facing: 1,
    stride: 0,
    grace: 3.5, // seconds after stage start before collision can trigger
  };

  // Two independent crevasse lane bridges (Lane A: left->mid, Lane B: mid->right)
  const lanes = [
    { len: 140, heightOff: 0, angleDeg: 0, knurlLen: 0, knurlHgt: 0, knurlAng: 0 },
    { len: 140, heightOff: 0, angleDeg: 0, knurlLen: 0, knurlHgt: 0, knurlAng: 0 },
  ];

  // Current two-lane crevasse geometry
  let leftShelf = { x: 0, w: 140, y: 420 };
  let midShelf = { x: 380, w: 110, y: 400 };
  let rightShelf = { x: 680, w: 160, y: 380 };
  let marbles = [];
  let obstacles = [];
  let cornices = [];
  let corniceTimer = 4.5;
  let tremorTimer = 14;
  let midBaseY = 400;
  let spawnQueue = 0;
  let spawnTimer = 0;
  let stageSaved = 0;
  let stageLost = 0;
  let deathReason = "Bridge misaligned";

  let snow = [];
  let particles = [];
  let floats = [];
  let mountainsFar = [];
  let mountainsNear = [];
  let shake = 0;
  let lastFrame = performance.now();
  let time = 0;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (!snow.length) initScenery();
    layoutShelvesForResize();
  }

  function initScenery() {
    snow = [];
    for (let i = 0; i < 80; i++) {
      snow.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.2,
        speed: 24 + Math.random() * 55,
        drift: -10 + Math.random() * 25,
        alpha: 0.25 + Math.random() * 0.55,
      });
    }
    mountainsFar = buildRange(14, 0.22, 0.42);
    mountainsNear = buildRange(11, 0.34, 0.54);
  }

  function buildRange(n, minR, maxR) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      pts.push({ rx: i / n, ry: minR + Math.random() * (maxR - minR) });
    }
    return pts;
  }

  function layoutShelvesForResize() {
    leftShelf.x = Math.round(Math.max(18, W * 0.05));
    leftShelf.w = Math.max(96, Math.min(150, W * 0.13));
  }

  function setupStage(stageNum) {
    stage = stageNum;
    layoutShelvesForResize();

    const baseY = Math.round(H * 0.54);
    leftShelf.y = baseY;

    const diff = Math.min((stage - 1) / 8, 1);
    const totalAvail = Math.max(380, W - leftShelf.x - leftShelf.w - 150);
    const gapA = Math.round(Math.max(115, Math.min(260, totalAvail * (0.28 + Math.random() * 0.08))));
    const midW = Math.max(82, Math.round(Math.min(125, totalAvail * 0.18)));
    const gapB = Math.round(Math.max(115, Math.min(260, totalAvail * (0.28 + Math.random() * 0.08))));

    const maxDeltaY = 36 + diff * 42;
    const midY = Math.max(Math.round(H * 0.3), Math.min(Math.round(H * 0.66), baseY + Math.round((Math.random() * 2 - 1) * maxDeltaY)));
    const rightY = Math.max(Math.round(H * 0.28), Math.min(Math.round(H * 0.66), midY + Math.round((Math.random() * 2 - 1) * maxDeltaY)));

    midShelf = { x: leftShelf.x + leftShelf.w + gapA, w: midW, y: midY };
    midBaseY = midY;
    rightShelf = { x: midShelf.x + midShelf.w + gapB, w: Math.max(110, Math.round(W * 0.15)), y: rightY };
    cornices = [];
    corniceTimer = 3.8;
    tremorTimer = Math.max(9, 15 - stage * 0.6);

    // Initialize both independent micrometer bridges slightly offset
    lanes[0].len = Math.max(70, Math.min(360, Math.round(gapA * (0.66 + Math.random() * 0.16))));
    lanes[0].heightOff = Math.round((Math.random() * 2 - 1) * 32);
    lanes[0].angleDeg = Math.round((Math.random() * 2 - 1) * 8);

    lanes[1].len = Math.max(70, Math.min(360, Math.round(gapB * (0.66 + Math.random() * 0.16))));
    lanes[1].heightOff = Math.round((Math.random() * 2 - 1) * 32);
    lanes[1].angleDeg = Math.round((Math.random() * 2 - 1) * 8);

    setActiveLane(0);
    player.x = leftShelf.x + leftShelf.w * 0.42;
    player.targetX = null;
    player.facing = 1;
    playerHistory = [{ t: time, x: player.x, facing: 1, stride: 0 }];
    shadowHazard.active = false;
    shadowHazard.x = player.x;
    shadowHazard.grace = 3.6;

    marbles = [];
    obstacles = [
      {
        x: leftShelf.x + leftShelf.w + gapA * 0.5,
        baseY: Math.min(leftShelf.y, midShelf.y) - 52,
        amp: 34 + Math.min(stage * 3, 20),
        speed: 1.7 + Math.min(stage * 0.18, 1.3),
        phase: Math.random() * Math.PI * 2,
        w: 15, h: 32, y: 0,
      },
      {
        x: midShelf.x + midShelf.w + gapB * 0.5,
        baseY: Math.min(midShelf.y, rightShelf.y) - 52,
        amp: 34 + Math.min(stage * 3, 20),
        speed: 1.9 + Math.min(stage * 0.18, 1.3),
        phase: Math.PI + Math.random() * Math.PI,
        w: 15, h: 32, y: 0,
      },
    ];
    const isFinale = stage >= 5;
    if (isFinale) {
      tremorTimer = 8;
      corniceTimer = 2.2;
      for (const o of obstacles) {
        o.speed *= 1.35;
        o.amp += 8;
      }
      addFloat("FINAL LEVEL: SUMMIT GAUNTLET", W * 0.5, H * 0.22, "#ffe066", 22);
    }
    spawnQueue = isFinale ? 4 : 3;
    spawnTimer = 0;
    stageSaved = 0;
    stageLost = 0;

    state = STATE.ADJUST;
    launchBtn.disabled = false;
    statusText.textContent = isFinale ? "SUMMIT GAUNTLET · STAGE 5" : "CALIBRATE LANE A & LANE B";
    updateReadouts();
    updateHUD();
  }

  function startGame() {
    ensureAudio();
    startMusicLoop();
    lives = 3;
    totalSaved = 0;
    particles = [];
    floats = [];
    startOverlay.classList.add("hidden");
    gameOverOverlay.classList.add("hidden");
    victoryOverlay.classList.add("hidden");
    hud.classList.remove("hidden");
    dialConsole.classList.remove("hidden");
    setupStage(1);
  }

  function computeAccuracy() {
    const epA = getLaneEndpoints(0);
    const epB = getLaneEndpoints(1);
    const checks = [
      Math.max(0, 1 - Math.abs(epA.startY - leftShelf.y) / 60),
      Math.max(0, 1 - Math.abs(epA.endY - midShelf.y) / 60),
      Math.max(0, 1 - Math.abs(epB.startY - midShelf.y) / 60),
      Math.max(0, 1 - Math.abs(epB.endY - rightShelf.y) / 60),
    ];
    return Math.round((checks.reduce((a, b) => a + b, 0) / checks.length) * 100);
  }

  function updateHUD() {
    const needed = stage >= 5 ? 4 : 3;
    stageVal.textContent = `${stage}/5`;
    if (livesVal) livesVal.textContent = "♥".repeat(Math.max(0, lives)) + "♡".repeat(Math.max(0, 3 - lives));
    if (accVal) accVal.textContent = `${computeAccuracy()}%`;
    savedVal.textContent = `${stageSaved}/${needed}`;
    altVal.textContent = `${(2400 + (stage - 1) * 120).toLocaleString()}m`;
  }

  function setActiveLane(idx) {
    activeLane = idx;
    laneABtn.classList.toggle("active", idx === 0);
    laneBBtn.classList.toggle("active", idx === 1);
    updateReadouts();
  }

  function updateReadouts() {
    const b = lanes[activeLane];
    lenVal.textContent = `${(b.len * 0.68).toFixed(1)} mm`;
    const signH = b.heightOff >= 0 ? "+" : "";
    hgtVal.textContent = `${signH}${(-b.heightOff * 0.5).toFixed(1)} mm`;
    const signA = b.angleDeg >= 0 ? "+" : "";
    angVal.textContent = `${signA}${b.angleDeg.toFixed(1)}°`;

    lenKnurl.style.backgroundPosition = `${b.knurlLen}px 0px`;
    hgtKnurl.style.backgroundPosition = `${b.knurlHgt}px 0px`;
    angKnurl.style.backgroundPosition = `${b.knurlAng}px 0px`;

    // Live calibration tolerance indicators for the active lane
    const ep = getLaneEndpoints(activeLane);
    const fromShelf = activeLane === 0 ? leftShelf : midShelf;
    const toShelf = activeLane === 0 ? midShelf : rightShelf;
    const lenOk = ep.endX >= toShelf.x - 10 && ep.endX <= toShelf.x + toShelf.w;
    const hgtOk = Math.abs(ep.startY - fromShelf.y) <= 18;
    const angOk = Math.abs(ep.endY - toShelf.y) <= 18;
    if (lenDot) lenDot.classList.toggle("ok", lenOk);
    if (hgtDot) hgtDot.classList.toggle("ok", hgtOk);
    if (angDot) angDot.classList.toggle("ok", angOk);
    if (accVal) accVal.textContent = `${computeAccuracy()}%`;
  }

  function setActiveDial(name) {
    activeDial = name;
    for (const m of dialModules) {
      m.classList.toggle("active", m.dataset.dial === name);
    }
  }

  function adjustDial(name, amount) {
    if (state !== STATE.ADJUST) return;
    ensureAudio();
    setActiveDial(name);

    const b = lanes[activeLane];
    const precision = (fineMode || shiftHeld) ? 0.25 : 1;
    const amt = amount * precision;

    if (name === "length") {
      b.len = Math.max(60, Math.min(420, b.len + amt * 6));
      b.knurlLen += amt * 9;
    } else if (name === "height") {
      b.heightOff = Math.max(-120, Math.min(120, b.heightOff - amt * 4));
      b.knurlHgt += amt * 9;
    } else if (name === "angle") {
      b.angleDeg = Math.max(-28, Math.min(28, b.angleDeg + amt * 1));
      b.knurlAng += amt * 10;
    }
    playTick();
    updateReadouts();
  }

  function toggleFineMode() {
    fineMode = !fineMode;
    updateFineUI();
  }

  function updateFineUI() {
    const active = fineMode || shiftHeld;
    fineBtn.classList.toggle("active", active);
    fineText.textContent = active ? "FINE" : "COARSE";
  }

  function recalibrateBridge() {
    if (state !== STATE.ADJUST) return;
    ensureAudio();
    const b = lanes[activeLane];
    b.heightOff = 0;
    b.angleDeg = 0;
    playTick();
    updateReadouts();
    const s = activeLane === 0 ? leftShelf : midShelf;
    addFloat(`LANE ${activeLane === 0 ? "A" : "B"} ZEROED`, s.x + s.w, s.y - 34, "#4be3ff", 14);
  }

  function getLaneEndpoints(idx) {
    const s = idx === 0 ? leftShelf : midShelf;
    const b = lanes[idx];
    const startX = s.x + s.w;
    const startY = s.y + b.heightOff;
    const rad = (b.angleDeg * Math.PI) / 180;
    const endX = startX + Math.cos(rad) * b.len;
    const endY = startY + Math.sin(rad) * b.len;
    return { startX, startY, endX, endY, rad, len: b.len };
  }

  function releaseMarbles() {
    if (state !== STATE.ADJUST) return;
    ensureAudio();
    state = STATE.ROLLING;
    launchBtn.disabled = true;
    spawnQueue = stage >= 5 ? 4 : 3;
    spawnTimer = 0.05;
    stageSaved = 0;
    stageLost = 0;
    statusText.textContent = "MARBLES ROLLING...";
  }

  function addFloat(text, x, y, color = "#ffd166", size = 18) {
    floats.push({ text, x, y, vy: -46, life: 1.0, color, size });
  }

  function spawnBurst(x, y, color, count = 14) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 35 + Math.random() * 140;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        r: 2 + Math.random() * 2.8,
        color,
        life: 0.5 + Math.random() * 0.35,
      });
    }
  }

  // ---- Input Binding ----
  for (const m of dialModules) {
    m.addEventListener("click", () => setActiveDial(m.dataset.dial));
  }

  for (const btn of nudgeBtns) {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      adjustDial(btn.dataset.dial, Number(btn.dataset.dir));
    });
  }

  for (const drum of thimbleDrums) {
    let dragging = false;
    let lastX = 0;
    const dialName = drum.dataset.dial;

    drum.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      dragging = true;
      lastX = e.clientX;
      setActiveDial(dialName);
      drum.setPointerCapture(e.pointerId);
    });

    drum.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      if (Math.abs(dx) >= 4) {
        adjustDial(dialName, dx / 7);
        lastX = e.clientX;
      }
    });

    drum.addEventListener("pointerup", () => { dragging = false; });
    drum.addEventListener("pointercancel", () => { dragging = false; });

    drum.addEventListener("wheel", (e) => {
      e.preventDefault();
      adjustDial(dialName, e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "Tab") {
      e.preventDefault();
      setActiveLane(activeLane === 0 ? 1 : 0);
    } else if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      shiftHeld = true;
      updateFineUI();
    } else if (e.code === "KeyF" && !e.repeat) {
      toggleFineMode();
    } else if (e.code === "KeyC" && !e.repeat) {
      recalibrateBridge();
    } else if (e.code === "Digit1") setActiveDial("length");
    else if (e.code === "Digit2") setActiveDial("height");
    else if (e.code === "Digit3") setActiveDial("angle");
    else if (e.code === "KeyA") {
      keys.left = true;
      player.targetX = null;
    } else if (e.code === "KeyD") {
      keys.right = true;
      player.targetX = null;
    } else if (e.code === "ArrowLeft" || e.code === "KeyQ") {
      e.preventDefault();
      adjustDial(activeDial, -1);
    } else if (e.code === "ArrowRight" || e.code === "KeyE") {
      e.preventDefault();
      adjustDial(activeDial, 1);
    } else if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      if (state === STATE.MENU || state === STATE.GAMEOVER) startGame();
      else if (state === STATE.ADJUST) releaseMarbles();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      shiftHeld = false;
      updateFineUI();
    } else if (e.code === "KeyA") {
      keys.left = false;
    } else if (e.code === "KeyD") {
      keys.right = false;
    }
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (state !== STATE.ADJUST) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    // Click on left shelf to move the alpine engineer
    if (mx >= leftShelf.x && mx <= leftShelf.x + leftShelf.w && my >= leftShelf.y - 90 && my <= H) {
      player.targetX = Math.max(leftShelf.x + 18, Math.min(leftShelf.x + leftShelf.w - 24, mx));
    }
  });

  laneABtn.addEventListener("click", () => setActiveLane(0));
  laneBBtn.addEventListener("click", () => setActiveLane(1));
  fineBtn.addEventListener("click", toggleFineMode);
  calBtn.addEventListener("click", recalibrateBridge);
  launchBtn.addEventListener("click", releaseMarbles);
  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  playAgainBtn.addEventListener("click", startGame);
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteIcon.textContent = muted ? "🔇" : "🔊";
  });

  // ---- Simulation ----
  function update(dt) {
    time += dt;
    shake = Math.max(0, shake - dt * 24);

    for (const s of snow) {
      s.x += s.drift * dt;
      s.y += s.speed * dt;
      if (s.y > H + 10) { s.y = -10; s.x = Math.random() * W; }
      if (s.x > W + 10) s.x = -10;
      if (s.x < -10) s.x = W + 10;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 300 * dt;
      p.life -= dt * 1.4;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      f.y += f.vy * dt;
      f.life -= dt * 0.9;
      if (f.life <= 0) floats.splice(i, 1);
    }

    // Move alpine engineer on left shelf
    if (state === STATE.ADJUST || state === STATE.ROLLING || state === STATE.CLEARED) {
      const minX = leftShelf.x + 18;
      const maxX = leftShelf.x + leftShelf.w - 24;
      let moveDir = 0;
      if (keys.left) moveDir -= 1;
      if (keys.right) moveDir += 1;
      if (moveDir !== 0) {
        player.x = Math.max(minX, Math.min(maxX, player.x + moveDir * 140 * dt));
        player.facing = moveDir;
        player.stride += dt * 11;
      } else if (player.targetX !== null) {
        const dx = player.targetX - player.x;
        if (Math.abs(dx) > 3) {
          const dir = Math.sign(dx);
          player.x = Math.max(minX, Math.min(maxX, player.x + dir * 140 * dt));
          player.facing = dir;
          player.stride += dt * 11;
        } else {
          player.targetX = null;
        }
      }

      // Record movement path for the 3-second delayed trailing shadow
      playerHistory.push({ t: time, x: player.x, facing: player.facing, stride: player.stride });
      const targetTime = time - 3.0;
      while (playerHistory.length > 2 && playerHistory[1].t <= targetTime) {
        playerHistory.shift();
      }
      if (playerHistory.length && playerHistory[0].t <= targetTime) {
        const snap = playerHistory[0];
        shadowHazard.active = true;
        shadowHazard.x = snap.x;
        shadowHazard.facing = snap.facing;
        shadowHazard.stride = snap.stride;
      }

      if (shadowHazard.grace > 0) shadowHazard.grace -= dt;

      // Shadow collision check
      if (state === STATE.ADJUST && shadowHazard.active && shadowHazard.grace <= 0) {
        if (Math.abs(player.x - shadowHazard.x) < 12) {
          state = STATE.GAMEOVER;
          deathReason = "Caught by the trailing shadow hazard";
          finalStageEl.textContent = String(stage);
          finalSavedEl.textContent = String(totalSaved);
          deathReasonEl.textContent = deathReason;
          gameOverOverlay.classList.remove("hidden");
          playFall();
          shake = 8;
        }
      }
    }

    // Animate basic icicle obstacles
    for (const o of obstacles) {
      o.y = o.baseY + Math.sin(time * o.speed + o.phase) * o.amp;
    }

    // Shifting middle ice platform on stage 2+
    if (stage >= 2 && (state === STATE.ADJUST || state === STATE.ROLLING)) {
      const amp = Math.min(26, 10 + (stage - 2) * 4);
      midShelf.y = midBaseY + Math.sin(time * (0.9 + Math.min(stage * 0.08, 0.8))) * amp;
    }

    // Periodic falling snow cornices
    if (state === STATE.ADJUST || state === STATE.ROLLING) {
      corniceTimer -= dt;
      if (corniceTimer <= 0) {
        const lane = Math.random() < 0.5 ? 0 : 1;
        const xMin = lane === 0 ? leftShelf.x + leftShelf.w + 20 : midShelf.x + midShelf.w + 20;
        const xMax = lane === 0 ? midShelf.x - 20 : rightShelf.x - 20;
        if (xMax > xMin) {
          cornices.push({
            x: xMin + Math.random() * (xMax - xMin),
            y: -26,
            vy: 0,
            w: 28,
            h: 18,
            warn: 1.0,
          });
        }
        corniceTimer = Math.max(2.6, 5.2 - stage * 0.25);
      }

      // Timed alpine tremor hazard
      tremorTimer -= dt;
      if (tremorTimer <= 0) {
        shake = 10;
        playTone(90, 0.35, "sawtooth", 0.06, 52);
        // Slightly nudge bridge alignment on tremor
        const laneIdx = Math.random() < 0.5 ? 0 : 1;
        lanes[laneIdx].angleDeg = Math.max(-28, Math.min(28, lanes[laneIdx].angleDeg + (Math.random() < 0.5 ? -1.5 : 1.5)));
        updateReadouts();
        addFloat("TREMOR! CHECK ALIGN", W * 0.5, H * 0.24, "#ff9c8f", 18);
        tremorTimer = Math.max(9, 15 - stage * 0.6);
      } else if (state === STATE.ADJUST) {
        statusText.textContent = `CALIBRATE A & B · TREMOR ${Math.ceil(tremorTimer)}s`;
      }
    }

    // Update falling snow cornices
    for (let i = cornices.length - 1; i >= 0; i--) {
      const c = cornices[i];
      if (c.warn > 0) {
        c.warn -= dt;
        continue;
      }
      c.vy += 460 * dt;
      c.y += c.vy * dt;
      // Check hit against rolling marbles
      for (const m of marbles) {
        if (m.done || m.falling) continue;
        if (Math.abs(m.x - c.x) < c.w * 0.5 + m.r && Math.abs(m.y - c.y) < c.h * 0.5 + m.r) {
          m.falling = true;
          m.vy = 60;
          deathReason = "Crushed by a falling snow cornice";
          spawnBurst(m.x, m.y, "#e8f6ff", 16);
          playFall();
          shake = 8;
        }
      }
      if (c.y > H + 40) cornices.splice(i, 1);
    }

    if (state !== STATE.ROLLING) return;

    // Spawn queued marbles
    if (spawnQueue > 0) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        marbles.push({
          x: leftShelf.x + 28,
          y: leftShelf.y - 10,
          vx: 165,
          vy: 0,
          r: 9,
          onBridge: false,
          falling: false,
          done: false,
          hue: 190 + (3 - spawnQueue) * 24,
        });
        spawnQueue -= 1;
        spawnTimer = 0.55;
      }
    }

    const epA = getLaneEndpoints(0);
    const epB = getLaneEndpoints(1);
    const cupX = rightShelf.x + rightShelf.w * 0.58;

    for (const m of marbles) {
      if (m.done) continue;

      if (m.falling) {
        m.vy += 760 * dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.y > H + 60) {
          m.done = true;
          stageLost += 1;
          playFall();
          shake = 6;
        }
        continue;
      }

      // Check hanging icicle collision while on either bridge
      if (m.zone === "bridgeA" || m.zone === "bridgeB") {
        for (const o of obstacles) {
          const hitX = Math.abs(m.x - o.x) < (o.w * 0.5 + m.r - 2);
          const hitY = m.y + m.r > o.y && m.y - m.r < o.y + o.h;
          if (hitX && hitY) {
            m.falling = true;
            m.vx *= 0.2;
            m.vy = -80;
            deathReason = "Struck by a hanging icicle obstacle";
            spawnBurst(m.x, m.y, "#9be8ff", 16);
            playFall();
            shake = 7;
            break;
          }
        }
        if (m.falling) continue;
      }

      if (!m.zone) m.zone = "left";

      if (m.zone === "left") {
        m.x += m.vx * dt;
        m.y = leftShelf.y - m.r;
        if (m.x >= leftShelf.x + leftShelf.w) {
          if (Math.abs(epA.startY - leftShelf.y) > 18) {
            m.falling = true;
            m.vx *= 0.45;
            m.vy = -40;
            deathReason = "Lane A misaligned at launch ledge";
          } else {
            m.zone = "bridgeA";
          }
        }
      } else if (m.zone === "bridgeA") {
        const t = Math.max(0, Math.min(1, (m.x - epA.startX) / Math.max(1, epA.endX - epA.startX)));
        m.vx = Math.max(60, Math.min(340, m.vx + Math.sin(epA.rad) * 300 * dt));
        m.x += m.vx * dt;
        m.y = epA.startY + (epA.endY - epA.startY) * t - m.r;
        if (m.x >= epA.endX) {
          const hitsMid = epA.endX >= midShelf.x - 10 && epA.endX <= midShelf.x + midShelf.w;
          if (!hitsMid || Math.abs(epA.endY - midShelf.y) > 18) {
            m.falling = true;
            m.vy = -55;
            deathReason = !hitsMid ? "Lane A length missed middle pillar" : "Lane A height missed middle pillar";
          } else {
            m.zone = "mid";
          }
        }
      } else if (m.zone === "mid") {
        // Slippery ice pillar: marbles gain extra slick slide speed
        m.vx = Math.min(360, m.vx + 110 * dt);
        m.x += Math.max(145, m.vx) * dt;
        m.y = midShelf.y - m.r;
        if (m.x >= midShelf.x + midShelf.w) {
          if (Math.abs(epB.startY - midShelf.y) > 18) {
            m.falling = true;
            m.vx *= 0.45;
            m.vy = -40;
            deathReason = "Lane B misaligned at middle pillar";
          } else {
            m.zone = "bridgeB";
          }
        }
      } else if (m.zone === "bridgeB") {
        const t = Math.max(0, Math.min(1, (m.x - epB.startX) / Math.max(1, epB.endX - epB.startX)));
        m.vx = Math.max(60, Math.min(340, m.vx + Math.sin(epB.rad) * 300 * dt));
        m.x += m.vx * dt;
        m.y = epB.startY + (epB.endY - epB.startY) * t - m.r;
        if (m.x >= epB.endX) {
          const hitsRight = epB.endX >= rightShelf.x - 10 && epB.endX <= rightShelf.x + rightShelf.w;
          if (!hitsRight || Math.abs(epB.endY - rightShelf.y) > 18) {
            m.falling = true;
            m.vy = -55;
            deathReason = !hitsRight ? "Lane B length missed far ledge" : "Lane B height missed far ledge";
          } else {
            m.zone = "right";
          }
        }
      } else if (m.zone === "right") {
        m.x += Math.max(115, m.vx) * dt;
        m.y = rightShelf.y - m.r;
        if (m.x >= cupX) {
          m.done = true;
          stageSaved += 1;
          totalSaved += 1;
          if (totalSaved > best) {
            best = totalSaved;
            localStorage.setItem("crevasse_marble_best", String(best));
          }
          playChime();
          spawnBurst(cupX, rightShelf.y - 16, "#ffe066", 14);
          addFloat("SAVED!", cupX, rightShelf.y - 44, "#6ff0ff", 17);
          updateHUD();
        }
      }
    }

    // Check round completion
    const needed = stage >= 5 ? 4 : 3;
    const allDone = spawnQueue === 0 && marbles.every((m) => m.done);
    if (allDone) {
      if (stageLost === 0 && stageSaved >= needed) {
        if (stage >= 5) {
          state = STATE.CLEARED;
          statusText.textContent = "SUMMIT CONQUERED!";
          victorySavedEl.textContent = String(totalSaved);
          playChime();
          setTimeout(() => {
            victoryOverlay.classList.remove("hidden");
          }, 600);
        } else {
          state = STATE.CLEARED;
          statusText.textContent = "STAGE CLEARED!";
          setTimeout(() => {
            if (state === STATE.CLEARED) setupStage(stage + 1);
          }, 900);
        }
      } else {
        lives -= 1;
        updateHUD();
        if (lives > 0) {
          state = STATE.ADJUST;
          launchBtn.disabled = false;
          marbles = [];
          stageSaved = 0;
          stageLost = 0;
          addFloat(`${deathReason} · ${lives} LEFT`, W * 0.5, H * 0.28, "#ff9c8f", 18);
          statusText.textContent = `RETRY · ${lives} ${lives === 1 ? "LIFE" : "LIVES"} LEFT`;
        } else {
          state = STATE.GAMEOVER;
          deathReasonEl.textContent = deathReason;
          finalStageEl.textContent = String(stage);
          finalSavedEl.textContent = String(totalSaved);
          gameOverOverlay.classList.remove("hidden");
        }
      }
    }
  }

  // ---- Render ----
  function drawSky() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    if (stage >= 5) {
      grad.addColorStop(0, "#120c2c");
      grad.addColorStop(0.42, "#243b6b");
      grad.addColorStop(0.76, "#2b7a78");
      grad.addColorStop(1, "#0b2236");
    } else {
      grad.addColorStop(0, "#0b1f38");
      grad.addColorStop(0.42, "#19436c");
      grad.addColorStop(0.76, "#3a7ea8");
      grad.addColorStop(1, "#0b2236");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    drawMountainLayer(mountainsFar, "#1a3c5e");
    drawMountainLayer(mountainsNear, "#122c47");
  }

  function drawMountainLayer(pts, color) {
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (const p of pts) ctx.lineTo(p.rx * W, H * p.ry);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawShelf(s, isRight) {
    const pg = ctx.createLinearGradient(s.x, s.y, s.x + s.w, H);
    pg.addColorStop(0, "#1d4f78");
    pg.addColorStop(0.35, "#11314e");
    pg.addColorStop(1, "#061626");
    ctx.fillStyle = pg;
    ctx.fillRect(s.x, s.y, s.w, H - s.y + 10);

    // Snow cap
    ctx.fillStyle = "#e8f6ff";
    ctx.fillRect(s.x - 1, s.y - 2, s.w + 2, 10);
    ctx.fillStyle = "#b8dff7";
    ctx.fillRect(s.x, s.y + 8, s.w, 4);

    if (isRight) {
      // Catch cup anchor
      const cx = s.x + s.w * 0.58;
      ctx.fillStyle = "rgba(255, 195, 60, 0.25)";
      ctx.beginPath();
      ctx.arc(cx, s.y - 12, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffbe3b";
      ctx.beginPath();
      ctx.roundRect(cx - 16, s.y - 6, 32, 8, 3);
      ctx.fill();

      // Target guide notch at left edge
      ctx.fillStyle = "#4be3ff";
      ctx.fillRect(s.x - 2, s.y - 4, 14, 8);
    } else {
      // Launch guide notch at right edge
      ctx.fillStyle = "#ff9f1c";
      ctx.fillRect(s.x + s.w - 12, s.y - 4, 14, 8);
    }
  }

  function drawLaneBridge(idx) {
    const { startX, startY, endX, endY, rad, len } = getLaneEndpoints(idx);
    const fromShelf = idx === 0 ? leftShelf : midShelf;
    const toShelf = idx === 0 ? midShelf : rightShelf;
    const isActive = idx === activeLane;

    if (state === STATE.ADJUST) {
      const startOk = Math.abs(startY - fromShelf.y) <= 18;
      const endOk = endX >= toShelf.x - 10 && endX <= toShelf.x + toShelf.w && Math.abs(endY - toShelf.y) <= 18;

      ctx.fillStyle = startOk ? "#4bffa5" : "#ff6b6b";
      ctx.beginPath();
      ctx.arc(startX, startY, isActive ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = endOk ? "#4bffa5" : "#ff6b6b";
      ctx.beginPath();
      ctx.arc(endX, endY, isActive ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(startX, startY);
    ctx.rotate(rad);

    const g = ctx.createLinearGradient(0, -5, 0, 5);
    if (isActive) {
      g.addColorStop(0, "#ffe89e");
      g.addColorStop(0.5, "#ff9f1c");
      g.addColorStop(1, "#b85012");
    } else {
      g.addColorStop(0, "#c8d9e8");
      g.addColorStop(0.5, "#7c98b3");
      g.addColorStop(1, "#3b536b");
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, -4, len, 8);

    ctx.fillStyle = "rgba(10, 22, 34, 0.65)";
    for (let t = 10; t < len; t += 14) {
      ctx.fillRect(t, -4, 1.5, t % 28 === 0 ? 5 : 3);
    }

    // Unstable bridge section marker on higher stages
    if (stage >= 3) {
      const stressX = len * 0.5;
      ctx.fillStyle = `rgba(255, 110, 90, ${0.45 + Math.sin(time * 10 + idx) * 0.3})`;
      ctx.fillRect(stressX - 10, -5, 20, 10);
    }

    ctx.restore();
  }

  function drawBridge() {
    drawLaneBridge(0);
    drawLaneBridge(1);
  }

  function drawMarbles() {
    for (const m of marbles) {
      if (m.done) continue;
      const mg = ctx.createRadialGradient(m.x - 3, m.y - 3, 1, m.x, m.y, m.r);
      mg.addColorStop(0, "#ffffff");
      mg.addColorStop(0.45, `hsl(${m.hue}, 90%, 66%)`);
      mg.addColorStop(1, `hsl(${m.hue}, 70%, 28%)`);
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSnowAndFX() {
    for (const s of snow) {
      ctx.fillStyle = `rgba(235, 248, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const f of floats) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.font = `800 ${f.size}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    if (state === STATE.MENU) return;
    const px = player.x;
    const py = leftShelf.y;
    const bob = (keys.left || keys.right || player.targetX !== null) ? Math.abs(Math.sin(player.stride)) * 2.6 : Math.sin(time * 2.8) * 0.8;

    ctx.save();
    ctx.translate(px, py);
    ctx.scale(player.facing, 1);

    // Legs
    const leg = (keys.left || keys.right || player.targetX !== null) ? Math.sin(player.stride) * 5 : 0;
    ctx.strokeStyle = "#16293d";
    ctx.lineWidth = 3.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-2, -11 - bob);
    ctx.lineTo(-3 + leg, -2);
    ctx.moveTo(2, -11 - bob);
    ctx.lineTo(3 - leg, -2);
    ctx.stroke();

    // Scarf
    ctx.strokeStyle = "#ff5e3a";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-2, -22 - bob);
    ctx.quadraticCurveTo(-11, -20 - bob + Math.sin(time * 6) * 3, -17, -17 - bob);
    ctx.stroke();

    // Parka
    ctx.fillStyle = "#ff6b1a";
    ctx.beginPath();
    ctx.roundRect(-6.5, -24 - bob, 13, 14, 3.5);
    ctx.fill();

    // Helmet & visor
    ctx.fillStyle = "#f2fbff";
    ctx.beginPath();
    ctx.arc(1, -29 - bob, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#6ff0ff";
    ctx.fillRect(1.5, -31 - bob, 4.2, 2);

    ctx.restore();
  }

  function drawObstacles() {
    for (const o of obstacles) {
      const x = o.x;
      const y = o.y || o.baseY;

      // Ice tether line
      ctx.strokeStyle = "rgba(180, 232, 255, 0.3)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, y);
      ctx.stroke();

      // Icicle spike
      const ig = ctx.createLinearGradient(x - o.w / 2, y, x + o.w / 2, y + o.h);
      ig.addColorStop(0, "#d8f6ff");
      ig.addColorStop(0.6, "#63c8f2");
      ig.addColorStop(1, "#1e6fa0");
      ctx.fillStyle = ig;
      ctx.beginPath();
      ctx.moveTo(x - o.w / 2, y);
      ctx.lineTo(x + o.w / 2, y);
      ctx.lineTo(x, y + o.h);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawShadowHazard() {
    if (state === STATE.MENU || !shadowHazard.active) return;
    const sx = shadowHazard.x;
    const sy = leftShelf.y;
    const pulse = 0.55 + Math.sin(time * 5) * 0.18;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(shadowHazard.facing, 1);

    // Eerie dark aura
    const aura = ctx.createRadialGradient(0, -18, 2, 0, -18, 26);
    aura.addColorStop(0, `rgba(18, 10, 42, ${pulse * 0.9})`);
    aura.addColorStop(0.6, `rgba(92, 42, 160, ${pulse * 0.35})`);
    aura.addColorStop(1, "rgba(18, 10, 42, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -18, 26, 0, Math.PI * 2);
    ctx.fill();

    // Silhouette body
    ctx.fillStyle = `rgba(10, 6, 28, ${0.78})`;
    ctx.beginPath();
    ctx.roundRect(-7, -25, 14, 24, 5);
    ctx.fill();

    // Silhouette head
    ctx.beginPath();
    ctx.arc(1, -30, 5.8, 0, Math.PI * 2);
    ctx.fill();

    // Glowing eyes
    ctx.fillStyle = "#ff5cf4";
    ctx.beginPath();
    ctx.arc(3.5, -30.5, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawCornices() {
    for (const c of cornices) {
      if (c.warn > 0) {
        // Warning marker at top of screen
        ctx.fillStyle = `rgba(255, 190, 60, ${0.4 + Math.sin(time * 18) * 0.35})`;
        ctx.beginPath();
        ctx.moveTo(c.x - 10, 12);
        ctx.lineTo(c.x + 10, 12);
        ctx.lineTo(c.x, 28);
        ctx.closePath();
        ctx.fill();
        continue;
      }
      ctx.fillStyle = "#e8f6ff";
      ctx.beginPath();
      ctx.roundRect(c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, 5);
      ctx.fill();
      ctx.fillStyle = "#a7d4f0";
      ctx.fillRect(c.x - c.w / 2 + 2, c.y + c.h / 2 - 5, c.w - 4, 4);
    }
  }

  function render() {
    ctx.save();
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    drawSky();
    drawShelf(leftShelf, false);
    drawShelf(midShelf, false);
    drawShelf(rightShelf, true);
    drawBridge();
    drawObstacles();
    drawCornices();
    drawShadowHazard();
    drawPlayer();
    drawMarbles();
    drawSnowAndFX();
    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  resize();
  window.addEventListener("resize", resize);
  setupStage(1);
  state = STATE.MENU;
  requestAnimationFrame(loop);
})();
