# Share Link

## Overview

The share link encodes a whole game (starting position + every move played + designated winner, plus the AI thinking time when non-default) into GET parameters of the URL. Whoever opens the link lands directly in that game's current state and can continue, undo, or review — exactly as if the game had been played in their own browser. In setup mode the counterpart button, **Share position**, carries only the setup and configuration; the game starts on open.

## Background

This tool's typical scenarios often call for handing a position to someone else: asking a friend about an endgame you are studying, teachers assigning analysis exercises, creators sharing a setup their audience can reproduce. In v0.1.0 the game lived only in React state — a refresh discarded it and there was no way to transfer a game to another browser.

## Problem

Three common approaches to cramming a position into a URL all have traps:

- Encode only the **current position's FEN** — shortest link, but the recipient gets no move history: undo, redo, and review all break (they are built on the move list), and "reset from current position" would fossilize the sharer's exploration as a new starting point.
- Encode **SAN move text** — human-readable, but SAN contains `#` (a URL reserved character that truncates the query), `+`, `=Q`, and friends, all needing escapes that destroy the readability anyway.
- A **backend short-link service** — contradicts this project's static-only, no-server, no-tracking premise.

## Goals

- A self-contained, purely client-side link that restores the full game with zero recipient effort.
- Preserve full undo/redo/review capability, which requires carrying the starting position plus the move-by-move history.
- Fail safely on malformed or forged links; never enter a game from an illegal state.
- Add no network requests and no storage keys.

## Non-Goals

This feature deliberately does not:

- Provide online sync or multiplayer — a link is a snapshot, not a session; both sides progress on their own copies.
- Support annotations or variation trees.
- Sign or tamper-proof the link — links are client-assembled by design, and a recipient tweaking parameters to study a different position is a feature, not a vulnerability.

## Solution Overview

A new pure-function module, `app/lib/share-url.ts`, owns four parameters:

| Param | Meaning | Default |
| --- | --- | --- |
| `fen` | Starting position (turn and castling included, matching the game-start snapshot encoding) | required |
| `m` | UCI move list, comma-separated (`e2e4,e7e5,a7a8q`) | omitted when empty |
| `w` | Designated winner, `w`/`b` | `w` |
| `mt` | AI thinking time in ms | omitted when equal to the 1200 default |

Moves use **UCI** rather than SAN: the alphabet is only `[a-h1-8qrbn]` — no escaping needed, URL-safe and shorter. On mount, `page.tsx` parses the parameters and rebuilds the game: `new Chess(fen)` → the same validation used by the start button (`validatePosition`: kings, pawn ranks, check states) → replay each UCI move (promotion from the 5th character, defaulting to `q`, matching how engine moves are applied). Any failed step fails the whole restore.

- **Success**: `startingPositionRef`, `chessRef`, the move list, and undo/redo/review are all in place; the game enters the playing state directly, and if it is the engine's turn it starts thinking as usual. The URL parameters **stay** in the address bar — refreshing restores the same game, and the address bar is itself a shareable link.
- **Failure**: `history.replaceState` clears the parameters; the app returns to the default setup with an "invalid share link" message.

Sharing reuses the same encoding path: the playing-state **Share game** button takes the FEN from `startingPositionRef` and each UCI from `chess.history({verbose:true})`; the setup-state **Share position** button takes the FEN from the current board with no moves. Copying goes through `navigator.clipboard`, falling back to a temporary textarea + `execCommand` on non-secure contexts (e.g. LAN http).

## Detailed Behavior

- Both modes expose their button once the position is valid; the status line reports the copy result and suggests manual address-bar copying on failure.
- Browser-language detection re-derives the status message once after mount; the "Game restored from the shared link (N moves)" message survives that re-derivation via a restore-origin marker, which naturally expires once the game continues (move count changes).
- If the restored position has the engine to move, it starts thinking immediately; if the sharer's history ends with only engine-side moves, undo is correctly disabled (no human move to retract).
- Undo semantics match a local game exactly: retract the recipient's latest move plus the engine's reply; when the shared history ends with an engine move, the first undo retracts that reply together with the preceding human move.
- Shape validation (six-field FEN, UCI regex, `w`/`mt` ranges) lives in `share-url.ts` with dedicated tests; rules-level validation reuses the existing `validatePosition`, i.e. the same standard as the start button.

## User Experience

- The playing-state button sits at the top of the side panel's action group (visible in the same area on mobile); the setup-state button sits below "Start analysis"; both are disabled while validation fails.
- On open, the status line states the origin and move count ("Game restored from the shared link (3 moves) — continue or undo"); from then on the game behaves identically to a local one.
