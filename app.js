/* Chess Tournament Manager — Swiss-system pairing, client-only.
 * State lives in a single object persisted to localStorage. Scores are
 * always derived from recorded results, so "reset scores" just clears them. */

(function () {
  "use strict";

  const STORAGE_KEY = "chess-tournament-manager:v1";
  const LEVEL_SEED = { advanced: 3, intermediate: 2, beginner: 1 };
  const LEVEL_LABEL = { advanced: "Advanced", intermediate: "Intermediate", beginner: "Beginner" };
  const POINTS = { win: 1, draw: 0.5, loss: 0 };

  /* ---------- State ---------- */
  function blankState() {
    return {
      setup: { numRounds: 5, pairingMode: "random", started: false },
      players: [],
      rounds: [],
      activeScreen: "setup",
      activeRound: 0,
    };
  }

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return Object.assign(blankState(), JSON.parse(raw));
    } catch (e) {
      console.warn("Could not load saved tournament:", e);
    }
    return blankState();
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("Could not save tournament:", e);
    }
  }

  /* ---------- Helpers ---------- */
  function uid() {
    return "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function playerById(id) {
    return state.players.find((p) => p.id === id) || null;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* Set of opponent-pair keys already played (so we avoid rematches). */
  function pastOpponentKeys(uptoRoundIndex) {
    const keys = new Set();
    for (let r = 0; r < uptoRoundIndex; r++) {
      for (const m of state.rounds[r].pairings) {
        if (m.whiteId && m.blackId) keys.add(pairKey(m.whiteId, m.blackId));
      }
    }
    return keys;
  }

  function pairKey(a, b) {
    return [a, b].sort().join("|");
  }

  /* Players still in the tournament (not withdrawn). */
  function activePlayers() {
    return state.players.filter((p) => !p.dropped);
  }

  /* ---------- Scoring (derived) ---------- */
  function computeStandings() {
    const stats = {};
    for (const p of state.players) {
      stats[p.id] = { id: p.id, name: p.name, level: p.level, dropped: !!p.dropped, w: 0, d: 0, l: 0, pts: 0 };
    }
    for (const round of state.rounds) {
      for (const m of round.pairings) {
        if (m.result === null || m.result === undefined) continue;
        if (m.blackId === null) {
          // Bye: white gets a full point.
          if (stats[m.whiteId]) { stats[m.whiteId].w++; stats[m.whiteId].pts += POINTS.win; }
          continue;
        }
        const w = stats[m.whiteId];
        const b = stats[m.blackId];
        if (!w || !b) continue;
        if (m.result === "white") { w.w++; w.pts += 1; b.l++; }
        else if (m.result === "black") { b.w++; b.pts += 1; w.l++; }
        else if (m.result === "draw") { w.d++; b.d++; w.pts += 0.5; b.pts += 0.5; }
      }
    }
    return Object.values(stats).sort((a, b) =>
      b.pts - a.pts || b.w - a.w || a.name.localeCompare(b.name)
    );
  }

  function scoreMap() {
    const m = {};
    for (const s of computeStandings()) m[s.id] = s.pts;
    return m;
  }

  /* ---------- Swiss pairing ---------- */
  function generatePairings(roundIndex) {
    let ordered;
    if (roundIndex === 0) {
      ordered = seedOrder();
    } else {
      // Sort by current score (desc); shuffle within equal scores for fairness.
      const scores = scoreMap();
      const buckets = {};
      for (const p of activePlayers()) {
        const key = scores[p.id] ?? 0;
        (buckets[key] = buckets[key] || []).push(p);
      }
      ordered = Object.keys(buckets)
        .map(Number)
        .sort((a, b) => b - a)
        .flatMap((k) => shuffle(buckets[k]));
    }

    const played = pastOpponentKeys(roundIndex);
    const pairings = [];
    const pool = ordered.slice();
    let board = 1;

    while (pool.length > 1) {
      const a = pool.shift();
      // Find nearest opponent that hasn't been played yet.
      let idx = pool.findIndex((p) => !played.has(pairKey(a.id, p.id)));
      if (idx === -1) idx = 0; // everyone already played: allow rematch as fallback
      const b = pool.splice(idx, 1)[0];
      pairings.push({ board: board++, whiteId: a.id, blackId: b.id, result: null });
    }
    if (pool.length === 1) {
      // Odd one out gets a bye (auto win).
      pairings.push({ board: board++, whiteId: pool[0].id, blackId: null, result: "white" });
    }
    return { number: roundIndex + 1, pairings };
  }

  /* Round-1 ordering depending on pairing mode. */
  function seedOrder() {
    const players = activePlayers();
    if (state.setup.pairingMode === "seeded") {
      const buckets = {};
      for (const p of players) {
        const seed = LEVEL_SEED[p.level] || 0;
        (buckets[seed] = buckets[seed] || []).push(p);
      }
      return Object.keys(buckets)
        .map(Number)
        .sort((a, b) => b - a)
        .flatMap((k) => shuffle(buckets[k]));
    }
    return shuffle(players);
  }

  /* For seeded/score order we still split top half vs bottom half for round 1.
   * Implemented inside generatePairings by pairing the front of the ordered
   * list against the middle, matching standard Swiss top-vs-bottom seeding. */
  function topBottomSplit(ordered, played) {
    const half = Math.floor(ordered.length / 2);
    const top = ordered.slice(0, half);
    const bottom = ordered.slice(half);
    const pairings = [];
    let board = 1;
    for (let i = 0; i < top.length; i++) {
      pairings.push({ board: board++, whiteId: top[i].id, blackId: bottom[i].id, result: null });
    }
    if (bottom.length > top.length) {
      const last = bottom[bottom.length - 1];
      pairings.push({ board: board++, whiteId: last.id, blackId: null, result: "white" });
    }
    return pairings;
  }

  function buildAllRounds() {
    state.rounds = [];
    const first = activePlayers().length
      ? { number: 1, pairings: topBottomSplit(seedOrder(), new Set()) }
      : { number: 1, pairings: [] };
    state.rounds.push(first);
    // Remaining rounds are generated on demand when results are entered, but we
    // pre-create empty shells so the round tabs exist.
    for (let r = 1; r < state.setup.numRounds; r++) {
      state.rounds.push({ number: r + 1, pairings: [] });
    }
  }

  /* A round is complete once every board has a result (byes are auto-set). */
  function isRoundComplete(roundIndex) {
    const round = state.rounds[roundIndex];
    if (!round || round.pairings.length === 0) return false;
    return round.pairings.every((m) => m.result !== null);
  }

  /* Clear pairings for every round after `roundIndex`. Used when an earlier
   * result is edited, since downstream pairings were based on stale scores. */
  function invalidateRoundsAfter(roundIndex) {
    let changed = false;
    for (let r = roundIndex + 1; r < state.rounds.length; r++) {
      if (state.rounds[r].pairings.length > 0) {
        state.rounds[r].pairings = [];
        changed = true;
      }
    }
    return changed;
  }

  /* Generate pairings for a round that has none yet. Future rounds stay empty
   * until the prior round's results are all in — that's what makes it Swiss. */
  function ensureRoundPaired(roundIndex) {
    const round = state.rounds[roundIndex];
    if (!round || round.pairings.length > 0) return;
    if (activePlayers().length < 2) return;
    if (roundIndex > 0 && !isRoundComplete(roundIndex - 1)) return;
    const generated = generatePairings(roundIndex);
    round.pairings = generated.pairings;
    save();
  }

  /* ---------- Rendering ---------- */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function render() {
    renderTabs();
    renderSetup();
    renderRounds();
    renderStandings();
    showScreen(state.activeScreen);
  }

  function renderTabs() {
    const tabs = $("#tabs");
    tabs.hidden = !state.setup.started;
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.screen === state.activeScreen));
  }

  function showScreen(name) {
    state.activeScreen = name;
    ["setup", "rounds", "standings"].forEach((s) => {
      $("#screen-" + s).hidden = s !== name;
    });
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.screen === name));
  }

  function renderSetup() {
    // Player list
    const list = $("#player-list");
    list.innerHTML = "";
    for (const p of state.players) {
      const li = document.createElement("li");
      li.innerHTML =
        `<span class="name">${escapeHtml(p.name)}</span>` +
        `<span class="level-badge level-${p.level}">${LEVEL_LABEL[p.level]}</span>` +
        `<button class="remove-btn" title="Remove" data-id="${p.id}">×</button>`;
      list.appendChild(li);
    }
    $("#player-empty").hidden = state.players.length > 0;

    $("#num-rounds").value = state.setup.numRounds;
    $$('input[name="pairing-mode"]').forEach((r) => {
      r.checked = r.value === state.setup.pairingMode;
    });

    // Toggle controls based on whether tournament has started.
    const started = state.setup.started;
    $("#start-btn").hidden = started;
    $("#reset-scores-btn").hidden = !started;
    $("#new-tournament-btn").hidden = !started;
    $("#add-player-form").querySelector("button").disabled = false;
    // Lock format inputs once started (rounds kept on reset).
    $("#num-rounds").disabled = started;
    $$('input[name="pairing-mode"]').forEach((r) => (r.disabled = started));
  }

  function renderRounds() {
    const tabsEl = $("#round-tabs");
    const contentEl = $("#round-content");
    tabsEl.innerHTML = "";
    contentEl.innerHTML = "";
    if (!state.setup.started) return;

    state.rounds.forEach((round, idx) => {
      const btn = document.createElement("button");
      btn.className = "round-tab" + (idx === state.activeRound ? " active" : "");
      btn.textContent = "Round " + round.number;
      btn.addEventListener("click", () => {
        state.activeRound = idx;
        ensureRoundPaired(idx);
        save();
        renderRounds();
      });
      tabsEl.appendChild(btn);
    });

    const round = state.rounds[state.activeRound];
    if (!round) return;
    ensureRoundPaired(state.activeRound);

    if (round.pairings.length === 0) {
      let msg;
      if (activePlayers().length < 2) {
        msg = "Need at least 2 active players to pair this round.";
      } else if (state.activeRound > 0 && !isRoundComplete(state.activeRound - 1)) {
        msg = `Enter all results for Round ${state.activeRound} before pairing Round ${state.activeRound + 1}.`;
      } else {
        msg = "Unable to pair this round.";
      }
      contentEl.innerHTML = `<p class="round-status">${escapeHtml(msg)}</p>`;
      return;
    }

    const pending = round.pairings.filter((m) => m.blackId !== null && !m.result).length;
    const status = document.createElement("p");
    status.className = "round-status";
    status.textContent = pending === 0
      ? "All results recorded for this round."
      : `${pending} game(s) awaiting a result.`;
    contentEl.appendChild(status);

    for (const m of round.pairings) {
      contentEl.appendChild(renderBoard(round, m));
    }
  }

  function renderBoard(round, m) {
    const white = playerById(m.whiteId);
    const black = m.blackId ? playerById(m.blackId) : null;
    const el = document.createElement("div");
    el.className = "board" + (black ? "" : " bye-board");

    if (!black) {
      el.innerHTML =
        `<div class="board-num">${m.board}</div>` +
        `<div class="matchup"><div class="side winner">${escapeHtml(white ? white.name : "?")}</div>` +
        `<div class="vs">bye — automatic point</div></div>` +
        `<div class="result-controls"></div>`;
      return el;
    }

    const whiteWin = m.result === "white";
    const blackWin = m.result === "black";
    const draw = m.result === "draw";

    el.innerHTML =
      `<div class="board-num">${m.board}</div>` +
      `<div class="matchup">` +
        `<div class="side ${whiteWin ? "winner" : ""}">⚪ ${escapeHtml(white ? white.name : "?")}</div>` +
        `<div class="vs">vs${draw ? " — draw" : ""}</div>` +
        `<div class="side ${blackWin ? "winner" : ""}">⚫ ${escapeHtml(black.name)}</div>` +
      `</div>` +
      `<div class="result-controls">` +
        `<button data-r="white" class="${whiteWin ? "selected" : ""}">White wins</button>` +
        `<button data-r="draw" class="${draw ? "selected" : ""}">Draw</button>` +
        `<button data-r="black" class="${blackWin ? "selected" : ""}">Black wins</button>` +
      `</div>`;

    el.querySelectorAll(".result-controls button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const choice = btn.dataset.r;
        const downstreamPaired = state.rounds
          .slice(state.activeRound + 1)
          .some((r) => r.pairings.length > 0);
        if (downstreamPaired) {
          if (!confirm("Pairings for later rounds were generated from these results and will be discarded. Continue?")) return;
          invalidateRoundsAfter(state.activeRound);
        }
        m.result = m.result === choice ? null : choice; // toggle off if re-clicked
        save();
        renderRounds();
        renderStandings();
      });
    });
    return el;
  }

  function renderStandings() {
    const tbody = $("#standings-table tbody");
    tbody.innerHTML = "";
    const started = state.setup.started;
    computeStandings().forEach((s, i) => {
      const tr = document.createElement("tr");
      if (s.dropped) tr.classList.add("dropped");
      const nameCell =
        `<span class="player-name">${escapeHtml(s.name)}</span>` +
        (s.dropped ? ` <span class="dropped-badge">DROPPED</span>` : "");
      const actionCell = started
        ? `<button class="drop-btn" data-id="${s.id}">${s.dropped ? "Rejoin" : "Drop"}</button>`
        : "";
      tr.innerHTML =
        `<td>${i + 1}</td>` +
        `<td>${nameCell}</td>` +
        `<td><span class="level-badge level-${s.level}">${LEVEL_LABEL[s.level]}</span></td>` +
        `<td>${s.w}</td><td>${s.d}</td><td>${s.l}</td>` +
        `<td class="points">${s.pts}</td>` +
        `<td>${actionCell}</td>`;
      tbody.appendChild(tr);
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  /* ---------- Event wiring ---------- */
  $("#add-player-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.setup.started) return;
    const nameInput = $("#player-name");
    const name = nameInput.value.trim();
    if (!name) return;
    state.players.push({ id: uid(), name, level: $("#player-level").value });
    nameInput.value = "";
    nameInput.focus();
    save();
    renderSetup();
  });

  $("#player-list").addEventListener("click", (e) => {
    const btn = e.target.closest(".remove-btn");
    if (!btn || state.setup.started) return;
    state.players = state.players.filter((p) => p.id !== btn.dataset.id);
    save();
    renderSetup();
  });

  $("#standings-table tbody").addEventListener("click", (e) => {
    const btn = e.target.closest(".drop-btn");
    if (!btn) return;
    const player = state.players.find((p) => p.id === btn.dataset.id);
    if (!player) return;
    const dropping = !player.dropped;
    if (dropping && !confirm(`Drop ${player.name} from the tournament? They keep their current points but won't be paired in future rounds.`)) return;
    player.dropped = dropping;
    save();
    renderStandings();
    renderRounds();
  });

  $("#num-rounds").addEventListener("change", (e) => {
    const n = Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1));
    state.setup.numRounds = n;
    e.target.value = n;
    save();
  });

  $$('input[name="pairing-mode"]').forEach((r) => {
    r.addEventListener("change", () => {
      if (r.checked) { state.setup.pairingMode = r.value; save(); }
    });
  });

  $("#start-btn").addEventListener("click", () => {
    const err = $("#setup-error");
    if (state.players.length < 2) {
      err.textContent = "Add at least 2 players to start.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    state.setup.started = true;
    state.activeRound = 0;
    buildAllRounds();
    save();
    showScreen("rounds");
    render();
  });

  $("#reset-scores-btn").addEventListener("click", () => {
    if (!confirm("Reset all scores? Players and number of rounds are kept; pairings are regenerated.")) return;
    // Keep players and numRounds; clear all results and re-pair from scratch.
    buildAllRounds();
    state.activeRound = 0;
    save();
    showScreen("rounds");
    render();
  });

  $("#new-tournament-btn").addEventListener("click", () => {
    if (!confirm("Start a new tournament? This clears players, rounds, and scores.")) return;
    state = blankState();
    save();
    showScreen("setup");
    render();
  });

  $$(".tab").forEach((t) => {
    t.addEventListener("click", () => {
      showScreen(t.dataset.screen);
      save();
    });
  });

  /* ---------- Boot ---------- */
  render();
})();
