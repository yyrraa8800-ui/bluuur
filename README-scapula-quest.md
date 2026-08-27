# Scapula Quest

A single-file, offline-capable rehab adherence app for one physiotherapy patient, dressed up as a creature-collecting RPG. Everything lives in **`index.html`** — no build step, no backend, no dependencies (plain CSS was chosen over the Tailwind CDN; the only external asset is the "Press Start 2P" pixel font from Google Fonts, which degrades to monospace offline).

## The homage (and the legal line)

The game is a deep homage to classic creature-collecting RPGs built entirely from *mechanics and structure*, which aren't protectable: a Professor (Prof. Teres) welcomes you and offers a **choice of three starters** (Grass / Fire / Water-flavored lines — Scapling/Traptix/Rhombarion, Cindret/Flaretrap/Pyrothorax, Dribblet/Tidescale/Hydrolatus), retro typewriter dialog boxes with the blinking ▼, named Gym Leaders with taunts and victory lines, badges, evolutions, "It's super effective!", a Centre for recovery days, and a Dex. **No actual Pokémon names, characters, sprites, artwork, or the Poké Ball appear, and near-copies with "slight details changed" are deliberately avoided** — a recognizable copy of a protected character design is infringement regardless of renaming, and this is a publicly hosted page. All creatures and characters are original.

> This file is the app's README. The repo's own `README.MD` belongs to the unrelated project that lives on the default branch.

## Hosting

- **Dev / testing:** `https://raw.githack.com/<user>/<repo>/<branch>/index.html` — no caching, but rate-limited. Use while you're still editing.
- **Give the patient:** `https://rawcdn.githack.com/<user>/<repo>/<commit-sha>/index.html` — cached permanently at that commit SHA. Swap in a new SHA when you ship an update (their progress lives in the browser's localStorage, keyed per origin, so it survives updates served from the same host).

**Offline:** after first load the page needs no network at all (videos excepted — written cues cover that case). There's no service worker (a single-file app can't register one), so "offline" means: keep the tab open, or add to home screen on a browser that caches it. The rawcdn endpoint's permanent caching helps here.

## Progress & backups

- All state is in `localStorage` under `scapulaQuest.save` (`schemaVersion: 1`; corrupt saves fall back to a fresh state instead of crashing).
- **Trainer Card → Export JSON** downloads a readable save file; **Import** restores it. Export before clearing browser data, or to send progress to the physio.

## Editing the app (all in `index.html`, top of the `<script>`)

| Constant | What it is |
|---|---|
| `PHYSIO_CODE` | Unlocks the Physio view and verifies Gym Leader Battles. **Change it before sharing the link** (currently `SCAP2026`). |
| `VIDEOS` | One slot per exercise, **pre-filled with public YouTube demo videos** (each verified live + embeddable; the inline comment names title and channel). Swap any ID to use your own recording; set `id:"PASTE_ID_HERE"` to clear a slot back to the "video coming soon" state. Embeds use `youtube-nocookie.com` and load only when tapped. |
| `EXERCISES` | Name, move name, type, dose, cues, common-mistake line, and behaviour flags (`dropOnLight`, `tracksLoad`, `isRival`, `compound`, `verify`). |
| `PHASES` | The four routes: exercise lists, days/week, streak grace (`restAllowance`), badge, and Gym Leader Battle criteria + leader name/quote/victory line. |
| `STARTERS` | The three starter lines: names, flavor text, palettes (sprites are generated from shared stage geometry + per-line palette and head feature). |
| `MAINTENANCE` | The indefinite post-game circuit (2×/week). |
| `SAFETY` | Check-in thresholds, red-flag list, load-progression rule (≤3/10 for 2 consecutive sessions → suggest +5–10%). |
| `XP` | XP amounts and the level curve. |

## Safety behaviour (as built)

- Check-in blocks every session: pain 0–10, tingling y/n, >24 h soreness y/n.
- Pain ≤3 → full session. Pain 4–5 → light day offered (loaded work dropped, full XP). Pain ≥6 **or** tingling **or** >24 h soreness → forced recovery day with a "copy summary for your physio" button.
- Tingling on 2 consecutive check-ins → persistent "contact your physiotherapist" banner, not gated by any game mechanic; it clears only when the physio resolves the flag in the Physio view.
- Every exercise card has a "This hurts / tingling" button: logs, skips, no confirmation, no penalty — symptom-skips earn the same XP as completions (a deliberate choice so there is zero incentive to push through pain).
- Recovery days earn XP and **count toward the streak**; the first one explains that out loud. No loss-framing copy anywhere.
- Red-flag list shows at onboarding and stays reachable from the footer of every screen, unstyled by the game.
- Phase-3 compound lifts get a 24 h hold: the next day's app open asks about that specific lift.
- Shrug graduation test failing routes back to Route 3, plainly, and logs a flag.

## ⚠ Things the physio should verify (invented beyond the clinical plan)

Everything below is flagged `verify: true` in the config and shows a "cue wording pending physio check" chip in-app until you edit it:

1. **All cue text and "common mistakes" lines.** The clinical plan gave positions/doses (e.g. "arms ~135°, thumbs up", "elbows 45°, mid-range", "full depression at bottom, no shrug at top") — those are used verbatim, but the surrounding step-by-step wording is mine.
2. **The light-day drop list** ("top-tier loaded exercises"): Phase 2 drops prone horizontal extension w/ ER, prone ER at 90°, push-up plus, and the KB deadlift; Phase 3 drops all loaded compounds and keeps the warm-up accessories. Adjust `dropOnLight` per exercise if you'd cut differently.
3. **Phase 3's Gym Leader Battle criteria** — §3 defined battles for Phases 1, 2 and the graduation test, but not Phase 3. Placeholder criteria: trap bar from the floor with clean form, a symptom-free week across Route 3 lifts, landmine progressed to standing.
4. **Phase 4 session content** reuses the Phase 3 exercise list (the plan specifies only "progressive return to previous loads" plus the shrug test).
5. **Streak grace windows** (`restAllowance`): 1 quiet day in Phase 1, 2 in Phase 2, 3 in Phases 3–4, 4 in maintenance.
6. **The demo videos.** All 24 slots are filled with third-party public YouTube videos I selected by title/channel match — mostly physio/PT channels (MedBridge, POGO Physio, The Barbell Physio, PhysioExercise, etc.). **Watch each one before the patient does** — I verified they exist, are embeddable, and are titled as the right exercise, but not that their coaching matches your protocol. Two are approximate matches by design: the *backward rocking diagonal arm lift* slot uses a quadruped serratus lift-off demo (closest public equivalent), and the *median nerve slider* uses a general median nerve glide demo. Swap any you dislike in the `VIDEOS` block.

## High scores decision

Local-only personal bests, streak, and weekly XP (on the Trainer Card). A shared leaderboard was deliberately not built: it would need a backend, patient identifiers, and health-data handling. The save file is a single versioned JSON object, so a future shared layer can consume exports without any rewrite.
