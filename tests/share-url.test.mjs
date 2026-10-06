// 分享链接（share-url.ts）测试套件
// 覆盖：URL 参数构建/解析的往返一致性、参数缺省与覆盖行为、
// 形状校验对非法输入的拒绝，以及与 chess.js 配合的真实对局重放。
import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import {
  buildShareUrl,
  isWellFormedFen,
  moveToUci,
  parseSharedGame,
  DEFAULT_MOVE_TIME,
} from "../app/lib/share-url.ts";

const BASE = "https://petrel2015.github.io/chess-reversal-lab/";
const ENDGAME_FEN = "4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1";

test("build → parse 往返保留局面、着法、获胜方与思考时间", () => {
  const url = buildShareUrl(BASE, {
    fen: ENDGAME_FEN,
    uciMoves: ["e5e6", "d6d5", "e6e7"],
    winner: "w",
    moveTime: 1800,
  });
  const parsed = parseSharedGame(new URL(url).search);
  assert.deepEqual(parsed, {
    fen: ENDGAME_FEN,
    uciMoves: ["e5e6", "d6d5", "e6e7"],
    winner: "w",
    moveTime: 1800,
  });
});

test("默认思考时间与空着法列表不产生多余参数", () => {
  const url = new URL(buildShareUrl(BASE, { fen: ENDGAME_FEN, uciMoves: [], winner: "b", moveTime: DEFAULT_MOVE_TIME }));
  assert.equal(url.searchParams.get("mt"), null);
  assert.equal(url.searchParams.get("m"), null);
  assert.equal(url.searchParams.get("fen"), ENDGAME_FEN);
  assert.equal(url.searchParams.get("w"), "b");
});

test("构建时覆盖旧的同名分享参数，不会叠加两局", () => {
  const stale = `${BASE}?fen=9/9/9/9/9/9/9/9%20w%20-%20-%200%201&m=e2e4&w=b`;
  const url = new URL(buildShareUrl(stale, { fen: ENDGAME_FEN, uciMoves: ["e5e6"], winner: "w", moveTime: DEFAULT_MOVE_TIME }));
  assert.equal(url.searchParams.getAll("fen").length, 1);
  assert.equal(url.searchParams.get("m"), "e5e6");
  assert.equal(url.searchParams.get("w"), "w");
});

test("UCI 着法不含需要转义的字 符，地址栏所见即所得", () => {
  const chess = new Chess();
  chess.move("e4");
  const uci = moveToUci(chess.history({ verbose: true })[0]);
  assert.equal(uci, "e2e4");
  assert.match(uci, /^[a-h][1-8][a-h][1-8][qrbn]?$/);
});

test("缺省参数回退：w 缺省为白方，mt 缺省为默认值", () => {
  const parsed = parseSharedGame(`?fen=${encodeURIComponent(ENDGAME_FEN)}`);
  assert.equal(parsed.winner, "w");
  assert.equal(parsed.moveTime, DEFAULT_MOVE_TIME);
  assert.deepEqual(parsed.uciMoves, []);
});

test("非法输入一律返回 null", () => {
  const cases = [
    "", // 没有 fen
    "?fen=not-a-fen",
    "?fen=4k3/8/8/8/8/8/8/4K3%20w%20-%200%201", // 只有 5 段
    `?fen=${encodeURIComponent(ENDGAME_FEN)}&m=e2e9`, // 9 不是行
    `?fen=${encodeURIComponent(ENDGAME_FEN)}&m=e2e4;e7e5`, // 分隔符不对
    `?fen=${encodeURIComponent(ENDGAME_FEN)}&w=x`, // 获胜方只能是 w/b
    `?fen=${encodeURIComponent(ENDGAME_FEN)}&mt=50`, // 低于下限
    `?fen=${encodeURIComponent(ENDGAME_FEN)}&mt=abc`,
  ];
  for (const search of cases) {
    assert.equal(parseSharedGame(search), null, `应拒绝：${search}`);
  }
});

test("isWellFormedFen 接受合法 FEN、拒绝坏易位权与坏过路兵位", () => {
  assert.ok(isWellFormedFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"));
  assert.ok(isWellFormedFen("4k3/8/8/8/8/8/8/4K3 b - e3 0 1"));
  assert.equal(isWellFormedFen("4k3/8/8/8/8/8/8/4K3 w KQkx - 0 1"), false);
  assert.equal(isWellFormedFen("4k3/8/8/8/8/8/8/4K3 w - e4 0 1"), false);
  assert.equal(isWellFormedFen("4k3/8/8/8/8/8/8 w - - 0 1"), false); // 7 排
  assert.equal(isWellFormedFen("4k3/8/8/8/8/8/8/4K3 w - - 0 0"), false); // 全局步数为 0
});

test("真实对局：构建链接后解析重放，终点局面与原局一致", () => {
  // 白兵升变叫将、黑王避将、白后跟进——含升变与将军的短序列
  const start = new Chess("4k3/P7/8/8/8/8/7p/4K3 w - - 0 1");
  const chess = new Chess("4k3/P7/8/8/8/8/7p/4K3 w - - 0 1");
  const moves = ["a8=Q", "Ke7", "Qa7"];
  for (const san of moves) chess.move(san);

  const uciMoves = chess.history({ verbose: true }).map(moveToUci);
  const search = new URL(
    buildShareUrl(BASE, { fen: start.fen(), uciMoves, winner: "w", moveTime: DEFAULT_MOVE_TIME }),
  ).search;
  const parsed = parseSharedGame(search);
  assert.ok(parsed);

  const replay = new Chess(parsed.fen);
  for (const uci of parsed.uciMoves) {
    replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
  }
  assert.equal(replay.fen(), chess.fen());
  assert.equal(parsed.uciMoves[0], "a7a8q"); // 升变着法携带升变子
});

test("含易位的对局重放后保留易位权并在接收方继续可走", () => {
  const start = "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1";
  const chess = new Chess(start);
  chess.move("O-O");
  const uciMoves = chess.history({ verbose: true }).map(moveToUci);
  assert.equal(uciMoves[0], "e1g1");

  const parsed = parseSharedGame(
    new URL(buildShareUrl(BASE, { fen: start, uciMoves, winner: "b", moveTime: DEFAULT_MOVE_TIME })).search,
  );
  const replay = new Chess(parsed.fen);
  for (const uci of parsed.uciMoves) {
    replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
  }
  assert.ok(replay.get("f1")); // 王已易位到 g1、车到 f1
  assert.equal(replay.turn(), "b");
});
