(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // UI refs
  const hud = document.getElementById("hud");
  const startOverlay = document.getElementById("startOverlay");
  const gameOverOverlay = document.getElementById("gameOverOverlay");
  const startBtn = document.getElementById("startBtn");
  const retryBtn = document.getElementById("retryBtn");
  const muteBtn = document.getElementById("muteBtn");
  const muteIcon = document.getElementById("muteIcon");

  const scoreVal = document.getElementById("scoreVal");
  const bestVal = document.getElementById("bestVal");
  const altVal = document.getElementById("altVal");
  const mmReadout = document.getElementById("mmReadout");
  const comboBadge = document.getElementById("comboBadge");
  const windArrow = document.getElementById("windArrow");
  const windVal = document.getElementById("windVal");

  const deathReasonEl = document.getElementById("deathReason");
  const finalScoreEl = document.getElementById("finalScore");
  const finalBestEl = document.getElementById("finalBest");
  const finalPerfectsEl = document.getElementById("finalPerfects");
  const finalCoresEl = document.getElementById("finalCores");

  const microConsole = document.getElementById("microConsole");
  const consoleSpan = document.getElementById("consoleSpan");
  const stabilityBar = document.getElementById("stabilityBar");
  const stabilityVal = document.getElementById("stabilityVal");
  const nudgeMinus = document.getElementById("nudgeMinus");
  const nudgePlus = document.getElementById("nudgePlus");
  const actionBtn = document.getElementById("actionBtn");

  // ---- Audio (Web Audio API) ----
  let audioCtx = null;
  let muted = false;
  let lastTickTime = 0;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, dur, type = "sine", gain = 0.08, slideTo = null) {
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

  function playRatchet(lengthNorm) {
    const now = performance.now();
    if (now - lastTickTime < 42) return;
    lastTickTime = now;
    playTone(540 + lengthNorm * 420, 0.03, "triangle", 0.04);
  }

  function playClack() {
    playTone(170, 0.09, "square", 0.07, 70);
    playTone(90, 0.12, "sine", 0.09, 45);
  }

  function playPerfect(isSubMM) {
    playTone(isSubMM ? 880 : 660, 0.18, "triangle", 0.09);
    setTimeout(() => playTone(isSubMM ? 1320 : 990, 0.28, "sine", 0.09), 55);
  }

  function playCore() {
    playTone(1046, 0.12, "sine", 0.08, 1568);
  }

  function playFlip() {
    playTone(360, 0.07, "triangle", 0.05, 520);
  }

  function playFall() {
    playTone(320, 0.48, "sawtooth", 0.07, 68);
  }

  // ---- Game State ----
  const STATE = {
    MENU: "MENU",
    IDLE: "IDLE",
    EXTENDING: "EXTENDING",
    STABILIZE: "STABILIZE",
    DROPPING: "DROPPING",
    CROSSING: "CROSSING",
    SCROLLING: "SCROLLING",
    FALLING: "FALLING",
    GAMEOVER: "GAMEOVER",
  };

  let W = 1280;
  let H = 720;
  let DPR = 1;
  let groundY = 480;

  let state = STATE.MENU;
  let score = 0;
  let best = Number(localStorage.getItem("crevasse_bridge_best") || 0);
  let perfects = 0;
  let coresCollected = 0;
  let combo = 0;
  let wind = 0; // -1 to 1 scaled
  let windKt = 0;

  let pillars = [];
  let bridge = {
    x: 0,
    y: 0,
    len: 0,
    angle: -Math.PI / 2, // -90 deg straight up, 0 deg horizontal right
    velAngle: 0,
    dropped: false,
    landed: false,
    stability: 1, // 0..1 rigid clamp quality
    dialSpin: 0,
    flex: 0,
  };

  let clampNeedle = {
    pos: 0, // -1..1
    dir: 1,
    speed: 2.4,
    zone: 0.34,
  };

  let player = {
    x: 0,
    y: 0,
    vy: 0,
    flipped: false,
    stride: 0,
    scarfWave: 0,
  };

  let cores = []; // floating ice cores under bridge
  let particles = [];
  let floats = [];
  let snow = [];
  let mountainsFar = [];
  let mountainsNear = [];

  let cameraX = 0;
  let targetCameraX = 0;
  let shake = 0;
  let holding = false;
  let deathReason = "Undershot the ledge";
  let extendRate = 340; // px/sec
  let lastFrame = performance.now();
  let time = 0;
  let pillarTremorTimer = 0; // optional tension shake at high stages

  // ---- Layout & Procedural Scenery ----
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    groundY = Math.round(H * 0.68);
    if (pillars.length === 0) initScenery();
  }

  function initScenery() {
    snow = [];
    for (let i = 0; i < 85; i++) {
      snow.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.4,
        speed: 28 + Math.random() * 65,
        drift: -15 + Math.random() * 30,
        alpha: 0.25 + Math.random() * 0.6,
      });
    }

    mountainsFar = buildMountainRange(14, 0.24, 0.44);
    mountainsNear = buildMountainRange(11, 0.36, 0.56);
  }

  function buildMountainRange(count, minRatio, maxRatio) {
    const pts = [];
    for (let i = 0; i <= count; i++) {
      const rx = i / count;
      const ry = minRatio + Math.random() * (maxRatio - minRatio);
      pts.push({ rx, ry });
    }
    return pts;
  }

  function spawnNextPillar(prevPillar) {
    const difficulty = Math.min(score / 28, 1);
    const minGap = Math.max(72, Math.min(W * 0.14, 110));
    const maxGap = Math.min(W * 0.48, 220 + difficulty * 170);
    const gap = minGap + Math.random() * (maxGap - minGap);

    const minW = Math.max(38, 66 - difficulty * 26);
    const maxW = Math.max(54, 118 - difficulty * 42);
    const w = Math.round(minW + Math.random() * (maxW - minW));

    const pillar = {
      x: Math.round(prevPillar.x + prevPillar.w + gap),
      w,
      sweetW: Math.max(8, Math.min(18, w * 0.24)),
      tint: 0.85 + Math.random() * 0.3,
      cracks: buildCracks(w),
      hasFlag: score > 0 && score % 5 === 0,
    };

    // Spawn 1-2 hanging ice cores under wide gaps for flip risk-reward
    if (gap > 115 && Math.random() < 0.72) {
      const count = gap > 205 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0.5 : (i === 0 ? 0.35 : 0.65);
        cores.push({
          x: prevPillar.x + prevPillar.w + gap * frac,
          y: groundY + 24,
          r: 8,
          collected: false,
          bob: Math.random() * Math.PI * 2,
        });
      }
    }

    return pillar;
  }

  function buildCracks(w) {
    const list = [];
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      list.push({
        x: 6 + Math.random() * Math.max(6, w - 12),
        y: 12 + Math.random() * 90,
        len: 14 + Math.random() * 32,
        ang: (Math.random() - 0.5) * 0.9,
      });
    }
    return list;
  }

  function resetGame() {
    score = 0;
    perfects = 0;
    coresCollected = 0;
    combo = 0;
    wind = 0;
    windKt = 0;
    shake = 0;
    holding = false;
    pillarTremorTimer = 0;
    cores = [];
    particles = [];
    floats = [];

    const startW = Math.max(92, Math.min(130, W * 0.14));
    const startX = Math.max(36, Math.round(W * 0.14));
    pillars = [{
      x: startX,
      w: startW,
      sweetW: 16,
      tint: 1,
      cracks: buildCracks(startW),
      hasFlag: false,
    }];
    pillars.push(spawnNextPillar(pillars[0]));
    pillars.push(spawnNextPillar(pillars[1]));

    cameraX = pillars[0].x - startX;
    targetCameraX = cameraX;

    bridge = {
      x: pillars[0].x + pillars[0].w,
      y: groundY,
      len: 0,
      angle: -Math.PI / 2,
      velAngle: 0,
      dropped: false,
      landed: false,
    };

    player = {
      x: pillars[0].x + pillars[0].w - 22,
      y: groundY,
      vy: 0,
      flipped: false,
      stride: 0,
      scarfWave: 0,
    };

    updateHUD();
    mmReadout.textContent = "READY";
    consoleSpan.textContent = "0.0 mm";
    stabilityBar.style.width = "100%";
    stabilityVal.textContent = "READY";
    actionBtn.textContent = "HOLD TO DIAL";
    comboBadge.classList.add("hidden");
  }

  function startGame() {
    ensureAudio();
    resetGame();
    state = STATE.IDLE;
    startOverlay.classList.add("hidden");
    gameOverOverlay.classList.add("hidden");
    hud.classList.remove("hidden");
    microConsole.classList.remove("hidden");
  }

  function updateHUD() {
    scoreVal.textContent = String(score);
    bestVal.textContent = String(best);
    altVal.textContent = `${(2400 + score * 35).toLocaleString()}m`;

    const absKt = Math.abs(Math.round(windKt));
    windVal.textContent = `${absKt} kt`;
    windArrow.style.transform = wind >= 0 ? "rotate(0deg)" : "rotate(180deg)";
    windArrow.style.opacity = absKt === 0 ? "0.35" : "1";

    if (combo >= 2) {
      comboBadge.textContent = `x${combo} COMBO`;
      comboBadge.classList.remove("hidden");
    } else {
      comboBadge.classList.add("hidden");
    }
  }

  function addFloat(text, x, y, color = "#ffd166", size = 18) {
    floats.push({ text, x, y, vy: -52, life: 1.0, color, size });
  }

  function spawnBurst(x, y, color, count = 14, speed = 150) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 30 + Math.random() * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        r: 1.8 + Math.random() * 3.2,
        color,
        life: 0.45 + Math.random() * 0.4,
      });
    }
  }

  // ---- Input ----
  function nudgeSpan(deltaPx) {
    if (state !== STATE.IDLE && state !== STATE.EXTENDING) return;
    ensureAudio();
    const maxLen = H * 0.62;
    bridge.len = Math.max(0, Math.min(maxLen, bridge.len + deltaPx));
    bridge.dialSpin += deltaPx * 0.14;
    const mmVal = (bridge.len * 0.68).toFixed(1);
    mmReadout.textContent = `${mmVal} mm`;
    consoleSpan.textContent = `${mmVal} mm`;
    playRatchet(bridge.len / maxLen);
  }

  function lockStabilityClamp() {
    const absPos = Math.abs(clampNeedle.pos);
    if (absPos <= clampNeedle.zone * 0.45) {
      bridge.stability = 1.0;
      stabilityVal.textContent = "RIGID 100%";
      stabilityBar.style.width = "100%";
      stabilityBar.style.background = "linear-gradient(90deg, #4be3ff, #ffe066)";
      playPerfect(true);
      addFloat("RIGID LOCK!", bridge.x + 28, groundY - 56, "#6ff0ff", 16);
    } else if (absPos <= clampNeedle.zone) {
      bridge.stability = 0.82;
      stabilityVal.textContent = "STABLE 82%";
      stabilityBar.style.width = "82%";
      stabilityBar.style.background = "linear-gradient(90deg, #6be39f, #ffd166)";
      playClack();
    } else {
      bridge.stability = Math.max(0.32, 0.72 - (absPos - clampNeedle.zone) * 0.55);
      const pct = Math.round(bridge.stability * 100);
      stabilityVal.textContent = `FLEX ${pct}%`;
      stabilityBar.style.width = `${pct}%`;
      stabilityBar.style.background = "linear-gradient(90deg, #ff5e3a, #ff9f1c)";
      playTone(150, 0.14, "sawtooth", 0.06, 95);
    }
    state = STATE.DROPPING;
    bridge.velAngle = 0.6;
    actionBtn.textContent = "FLIP / CORE";
  }

  function onPressStart(e) {
    if (e && e.target && (e.target.closest("button") || e.target.closest(".icon-btn"))) return;
    ensureAudio();

    if (state === STATE.IDLE) {
      holding = true;
      state = STATE.EXTENDING;
      bridge.angle = -Math.PI / 2;
      bridge.dropped = false;
      bridge.landed = false;
      actionBtn.textContent = "RELEASE SPAN";
    } else if (state === STATE.STABILIZE) {
      lockStabilityClamp();
    } else if (state === STATE.CROSSING) {
      player.flipped = !player.flipped;
      playFlip();
    }
  }

  function onPressEnd() {
    if (holding && state === STATE.EXTENDING) {
      holding = false;
      clampNeedle.pos = -1;
      clampNeedle.dir = 1;
      clampNeedle.speed = 1.9 + Math.min(score * 0.08, 1.4);
      clampNeedle.zone = Math.max(0.24, 0.40 - Math.min(score * 0.008, 0.14));
      state = STATE.STABILIZE;
      stabilityVal.textContent = "CLAMP NOW!";
      actionBtn.textContent = "CLAMP LOCK";
    }
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      e.preventDefault();
      if (state === STATE.MENU || state === STATE.GAMEOVER) {
        startGame();
        return;
      }
      if (!e.repeat) onPressStart();
    } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
      e.preventDefault();
      nudgeSpan(-4);
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      e.preventDefault();
      nudgeSpan(4);
    } else if (e.code === "Enter" && (state === STATE.MENU || state === STATE.GAMEOVER)) {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      onPressEnd();
    }
  });

  nudgeMinus.addEventListener("click", () => nudgeSpan(-4));
  nudgePlus.addEventListener("click", () => nudgeSpan(4));
  actionBtn.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    onPressStart();
  });
  actionBtn.addEventListener("pointerup", (e) => {
    e.stopPropagation();
    onPressEnd();
  });

  canvas.addEventListener("pointerdown", onPressStart);
  window.addEventListener("pointerup", onPressEnd);
  window.addEventListener("pointercancel", onPressEnd);

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteIcon.textContent = muted ? "🔇" : "🔊";
  });

  // ---- Physics & Update ----
  function update(dt) {
    time += dt;
    player.scarfWave += dt * (6 + Math.abs(wind) * 10);

    // Snow
    for (const s of snow) {
      s.x += (s.drift + wind * 95) * dt;
      s.y += s.speed * dt;
      if (s.y > H + 10) { s.y = -10; s.x = Math.random() * W; }
      if (s.x > W + 10) s.x = -10;
      if (s.x < -10) s.x = W + 10;
    }

    // Screen shake decay
    shake = Math.max(0, shake - dt * 28);

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.life -= dt * 1.4;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Floating labels
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      f.y += f.vy * dt;
      f.life -= dt * 0.9;
      if (f.life <= 0) floats.splice(i, 1);
    }

    if (state === STATE.MENU) return;

    // Gentle camera interpolation
    cameraX += (targetCameraX - cameraX) * Math.min(1, dt * 8);

    if (state === STATE.EXTENDING) {
      const speedScale = 1 + Math.min(score * 0.012, 0.45);
      const delta = extendRate * speedScale * dt;
      bridge.len += delta;
      bridge.dialSpin += delta * 0.12;
      const maxLen = H * 0.62;
      if (bridge.len > maxLen) bridge.len = maxLen;
      const mmVal = (bridge.len * 0.68).toFixed(1);
      mmReadout.textContent = `${mmVal} mm`;
      consoleSpan.textContent = `${mmVal} mm`;
      playRatchet(bridge.len / maxLen);
    } else if (state === STATE.STABILIZE) {
      clampNeedle.pos += clampNeedle.dir * clampNeedle.speed * dt;
      if (clampNeedle.pos >= 1) { clampNeedle.pos = 1; clampNeedle.dir = -1; }
      if (clampNeedle.pos <= -1) { clampNeedle.pos = -1; clampNeedle.dir = 1; }
    } else if (state === STATE.DROPPING) {
      bridge.velAngle += 14.5 * dt;
      bridge.angle += bridge.velAngle * dt;
      if (bridge.angle >= 0) {
        bridge.angle = 0;
        bridge.dropped = true;
        playClack();
        shake = 4.5;
        evaluateLanding();
      }
    } else if (state === STATE.CROSSING) {
      const crossSpeed = 290 + Math.min(score * 4, 110);
      player.x += crossSpeed * dt;
      player.stride += dt * 14;

      // Collect ice cores when flipped underneath
      for (const c of cores) {
        if (c.collected) continue;
        if (player.flipped && Math.abs(player.x - c.x) < 20) {
          c.collected = true;
          coresCollected += 1;
          score += 1;
          if (score > best) {
            best = score;
            localStorage.setItem("crevasse_bridge_best", String(best));
          }
          playCore();
          spawnBurst(c.x, c.y, "#6cf0ff", 12, 130);
          addFloat("+1 CORE", c.x, c.y - 26, "#6cf0ff", 16);
          updateHUD();
        }
      }

      const targetPillar = pillars[1];
      const bridgeEnd = bridge.x + bridge.len;

      // Hit left face of next pillar while flipped upside down -> fall!
      if (player.flipped && player.x >= targetPillar.x - 6) {
        state = STATE.FALLING;
        deathReason = "Slammed the ice wall while flipped";
        player.vy = 20;
        playFall();
        shake = 8;
        return;
      }

      if (bridge.landed) {
        const stopX = targetPillar.x + targetPillar.w - 22;
        if (player.x >= stopX) {
          player.x = stopX;
          player.flipped = false;
          advanceStage();
        }
      } else {
        if (player.x >= bridgeEnd) {
          state = STATE.FALLING;
          const distToPillar = bridgeEnd - targetPillar.x;
          deathReason = distToPillar < 0 ? "Undershot the ledge" : "Overshot into the crevasse";
          player.vy = 25;
          playFall();
          shake = 9;
        }
      }
    } else if (state === STATE.SCROLLING) {
      if (Math.abs(targetCameraX - cameraX) < 1.5) {
        cameraX = targetCameraX;
        state = STATE.IDLE;
      }
    } else if (state === STATE.FALLING) {
      player.vy += 980 * dt;
      player.y += player.vy * dt;
      bridge.angle = Math.min(Math.PI * 0.48, bridge.angle + dt * 3.8);
      if (player.y > H + 120) {
        triggerGameOver();
      }
    }
  }

  function evaluateLanding() {
    const p1 = pillars[1];
    const endX = bridge.x + bridge.len;
    const center = p1.x + p1.w / 2;
    const deltaPx = endX - center;
    const deltaMM = deltaPx * 0.68;

    const hit = endX >= p1.x && endX <= p1.x + p1.w;
    bridge.landed = hit;

    if (hit) {
      const absDelta = Math.abs(deltaPx);
      const isSubMM = absDelta <= Math.max(3.5, p1.sweetW * 0.28);
      const isPerfect = absDelta <= p1.sweetW * 0.55;

      const sign = deltaMM >= 0 ? "+" : "";
      mmReadout.textContent = `${sign}${deltaMM.toFixed(2)} mm`;

      score += 1;
      if (isSubMM) {
        combo += 1;
        perfects += 1;
        score += 2;
        playPerfect(true);
        spawnBurst(endX, groundY, "#ffe066", 24, 190);
        addFloat(`SUB-MM! ${sign}${deltaMM.toFixed(2)}`, endX, groundY - 46, "#ffe066", 22);
        shake = 7;
      } else if (isPerfect) {
        combo += 1;
        perfects += 1;
        score += 1;
        playPerfect(false);
        spawnBurst(endX, groundY, "#ffbe3b", 16, 150);
        addFloat(`PERFECT! +${combo > 1 ? combo : 2}`, endX, groundY - 42, "#ffbe3b", 19);
        shake = 5.5;
      } else {
        combo = 0;
        spawnBurst(endX, groundY, "#bfe9ff", 10, 100);
        addFloat(`${sign}${deltaMM.toFixed(1)} mm`, endX, groundY - 34, "#d2efff", 15);
      }

      if (score > best) {
        best = score;
        localStorage.setItem("crevasse_bridge_best", String(best));
      }
      updateHUD();
    } else {
      combo = 0;
      const sign = deltaMM >= 0 ? "+" : "";
      mmReadout.textContent = `MISS ${sign}${deltaMM.toFixed(1)} mm`;
      updateHUD();
    }

    state = STATE.CROSSING;
  }

  function advanceStage() {
    pillars.shift();
    pillars.push(spawnNextPillar(pillars[pillars.length - 1]));

    // Prune passed cores
    cores = cores.filter((c) => c.x > pillars[0].x - 60);

    // Update alpine crosswind every few bridges
    if (score >= 3) {
      const maxWind = Math.min(1, (score - 2) / 14);
      wind = (Math.random() * 2 - 1) * maxWind;
      windKt = wind * 32;
    } else {
      wind = 0;
      windKt = 0;
    }

    bridge = {
      x: pillars[0].x + pillars[0].w,
      y: groundY,
      len: 0,
      angle: -Math.PI / 2,
      velAngle: 0,
      dropped: false,
      landed: false,
      stability: 1,
      dialSpin: 0,
      flex: 0,
    };

    consoleSpan.textContent = "0.0 mm";
    stabilityBar.style.width = "100%";
    stabilityVal.textContent = "READY";
    actionBtn.textContent = "HOLD TO DIAL";

    targetCameraX = pillars[0].x - Math.max(36, Math.round(W * 0.14));
    state = STATE.SCROLLING;
    updateHUD();
  }

  function triggerGameOver() {
    state = STATE.GAMEOVER;
    deathReasonEl.textContent = deathReason;
    finalScoreEl.textContent = String(score);
    finalBestEl.textContent = String(best);
    finalPerfectsEl.textContent = String(perfects);
    finalCoresEl.textContent = String(coresCollected);
    gameOverOverlay.classList.remove("hidden");
  }

  // ---- Rendering ----
  function drawSkyAndMountains() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#0b1f38");
    grad.addColorStop(0.42, "#19436c");
    grad.addColorStop(0.75, "#3a7ea8");
    grad.addColorStop(1, "#0d2940");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Cold alpine sun / moon halo
    const sunX = W * 0.78;
    const sunY = H * 0.22;
    const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 170);
    halo.addColorStop(0, "rgba(235, 248, 255, 0.92)");
    halo.addColorStop(0.22, "rgba(155, 220, 255, 0.35)");
    halo.addColorStop(1, "rgba(155, 220, 255, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 170, 0, Math.PI * 2);
    ctx.fill();

    drawMountainLayer(mountainsFar, cameraX * 0.08, "#1b3f63", "#6fa8cf");
    drawMountainLayer(mountainsNear, cameraX * 0.18, "#132e4a", "#4f8bb5");

    // Abyssal crevasse mist
    const mist = ctx.createLinearGradient(0, groundY + 10, 0, H);
    mist.addColorStop(0, "rgba(70, 175, 225, 0)");
    mist.addColorStop(0.55, "rgba(45, 130, 185, 0.22)");
    mist.addColorStop(1, "rgba(6, 20, 36, 0.85)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, groundY + 10, W, H - groundY);
  }

  function drawMountainLayer(pts, offset, bodyColor, ridgeColor) {
    if (!pts.length) return;
    const span = W * 1.4;
    const shift = ((offset % span) + span) % span;

    for (let rep = -1; rep <= 1; rep++) {
      ctx.beginPath();
      ctx.moveTo(rep * span - shift, H);
      for (const p of pts) {
        ctx.lineTo(rep * span - shift + p.rx * span, H * p.ry);
      }
      ctx.lineTo(rep * span - shift + span, H);
      ctx.closePath();
      ctx.fillStyle = bodyColor;
      ctx.fill();

      // Snow ridge highlight
      ctx.strokeStyle = ridgeColor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = rep * span - shift + pts[i].rx * span;
        const y = H * pts[i].ry;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  function drawPillar(p, isTarget) {
    const x = p.x - cameraX;
    if (x + p.w < -40 || x > W + 40) return;

    // Glacial pillar body
    const pg = ctx.createLinearGradient(x, groundY, x + p.w, H);
    pg.addColorStop(0, "#1d4f78");
    pg.addColorStop(0.25, "#123453");
    pg.addColorStop(1, "#071829");
    ctx.fillStyle = pg;
    ctx.fillRect(x, groundY, p.w, H - groundY + 20);

    // Shaded right bevel
    ctx.fillStyle = "rgba(0, 12, 26, 0.35)";
    ctx.fillRect(x + p.w - 8, groundY, 8, H - groundY + 20);

    // Ice edge highlight
    ctx.fillStyle = "rgba(180, 235, 255, 0.25)";
    ctx.fillRect(x, groundY, 3, H - groundY + 20);

    // Snow cap
    ctx.fillStyle = "#e8f6ff";
    ctx.fillRect(x - 1, groundY - 2, p.w + 2, 10);
    ctx.fillStyle = "#b8dff7";
    ctx.fillRect(x, groundY + 8, p.w, 4);

    // Subtle cracks
    ctx.strokeStyle = "rgba(170, 228, 255, 0.22)";
    ctx.lineWidth = 1.4;
    for (const c of p.cracks) {
      ctx.beginPath();
      ctx.moveTo(x + c.x, groundY + c.y);
      ctx.lineTo(x + c.x + Math.cos(c.ang) * c.len, groundY + c.y + Math.sin(c.ang) * c.len + c.len * 0.6);
      ctx.stroke();
    }

    // Sweet-spot amber micrometer anchor on target pillar
    if (isTarget) {
      const cx = x + p.w / 2;
      const sw = p.sweetW;
      ctx.fillStyle = "#ff9f1c";
      ctx.fillRect(cx - sw / 2, groundY - 3, sw, 8);
      ctx.fillStyle = "#ffe066";
      ctx.fillRect(cx - 2.5, groundY - 4, 5, 10);

      // Subtle glowing pulse
      const pulse = 0.55 + Math.sin(time * 6) * 0.3;
      ctx.fillStyle = `rgba(255, 200, 60, ${pulse * 0.28})`;
      ctx.beginPath();
      ctx.arc(cx, groundY + 1, sw * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Milestone alpine flag
    if (p.hasFlag) {
      const fx = x + p.w * 0.28;
      ctx.strokeStyle = "#d8f0ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx, groundY - 2);
      ctx.lineTo(fx, groundY - 40);
      ctx.stroke();

      const flap = Math.sin(time * 8) * 3;
      ctx.fillStyle = "#ff5c39";
      ctx.beginPath();
      ctx.moveTo(fx, groundY - 40);
      ctx.lineTo(fx + 20, groundY - 34 + flap);
      ctx.lineTo(fx, groundY - 26);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawCores() {
    for (const c of cores) {
      if (c.collected) continue;
      const x = c.x - cameraX;
      const y = c.y + Math.sin(time * 4 + c.bob) * 3.5;

      // Halo
      ctx.fillStyle = "rgba(100, 240, 255, 0.24)";
      ctx.beginPath();
      ctx.arc(x, y, c.r * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // Crystal diamond
      ctx.fillStyle = "#6ef2ff";
      ctx.beginPath();
      ctx.moveTo(x, y - c.r);
      ctx.lineTo(x + c.r * 0.78, y);
      ctx.lineTo(x, y + c.r);
      ctx.lineTo(x - c.r * 0.78, y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#e8fdff";
      ctx.beginPath();
      ctx.moveTo(x, y - c.r * 0.6);
      ctx.lineTo(x + c.r * 0.35, y);
      ctx.lineTo(x, y + c.r * 0.3);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawBridge() {
    if (bridge.len <= 0) return;
    const bx = bridge.x - cameraX;
    const by = bridge.y;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(bridge.angle);

    // Narrow telescopic bridge beam (with slight flex if poorly clamped)
    const wobble = (state === STATE.CROSSING && bridge.stability < 0.8)
      ? Math.sin(time * 22) * (1 - bridge.stability) * 6.5
      : 0;
    const grad = ctx.createLinearGradient(0, -3.5, 0, 3.5);
    grad.addColorStop(0, "#ffd166");
    grad.addColorStop(0.5, "#ff9f1c");
    grad.addColorStop(1, "#c85a17");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -3.5);
    ctx.quadraticCurveTo(bridge.len * 0.5, -3.5 + wobble, bridge.len, -3.5);
    ctx.lineTo(bridge.len, 3.5);
    ctx.quadraticCurveTo(bridge.len * 0.5, 3.5 + wobble, 0, 3.5);
    ctx.closePath();
    ctx.fill();

    // Micrometer tick marks along the beam
    ctx.fillStyle = "rgba(12, 26, 40, 0.65)";
    for (let t = 12; t < bridge.len; t += 14) {
      const h = (t % 28 === 0) ? 4.5 : 2.8;
      ctx.fillRect(t, -3.5, 1.5, h);
    }

    // Pivot hinge / micrometer anvil housing
    ctx.fillStyle = "#b8d7eb";
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#162d44";
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffd97a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(bridge.dialSpin) * 7, Math.sin(bridge.dialSpin) * 7);
    ctx.stroke();

    ctx.restore();

    // Diegetic Stabilizer Clamp gauge above the anchor during STABILIZE phase
    if (state === STATE.STABILIZE) {
      const gx = bx;
      const gy = by - 58;
      const gw = 112;
      ctx.save();
      ctx.fillStyle = "rgba(8, 22, 38, 0.9)";
      ctx.strokeStyle = "rgba(173, 224, 255, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(gx - gw / 2, gy - 10, gw, 20, 10);
      ctx.fill();
      ctx.stroke();

      const zw = gw * clampNeedle.zone;
      ctx.fillStyle = "rgba(75, 227, 255, 0.35)";
      ctx.fillRect(gx - zw / 2, gy - 8, zw, 16);
      ctx.fillStyle = "rgba(255, 224, 102, 0.75)";
      ctx.fillRect(gx - 3, gy - 8, 6, 16);

      const nx = gx + clampNeedle.pos * (gw / 2 - 6);
      ctx.fillStyle = "#ff5e3a";
      ctx.fillRect(nx - 2, gy - 12, 4, 24);
      ctx.restore();
    }

    // Live caliper helper while extending
    if (state === STATE.EXTENDING) {
      const topY = by - bridge.len;
      ctx.strokeStyle = "rgba(255, 224, 102, 0.55)";
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx + 10, topY);
      ctx.lineTo(bx + 44, topY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawPlayer() {
    const px = player.x - cameraX;
    const py = player.y;

    ctx.save();
    ctx.translate(px, py);
    if (player.flipped) {
      ctx.translate(0, 8);
      ctx.scale(1, -1);
    }

    const bob = state === STATE.CROSSING ? Math.abs(Math.sin(player.stride)) * 3 : Math.sin(time * 3) * 1.2;

    // Legs
    const legSwing = state === STATE.CROSSING ? Math.sin(player.stride) * 6 : 0;
    ctx.strokeStyle = "#16293d";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-2, -12 - bob);
    ctx.lineTo(-4 + legSwing, -2);
    ctx.moveTo(2, -12 - bob);
    ctx.lineTo(4 - legSwing, -2);
    ctx.stroke();

    // Flowing scarf
    ctx.strokeStyle = "#ff5e3a";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-3, -24 - bob);
    const wave = Math.sin(player.scarfWave) * 4;
    ctx.quadraticCurveTo(-13, -22 - bob + wave, -20, -18 - bob - wave * 0.6);
    ctx.stroke();

    // High-vis alpine parka
    ctx.fillStyle = "#ff6b1a";
    ctx.beginPath();
    ctx.roundRect(-7, -27 - bob, 14, 16, 4);
    ctx.fill();

    // Backpack
    ctx.fillStyle = "#2b4d6e";
    ctx.beginPath();
    ctx.roundRect(-11, -26 - bob, 5, 13, 2);
    ctx.fill();

    // Helmet / Head
    ctx.fillStyle = "#f2fbff";
    ctx.beginPath();
    ctx.arc(1, -32 - bob, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Goggles visor
    ctx.fillStyle = "#122c44";
    ctx.fillRect(1, -34.5 - bob, 6.2, 3.6);
    ctx.fillStyle = "#6ff0ff";
    ctx.fillRect(2, -33.7 - bob, 4.2, 1.8);

    ctx.restore();
  }

  function drawSnow() {
    for (const s of snow) {
      ctx.fillStyle = `rgba(235, 248, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawParticlesAndFloats() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x - cameraX, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const f of floats) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.font = `800 ${f.size}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x - cameraX, f.y);
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    ctx.save();
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    drawSkyAndMountains();
    for (let i = 0; i < pillars.length; i++) {
      drawPillar(pillars[i], i === 1);
    }
    drawCores();
    drawBridge();
    drawPlayer();
    drawParticlesAndFloats();
    drawSnow();

    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Boot
  resize();
  window.addEventListener("resize", resize);
  resetGame();
  requestAnimationFrame(loop);
})();
