(() => {
  const MAX_KILLS_PER_TURN = 3;
  const MAX_SIX_IN_TURN = 2;
  const STORAGE_KEY = "ludo_card_7_state_v1";

  // Reference 3D Ludo palette: Blue (Top-Left), Red (Top-Right), Green (Bottom-Right), Yellow (Bottom-Left)
  const COLORS = ["#2563eb", "#ef4444", "#16a34a", "#eab308"];
  const COLOR_DARK = ["#1d4ed8", "#b91c1c", "#15803d", "#ca8a04"];
  const COLOR_LIGHT = ["#93c5fd", "#fca5a5", "#86efac", "#fde047"];
  const NAMES = ["नीला (P1)", "लाल (P2)", "हरा (P3)", "पीला (P4)"];
  const SUITS = ["♠", "♥", "♣", "♦"];

  // 52-cell outer classic Ludo track
  const OUTER_TRACK = [
    [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],
    [1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],[8,14],
    [8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],[14,7],[14,6],
    [13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],[7,0],[6,0]
  ];

  // Own home-stretch columns matching corner colors
  const HOME_COLUMNS = {
    0: [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
    1: [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
    2: [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
    3: [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]]
  };

  const START_INDEX = { 0: 1, 1: 14, 2: 27, 3: 40 };
  const SAFE_INDICES = new Set([1, 9, 14, 22, 27, 35, 40, 48]);

  const canvas = document.getElementById("boardCanvas");
  const ctx = canvas.getContext("2d");
  const statusEl = document.getElementById("statusText");
  const overlayEl = document.getElementById("turnOverlay");
  const flipBtn = document.getElementById("flipBtn");
  const burnBtn = document.getElementById("burnBtn");
  const resetBtn = document.getElementById("resetBtn");

  function createDeck() {
    const cards = [1, 2, 3, 4, 5, 6, 7];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards.map((val) => ({ val, used: false }));
  }

  function createInitialState(humanCount = 1) {
    return {
      humanCount,
      round: 1,
      maxRounds: 7,
      turn: 0,
      killsThisTurn: 0,
      sixUsedThisTurn: 0,
      selectedCardIdx: null,
      needsFlip: false,
      lastMessage: "राउंड 1/7 • कार्ड चुनें",
      players: [0, 1, 2, 3].map((id) => ({
        id,
        isAI: id >= humanCount,
        kills: 0,
        homeCount: 0,
        deck: createDeck(),
        // -1 = yard (open entry on 6 or 7), 0..50 = outer track, 51..56 = own column, 57 = HOME
        tokens: [-1, -1, -1, -1]
      }))
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.players) || parsed.players.length !== 4) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  let state = loadState() || createInitialState(1);

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function syncReloadAll() {
    state.round = Math.min(state.maxRounds, state.round + 1);
    state.players.forEach((p) => {
      p.deck = createDeck();
      p.kills = 0;
    });
    state.killsThisTurn = 0;
    state.sixUsedThisTurn = 0;
    state.selectedCardIdx = null;
    state.lastMessage = `सिंक रीलोड: राउंड ${state.round}/${state.maxRounds}`;
  }

  function allHandsExhausted() {
    return state.players.every((p) => p.deck.every((c) => c.used));
  }

  function getTokenGridCoord(playerId, progress, tokenIdx) {
    if (progress === -1) {
      const yards = [
        [[1.9, 1.9], [1.9, 4.1], [4.1, 1.9], [4.1, 4.1]],       // Blue (Top-Left)
        [[1.9, 10.9], [1.9, 13.1], [4.1, 10.9], [4.1, 13.1]],   // Red (Top-Right)
        [[10.9, 10.9], [10.9, 13.1], [13.1, 10.9], [13.1, 13.1]], // Green (Bottom-Right)
        [[10.9, 1.9], [10.9, 4.1], [13.1, 1.9], [13.1, 4.1]]    // Yellow (Bottom-Left)
      ];
      return yards[playerId][tokenIdx];
    }
    if (progress >= 57) {
      const homes = [[7.0, 6.1], [6.1, 7.0], [7.0, 7.9], [7.9, 7.0]];
      return homes[playerId];
    }
    if (progress >= 51) {
      return HOME_COLUMNS[playerId][progress - 51];
    }
    const outerIdx = (START_INDEX[playerId] + progress) % OUTER_TRACK.length;
    return OUTER_TRACK[outerIdx];
  }

  function canMoveToken(player, progress, cardVal) {
    if (progress === 57) return false;
    if (progress === -1) {
      if (cardVal === 6 && state.sixUsedThisTurn < MAX_SIX_IN_TURN) return true;
      if (cardVal === 7) return true;
      return false;
    }
    return progress + cardVal <= 57;
  }

  function applyMove(playerId, tokenIdx, cardIdx) {
    const player = state.players[playerId];
    const card = player.deck[cardIdx];
    if (!card || card.used) return;

    const prevProg = player.tokens[tokenIdx];
    if (!canMoveToken(player, prevProg, card.val)) return;

    const nextProg = prevProg === -1 ? 0 : Math.min(57, prevProg + card.val);
    player.tokens[tokenIdx] = nextProg;

    let killedAny = false;
    if (nextProg >= 0 && nextProg < 51) {
      const outerIdx = (START_INDEX[playerId] + nextProg) % OUTER_TRACK.length;
      if (!SAFE_INDICES.has(outerIdx) && state.killsThisTurn < MAX_KILLS_PER_TURN) {
        state.players.forEach((other) => {
          if (other.id === playerId) return;
          other.tokens.forEach((op, oi) => {
            if (op >= 0 && op < 51) {
              const otherOuter = (START_INDEX[other.id] + op) % OUTER_TRACK.length;
              if (otherOuter === outerIdx) {
                other.tokens[oi] = -1;
                player.kills += 1;
                state.killsThisTurn += 1;
                killedAny = true;
              }
            }
          });
        });
      }
    }

    player.homeCount = player.tokens.filter((t) => t === 57).length;

    if (card.val === 6) {
      state.sixUsedThisTurn += 1;
      if (state.sixUsedThisTurn >= MAX_SIX_IN_TURN) card.used = true;
    } else if (card.val === 7 || killedAny || nextProg === 57) {
      state.lastMessage = `${NAMES[playerId]} ने बोनस चाल चली (${card.val})!`;
      state.selectedCardIdx = null;
      saveState();
      render();
      scheduleAIIfNeeded();
      return;
    } else {
      card.used = true;
    }

    state.lastMessage = `राउंड ${state.round}/${state.maxRounds} • ${NAMES[playerId]} ने ${card.val} चला`;
    state.selectedCardIdx = null;

    if (allHandsExhausted()) {
      syncReloadAll();
    } else {
      advanceTurn();
    }
    saveState();
    render();
    scheduleAIIfNeeded();
  }

  function advanceTurn() {
    state.turn = (state.turn + 1) % 4;
    state.killsThisTurn = 0;
    state.sixUsedThisTurn = 0;
    state.selectedCardIdx = null;
    const nextPlayer = state.players[state.turn];
    state.needsFlip = !nextPlayer.isAI;
  }

  function burnSelectedOrFirstCard() {
    const player = state.players[state.turn];
    if (player.isAI) return;
    const idx = state.selectedCardIdx ?? player.deck.findIndex((c) => !c.used);
    if (idx === -1) return;
    const val = player.deck[idx].val;
    player.deck[idx].used = true;
    state.lastMessage = `${NAMES[player.id]} ने कार्ड ${val} बर्न किया`;
    if (allHandsExhausted()) syncReloadAll();
    else advanceTurn();
    saveState();
    render();
    scheduleAIIfNeeded();
  }

  function scheduleAIIfNeeded() {
    const current = state.players[state.turn];
    if (!current.isAI || state.needsFlip) return;
    setTimeout(() => {
      const cardIdx = current.deck.findIndex((c) => !c.used);
      if (cardIdx === -1) {
        if (allHandsExhausted()) syncReloadAll();
        else advanceTurn();
        saveState();
        render();
        return;
      }
      const cardVal = current.deck[cardIdx].val;
      // Prefer killing or advancing tokens already on track
      const candidates = current.tokens
        .map((prog, idx) => ({ prog, idx }))
        .filter((item) => canMoveToken(current, item.prog, cardVal))
        .sort((a, b) => b.prog - a.prog);

      if (candidates.length > 0) {
        applyMove(current.id, candidates[0].idx, cardIdx);
      } else {
        current.deck[cardIdx].used = true;
        if (allHandsExhausted()) syncReloadAll();
        else advanceTurn();
        saveState();
        render();
        scheduleAIIfNeeded();
      }
    }, 520);
  }

  function drawStar(cx, cy, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  function drawBevelRect(x, y, w, h, r, topColor, bottomColor) {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, bottomColor);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  function drawBoard() {
    const size = canvas.width;
    const cell = size / 15;
    ctx.clearRect(0, 0, size, size);

    // Outer 3D board body
    drawBevelRect(0, 0, size, size, 12, "#f8fafc", "#cbd5e1");

    // Colored home columns with subtle 3D shading
    Object.entries(HOME_COLUMNS).forEach(([pid, coords]) => {
      const id = Number(pid);
      coords.forEach(([r, c], idx) => {
        const x = c * cell;
        const y = r * cell;
        drawBevelRect(x, y, cell, cell, 3, COLOR_LIGHT[id], COLORS[id]);
        ctx.strokeStyle = "rgba(15,23,42,0.22)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cell, cell);
        if (idx === 0) {
          ctx.fillStyle = "#ffffff";
          ctx.font = `900 ${Math.round(cell * 0.45)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const arrow = id === 0 ? "→" : id === 1 ? "↓" : id === 2 ? "←" : "↑";
          ctx.fillText(arrow, x + cell / 2, y + cell / 2);
        }
      });
    });

    // Entry start tiles
    Object.entries(START_INDEX).forEach(([pid, trackIdx]) => {
      const id = Number(pid);
      const [r, c] = OUTER_TRACK[trackIdx];
      drawBevelRect(c * cell, r * cell, cell, cell, 3, COLORS[id], COLOR_DARK[id]);
    });

    // Safe stars
    SAFE_INDICES.forEach((idx) => {
      const [r, c] = OUTER_TRACK[idx];
      const cx = (c + 0.5) * cell;
      const cy = (r + 0.5) * cell;
      ctx.fillStyle = "#fef9c3";
      ctx.fillRect(c * cell, r * cell, cell, cell);
      ctx.fillStyle = "#facc15";
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.2;
      drawStar(cx, cy, cell * 0.34, cell * 0.15);
    });

    // Grid lines
    ctx.strokeStyle = "rgba(15,23,42,0.24)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 15; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(size, i * cell); ctx.stroke();
    }

    // 4 Corner 3D Yards (Blue TL, Red TR, Green BR, Yellow BL)
    const yards = [
      [0, 0, 0],
      [0, 9, 1],
      [9, 9, 2],
      [9, 0, 3]
    ];
    yards.forEach(([r, c, id]) => {
      const x = c * cell;
      const y = r * cell;
      const w = cell * 6;
      drawBevelRect(x, y, w, w, 10, COLOR_LIGHT[id], COLOR_DARK[id]);

      // Inner white rounded court
      ctx.save();
      ctx.shadowColor = "rgba(15,23,42,0.28)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(x + cell * 0.85, y + cell * 0.85, w - cell * 1.7, w - cell * 1.7, 14);
      ctx.fill();
      ctx.restore();

      // 4 glowing socket rings
      const sockets = [[1.9, 1.9], [1.9, 4.1], [4.1, 1.9], [4.1, 4.1]];
      sockets.forEach(([sr, sc]) => {
        const sx = (c + sr) * cell;
        const sy = (r + sc) * cell;
        ctx.fillStyle = COLORS[id];
        ctx.beginPath();
        ctx.arc(sx, sy, cell * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = COLOR_DARK[id];
        ctx.lineWidth = 2.5;
        ctx.stroke();
      });
    });

    // 3D Center HOME triangles
    const mid = size / 2;
    const hMin = cell * 6;
    const hMax = cell * 9;
    const tris = [
      [[hMin, hMin], [hMin, hMax], [mid, mid], COLORS[0]], // Left Blue
      [[hMin, hMin], [hMax, hMin], [mid, mid], COLORS[1]], // Top Red
      [[hMax, hMin], [hMax, hMax], [mid, mid], COLORS[2]], // Right Green
      [[hMin, hMax], [hMax, hMax], [mid, mid], COLORS[3]]  // Bottom Yellow
    ];
    tris.forEach(([p1, p2, p3, color]) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(15,23,42,0.35)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });

    // Group tokens sharing the same cell for clean stacking
    const groups = new Map();
    state.players.forEach((p) => {
      p.tokens.forEach((prog, tIdx) => {
        const [r, c] = getTokenGridCoord(p.id, prog, tIdx);
        const key = `${r.toFixed(1)},${c.toFixed(1)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ playerId: p.id, tokenIdx: tIdx, r, c });
      });
    });

    groups.forEach((items) => {
      items.forEach((item, i) => {
        const spread = items.length > 1 ? (i - (items.length - 1) / 2) * cell * 0.22 : 0;
        const cx = (item.c + 0.5) * cell + spread;
        const cy = (item.r + 0.5) * cell - (items.length > 1 ? i * 2 : 0);
        drawGlossy3DPin(
          cx,
          cy,
          cell * 0.44,
          item.playerId,
          state.turn === item.playerId,
          items.length > 1 && i === items.length - 1 ? items.length : 0
        );
      });
    });
  }

  function drawGlossy3DPin(cx, cy, r, playerId, isActive, stackCount) {
    ctx.save();
    // Ground shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.36)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.72, r * 0.72, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Metallic rim + teardrop pin silhouette
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.12, r * 0.68, Math.PI * 0.82, Math.PI * 2.18, false);
    ctx.lineTo(cx, cy + r * 0.78);
    ctx.closePath();

    const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.45, r * 0.08, cx, cy, r * 0.9);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.28, COLORS[playerId]);
    grad.addColorStop(1, COLOR_DARK[playerId]);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = isActive ? 3 : 2;
    ctx.strokeStyle = isActive ? "#fef08a" : "#e2e8f0";
    ctx.stroke();

    // Inner bright core
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.18, r * 0.28, 0, Math.PI * 2);
    ctx.fill();

    if (stackCount > 1) {
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(cx + r * 0.48, cy - r * 0.52, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${Math.round(r * 0.36)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(stackCount), cx + r * 0.48, cy - r * 0.52);
    }
    ctx.restore();
  }

  function renderHands() {
    state.players.forEach((p) => {
      const container = document.getElementById(`hand-${p.id}`);
      const statsEl = document.getElementById(`stats-${p.id}`);
      const seatEl = document.getElementById(`seat-${p.id}`);
      if (seatEl) seatEl.classList.toggle("active-turn", state.turn === p.id);

      if (statsEl) {
        statsEl.textContent = p.id === 0 || p.id === 2
          ? `होम ${p.homeCount}/4 • किल ${Math.min(MAX_KILLS_PER_TURN, p.kills)}/3`
          : `${p.homeCount}/4`;
      }

      if (!container) return;
      container.innerHTML = "";
      p.deck.forEach((card, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        const faceUp = state.turn === p.id && !p.isAI && !state.needsFlip;
        btn.className = "card-tile"
          + (faceUp ? " face-up" : "")
          + (card.used ? " used" : "")
          + (card.val === 7 ? " trump" : "")
          + (state.turn === p.id && state.selectedCardIdx === idx ? " selected" : "");
        btn.textContent = faceUp ? String(card.val) : "—";
        btn.disabled = !faceUp || card.used;
        btn.addEventListener("click", () => {
          state.selectedCardIdx = idx;
          renderHands();
        });
        container.appendChild(btn);
      });
    });
  }

  function renderOverlay() {
    const p = state.players[state.turn];
    const show = state.needsFlip && !p.isAI;
    overlayEl.classList.toggle("hidden", !show);
    if (show) {
      const rem = p.deck.filter((c) => !c.used).length;
      document.getElementById("popupSuit").textContent = SUITS[p.id];
      document.getElementById("popupTitle").textContent = `अगली बारी: ${NAMES[p.id]}`;
      document.getElementById("popupSub").textContent = `राउंड ${state.round}/${state.maxRounds} • बचे पत्ते: ${rem}`;
    }
  }

  function render() {
    statusEl.textContent = state.lastMessage;
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.mode) === state.humanCount);
    });
    renderHands();
    drawBoard();
    renderOverlay();
  }

  canvas.addEventListener("click", (e) => {
    const player = state.players[state.turn];
    if (player.isAI || state.needsFlip) return;
    const rect = canvas.getBoundingClientRect();
    const cell = rect.width / 15;
    const clickC = (e.clientX - rect.left) / cell;
    const clickR = (e.clientY - rect.top) / cell;

    const cardIdx = state.selectedCardIdx ?? player.deck.findIndex((c) => !c.used);
    if (cardIdx === -1) return;
    const cardVal = player.deck[cardIdx].val;

    let bestToken = -1;
    let bestDist = Infinity;
    player.tokens.forEach((prog, tIdx) => {
      if (!canMoveToken(player, prog, cardVal)) return;
      const [r, c] = getTokenGridCoord(player.id, prog, tIdx);
      const d = Math.hypot(clickC - (c + 0.5), clickR - (r + 0.5));
      if (d < bestDist) {
        bestDist = d;
        bestToken = tIdx;
      }
    });

    if (bestToken !== -1) {
      applyMove(player.id, bestToken, cardIdx);
    }
  });

  flipBtn.addEventListener("click", () => {
    state.needsFlip = false;
    saveState();
    render();
    scheduleAIIfNeeded();
  });

  burnBtn.addEventListener("click", burnSelectedOrFirstCard);

  resetBtn.addEventListener("click", () => {
    state = createInitialState(state.humanCount);
    saveState();
    render();
    scheduleAIIfNeeded();
  });

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = Number(btn.dataset.mode);
      state = createInitialState(mode);
      saveState();
      render();
      scheduleAIIfNeeded();
    });
  });

  render();
  scheduleAIIfNeeded();
})();

