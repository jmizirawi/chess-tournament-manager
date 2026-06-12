# ♟ Chess Tournament Manager

A small, dependency-free web app for running a **casual Swiss-system chess
tournament**. Everything runs in the browser — no server, no build step. Your
tournament is saved automatically in the browser's `localStorage`.

## Running it

Just open `index.html` in a browser. That's it.

To share it online, host the three files on any static host (e.g. GitHub Pages).

## Features

- **Add participants** with a name and a skill level (Beginner / Intermediate / Advanced).
- **Set the number of rounds.**
- **Round-1 pairing mode:**
  - **Random** — players are shuffled and paired.
  - **Seeded by skill** — players are ordered by level (Advanced → Beginner,
    shuffled within each level) and the top half is paired against the bottom
    half, spreading strong players apart.
- **Swiss pairings** for every round: from round 2 on, players are paired by
  current score, avoiding rematches where possible. An odd player out gets a
  **bye** (automatic point).
- **Record results** per board: White wins, Draw, or Black wins. Click a result
  again to clear it.
- **Live standings** sorted by points (Win = 1, Draw = 0.5, Loss = 0), with a
  win/draw/loss breakdown.
- **Reset Scores** — clears all results and regenerates pairings while keeping
  the players and number of rounds.
- **New Tournament** — clears everything.

## Notes on skill levels

Skill levels only influence **round-1 seeding**. They have no effect on scoring
or on pairings in later rounds, which are driven entirely by results.

## Files

| File | Purpose |
|------|---------|
| `index.html` | App shell and screen markup |
| `styles.css` | Styling and layout |
| `app.js` | State, Swiss pairing, scoring, persistence |
