(() => {
  const MAX_KILLS_PER_TURN = 3;
  const MAX_SIX_IN_TURN = 2;
  const SCHEMA_VERSION = 2;
  const STORAGE_KEY = "ludo_card_7_state_v2";

  const PALETTE = {
    red:    { key: "red",    hex: "#ef4444", dark: "#b91c1c", light: "#fca5a5", name: "लाल",   suit: "♥", start: 1,  homeCol: [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],   yard: [[1.9,1.9],[1.9,4.1],[4.1,1.9],[4.1,4.1]],       homePt: [7.0,6.1], arrow: "→" },
    blue:   { key: "blue",   hex: "#2563eb", dark: "#1d4ed8", light: "#93c5fd", name: "नीला",  suit: "♠", start: 14, homeCol: [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],   yard: [[1.9,10.9],[1.9,13.1],[4.1,10.9],[4.1,13.1]], homePt: [6.1,7.0], arrow: "↓" },
    green:  { key: "green",  hex: "#16a34a", dark: "#15803d", light: "#86efac", name: "हरा",   suit: "♣", start: 27, homeCol: [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]], yard: [[10.9,10.9],[10.9,13.1],[13.1,10.9],[13.1,13.1]],homePt: [7.0,7.9], arrow: "←" },
    yellow: { key: "yellow", hex: "#eab308", dark: "#ca8a04", light: "#fde047", name: "पीला",  suit: "♦", start: 40, homeCol: [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]],   yard: [[10.9,1.9],[10.9,4.1],[13.1,1.9],[13.1,4.1]], homePt: [7.9,7.0], arrow: "↑" }
  };

  const COLOR_ORDER = ["red", "blue", "green", "yellow"];

  // 52-cell outer classic Ludo track
  const OUTER_TRACK = [
    [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],
    [1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],[8,14],
    [8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],[14,7],[14,6],
    [13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],[7,0],[6,0]
  ];

  const SAFE_INDICES = new Set([1, 9, 14, 22, 27, 35, 40, 48]);

  const shell = document.getElementById("appShell");
  const canvas = document.getElementById("boardCanvas");
  const ctx = canvas.getContext("2d");
  const statusEl = document.getElementById("statusText");
  const turnDotEl = document.getElementById("turnColorDot");
  const turnBannerEl = document.getElementById("turnBannerText");
  const overlayEl = document.getElementById("turnOverlay");
  const flipBtn = document.getElementById("flipBtn");
  const burnBtn = document.getElementById("burnBtn");
  const resetBtn = document.getElementById("resetBtn");

  function buildSeatColors(preferredColor = "red") {
    const startIdx = Math.max(0, COLOR_ORDER.indexOf(preferredColor));
    return [0, 1, 2, 3].map((i) => COLOR_ORDER[(startIdx + i) % 4]);
  }

  function createDeck() {
    const cards = [1, 2, 3, 4, 5, 6, 7];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards.map((val) => ({ val, used: false }));
  }

  function createInitialState(humanCount = 1, preferredColor = "red") {
    const seatColors = buildSeatColors(preferredColor);
    return {
      version: SCHEMA_VERSION,
      humanCount,
      preferredColor,
      round: 1,
      maxRounds: 7,
      turn: 0,
      killsThisTurn: 0,
      sixUsedThisTurn: 0,
      selectedCardIdx: null,
      needsFlip: false,
      lastMessage: "राउंड 1/7 • पत्ता चुनें",
      players: [0, 1, 2, 3].map((id) => {
        const activeInMode = id < humanCount || (humanCount === 1 && id === 1);
        const isHuman = id < humanCount;
        return {
          id,
          colorKey: seatColors[id],
          activeInMode,
          isAI: activeInMode && !isHuman,
          kills: 0,
          homeCount: 0,
          deck: createDeck(),
          tokens: [-1, -1, -1, -1]
        };
      })
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== SCHEMA_VERSION || !Array.isArray(parsed.players) || parsed.players.length !== 4) {
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  let state = loadState() || createInitialState(1, "red");

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function playerLabel(p) {
    const pal = PALETTE[p.colorKey];
    const role = p.isAI ? "AI" : `P${p.id + 1}`;
    return `${pal.name} (${role})`;
  }

  function getActiveTurnIndices() {
    const list = state.players.filter((p) => p.activeInMode).map((p) => p.id);
    return list.length ? list : [0, 1];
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
    return state.players
      .filter((p) => p.activeInMode)
      .every((p) => p.deck.every((c) => c.used));
  }

  function getTokenGridCoord(player, progress, tokenIdx) {
    const pal = PALETTE[player.colorKey];
    if (progress === -1) return pal.yard[tokenIdx];
    if (progress >= 57) return pal.homePt;
    if (progress >= 51) return pal.homeCol[Math.min(5, progress - 51)];
    const outerIdx = (pal.start + progress) % OUTER_TRACK.length;
    return OUTER_TRACK[outerIdx];
  }

  function canMoveToken(player, progress, cardVal) {
    if (!player.activeInMode || progress === 57) return false;
    if (progress === -1) {
      if (cardVal === 6 && state.sixUsedThisTurn < MAX_SIX_IN_TURN) return true;
      if (cardVal === 7) return true;
      return false;
    }
    return progress + cardVal <= 57;
  }

  function getActiveCardIndex(player) {
    if (state.selectedCardIdx !== null && player.deck[state.selectedCardIdx] && !player.deck[state.selectedCardIdx].used) {
      return state.selectedCardIdx;
    }
    return player.deck.findIndex((c) => !c.used);
  }

  function applyMove(playerId, tokenIdx, cardIdx) {
    const player = state.players[playerId];
    if (!player || !player.activeInMode) return;
    const card = player.deck[cardIdx];
    if (!card || card.used) return;

    const prevProg = player.tokens[tokenIdx];
    if (!canMoveToken(player, prevProg, card.val)) return;

    const nextProg = prevProg === -1 ? 0 : Math.min(57, prevProg + card.val);
    player.tokens[tokenIdx] = nextProg;

    const pal = PALETTE[player.colorKey];
    let killedAny = false;

    if (nextProg >= 0 && nextProg < 51) {
      const outerIdx = (pal.start + nextProg) % OUTER_TRACK.length;
      if (!SAFE_INDICES.has(outerIdx) && state.killsThisTurn < MAX_KILLS_PER_TURN) {
        state.players.forEach((other) => {
          if (other.id === playerId || !other.activeInMode) return;
          const otherPal = PALETTE[other.colorKey];
          other.tokens.forEach((op, oi) => {
            if (op >= 0 && op < 51) {
              const otherOuter = (otherPal.start + op) % OUTER_TRACK.length;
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
      state.lastMessage = `${playerLabel(player)} ने 6 चला (${state.sixUsedThisTurn}/${MAX_SIX_IN_TURN})`;
    } else if (card.val === 7 || killedAny || nextProg === 57) {
      state.lastMessage = `${playerLabel(player)} को बोनस चाल (${card.val})!`;
      state.selectedCardIdx = null;
      saveState();
      render();
      scheduleAIIfNeeded();
      return;
    } else {
      card.used = true;
      state.lastMessage = `राउंड ${state.round}/${state.maxRounds} • ${playerLabel(player)} ने ${card.val} चला`;
    }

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
    const active = getActiveTurnIndices();
    const pos = active.indexOf(state.turn);
    state.turn = active[(pos + 1) % active.length];
    state.killsThisTurn = 0;
    state.sixUsedThisTurn = 0;
    state.selectedCardIdx = null;
    const nextPlayer = state.players[state.turn];
    state.needsFlip = state.humanCount > 1 && !nextPlayer.isAI;
  }

  function burnSelectedOrFirstCard() {
    const player = state.players[state.turn];
    if (!player || player.isAI || !player.activeInMode) return;
    const idx = getActiveCardIndex(player);
    if (idx === -1) return;
    const val = player.deck[idx].val;
    player.deck[idx].used = true;
    state.lastMessage = `${playerLabel(player)} ने कार्ड ${val} बर्न किया`;
    if (allHandsExhausted()) syncReloadAll();
    else advanceTurn();
    saveState();
    render();
    scheduleAIIfNeeded();
  }

  function scoreAIMove(player, tokenIdx, cardVal) {
    const prev = player.tokens[tokenIdx];
    const next = prev === -1 ? 0 : Math.min(57, prev + cardVal);
    let score = next - prev;
    if (prev === -1) score += 28;
    if (next === 57) score += 45;
    if (next >= 0 && next < 51) {
      const pal = PALETTE[player.colorKey];
      const outerIdx = (pal.start + next) % OUTER_TRACK.length;
      if (SAFE_INDICES.has(outerIdx)) score += 16;
      if (!SAFE_INDICES.has(outerIdx) && state.killsThisTurn < MAX_KILLS_PER_TURN) {
        state.players.forEach((other) => {
          if (other.id === player.id || !other.activeInMode) return;
          const oPal = PALETTE[other.colorKey];
          other.tokens.forEach((op) => {
            if (op >= 0 && op < 51 && (oPal.start + op) % OUTER_TRACK.length === outerIdx) {
              score += 65;
            }
          });
        });
      }
    }
    return score;
  }

  function scheduleAIIfNeeded() {
    if (shell?.dataset.phase !== "playing") return;
    const current = state.players[state.turn];
    if (!current || !current.isAI || state.needsFlip) return;

    setTimeout(() => {
      if (shell?.dataset.phase !== "playing") return;
      const activePlayer = state.players[state.turn];
      if (!activePlayer || !activePlayer.isAI) return;

      let bestMove = null;
      activePlayer.deck.forEach((card, cIdx) => {
        if (card.used) return;
        activePlayer.tokens.forEach((prog, tIdx) => {
          if (!canMoveToken(activePlayer, prog, card.val)) return;
          const sc = scoreAIMove(activePlayer, tIdx, card.val);
          if (!bestMove || sc > bestMove.score) {
            bestMove = { cIdx, tIdx, score: sc };
          }
        });
      });

      if (bestMove) {
        applyMove(activePlayer.id, bestMove.tIdx, bestMove.cIdx);
      } else {
        const burnIdx = activePlayer.deck.findIndex((c) => !c.used);
        if (burnIdx !== -1) activePlayer.deck[burnIdx].used = true;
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

    drawBevelRect(0, 0, size, size, 12, "#f8fafc", "#cbd5e1");

    const seatByColor = {};
    state.players.forEach((p) => { seatByColor[p.colorKey] = p; });

    // Colored home columns & start tiles bound to each player's chosen color
    COLOR_ORDER.forEach((ckey) => {
      const pal = PALETTE[ckey];
      const owner = seatByColor[ckey];
      const active = owner ? owner.activeInMode : true;
      const alpha = active ? 1 : 0.35;

      ctx.save();
      ctx.globalAlpha = alpha;
      pal.homeCol.forEach(([r, c], idx) => {
        const x = c * cell;
        const y = r * cell;
        drawBevelRect(x, y, cell, cell, 3, pal.light, pal.hex);
        ctx.strokeStyle = "rgba(15,23,42,0.22)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cell, cell);
        if (idx === 0) {
          ctx.fillStyle = "#ffffff";
          ctx.font = `900 ${Math.round(cell * 0.45)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(pal.arrow, x + cell / 2, y + cell / 2);
        }
      });

      const [sr, sc] = OUTER_TRACK[pal.start];
      drawBevelRect(sc * cell, sr * cell, cell, cell, 3, pal.hex, pal.dark);
      ctx.restore();
    });

    // Safe stars
    SAFE_INDICES.forEach((idx) => {
      const [r, c] = OUTER_TRACK[idx];
      ctx.fillStyle = "#fef9c3";
      ctx.fillRect(c * cell, r * cell, cell, cell);
      ctx.fillStyle = "#facc15";
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.2;
      drawStar((c + 0.5) * cell, (r + 0.5) * cell, cell * 0.34, cell * 0.15);
    });

    // Grid lines
    ctx.strokeStyle = "rgba(15,23,42,0.24)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 15; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(size, i * cell); ctx.stroke();
    }

    // 4 Corner Yards
    const yards = [
      [0, 0, "red"],
      [0, 9, "blue"],
      [9, 9, "green"],
      [9, 0, "yellow"]
    ];
    yards.forEach(([r, c, ckey]) => {
      const pal = PALETTE[ckey];
      const owner = seatByColor[ckey];
      const active = owner ? owner.activeInMode : true;
      const x = c * cell;
      const y = r * cell;
      const w = cell * 6;

      ctx.save();
      ctx.globalAlpha = active ? 1 : 0.42;
      drawBevelRect(x, y, w, w, 10, pal.light, pal.dark);

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(x + cell * 0.85, y + cell * 0.85, w - cell * 1.7, w - cell * 1.7, 14);
      ctx.fill();

      pal.yard.forEach(([yr, yc]) => {
        ctx.fillStyle = pal.hex;
        ctx.beginPath();
        ctx.arc((yc + 0.5) * cell, (yr + 0.5) * cell, cell * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pal.dark;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      });

      if (!active) {
        ctx.fillStyle = "rgba(15,23,42,0.52)";
        ctx.beginPath();
        ctx.roundRect(x, y, w, w, 10);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.font = `900 ${Math.round(cell * 0.52)}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("LOCK", x + w / 2, y + w / 2);
      }
      ctx.restore();
    });

    // Center HOME triangles
    const mid = size / 2;
    const hMin = cell * 6;
    const hMax = cell * 9;
    const tris = [
      [[hMin, hMin], [hMin, hMax], [mid, mid], "red"],
      [[hMin, hMin], [hMax, hMin], [mid, mid], "blue"],
      [[hMax, hMin], [hMax, hMax], [mid, mid], "green"],
      [[hMin, hMax], [hMax, hMax], [mid, mid], "yellow"]
    ];
    tris.forEach(([p1, p2, p3, ckey]) => {
      ctx.fillStyle = PALETTE[ckey].hex;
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

    // Compute legal tokens for current turn
    const turnPlayer = state.players[state.turn];
    const activeCardIdx = turnPlayer && !turnPlayer.isAI ? getActiveCardIndex(turnPlayer) : -1;
    const activeCardVal = activeCardIdx !== -1 ? turnPlayer.deck[activeCardIdx].val : null;

    const groups = new Map();
    state.players.forEach((p) => {
      if (!p.activeInMode) return;
      p.tokens.forEach((prog, tIdx) => {
        const [r, c] = getTokenGridCoord(p, prog, tIdx);
        const key = `${r.toFixed(1)},${c.toFixed(1)}`;
        if (!groups.has(key)) groups.set(key, []);
        const legal = p.id === state.turn && activeCardVal !== null && canMoveToken(p, prog, activeCardVal);
        groups.get(key).push({ player: p, tokenIdx: tIdx, r, c, legal });
      });
    });

    groups.forEach((items) => {
      items.forEach((item, i) => {
        const spread = items.length > 1 ? (i - (items.length - 1) / 2) * cell * 0.24 : 0;
        const cx = (item.c + 0.5) * cell + spread;
        const cy = (item.r + 0.5) * cell - (items.length > 1 ? i * 2 : 0);
        drawGlossy3DPin(
          cx,
          cy,
          cell * 0.44,
          PALETTE[item.player.colorKey],
          state.turn === item.player.id,
          item.legal,
          items.length > 1 && i === items.length - 1 ? items.length : 0
        );
      });
    });
  }

  function drawGlossy3DPin(cx, cy, r, pal, isActive, isLegal, stackCount) {
    ctx.save();
    if (isLegal) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.25, r * 0.85, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(15, 23, 42, 0.38)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.72, r * 0.72, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.12, r * 0.68, Math.PI * 0.82, Math.PI * 2.18, false);
    ctx.lineTo(cx, cy + r * 0.78);
    ctx.closePath();

    const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.45, r * 0.08, cx, cy, r * 0.9);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.28, pal.hex);
    grad.addColorStop(1, pal.dark);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = isActive ? 3 : 2;
    ctx.strokeStyle = isActive ? "#fef08a" : "#e2e8f0";
    ctx.stroke();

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
    const activeTurnPlayer = state.players[state.turn];
    const accentHex = activeTurnPlayer ? PALETTE[activeTurnPlayer.colorKey].hex : "#ef4444";
    shell?.style.setProperty("--turn-accent", accentHex);

    if (turnDotEl) turnDotEl.style.background = accentHex;
    if (turnBannerEl && activeTurnPlayer) {
      turnBannerEl.textContent = `बारी: ${playerLabel(activeTurnPlayer)} • राउंड ${state.round}/${state.maxRounds}`;
    }

    state.players.forEach((p) => {
      const pal = PALETTE[p.colorKey];
      const seatEl = document.getElementById(`seat-${p.id}`);
      const statsEl = document.getElementById(`stats-${p.id}`);
      const tagEl = document.getElementById(`tag-${p.id}`);
      const handEl = document.getElementById(`hand-${p.id}`);

      if (seatEl) {
        seatEl.classList.toggle("active-turn", p.activeInMode && state.turn === p.id);
        seatEl.classList.toggle("seat-locked", !p.activeInMode);
        const nameEl = seatEl.querySelector(".p-name");
        if (nameEl) nameEl.textContent = `${pal.name} (P${p.id + 1})`;
        const pinEl = seatEl.querySelector(".pin-badge");
        if (pinEl) pinEl.className = `pin-badge pin-${p.colorKey}`;
      }

      if (tagEl) {
        tagEl.textContent = !p.activeInMode ? "LOCK" : (p.isAI ? "AI" : "YOU");
      }

      if (statsEl) {
        statsEl.textContent = !p.activeInMode
          ? "बंद"
          : `H ${p.homeCount}/4 • K ${Math.min(MAX_KILLS_PER_TURN, p.kills)}/3`;
      }

      if (!handEl) return;
      handEl.innerHTML = "";
      p.deck.forEach((card, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        const faceUp = p.activeInMode && state.turn === p.id && !p.isAI && !state.needsFlip;
        btn.className = "card-tile"
          + (faceUp ? " face-up" : "")
          + (card.used ? " used" : "")
          + (card.val === 7 ? " trump" : "")
          + (state.turn === p.id && getActiveCardIndex(p) === idx && faceUp ? " selected" : "");
        btn.textContent = faceUp ? (card.val === 6 ? "6×2" : String(card.val)) : "—";
        btn.disabled = !faceUp || card.used;
        btn.addEventListener("click", () => {
          state.selectedCardIdx = idx;
          renderHands();
          drawBoard();
        });
        handEl.appendChild(btn);
      });
    });
  }

  function renderOverlay() {
    const p = state.players[state.turn];
    const show = shell?.dataset.phase === "playing" && state.needsFlip && p && p.activeInMode && !p.isAI;
    overlayEl?.classList.toggle("hidden", !show);
    if (show) {
      const pal = PALETTE[p.colorKey];
      const rem = p.deck.filter((c) => !c.used).length;
      document.getElementById("popupSuit").textContent = pal.suit;
      document.getElementById("popupTitle").textContent = `अगली बारी: ${playerLabel(p)}`;
      document.getElementById("popupSub").textContent = `राउंड ${state.round}/${state.maxRounds} • बचे पत्ते: ${rem}`;
    }
  }

  function render() {
    statusEl.textContent = state.lastMessage;
    renderHands();
    drawBoard();
    renderOverlay();
  }

  canvas.addEventListener("click", (e) => {
    if (shell?.dataset.phase !== "playing") return;
    const player = state.players[state.turn];
    if (!player || !player.activeInMode || player.isAI || state.needsFlip) return;

    const cardIdx = getActiveCardIndex(player);
    if (cardIdx === -1) return;
    const cardVal = player.deck[cardIdx].val;

    const rect = canvas.getBoundingClientRect();
    const cell = rect.width / 15;
    const clickC = (e.clientX - rect.left) / cell;
    const clickR = (e.clientY - rect.top) / cell;

    let bestToken = -1;
    let bestDist = Infinity;
    player.tokens.forEach((prog, tIdx) => {
      if (!canMoveToken(player, prog, cardVal)) return;
      const [r, c] = getTokenGridCoord(player, prog, tIdx);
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

  flipBtn?.addEventListener("click", () => {
    state.needsFlip = false;
    saveState();
    render();
    scheduleAIIfNeeded();
  });

  burnBtn?.addEventListener("click", burnSelectedOrFirstCard);

  resetBtn?.addEventListener("click", () => {
    state = createInitialState(state.humanCount, state.preferredColor);
    saveState();
    render();
    scheduleAIIfNeeded();
  });

  window.addEventListener("ludo:start-match", (ev) => {
    const detail = ev.detail || {};
    const mode = Number(detail.humanCount) || 1;
    const color = PALETTE[detail.preferredColor] ? detail.preferredColor : "red";
    state = createInitialState(mode, color);
    saveState();
    render();
    scheduleAIIfNeeded();
  });

  render();
})();
