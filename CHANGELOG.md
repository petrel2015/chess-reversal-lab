# Changelog

All notable, user-visible changes to this project are documented here.
Format inspired by [Keep a Changelog](https://keepachangelog.com/); versions are plain milestone markers at this stage. The Chinese counterpart lives in [CHANGELOG.zh.md](./CHANGELOG.zh.md).

> 早期开发（2026-07-27 首次公开发布前后的细粒度提交）没有打标签或发布 Release，
> 因此只保留一个汇总的初始版本条目；更细的历史请查阅 Git 提交记录。

## [Unreleased]

- Show win chances before collapsible material. Add opt-in automatic AI replies with a choice of human side; switching off, undoing or reviewing cancels and pauses automatic replies.

- Prevent IME confirmation Enter from sending coach messages. Keep the address bar synchronized with setup, moves, undo and redo for direct URL sharing; historical review preserves the live game URL.

### 2026-10-05 · Responsive workspace and coach interactions

- Keep AI moves, undo/redo, review and sharing below the board; hide the hero during play and add a return-to-live control.
- Use natural scrolling and collapsible evaluation on narrow screens, with a collapsible coach and focused chat using the visual viewport. Wide screens offer a resizable side coach.
- Label coach replies with their move context, allow stopping and retrying, and retain only the latest queued automatic review. Share feedback is transient with expandable links.


### 2026-10-04 · Manual and single-step AI play

- Replaces fixed-side automatic play: manually play either side or click AI move for exactly one move by the current side. Starting, restoring links and redoing never trigger a search automatically.
- Undo/redo now operate on one ply, including AI moves. Undo, review and setup changes cancel pending searches and reject stale results.
- Share is prominent above the board on desktop and mobile, with a copyable fallback field. Sharing preserves the complete starting FEN.
- Coach attribution follows the actual move source (unknown for imported history); evaluation uses White's perspective.

Earlier entries below preserve history; fixed-side play and full-turn undo are superseded by this update.


### Added

- Shareable game links: a "Share game" button encodes the whole game (starting position FEN + every move played as UCI + designated winner, plus AI thinking time when non-default) into URL GET parameters and copies the link — fully client-side, no server. Whoever opens the link lands directly in that game: they can continue playing, undo, redo, or review, exactly as if it had been played locally; if it is the engine's turn, it starts thinking immediately. In setup mode a "Share position" button shares the current arrangement with no moves. Malformed parameters or an illegal position fail safely: parameters are cleared, the app returns to the default setup with a notice. Link parameters stay in the address bar, so refreshing restores the same game. Design notes in `docs/en/features/share-link.md`.

- Mobile in-game redesign (≤680px): once the simulation starts, the pre-game configuration (designated winner / first mover / AI time / layout) collapses into a summary bar above the board; tapping "Reconfigure" opens a menu (reset to starting setup / edit from current position) — the only way back to editing. The AI coach no longer covers the board with a full-screen drawer: it becomes a persistent chat pane under the board that fills the remaining height, scrolls its messages internally and stays pinned to the latest Q&A; the topbar button collapses it (the dashboard then shows the full material breakdown again) and auto-briefs keep running in the background. The in-game screen is viewport-locked: the board height is fixed (≈1/3 of the viewport, min 230px, max 340px, sized via container queries) and never reacts to chat content; undo / redo / review merge into one row of four buttons, and the move list becomes a single auto-scrolling horizontal strip. Design comps live in `docs/mockups/mobile-coach/`.
- Mobile setup-phase ordering: the board and presets move above the configuration card, the marketing hero is hidden on phones in all phases, and short landscape windows (height <500px) fall back to the previous scrolling layout with the drawer coach.
- AI coach drawer: a topbar entry opens a right-side slide-in drawer for asking an LLM "why was this move played" in natural language. Users configure their own OpenAI-compatible service in-page (Base URL / API key / model, stored only in the browser's localStorage; requests go directly to the provider with no server relay). Every question automatically carries the full context of the currently viewed position (FEN, complete move list, last-move attribution, Stockfish evaluation, review position), with quick-question chips (explain last move / evaluate position / what should I play) and an opt-in per-move auto-brief toggle (off by default).
- Docked coach panel: on wide screens (≥1240px) the coach becomes a third workspace column beside the board — no backdrop, so you can chat while playing; the conversation persists across open/close. Narrow screens keep the slide-in drawer.
- Streaming replies with visible thinking: chat now uses SSE streaming; reasoning models (GLM / DeepSeek R series etc.) surface `reasoning_content` as a collapsible "Thought for Ns" row with a live scrolling marquee while thinking — click to expand the full chain of thought. The answer renders incrementally as it streams.
- Markdown rendering for coach replies (bold, lists, tables, inline code via GFM plus single-newline line breaks), so `**xx**` no longer shows as literal asterisks.
- Serialized request queue: auto-briefs and manual questions run one at a time instead of aborting each other.
- "Test connection" button in the settings form: sends a minimal request using the current draft values — shows ✓ on success or the specific failure reason (invalid key / bad endpoint / rate limit / network or CORS) without needing to save first.
- Zhipu GLM Coding Plan compatibility: reasoning models (GLM-5.3-FlashX etc.) fall back to `reasoning_content` when `content` is empty; "test connection" treats HTTP 200 with a valid shape as connected (reasoning models may return empty content under a small `max_tokens`); an OpenAI Response-protocol endpoint (e.g. Zhipu `/api/v1`) gets a targeted fix-the-URL hint; unreadable responses now carry a raw snippet for debugging.

### Changed

- Adjustable mobile board height: a "Board size" slider under the board drags between the 230px minimum and the 340px maximum (shrink it to focus on the AI coach, grow it to focus on playing); the choice persists in this browser and defaults to roughly one third of the viewport height.
- Default coach provider is now Zhipu GLM: Base URL prefilled as `https://open.bigmodel.cn/api/coding/paas/v4` (Zhipu Coding Plan) with default model `glm-5.3-flashx`; existing configurations are untouched — just paste an API key to start.
- Auto-brief rules: instead of "only while the drawer is open, engine moves only", every move by either side now gets a brief, running in the background even when the panel is closed (briefs accumulate in the conversation); the toggle label and hint were updated accordingly.

### Fixed

- The AI coach no longer shows its thinking process as the answer: when a reasoning model spends the whole output budget on reasoning and returns an empty body, the request is retried once with a larger budget; if the retry is still empty, a clear error is shown instead of rendering the raw thinking stream as the brief/answer.
- AI coach: the "AI is not configured yet" empty-state card kept showing after saving settings even though the configuration had actually applied; it now swaps to the conversation hint once configured.
- A failing settings write to the browser's storage (e.g. private mode) is no longer silent — an explicit warning explains the settings will be lost on reload.

## [0.1.0] - 2026-08-27

Initial public release. First published on 2026-07-27; this entry describes the complete current v0.1.0 feature set as deployed at <https://petrel2015.github.io/chess-reversal-lab/>.

### Added

- Custom endgame setup: tap-or-drag piece placement from per-color trays with piece-count limits, square-to-square moves and swaps, return-to-tray, empty-board and standard-opening presets.
- Live legality validation: exactly one king per side, no adjacent kings, pawns restricted from first/eighth rank, no mutually-in-check or wrong-side-in-check states.
- Scenario configuration: designate the winning side (Stockfish takes it), choose the first mover, adjust AI thinking time (0.4–3.0 s slider, default 1.2 s).
- Engine-driven play: Stockfish 17.1 single-threaded WASM in a page-lifetime Web Worker speaking UCI; stale-search guarding so responses to outdated positions are discarded safely.
- Full-turn undo/redo: undoing removes your move and the engine's reply; redo replays them, triggering a fresh engine answer when due.
- Non-destructive move review: step through any earlier ply without altering the live game; board interaction is blocked with guidance while reviewing.
- Position insights dashboard: per-side piece tallies, material delta, win-chance estimate bar whose source switches between material estimate, engine evaluation, reviewed ply, and final result.
- Automatic ending detection: checkmate, stalemate, threefold repetition, insufficient material, fifty-move rule.
- Board view flip (display only), mobile-responsive layout down to narrow phones, iPhone home-screen/PWA install metadata.
- Bilingual interface (简体中文 / English) with browser-language detection, manual toggle persisted in `localStorage`, and hydration-safe SSR default.
- Donate footer: Alipay QR modal on desktop, `alipays://` scheme attempt with modal fallback on mobile, WeChat QR modal.

### Fixed

- Engine reliability: hold changing callbacks in refs so the Stockfish Worker is created once per page; recreating it mid-WASM-compilation previously left the engine stuck in "loading".

[Unreleased]: https://github.com/petrel2015/chess-reversal-lab/compare/main...HEAD
