(() => {
  const MAX_KILLS_PER_TURN = 3;
  const MAX_SIX_IN_TURN = 2;
  const STORAGE_KEY = "ludo_card_7_state_v1";

  const COLORS = ["#e11d48", "#eab308", "#16a34a", "#2563eb"];
  const NAMES = ["लाल (P1)", "पीला (P2)", "हरा (P3)", "नीला (P4)"];
  const SUITS = ["♥", "♦", "♣", "♠"];

  // 52-cell outer classic Ludo track
  const OUTER_TRACK = [
    [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],
    [1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],[8,14],
    [8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],[14,7],[14,6],
    [13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],[7,0],[6,0]
  ];

  // Own home-stretch columns for each color (tokens stay in their own column to HOME)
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
        // progress: -1 = yard (open entry on 6), 0..50 = outer steps, 51..56 = own column, 57 = HOME
        tokens: [-1, -1, -1, -1]
      }))
    };
  }

  let state = loadState() || createInitialState(1);

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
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
        [[2,2],[2,3.5],[3.5,2],[3.5,3.5]],
        [[2,11.5],[2,13],[3.5,11.5],[3.5,13]],
        [[11.5,11.5],[11.5,13],[13,11.5],[13,13]],
        [[11.5,2],[11.5,3.5],[13,2],[13,3.5]]
      ];
      return yards[playerId][tokenIdx];
    }
    if (progress >= 57) {
      const homes = [[6.3, 8.2], [6.3, 6.6], [8.2, 6.6], [8.2, 8.2]];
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
      // Bonus move keeps non-6 card safe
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
    player.deck[idx].used = true;
    state.lastMessage = `${NAMES[player.id]} ने कार्ड ${player.deck[idx].val} बर्न किया`;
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
      const moveIdx = current.tokens.findIndex((prog) => canMoveToken(current, prog, cardVal));
      if (moveIdx !== -1) {
        applyMove(current.id, moveIdx, cardIdx);
      } else {
        current.deck[cardIdx].used = true;
        if (allHandsExhausted()) syncReloadAll();
        else advanceTurn();
        saveState();
        render();
        scheduleAIIfNeeded();
      }
    }, 550);
  }

  function drawBoard() {
    const size = canvas.width;
    const cell = size / 15;
    ctx.clearRect(0, 0, size, size);

    // Grid base
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);

    // Colored home columns
    const tint = ["rgba(225,29,72,0.28)", "rgba(234,179,8,0.28)", "rgba(22,163,74,0.28)", "rgba(37,99,235,0.28)"];
    Object.entries(HOME_COLUMNS).forEach(([pid, coords]) => {
      ctx.fillStyle = tint[Number(pid)];
      coords.forEach(([r, c]) => ctx.fillRect(c * cell, r * cell, cell, cell));
    });

    // Safe stars
    ctx.fillStyle = "#fef08a";
    SAFE_INDICES.forEach((idx) => {
      const [r, c] = OUTER_TRACK[idx];
      ctx.fillRect(c * cell, r * cell, cell, cell);
    });

    // Grid lines
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 15; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(size, i * cell); ctx.stroke();
    }

    // 4 Corner yards
    const yards = [
      [0, 0, COLORS[0]],
      [0, 9, COLORS[1]],
      [9, 9, COLORS[2]],
      [9, 0, COLORS[3]]
    ];
    yards.forEach(([r, c, color]) => {
      ctx.fillStyle = color;
      ctx.fillRect(c * cell, r * cell, cell * 6, cell * 6);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect((c + 1) * cell, (r + 1) * cell, cell * 4, cell * 4, 14);
      ctx.fill();
    });

    // Center HOME
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, cell * 1.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = `bold ${Math.round(cell * 0.46)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("HOME", size / 2, size / 2);

    // Classic pawn-shaped tokens
    state.players.forEach((p) => {
      p.tokens.forEach((prog, tIdx) => {
        const [r, c] = getTokenGridCoord(p.id, prog, tIdx);
        const cx = (c + 0.5) * cell;
        const cy = (r + 0.5) * cell;
        drawPawn(cx, cy, cell * 0.34, COLORS[p.id], state.turn === p.id);
      });
    });
  }

  function drawPawn(cx, cy, radius, color, isActive) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;

    // Base
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(cx, cy + radius * 0.55, radius * 0.9, radius * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.beginPath();
    ctx.arc(cx, cy - radius * 0.25, radius * 0.58, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = isActive ? "#fef08a" : "#ffffff";
    ctx.lineWidth = isActive ? 2.5 : 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function renderHands() {
    state.players.forEach((p) => {
      const container = document.getElementById(`hand-${p.id}`);
      const statsEl = document.getElementById(`stats-${p.id}`);
      const seatEl = document.getElementById(`seat-${p.id}`);
      seatEl.classList.toggle("active-turn", state.turn === p.id);

      if (statsEl) {
        statsEl.textContent = p.id === 0 || p.id === 2
          ? `होम ${p.homeCount}/4 • किल ${Math.min(MAX_KILLS_PER_TURN, p.kills)}/3`
          : `${p.homeCount}/4`;
      }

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
