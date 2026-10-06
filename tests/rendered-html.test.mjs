import assert from "node:assert/strict";
import { access, readFile, readdir, stat } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("renders the position lab shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>逆转棋局 · AI 国际象棋推演<\/title>/);
  assert.match(html, /<meta name="application-name" content="逆转棋局"\/>/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes"\/>/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="逆转棋局"\/>/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"\/>/);
  assert.match(html, /<meta name="theme-color" content="#0c0e0c"\/>/);
  assert.match(html, /<link rel="manifest" href="[^"]*site\.webmanifest"\/>/);
  assert.match(html, /<link rel="apple-touch-icon" href="[^"]*apple-touch-icon\.png" sizes="180x180" type="image\/png"\/>/);
  assert.match(html, /摆下残局/);
  assert.match(html, /Stockfish 17\.1/);
  assert.match(html, /已加载标准开局，可直接开始或继续调整/);
  assert.match(html, /基础合法性检查已通过/);
  assert.match(html, /aria-label="a8 黑车"/);
  assert.match(html, /aria-label="e1 白王"/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/);
  assert.match(html, /请作者喝杯咖啡/);
  assert.doesNotMatch(html, /alipays:\/\//);
});

test("renders the AI coach entry in the topbar shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  const html = await response.text();
  // 入口按钮随首屏 SSR 输出；抽屉本体在打开后才渲染
  assert.match(html, /class="coach-entry"[^>]*aria-label="打开 AI 教练"/);
  assert.match(html, /🧠 AI 教练/);
  assert.doesNotMatch(html, /coach-overlay/, "抽屉初始应保持关闭");
});

test("ships installable iPhone and PWA metadata with correctly sized icons", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../public/site.webmanifest", import.meta.url), "utf8"),
  );

  assert.equal(manifest.name, "逆转棋局 · AI 残局推演");
  assert.equal(manifest.short_name, "逆转棋局");
  assert.equal(manifest.id, "./");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, "#0c0e0c");
  assert.equal(manifest.theme_color, "#0c0e0c");
  assert.deepEqual(
    manifest.icons.map(({ src, sizes, purpose }) => ({ src, sizes, purpose })),
    [
      { src: "icon-192.png", sizes: "192x192", purpose: "any maskable" },
      { src: "icon-512.png", sizes: "512x512", purpose: "any maskable" },
    ],
  );

  const pngSize = async (relativePath) => {
    const bytes = await readFile(new URL(relativePath, import.meta.url));
    assert.ok(bytes.length > 10_000, `${relativePath} should contain a detailed icon`);
    assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG");
    return {
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
  };

  assert.deepEqual(await pngSize("../public/apple-touch-icon.png"), { width: 180, height: 180 });
  assert.deepEqual(await pngSize("../public/icon-192.png"), { width: 192, height: 192 });
  assert.deepEqual(await pngSize("../public/icon-512.png"), { width: 512, height: 512 });
});

