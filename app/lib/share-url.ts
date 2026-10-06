import type { Color } from "chess.js";

// 分享链接把一整局（起始局面 + 行棋记录 + 指定获胜方 + AI 思考时间）编码进
// GET 参数，接收方打开后直接续下或悔棋。着法用 UCI（e2e4、e7e8q）而非 SAN：
// 只含 [a-h1-8qrbn]，天然 URL 安全；SAN 里的 # 会截断 query。

export const DEFAULT_MOVE_TIME = 1200;
export const MOVE_TIME_MIN = 400;
export const MOVE_TIME_MAX = 3000;

export type SharedGame = {
  fen: string;
  uciMoves: string[];
  winner: Color;
  moveTime: number;
};

const UCI_MOVE = /[a-h][1-8][a-h][1-8][qrbn]?/;
const UCI_LIST = new RegExp(`^${UCI_MOVE.source}(,${UCI_MOVE.source})*$`);

// FEN 形状校验：六段、棋盘段字符受限、轮走方与计数合法。
// 棋规层面（王、将军、兵的位置）由调用方用 chess.js + validatePosition 把关。
export function isWellFormedFen(fen: string): boolean {
  const fields = fen.trim().split(/\s+/);
  if (fields.length !== 6) return false;
  const [placement, turn, castling, enPassant, halfmove, fullmove] = fields;
  if (!/^(?:[pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8}$/.test(placement)) return false;
  if (placement.split("/").length !== 8) return false;
  if (turn !== "w" && turn !== "b") return false;
  // K?Q?k?q? 全可选导致空串也能匹配，空串单独拒绝
  if (castling === "" || !/^(?:-|K?Q?k?q?)$/.test(castling)) return false;
  if (enPassant === "" || !/^(?:-|[a-h][36])$/.test(enPassant)) return false;
  if (!/^\d+$/.test(halfmove) || !/^[1-9]\d*$/.test(fullmove)) return false;
  return true;
}

export function buildShareUrl(base: string, game: SharedGame): string {
  const url = new URL(base);
  const params = url.searchParams;
  // 覆盖旧的同名参数，避免把上一次分享的棋局叠进来
  ["fen", "m", "w", "mt"].forEach((key) => params.delete(key));
  params.set("fen", game.fen);
  if (game.uciMoves.length > 0) params.set("m", game.uciMoves.join(","));
  params.set("w", game.winner);
  if (game.moveTime !== DEFAULT_MOVE_TIME) params.set("mt", String(game.moveTime));
  return url.toString();
}

// 无法解析或形状非法时返回 null；调用方据此回退到默认摆棋模式。
export function parseSharedGame(search: string): SharedGame | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  const fen = params.get("fen")?.trim() ?? "";
  if (!fen || !isWellFormedFen(fen)) return null;

  const rawMoves = params.get("m")?.trim() ?? "";
  if (rawMoves && !UCI_LIST.test(rawMoves)) return null;
  const uciMoves = rawMoves ? rawMoves.split(",") : [];

  const winnerParam = params.get("w");
  if (winnerParam !== null && winnerParam !== "w" && winnerParam !== "b") return null;
  const winner: Color = winnerParam === "b" ? "b" : "w";

  const moveTimeParam = params.get("mt");
  let moveTime = DEFAULT_MOVE_TIME;
  if (moveTimeParam !== null) {
    const parsed = Number(moveTimeParam);
    if (!Number.isInteger(parsed) || parsed < MOVE_TIME_MIN || parsed > MOVE_TIME_MAX) return null;
    moveTime = parsed;
  }

  return { fen, uciMoves, winner, moveTime };
}

// chess.js 的 Move 没有 uci 字段，这里从 from/to/promotion 拼出标准 UCI。
export function moveToUci(move: { from: string; to: string; promotion?: string }): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}
