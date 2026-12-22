(() => {
  const STORAGE_KEY = "cardludo_sync7_state_v1";
  const COLORS = ["#ef4444", "#eab308", "#22c55e", "#3b82f6"];
  const NAMES = ["लाल (P1)", "पीला (P2)", "हरा (P3)", "नीला (P4)"];
  const TRACK_LEN = 52;
  const START_OFFSETS = [0, 13, 26, 39];
  const SAFE_TRACK = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
  const MAX_KILLS_PER_TURN = 3;
  const MAX_SIX_IN_TURN = 2;

  const MAIN_PATH = [
    [6,13],[6,12],[6,11],[6,10],[6,9],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8],[0,7],[0,6],
    [1,6],[2,6],[3,6],[4,6],[5,6],[6,5],[6,4],[6,3],[6,2],[6,1],[6,0],[7,0],[8,0],
    [8,1],[8,2],[8,3],[8,4],[8,5],[9,6],[10,6],[11,6],[12,6],[13,6],[14,6],[14,7],[14,8],
    [13,8],[12,8],[11,8],[10,8],[9,8],[8,9],[8,10],[8,11],[8,12],[8,13],[8,14],[7,14],[6,14]
  ];
  MAIN_PATH[0] = [6, 13];

  const HOME_PATHS = {
    0: [[7,13],[7,12],[7,11],[7,10],[7,9]],
    1: [[1,7],[2,7],[3,7],[4,7],[5,7]],
    2: [[7,1],[7,2],[7,3],[7,4],[7,5]],
    3: [[13,7],[12,7],[11,7],[10,7],[9,7]]
  };

  function makeDeck() {
    return [1, 2, 3, 4, 5, 6, 7];
  }

  function createInitialState() {
    return {
      round: 1,
      currentPlayer: 0,
      privacyOpen: true,
      hands: [makeDeck(), makeDeck(), makeDeck(), makeDeck()],
      selectedCard: null,
      turnBaseCard: null,
      inBonusChain: false,
      bonusFreeCard: false,
      killsInTurn: 0,
      sixUsedInTurn: 0,
      sixRemainingCharges: [2, 2, 2, 2],
      tokens: [0, 1, 2, 3].map(() => [0, 0, 0, 0]),
      finishedCount: [0, 0, 0, 0],
      winner: null,
      lastAction: "शुरुआत: सभी 16 गोटियाँ खुली हैं",
      animating: false
    };
  }

  let state = loadState();
  const canvas = document.getElementById("boardCanvas");
  const ctx = canvas.getContext("2d");

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        parsed.animating = false;
        return parsed;
      }
    } catch (_) {}
    return createInitialState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function getGlobalIndex(player, progress) {
    if (progress < 0 || progress > 50) return -1;
    return (START_OFFSETS[player] + progress) % TRACK_LEN;
  }

  function getCellCoords(player, progress) {
    if (progress >= 56) {
      const centerMap = [[6.6, 8.2], [6.2, 7.5], [7.8, 6.8], [8.4, 7.5]];
      return centerMap[player];
    }
    if (progress > 50) {
      return HOME_PATHS[player][progress - 51];
    }
    const gIdx = getGlobalIndex(player, progress);
    return MAIN_PATH[gIdx];
  }

  function canMoveToken(player, tokenIdx, steps) {
    if (state.winner !== null) return false;
    const p = state.tokens[player][tokenIdx];
    if (p >= 56) return false;
    return p + steps <= 56;
  }

  function hasAnyValidMove(player, card) {
    if (card === 6 && state.sixRemainingCharges[player] <= 0) return false;
    for (let i = 0; i < 4; i++) {
      if (canMoveToken(player, i, card)) return true;
    }
    return false;
  }

  function selectCard(player, card) {
    if (state.animating || state.privacyOpen || state.winner !== null) return;
    if (player !== state.currentPlayer) return;
    if (!state.hands[player].includes(card)) return;
    if (card === 6 && state.sixRemainingCharges[player] <= 0) return;

    state.selectedCard = card;
    saveState();
    render();
  }

  function executeMove(player, tokenIdx) {
    if (state.animating || state.privacyOpen || state.winner !== null) return;
    if (player !== state.currentPlayer) return;
    const card = state.selectedCard;
    if (card === null) return;
    if (!canMoveToken(player, tokenIdx, card)) return;

    state.animating = true;
    const isFirstActionOfTurn = state.turnBaseCard === null;

    if (isFirstActionOfTurn) {
      state.turnBaseCard = card;
    }

    if (card === 6) {
      if (state.sixUsedInTurn < MAX_SIX_IN_TURN) {
        state.sixUsedInTurn += 1;
        state.sixRemainingCharges[player] -= 1;
        if (state.sixRemainingCharges[player] <= 0 && isFirstActionOfTurn) {
          removeCardFromHand(player, 6);
        }
      }
    } else if (isFirstActionOfTurn) {
      removeCardFromHand(player, card);
    }

    const oldProg = state.tokens[player][tokenIdx];
    const newProg = oldProg + card;
    state.tokens[player][tokenIdx] = newProg;

    let killedAny = false;
    let reachedHome = newProg === 56;
    if (reachedHome) {
      state.finishedCount[player] += 1;
      if (state.finishedCount[player] === 4) {
        state.winner = player;
      }
    }

    const newGlobal = getGlobalIndex(player, newProg);
    if (newGlobal !== -1 && !SAFE_TRACK.has(newGlobal) && state.killsInTurn < MAX_KILLS_PER_TURN) {
      for (let opp = 0; opp < 4; opp++) {
        if (opp === player) continue;
        for (let t = 0; t < 4; t++) {
          const oppProg = state.tokens[opp][t];
          if (oppProg >= 0 && oppProg <= 50) {
            const oppGlobal = getGlobalIndex(opp, oppProg);
            if (oppGlobal === newGlobal) {
              state.tokens[opp][t] = 0;
              killedAny = true;
              state.killsInTurn += 1;
              if (state.killsInTurn >= MAX_KILLS_PER_TURN) break;
            }
          }
        }
        if (state.killsInTurn >= MAX_KILLS_PER_TURN) break;
      }
    }

    state.lastAction = `${NAMES[player]} ने ${card} चला${killedAny ? " (KILL!)" : ""}${reachedHome ? " (HOME!)" : ""}`;
    state.selectedCard = null;

    const sixBonusAvailable = (card === 6 && state.sixUsedInTurn < MAX_SIX_IN_TURN && state.hands[player].includes(6));
    const actionBonus = (killedAny || reachedHome) && state.killsInTurn <= MAX_KILLS_PER_TURN;

    setTimeout(() => {
      state.animating = false;
      if (state.winner !== null) {
        state.lastAction = `विजेता: ${NAMES[state.winner]}!`;
        saveState();
        render();
        return;
      }

      if (sixBonusAvailable || actionBonus) {
        state.inBonusChain = true;
        state.bonusFreeCard = true;
        saveState();
        render();
      } else {
        advanceTurn();
      }
    }, 260);
  }

  function removeCardFromHand(player, card) {
    const idx = state.hands[player].indexOf(card);
    if (idx !== -1) {
      state.hands[player].splice(idx, 1);
    }
  }

  function burnSelectedOrSmallestCard() {
    if (state.animating || state.privacyOpen || state.winner !== null) return;
    const p = state.currentPlayer;
    const hand = state.hands[p];
    if (!hand.length) return;
    const cardToBurn = state.selectedCard !== null ? state.selectedCard : hand[hand.length - 1];
    removeCardFromHand(p, cardToBurn);
    state.lastAction = `${NAMES[p]} ने ${cardToBurn} बर्न किया`;
    state.selectedCard = null;
    advanceTurn();
  }

  function advanceTurn() {
    state.turnBaseCard = null;
    state.inBonusChain = false;
    state.bonusFreeCard = false;
    state.killsInTurn = 0;
    state.sixUsedInTurn = 0;
    state.selectedCard = null;

    if (state.currentPlayer < 3) {
      state.currentPlayer += 1;
      state.privacyOpen = true;
    } else {
      const allEmpty = state.hands.every(h => h.length === 0);
      state.currentPlayer = 0;
      state.privacyOpen = true;

      if (allEmpty || state.round >= 7) {
        syncReloadAll();
      } else {
        state.round += 1;
      }
    }

    saveState();
    render();
  }

  function syncReloadAll() {
    state.hands = [makeDeck(), makeDeck(), makeDeck(), makeDeck()];
    state.sixRemainingCharges = [2, 2, 2, 2];
    state.round = 1;
    state.lastAction = "SYNC RELOAD — चारों के 7 पत्ते वापस!";
    const banner = document.getElementById("syncBanner");
    banner.classList.remove("hidden");
    setTimeout(() => banner.classList.add("hidden"), 1500);
  }

  function drawBoard() {
    const size = canvas.width;
    const cell = size / 15;
    ctx.clearRect(0, 0, size, size);

    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) {
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        ctx.strokeRect(c * cell, r * cell, cell, cell);
      }
    }

    for (const [pStr, coords] of Object.entries(HOME_PATHS)) {
      const p = Number(pStr);
      ctx.fillStyle = COLORS[p] + "55";
      for (const [c, r] of coords) {
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }

    SAFE_TRACK.forEach(idx => {
      const [c, r] = MAIN_PATH[idx];
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(c * cell + 2, r * cell + 2, cell - 4, cell - 4);
      ctx.fillStyle = "#0f172a";
      ctx.font = `bold ${cell * 0.55}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("★", (c + 0.5) * cell, (r + 0.55) * cell);
    });

    const cx = 7.5 * cell, cy = 7.5 * cell;
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `bold ${cell * 0.42}px sans-serif`;
    ctx.fillText("HOME", cx, cy);

    const groups = new Map();
    for (let p = 0; p < 4; p++) {
      for (let t = 0; t < 4; t++) {
        const prog = state.tokens[p][t];
        if (prog >= 56) continue;
        const [c, r] = getCellCoords(p, prog);
        const key = `${c.toFixed(1)},${r.toFixed(1)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ p, t, c, r });
      }
    }

    const activeCard = state.selectedCard;
    groups.forEach(list => {
      const count = list.length;
      list.forEach((item, idx) => {
        const angle = (idx / count) * Math.PI * 2;
        const offset = count > 1 ? cell * 0.18 : 0;
        const x = (item.c + 0.5) * cell + Math.cos(angle) * offset;
        const y = (item.r + 0.5) * cell + Math.sin(angle) * offset;
        const rad = count > 1 ? cell * 0.24 : cell * 0.32;

        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = COLORS[item.p];
        ctx.fill();
        ctx.lineWidth = 2.5;

        const isValidTarget =
          item.p === state.currentPlayer &&
          activeCard !== null &&
          !state.privacyOpen &&
          canMoveToken(item.p, item.t, activeCard);

        ctx.strokeStyle = isValidTarget ? "#ffffff" : "#0f172a";
        ctx.stroke();
      });
    });
  }

  function render() {
    for (let p = 0; p < 4; p++) {
      const tray = document.getElementById(`tray-${p}`);
      const cardsEl = document.getElementById(`cards-${p}`);
      const statusEl = document.getElementById(`status-${p}`);

      tray.classList.toggle("active", p === state.currentPlayer && !state.privacyOpen);
      statusEl.textContent =
        p === state.currentPlayer
          ? state.inBonusChain
            ? `बोनस (${state.killsInTurn}/3 Kill)`
            : `बारी (${state.killsInTurn}/3 Kill)`
          : `होम: ${state.finishedCount[p]}/4`;

      cardsEl.innerHTML = "";
      const isVisible = p === state.currentPlayer && !state.privacyOpen;
      const hand = state.hands[p];

      hand.forEach(card => {
        const btn = document.createElement("button");
        btn.className = "card";
        if (card === 6) btn.classList.add("six-mark");

        if (!isVisible) {
          btn.classList.add("face-down");
          btn.textContent = "7";
        } else {
          btn.textContent = String(card);
          if (state.selectedCard === card) btn.classList.add("selected");
          const valid = hasAnyValidMove(p, card);
          if (!valid) btn.classList.add("disabled");
          if (card === 6 && state.sixRemainingCharges[p] < 2) {
            const b = document.createElement("span");
            b.className = "badge";
            b.textContent = `${state.sixRemainingCharges[p]}/2`;
            btn.appendChild(b);
          }
          btn.onclick = () => selectCard(p, card);
        }
        cardsEl.appendChild(btn);
      });
    }

    document.getElementById("roundBadge").textContent = `राउंड ${state.round}/7`;
    document.getElementById("lastCardBadge").textContent = state.lastAction;

    const p = state.currentPlayer;
    const anyValidForAnyCard = state.hands[p].some(c => hasAnyValidMove(p, c));
    document.getElementById("burnBtn").disabled = state.privacyOpen || anyValidForAnyCard || state.hands[p].length === 0;

    const overlay = document.getElementById("privacyOverlay");
    if (state.privacyOpen && state.winner === null) {
      overlay.classList.remove("hidden");
      document.getElementById("overlayTitle").textContent = `अगली बारी: ${NAMES[p]}`;
      document.getElementById("overlaySub").textContent = `राउंड ${state.round}/7 • बचे पत्ते: ${state.hands[p].length}`;
    } else {
      overlay.classList.add("hidden");
    }

    drawBoard();
  }

  canvas.addEventListener("click", e => {
    if (state.animating || state.privacyOpen || state.winner !== null) return;
    if (state.selectedCard === null) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clickX = (e.clientX - rect.left) * scaleX;
    const clickY = (e.clientY - rect.top) * scaleY;
    const cell = canvas.width / 15;

    const p = state.currentPlayer;
    let bestToken = -1;
    let bestDist = Infinity;

    for (let t = 0; t < 4; t++) {
      if (!canMoveToken(p, t, state.selectedCard)) continue;
      const [c, r] = getCellCoords(p, state.tokens[p][t]);
      const tx = (c + 0.5) * cell;
      const ty = (r + 0.5) * cell;
      const d = Math.hypot(clickX - tx, clickY - ty);
      if (d < cell * 0.9 && d < bestDist) {
        bestDist = d;
        bestToken = t;
      }
    }

    if (bestToken !== -1) {
      executeMove(p, bestToken);
    }
  });

  document.getElementById("flipReadyBtn").addEventListener("click", () => {
    state.privacyOpen = false;
    saveState();
    render();
  });

  document.getElementById("burnBtn").addEventListener("click", burnSelectedOrSmallestCard);

  document.getElementById("resetMatchBtn").addEventListener("click", () => {
    state = createInitialState();
    saveState();
    render();
  });

  render();
})();