test("ships the browser engine and removes starter assets", async () => {
  const [worker, wasm] = await Promise.all([
    stat(new URL("../public/engine/stockfish.js", import.meta.url)),
    stat(new URL("../public/engine/stockfish.wasm", import.meta.url)),
  ]);
  assert.ok(worker.size > 10_000);
  assert.ok(wasm.size > 1_000_000);
  const socialPreview = await stat(new URL("../public/og.png", import.meta.url));
  assert.ok(socialPreview.size > 100_000);
  // 赞赏二维码由浏览器端实时生成，不允许仓库内出现静态二维码图片
  await assert.rejects(access(new URL("../public/donate", import.meta.url)));
  await assert.rejects(access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)));

  const [page, css, packageJson, pieces, pagesWorkflow, useEngineSrc, pieceArtSrc, pieceTraySrc, positionDashboardSrc, chessBoardSrc, i18nSrc] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readdir(new URL("../public/chess-pieces/", import.meta.url)),
    readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/use-engine.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/piece-art.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/piece-tray.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/position-dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/chess-board.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/i18n.tsx", import.meta.url), "utf8"),
  ]);
  const response = await render();
  const html = await response.text();
  // i18n: both locale dictionaries and browser-language detection must exist,
  // and the shared copy the SSR shell relies on must still be defined (in zh).
  assert.match(i18nSrc, /export function detectLocale/);
  assert.match(i18nSrc, /const zh: Record<string, string>/);
  assert.match(i18nSrc, /const en: Record<string, string>/);
  assert.match(i18nSrc, /"msg.loadedStandard": "已加载标准开局，可直接开始或继续调整"/);
  assert.match(i18nSrc, /"validate.ok": "基础合法性检查已通过"/);
  assert.match(useEngineSrc, /new Worker\(`\$\{basePath\}\/engine\/stockfish\.js`\)/);
  assert.match(page, /new Chess\(boardToFen\(board, turn, isStandardSetup \? "KQkq" : "-"\)\)/);
  assert.match(pieceArtSrc, /chess-pieces\/w-k\.png/);
  assert.doesNotMatch(page, /[♔♕♖♗♘♙♚♛♜♝♞♟]/);
  assert.match(css, /grid-template-rows:\s*repeat\(8,\s*minmax\(0,\s*1fr\)\)/);
  assert.deepEqual(pieces.sort(), [
    "b-b.png", "b-k.png", "b-n.png", "b-p.png", "b-q.png", "b-r.png",
    "w-b.png", "w-k.png", "w-n.png", "w-p.png", "w-q.png", "w-r.png",
  ]);
  assert.match(pagesWorkflow, /actions\/deploy-pages@v4/);
  assert.match(page, /const moveSetupPiece =/);
  assert.match(page, /const returnPieceToTray =/);
  assert.match(page, /const legalTargets =/);
  assert.match(page, /\.moves\(\{ square: selectedSquare, verbose: true \}\)/);
  assert.match(i18nSrc, /兵不能后退/);
  assert.match(page, /t\("flip.aria"\)/);
  assert.match(page, /t\("flip.label"\)/);
  assert.match(page, /className="flip-side-piece"/);
  assert.doesNotMatch(page, /className="flip-color/);
  assert.doesNotMatch(page, /className="icon-button"/);
  assert.match(page, /const loadStandardPosition =/);
  assert.match(page, /useState<BoardMap>\(\(\) => chessToBoard\(new Chess\(\)\)\)/);
  assert.match(page, /useState\(true\)/);
  assert.match(page, /setBoard\(chessToBoard\(new Chess\(\)\)\)/);
  assert.match(page, /isStandardSetup \? "KQkq" : "-"/);
  assert.match(page, /t\("preset.standard"\)/);
  assert.match(page, /t\("preset.empty"\)/);
  assert.match(page, /t\("preset.title"\)/);
  assert.ok(
    html.indexOf('class="setup-presets"') < html.indexOf('class="board-wrap"'),
    "board presets should appear above the board",
  );
  assert.match(page, /const topTrayColor: Color = isFlipped \? "w" : "b"/);
  assert.match(page, /const bottomTrayColor: Color = isFlipped \? "b" : "w"/);
  assert.match(html, /class="board-piece-tray top/);
  assert.match(html, /class="board-piece-tray bottom/);
  assert.doesNotMatch(page, /className=\{`piece-panel/);
  assert.match(css, /\.board-piece-tray \.piece-grid/);
  assert.match(css, /\.setup-presets\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.board-preset-bar \.setup-presets > button\s*\{[\s\S]*?height:\s*42px/);
  assert.match(html, /双方子力与胜率/);
  assert.match(page, /t\("chance.engine"\)/);
  assert.match(html, /胜率估计/);
  assert.match(page, /const materialDelta = useMemo/);
  assert.match(page, /b: whiteLead === 0 \? 0 : -whiteLead/);
  assert.match(positionDashboardSrc, /t\("dash.materialDelta", \{ value: formatMaterialDelta\(materialDelta\[color\]\) \}\)/);
  assert.match(html, /class="position-dashboard control-dashboard"/);
  assert.match(html, /class="position-dashboard board-dashboard"/);
  assert.match(css, /\.board-dashboard\s*\{[\s\S]*?display:\s*none/);
  assert.ok(
    page.indexOf('className="control-panel"') < page.indexOf('className="selection-toolbar"'),
    "selected-piece controls should live in the right control panel",
  );
  assert.match(page, /const undoLastTurn =/);
  assert.match(page, /const redoLastTurn =/);
  assert.match(page, /const reviewPreviousMove =/);
  assert.match(page, /const reviewNextMove =/);
  // 复盘重建的 memo（board + FEN + 轮走方同源派生），displayBoard 仍是其派生视图
  assert.match(page, /const displayState = useMemo/);
  assert.match(page, /const displayBoard = displayState\.board;/);
  assert.match(page, /disabled=\{!canRedo\}/);
  assert.match(page, /disabled=\{!canReviewBack\}/);
  assert.match(page, /disabled=\{!canReviewForward\}/);
  assert.match(page, /className="history-icon" aria-hidden="true">↶/);
  assert.match(page, /className="history-icon" aria-hidden="true">↷/);
  assert.match(page, /t\("action.undo"\)/);
  assert.match(page, /t\("action.redo"\)/);
  assert.match(page, /t\("action.review"\)/);
  assert.match(page, /t\("action.prev"\)/);
  assert.match(page, /t\("action.next"\)/);
  assert.match(page, /t\("review.idle"\)/);
  assert.match(page, /t\("action.resetSetup"\)/);
  assert.match(page, /const editFromCurrentPosition =/);
  assert.match(page, /const currentBoard = currentChess \? chessToBoard\(currentChess\) : board/);
  assert.match(page, /const nextTurn = currentChess\?\.turn\(\) \?\? turn/);
  assert.match(page, /setBoard\(cloneBoard\(currentBoard\)\)/);
  assert.match(page, /setTurn\(nextTurn\)/);
  assert.match(page, /setIsStandardSetup\(false\)/);
  assert.match(page, /t\("msg.setCurrentStart"\)/);
  // 3 处入口：对局面板、棋盘操作区、移动端摘要条「重新配置」菜单
  assert.equal(page.match(/t\("action.resetFromCurrent"\)/g)?.length, 3);
  assert.match(page, /startingPositionRef/);
  assert.match(useEngineSrc, /activeSearchFenRef/);
  assert.match(page, /t\("select.return"\)/);
  assert.match(pieceTraySrc, /className="tray-return-target"/);
  assert.match(pieceTraySrc, /t\("tray.returnHint"\)/);
  assert.match(page, /returnPieceToTray\(selectedSquare\)/);
  assert.match(css, /\.tray-return-target\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*0/);
  assert.match(page, /control-panel \$\{phase\}/);
  assert.match(page, /className="setup-config"/);
  assert.match(css, /\.control-panel\.setup\s*\{[^}]*order:\s*2/);
  assert.match(css, /\.control-panel\.playing,[\s\S]*?\.control-panel\.over\s*\{[^}]*order:\s*3/);
  assert.match(css, /\.control-dashboard\s*\{\s*display:\s*none/);
  assert.match(css, /\.board-dashboard\s*\{[\s\S]*?display:\s*block/);
  // 移动端推演态：配置折叠为摘要条、教练聊天面板与棋盘共存（棋盘高度固定）、视口锁定
  assert.match(page, /data-phase=\{phase\}/);
  assert.match(page, /className="config-summary-bar"/);
  assert.match(page, /t\("summary.reconfig"\)/);
  assert.match(page, /coach-open/);
  assert.match(css, /\.config-summary-bar\s*\{\s*display:\s*none/);
  assert.match(css, /\.coach-panel\[data-mode="pane"\]\.open/);
  // 棋盘高度必须是 230–340px 的 clamp；现在经由 --board-user-height 变量
  // （滑杆值）注入，clamp 是其回退默认值，两种写法都算满足
  assert.match(css, /clamp\(230px,\s*33dvh,\s*340px\)/);
  assert.match(page, /className="board-resize"/);
  assert.match(css, /@media \(max-width: 680px\) and \(min-height: 500px\)/);
  assert.match(chessBoardSrc, /application\/board-square/);
  assert.match(pieceTraySrc, /application\/board-square/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});

test("mobile layout stays within viewport and keeps touch targets usable", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  // Mobile tray/piece grids must shrink instead of pinning a 40px+ min column.
  const mobileBlock = css.match(/@media \(max-width: 680px\)\s*\{([\s\S]*?)\n\}\n/);
  assert.ok(mobileBlock, "680px mobile block should exist");
  const mobile = mobileBlock[1];
  assert.doesNotMatch(
    mobile,
    /\.board-piece-tray \.piece-grid\s*\{[\s\S]*?minmax\(4[0-9]px/,
    "mobile tray piece-grid must not pin a 40px+ min column",
  );
  assert.match(
    mobile,
    /\.board-piece-tray \.piece-grid\s*\{[\s\S]*?minmax\(0,\s*1fr\)/,
    "mobile tray piece-grid must shrink with minmax(0, 1fr)",
  );
  assert.match(
    mobile,
    /\.piece-grid\s*\{[\s\S]*?minmax\(0,\s*1fr\)/,
    "mobile piece-grid must shrink with minmax(0, 1fr)",
  );

  // Horizontal overflow is clamped at the root on mobile.
  assert.match(mobile, /html, body\s*\{[\s\S]*?overflow-x:\s*hidden/);
  assert.match(mobile, /\.app-shell\s*\{[\s\S]*?overflow-x:\s*hidden/);
  assert.match(mobile, /\.app-shell\s*\{[\s\S]*?max-width:\s*100vw/);
  assert.match(mobile, /\.workspace\s*\{[\s\S]*?overflow-x:\s*hidden/);
  assert.match(mobile, /\.board-column\s*\{[\s\S]*?overflow-x:\s*hidden/);

  // Compact setup: decorative english labels and hint copy hidden on mobile.
  assert.match(mobile, /\.eyebrow\s*\{\s*display:\s*none/);
  assert.match(mobile, /\.control-panel \.tiny-label\s*\{\s*display:\s*none/);
  assert.match(mobile, /\.setup-config fieldset > p\s*\{\s*display:\s*none/);
  assert.match(mobile, /\.chance-note\s*\{\s*display:\s*none/);
  assert.match(mobile, /\.control-panel\.setup \.edit-hint-card\s*\{[\s\S]*?display:\s*none/);

  // Setup order preserved: setup config above board, dashboard moved down; playing keeps board first.
  assert.match(mobile, /\.control-panel\.setup\s*\{[\s\S]*?order:\s*1/);
  assert.match(mobile, /\.board-column\s*\{[\s\S]*?order:\s*2/);
  assert.match(mobile, /\.control-panel\.playing,[\s\S]*?order:\s*3/);
  assert.match(mobile, /\.turn-options\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2/);

  // Winner + turn still render two clear options each.
  assert.doesNotMatch(page, /name="winner"/);
  assert.match(page, /className="board-primary-actions"/);
  assert.match(page, /t\("action.aiStepFor",/);
  assert.match(page, /name="turn"[\s\S]*?name="turn"/);

  // AI think-time range, legality validation, and start button remain present.
  assert.match(page, /type="range"/);
  assert.match(page, /`validation \$\{setupError \? "warning" : "ok"\}`/);
  assert.match(page, /className="start-button"/);

  // Touch target floors (>= 40px) on mobile.
  assert.match(mobile, /\.segmented label\s*\{[\s\S]*?min-height:\s*4[0-9]px/);
  assert.match(mobile, /\.turn-options label > span\s*\{[\s\S]*?min-height:\s*4[0-9]px/);
  assert.match(mobile, /\.history-action-row > button[\s\S]*?min-height:\s*4[0-9]px/);
  assert.match(mobile, /\.position-reset-actions\.compact \.ghost-button\s*\{[\s\S]*?min-height:\s*4[0-9]px/);
  assert.match(mobile, /\.start-button\s*\{[\s\S]*?min-height:\s*4[0-9]px/);

  // 360px-class (390px breakpoint) still clamps and keeps targets >= 40px.
  const narrowBlock = css.match(/@media \(max-width: 390px\)\s*\{([\s\S]*?)\n\}\n/);
  assert.ok(narrowBlock, "390px narrow block should exist");
  const narrow = narrowBlock[1];
  assert.match(narrow, /\.app-shell\s*\{[\s\S]*?padding/);
  assert.match(narrow, /\.hero-copy\s*\{\s*display:\s*none/);
  assert.match(narrow, /\.control-panel\.setup \.control-heading\s*\{\s*display:\s*none/);
  assert.match(narrow, /\.tray-piece\s*\{[\s\S]*?min-height:\s*4[0-9]px/);
  assert.match(narrow, /\.segmented label\s*\{[\s\S]*?min-height:\s*4[0-9]px/);
  assert.match(narrow, /\.start-button\s*\{[\s\S]*?min-height:\s*4[0-9]px/);

  // Desktop layout structure preserved (no accidental clobber of base columns).
  assert.match(css, /\.workspace\s*\{[\s\S]*?grid-template-columns:\s*minmax\(560px, 1fr\) minmax\(275px, 0\.42fr\)/);
  assert.match(css, /\.board-piece-tray\s*\{[\s\S]*?grid-template-columns:\s*112px 1fr/);
  assert.match(css, /\.board-piece-tray \.piece-grid\s*\{[\s\S]*?minmax\(46px, 1fr\)/);

  // Flip button exposes an icon-only mode on the narrowest screens via a labelled span.
  assert.match(page, /className="flip-label"/);
  assert.match(narrow, /\.flip-label\s*\{\s*display:\s*none/);
});
