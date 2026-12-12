"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import {
  boardToFen,
  chessToBoard,
  cloneBoard,
  validatePosition,
  describeEnding,
  moveLabel,
  files,
  ranks,
  pieceOrder,
  pieceLimit,
  pieceValue,
  type Piece,
  type BoardMap,
} from "./lib/chess-utils";
import { useEngine, type EngineOutcome } from "./lib/use-engine";
import {
  buildShareUrl,
  moveToUci,
  parseSharedGame,
  type SharedGame,
} from "./lib/share-url";
import {
  colorKey,
  pieceKey,
  sideKey,
  translate,
  useI18n,
  type Locale,
  type TranslateFn,
} from "./lib/i18n";
import { PieceArt } from "./components/piece-art";
import { PieceTray } from "./components/piece-tray";
import { PositionDashboard, WinChanceBar } from "./components/position-dashboard";
import { ChessBoard } from "./components/chess-board";
import { DonateButton } from "./components/donate-button";
import { LanguageToggle } from "./components/language-toggle";
import { AiCoach, AiCoachEntry } from "./components/ai-coach";
import { useSetupSettings } from "./lib/use-setup-settings";
import { useMediaQuery } from "./lib/use-media-query";
import type { CoachSnapshot } from "./lib/coach-prompt";

type Phase = "setup" | "playing" | "over";
type StartingPosition = { board: BoardMap; turn: Color; isStandard: boolean; fen: string };
type PlayedMove = Move & { playedBy?: "human" | "engine" };

// 窄屏可手动缩小棋盘，两个阶段保持同一尺寸。
const BOARD_HEIGHT_MIN = 230;
const BOARD_HEIGHT_MAX = 340;
const BOARD_HEIGHT_KEY = "board.height";

const clampBoardHeight = (value: number) =>
  Math.min(BOARD_HEIGHT_MAX, Math.max(BOARD_HEIGHT_MIN, Math.round(value)));

export default function Home() {
  const { t, locale } = useI18n();
  const [board, setBoard] = useState<BoardMap>(() => chessToBoard(new Chess()));
  const [phase, setPhase] = useState<Phase>("setup");
  const settingUp = phase === "setup";
  const mobile = useMediaQuery("(max-width: 759px)");
  const landscapePhone = useMediaQuery("(max-width: 959px) and (max-height: 500px)");
  const mobileSetup = settingUp && (mobile || landscapePhone);
  const { settingsOpen, showSettings, closeSettings, entryRef, backRef } = useSetupSettings(mobileSetup);
  const [turn, setTurn] = useState<Color>("w");
  const [selectedPiece, setSelectedPiece] = useState<Piece | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const [moves, setMoves] = useState<PlayedMove[]>([]);
  const [redoTurns, setRedoTurns] = useState<PlayedMove[][]>([]);
  const [reviewPly, setReviewPly] = useState<number | null>(null);
  const [message, setMessage] = useState(() => translate("zh", "msg.loadedStandard"));
  const [urlReady, setUrlReady] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [sharedSnapshot, setSharedSnapshot] = useState<{ url: string; positionKey: string } | null>(null);
  const [autoReply, setAutoReply] = useState(false);
  const [humanSide, setHumanSide] = useState<Color>("w");
  // Remember history destinations too, so navigating or returning from review never replays an AI move.
  const autoSearchFenRef = useRef<string | null>(null);
  const [moveTime, setMoveTime] = useState(1200);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isStandardSetup, setIsStandardSetup] = useState(true);
  // AI 教练面板：宽屏停靠为工作区第三列，窄屏为抽屉；聊天记录常驻不随开合丢失
  const gameDialogRef = useRef<HTMLDialogElement>(null);
  const [coachAvailable, setCoachAvailable] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachWidth, setCoachWidth] = useState(380);
  const coachDocked = useMediaQuery("(min-width: 1240px), (min-width: 1024px) and (orientation: landscape)");
  const chessRef = useRef<Chess | null>(null);
  const startingPositionRef = useRef<StartingPosition | null>(null);
  const outcomeHandlerRef = useRef<(outcome: EngineOutcome) => void>(() => {});
  // 移动端推演态：着法横向条自动滚到最新一步
  const moveStripRef = useRef<HTMLOListElement | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [boardHeight, setBoardHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!shareFeedback) return;
    const timer = window.setTimeout(() => setShareFeedback(null), 3500);
    return () => window.clearTimeout(timer);
  }, [shareFeedback]);

  // Compare shareable state, not view state: selecting, flipping and reviewing
  // do not invalidate a link; editing, playing and changing settings do.
  const sharePositionKey = JSON.stringify({
    board: Object.entries(board).sort(([a], [b]) => a.localeCompare(b))
      .map(([square, piece]) => [square, piece.color, piece.type]),
    moves: moves.map((move) => [moveToUci(move), move.before, move.after]),
    turn,
    isStandardSetup,
    setup: phase === "setup",
    moveTime,
  });
  const shareLink = sharedSnapshot?.url ?? "";
  const shareExpired = sharedSnapshot !== null && sharedSnapshot.positionKey !== sharePositionKey;

  const dispatchOutcome = useCallback(
    (outcome: EngineOutcome) => outcomeHandlerRef.current(outcome),
    [],
  );

  const {
    engineState,
    evaluation,
    engineScoreWhite,
    searchScoreWhite,
    makeEngineMove,
    setEngineState,
    setEvaluation,
    setEngineScoreWhite,
    stopEngine,
  } = useEngine({
    chessRef,
    moveTime,
    locale,
    t,
    onOutcome: dispatchOutcome,
    onMessage: setMessage,
  });

  const handleEngineOutcome = useCallback(
    (outcome: EngineOutcome) => {
      const chess = chessRef.current;
      if (outcome.kind === "moved") {
        if (!chess) return;
        try {
          const { uci } = outcome;
          const move = chess.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci[4] || "q",
          });
          setRedoTurns([]);
          setReviewPly(null);
          setBoard(chessToBoard(chess));
          setLastMove({ from: move.from, to: move.to });
          setMoves((current) => [...current, Object.assign(move, { playedBy: "engine" as const })]);
          if (chess.isGameOver()) {
            setPhase("over");
            setMessage(describeEnding(chess, t));
          } else {
            setMessage("");
          }
        } catch {
          setEngineState("error");
          setMessage(t("msg.engineIllegal"));
        }
      }
    },
    [t, setEngineState],
  );
  useEffect(() => {
    outcomeHandlerRef.current = handleEngineOutcome;
  });

  useEffect(() => {
    const chess = chessRef.current;
    if (!autoReply || phase !== "playing" || reviewPly !== null || engineState !== "ready" || !chess || chess.isGameOver() || chess.turn() === humanSide) return;
    const fen = chess.fen();
    if (autoSearchFenRef.current === fen) return;
    autoSearchFenRef.current = fen;
    setSelectedSquare(null);
    makeEngineMove();
  }, [autoReply, humanSide, phase, reviewPly, engineState, moves, makeEngineMove]);

  // 用户当前正在看的局面（实时或复盘）：同一份重建 Chess 派生 board/FEN/轮走方，
  // board 供棋盘渲染，FEN 与轮走方供 AI 教练快照使用
  const displayState = useMemo(() => {
    if (reviewPly === null || phase === "setup") {
      const chess = chessRef.current;
      return {
        board,
        fen: chess ? chess.fen() : boardToFen(board, turn),
        turnToMove: chess ? chess.turn() : turn,
        checkmate: phase === "over" && chess?.isCheckmate(),
      };
    }
    const starting = startingPositionRef.current;
    if (!starting) {
      return {
        board,
        fen: boardToFen(board, turn),
        turnToMove: turn,
      };
    }
    try {
      const reviewChess = new Chess(
        starting.fen,
      );
      moves.slice(0, reviewPly).forEach((move) => {
        reviewChess.move({ from: move.from, to: move.to, promotion: move.promotion });
      });
      return {
        board: chessToBoard(reviewChess),
        fen: reviewChess.fen(),
        turnToMove: reviewChess.turn(),
      };
    } catch {
      return {
        board,
        fen: boardToFen(board, turn),
        turnToMove: turn,
      };
    }
  }, [board, moves, phase, reviewPly, turn]);
  const displayBoard = displayState.board;
  const displayLastMove =
    reviewPly === null
      ? lastMove
      : reviewPly > 0
        ? { from: moves[reviewPly - 1].from, to: moves[reviewPly - 1].to }
        : null;

  // AI 教练快照：始终描述「正在查看的局面」与进入该局面的那一步
  const coachViewedPly = reviewPly ?? moves.length;
  const coachSnapshot = useMemo<CoachSnapshot>(() => {
    const viewedMove = coachViewedPly > 0 ? moves[coachViewedPly - 1] : null;
    return {
      phase,
      locale,
      fen: displayState.fen,
      reviewing: reviewPly !== null,
      viewedPly: coachViewedPly,
      totalPlies: moves.length,
      sanHistory: moves.map((move) => move.san),
      firstMoveColor: startingPositionRef.current?.turn ?? turn,
      lastMoveSan: viewedMove?.san ?? null,
      lastMoveBy: viewedMove?.playedBy ?? null,
      turnToMove: displayState.turnToMove,
      engineScoreWhite: reviewPly === null ? engineScoreWhite : null,
      endingText:
        phase === "over" && chessRef.current
          ? describeEnding(chessRef.current, t)
          : null,
    };
  }, [
    phase,
    locale,
    displayState,
    reviewPly,
    coachViewedPly,
    turn,
    moves,
    engineScoreWhite,
    t,
  ]);

  const counts = useMemo(() => {
    const result: Record<Color, Record<PieceSymbol, number>> = {
      w: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 },
      b: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 },
    };
    Object.values(board).forEach((p) => (result[p.color][p.type] += 1));
    return result;
  }, [board]);
  const dashboardCounts = useMemo(() => {
    if (reviewPly === null) return counts;
    const result: Record<Color, Record<PieceSymbol, number>> = {
      w: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 },
      b: { k: 0, q: 0, r: 0, b: 0, n: 0, p: 0 },
    };
    Object.values(displayBoard).forEach((piece) => (result[piece.color][piece.type] += 1));
    return result;
  }, [counts, displayBoard, reviewPly]);

  const setupError = useMemo(() => validatePosition(board, turn), [board, turn]);
  const materialTotals = useMemo(() => {
    const score: Record<Color, number> = { w: 0, b: 0 };
    (["w", "b"] as Color[]).forEach((color) => {
      pieceOrder.forEach((type) => {
        score[color] += dashboardCounts[color][type] * pieceValue[type];
      });
    });
    return score;
  }, [dashboardCounts]);
  const materialDelta = useMemo(() => {
    const whiteLead = materialTotals.w - materialTotals.b;
    return {
      w: whiteLead,
      b: whiteLead === 0 ? 0 : -whiteLead,
    } satisfies Record<Color, number>;
  }, [materialTotals]);
  const shownFiles = isFlipped ? [...files].reverse() : files;
  const shownRanks = isFlipped ? [...ranks].reverse() : ranks;
  const topTrayColor: Color = isFlipped ? "w" : "b";
  const bottomTrayColor: Color = isFlipped ? "b" : "w";
  const currentTurn = displayState.turnToMove;
  const autoEnabled = autoReply && phase === "playing";
  const autoSide = autoEnabled ? (humanSide === "w" ? "b" : "w") : currentTurn;
  const autoLabel = t(autoEnabled ? "action.stopAutoFor" : "action.autoFor", { side: t(sideKey(autoSide)) });
  const toggleAutoPlay = () => {
    if (phase !== "playing" || reviewPly !== null) return;
    autoSearchFenRef.current = null;
    if (autoReply) {
      // A one-off AI move requested for the human side is independent of auto-play.
      if (currentTurn === autoSide && engineState === "thinking") {
        stopEngine();
        setMessage("");
      }
      setAutoReply(false);
      return;
    }
    if (engineState !== "ready") return;
    setSelectedSquare(null);
    setHumanSide(currentTurn === "w" ? "b" : "w");
    setAutoReply(true);
  };
  const canUndo = moves.length > 0;
  const canRedo = redoTurns.length > 0;
  const canReviewBack = moves.length > 0 && (reviewPly ?? moves.length) > 0;
  const canReviewForward = reviewPly !== null;
  const chanceScore = phase === "playing" && reviewPly === null
    ? searchScoreWhite ?? engineScoreWhite
    : null;
  const whiteChance = useMemo(() => {
    if (phase === "over" && reviewPly === null) {
      if (displayState.checkmate) return currentTurn === "w" ? 0 : 100;
      return 50;
    }
    if (chanceScore?.mate !== undefined) {
      return chanceScore.mate > 0 ? 99 : chanceScore.mate < 0 ? 1 : 50;
    }
    const centipawns = chanceScore?.cp ?? materialDelta.w * 100;
    const estimate = 100 / (1 + Math.exp(-centipawns / 240));
    return Math.max(1, Math.min(99, estimate));
  }, [chanceScore, currentTurn, displayState.checkmate, materialDelta.w, phase, reviewPly]);
  const chanceSource = phase === "over" && reviewPly === null
    ? t("chance.result")
    : chanceScore ? t("chance.engine") : t("chance.material");
  const chanceBar = (
    <WinChanceBar
      whiteChance={whiteChance}
      source={chanceSource}
      turn={phase === "playing" || reviewPly !== null ? currentTurn : null}
      moveCount={phase === "playing" && reviewPly === null ? moves.length : null}
    />
  );
  const legalTargets = useMemo(() => {
    const chess = chessRef.current;
    if (!chess || phase !== "playing" || !selectedSquare || reviewPly !== null || engineState === "thinking") {
      return new Set<Square>();
    }
    return new Set(
      chess
        .moves({ square: selectedSquare, verbose: true })
        .map((move) => move.to),
    );
  }, [board, phase, selectedSquare, reviewPly, engineState]);

  // When the active language changes, re-derive the status line so it doesn't
  // keep showing a stale string from the previous language. Runs only on locale
  // change (not on every phase/message update) to avoid clobbering user messages.
  const statusMessage = useCallback(
    (loc: Locale): string => {
      const chess = chessRef.current;
      if ((phase === "over" || phase === "playing") && chess?.isGameOver()) {
        const locT: TranslateFn = (k, p) => translate(loc, k, p);
        return describeEnding(chess, locT);
      }
      if (phase === "setup") {
        if (Object.keys(board).length === 0) return translate(loc, "msg.cleared");
        return translate(loc, isStandardSetup ? "msg.loadedStandard" : "msg.backToSetup");
      }
      return "";
    },
    [board, isStandardSetup, phase],
  );
  useEffect(() => {
    setMessage(statusMessage(locale));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  const alignMoveStrip = useCallback(() => {
    const el = moveStripRef.current;
    if (!el) return;
    if (reviewPly === null) {
      el.scrollLeft = el.scrollWidth;
    } else if (reviewPly === 0) {
      el.scrollLeft = 0;
    } else {
      const current = el.children[reviewPly - 1]?.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      if (current && current.left < bounds.left) el.scrollLeft += current.left - bounds.left;
      if (current && current.right > bounds.right) el.scrollLeft += current.right - bounds.right;
    }
  }, [reviewPly]);
  useEffect(alignMoveStrip, [alignMoveStrip, moves]);

  useEffect(() => {
    let saved: number | null = null;
    try {
      const raw = window.localStorage.getItem(BOARD_HEIGHT_KEY);
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed)) saved = clampBoardHeight(parsed);
    } catch {
      // localStorage 不可用（私密模式等），走默认值
    }
    setBoardHeight(saved);
  }, []);

  const changeBoardHeight = (value: number | null) => {
    const next = value === null ? null : clampBoardHeight(value);
    setBoardHeight(next);
    try {
      if (next === null) window.localStorage.removeItem(BOARD_HEIGHT_KEY);
      else window.localStorage.setItem(BOARD_HEIGHT_KEY, String(next));
    } catch {
      // 写入失败只影响下次恢复，本次拖动仍然生效
    }
  };

  // ---- 分享链接：把整局编码进 GET 参数（fen + m + w + mt），接收方打开直接续下 ----

  // 挂载时从 URL 恢复棋局。链接参数保留在地址栏，刷新后同一局还能还原；
  // 解析或重建失败则清掉参数、回到默认摆棋，避免每次刷新都报错。
  useEffect(() => {
    setUrlReady(true);
    const search = window.location.search;
    if (!search.includes("fen=")) return;
    const shared = parseSharedGame(search);
    if (!shared) {
      window.history.replaceState(null, "", window.location.pathname);
      setMessage(t("msg.sharedInvalid"));
      return;
    }
    try {
      const startChess = new Chess(shared.fen);
      const startingBoard = chessToBoard(startChess);
      const invalid = validatePosition(startingBoard, startChess.turn());
      if (invalid) throw new Error(invalid);
      const chess = new Chess(shared.fen);
      for (const uci of shared.uciMoves) {
        chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
      }
      const history = chess.history({ verbose: true }) as Move[];
      const last = history.at(-1);
      setAutoReply(false);
      autoSearchFenRef.current = null;
      stopEngine();
      startingPositionRef.current = {
        fen: shared.fen,
        board: startingBoard,
        turn: startChess.turn(),
        // 摆棋模式只会产出「标准开局=KQkq」或「自定义=-」两种易位权
        isStandard: (shared.fen.split(/\s+/)[2] ?? "-") !== "-",
      };
      chessRef.current = chess;
      setMoveTime(shared.moveTime);
      setTurn(startChess.turn());
      setIsStandardSetup(startingPositionRef.current.isStandard);
      setBoard(chessToBoard(chess));
      setMoves(history);
      setRedoTurns([]);
      setReviewPly(null);
      setLastMove(last ? { from: last.from, to: last.to } : null);
      setSelectedPiece(null);
      setSelectedSquare(null);
      setPhase(chess.isGameOver() ? "over" : "playing");
      setEngineScoreWhite(null);
      setEvaluation(t("msg.evalWaiting"));
      setMessage(chess.isGameOver() ? describeEnding(chess, t) : "");
    } catch {
      window.history.replaceState(null, "", window.location.pathname);
      setMessage(t("msg.sharedInvalid"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wait for incoming-link restoration before publishing the current position.
  // replaceState keeps browser history compact and never reloads the page.
  useEffect(() => {
    if (!urlReady) return;
    let game: SharedGame | null = null;
    if (phase === "setup") {
      if (!setupError) game = {
        fen: boardToFen(board, turn, isStandardSetup ? "KQkq" : "-"),
        uciMoves: [], winner: "w", moveTime,
      };
    } else if (startingPositionRef.current && chessRef.current) {
      game = {
        fen: startingPositionRef.current.fen,
        uciMoves: moves.map(moveToUci), winner: "w", moveTime,
      };
    }
    const url = new URL(window.location.href);
    // An incomplete setup must not leave an older, apparently current game in the URL.
    if (!game) ["fen", "m", "w", "mt"].forEach((key) => url.searchParams.delete(key));
    const next = game ? buildShareUrl(url.href, game) : url.href;
    if (next !== window.location.href) window.history.replaceState(window.history.state, "", next);
  }, [urlReady, phase, board, turn, isStandardSetup, setupError, moves, moveTime, settingsOpen]);

  const copyShareLink = useCallback(
    async (game: SharedGame) => {
      const url = buildShareUrl(
        `${window.location.origin}${window.location.pathname}`,
        game,
      );
      setSharedSnapshot({ url, positionKey: sharePositionKey });
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          copied = true;
        }
      } catch {
        // 非安全上下文（http 局域网、file://）会走下面的降级路径
      }
      if (!copied) {
        try {
          const textarea = document.createElement("textarea");
          textarea.value = url;
          textarea.style.position = "fixed";
          textarea.style.opacity = "0";
          document.body.appendChild(textarea);
          textarea.select();
          copied = document.execCommand("copy");
          textarea.remove();
        } catch {
          copied = false;
        }
      }
      setShareFeedback(copied ? t("msg.shareCopied") : t("msg.shareCopyFail"));
    },
    [t, sharePositionKey],
  );

  // 推演态分享：起始局面 + 已走的每一步都进链接，对方可悔棋、回看、续下
  const shareGame = useCallback(() => {
    const starting = startingPositionRef.current;
    const chess = chessRef.current;
    if (!starting || !chess) return;
    void copyShareLink({
      fen: starting.fen,
      uciMoves: (chess.history({ verbose: true }) as Move[]).map(moveToUci),
      winner: "w", // Legacy URL compatibility; no longer assigns an AI side.
      moveTime,
    });
  }, [copyShareLink, moveTime]);

  // 摆棋态分享：只带局面与配置，对方打开即开始推演
  const shareSetupPosition = useCallback(() => {
    if (setupError) return;
    void copyShareLink({
      fen: boardToFen(board, turn, isStandardSetup ? "KQkq" : "-"),
      uciMoves: [],
      winner: "w", // Legacy URL compatibility; no longer assigns an AI side.
      moveTime,
    });
  }, [board, copyShareLink, isStandardSetup, moveTime, setupError, turn]);

  const placePiece = (square: Square, piece: Piece) => {
    if (piece.type === "p" && (square[1] === "1" || square[1] === "8")) {
      setMessage(t("msg.pawnRankPlace"));
      return;
    }
    const alreadyOnSquare = board[square];
    const available = pieceLimit[piece.type] - counts[piece.color][piece.type];
    if (available <= 0 && !(alreadyOnSquare?.color === piece.color && alreadyOnSquare.type === piece.type)) {
      setMessage(
        t("msg.pieceUsedUp", { color: t(colorKey(piece.color)), name: t(pieceKey(piece.type)) }),
      );
      return;
    }
    setBoard((current) => ({ ...current, [square]: piece }));
    setIsStandardSetup(false);
    setEngineScoreWhite(null);
    setSelectedPiece(null);
    setSelectedSquare(null);
    setMessage(
      t("msg.piecePlaced", { color: t(colorKey(piece.color)), name: t(pieceKey(piece.type)), square }),
    );
  };

  const moveSetupPiece = (from: Square, to: Square) => {
    const moving = board[from];
    if (!moving || phase !== "setup" || from === to) return;
    setSelectedPiece(null);
    if (moving.type === "p" && (to[1] === "1" || to[1] === "8")) {
      setMessage(t("msg.pawnRankMove"));
      return;
    }
    const target = board[to];
    setBoard((current) => {
      const next = { ...current };
      delete next[from];
      next[to] = moving;
      if (target) next[from] = target;
      return next;
    });
    setIsStandardSetup(false);
    setEngineScoreWhite(null);
    setSelectedSquare(null);
    setMessage(target ? t("msg.swapped", { from, to }) : t("msg.moved", { from, to }));
  };

  const handleSquareClick = (square: Square) => {
    if (phase === "setup") {
      if (selectedPiece) {
        placePiece(square, selectedPiece);
        return;
      }
      if (selectedSquare) {
        if (selectedSquare === square) {
          setSelectedSquare(null);
          setMessage(t("tray.cancelled"));
          return;
        }
        moveSetupPiece(selectedSquare, square);
        return;
      }
      if (board[square]) {
        setSelectedPiece(null);
        setSelectedSquare(square);
        const piece = board[square];
        setMessage(
          t("msg.selectedSquare", {
            square,
            color: t(colorKey(piece.color)),
            name: t(pieceKey(piece.type)),
          }),
        );
      }
      return;
    }

    if (reviewPly !== null) {
      setMessage(t("msg.reviewingBlocked", { ply: reviewPly, total: moves.length }));
      return;
    }

    const chess = chessRef.current;
    if (!chess || phase !== "playing" || engineState === "thinking" || (autoReply && chess.turn() !== humanSide)) return;
    if (!selectedSquare) {
      if (board[square]?.color === chess.turn()) setSelectedSquare(square);
      return;
    }
    if (selectedSquare === square) {
      setSelectedSquare(null);
      return;
    }
    if (!legalTargets.has(square)) {
      if (board[square]?.color === chess.turn()) {
        setSelectedSquare(square);
      } else {
        setMessage(t("msg.illegalMove"));
        setSelectedSquare(null);
      }
      return;
    }
    try {
      const move = chess.move({ from: selectedSquare, to: square, promotion: "q" });
      // A newly played move resumes replies even if it reproduces an undone position.
      autoSearchFenRef.current = null;
      setRedoTurns([]);
      setReviewPly(null);
      setBoard(chessToBoard(chess));
      setLastMove({ from: move.from, to: move.to });
      setMoves((current) => [...current, Object.assign(move, { playedBy: "human" as const })]);
      setEngineScoreWhite(null);
      setEvaluation(t("msg.evalWaitingReeval"));
      setSelectedSquare(null);
      if (chess.isGameOver()) {
        setPhase("over");
        setMessage(describeEnding(chess, t));
      } else {
        setMessage("");
      }
    } catch {
      setMessage(t("msg.moveValidateFail"));
      setSelectedSquare(null);
    }
  };

  const startGame = () => {
    if (setupError || engineState === "error") return;
    try {
      startingPositionRef.current = {
        fen: boardToFen(board, turn, isStandardSetup ? "KQkq" : "-"),
        board: cloneBoard(board),
        turn,
        isStandard: isStandardSetup,
      };
      const chess = new Chess(boardToFen(board, turn, isStandardSetup ? "KQkq" : "-"));
      chessRef.current = chess;
      setCoachOpen(false);
      autoSearchFenRef.current = null;
      stopEngine();
      setMoves([]);
      setRedoTurns([]);
      setReviewPly(null);
      setLastMove(null);
      setSelectedPiece(null);
      setSelectedSquare(null);
      setPhase(chess.isGameOver() ? "over" : "playing");
      setEngineScoreWhite(null);
      setEvaluation(t("msg.evalWaiting"));
      if (chess.isGameOver()) {
        setMessage(describeEnding(chess, t));
      } else {
        setMessage("");
      }
    } catch {
      setMessage(t("msg.initFailed"));
    }
  };

  const reset = () => {
    autoSearchFenRef.current = null;
    stopEngine();
    chessRef.current = null;
    startingPositionRef.current = null;
    setBoard({});
    setPhase("setup");
    setMoves([]);
    setRedoTurns([]);
    setReviewPly(null);
    setLastMove(null);
    setSelectedPiece(null);
    setSelectedSquare(null);
    setIsStandardSetup(false);
    setEngineScoreWhite(null);
    setEvaluation(t("eval.waiting"));
    setMessage(t("msg.cleared"));
  };

  const editAgain = () => {
    setCoachOpen(false);
    setAutoReply(false);
    autoSearchFenRef.current = null;
    stopEngine();
    chessRef.current = null;
    const starting = startingPositionRef.current;
    if (starting) {
      setBoard(cloneBoard(starting.board));
      setTurn(starting.turn);
      setIsStandardSetup(starting.isStandard);
    } else {
      setIsStandardSetup(false);
    }
    startingPositionRef.current = null;
    setPhase("setup");
    setMoves([]);
    setRedoTurns([]);
    setReviewPly(null);
    setLastMove(null);
    setSelectedPiece(null);
    setSelectedSquare(null);
    setEngineScoreWhite(null);
    setEvaluation(t("eval.waiting"));
    setMessage(starting ? t("msg.restoredSetup") : t("msg.backToSetup"));
  };

  const editFromCurrentPosition = () => {
    setCoachOpen(false);
    setAutoReply(false);
    autoSearchFenRef.current = null;
    stopEngine();
    const currentChess = chessRef.current;
    const currentBoard = currentChess ? chessToBoard(currentChess) : board;
    const nextTurn = currentChess?.turn() ?? turn;
    chessRef.current = null;
    startingPositionRef.current = null;
    setBoard(cloneBoard(currentBoard));
    setTurn(nextTurn);
    setPhase("setup");
    setMoves([]);
    setRedoTurns([]);
    setReviewPly(null);
    setLastMove(null);
    setSelectedPiece(null);
    setSelectedSquare(null);
    setIsStandardSetup(false);
    setEngineScoreWhite(null);
    setEvaluation(t("eval.waiting"));
    setMessage(t("msg.setCurrentStart"));
  };

  const undoLastTurn = () => {
    const chess = chessRef.current;
    if (!chess || !canUndo) {
      setMessage(t("msg.nothingToUndo"));
      return;
    }

    stopEngine();
    const last = moves.at(-1);
    const undone = chess.undo();
    autoSearchFenRef.current = chess.fen();
    const undoneMoves = undone ? [Object.assign(undone, { playedBy: last?.playedBy })] : [];
    const history = moves.slice(0, -1);
    const previous = history.at(-1);
    setBoard(chessToBoard(chess));
    setMoves(history);
    setReviewPly(null);
    if (undoneMoves.length > 0) {
      setRedoTurns((current) => [...current, undoneMoves]);
    }
    setLastMove(previous ? { from: previous.from, to: previous.to } : null);
    setSelectedSquare(null);
    setPhase("playing");
    setEngineScoreWhite(null);
    setEvaluation(t("msg.evalWaitingReeval"));
    setMessage("");
  };

  const redoLastTurn = () => {
    const chess = chessRef.current;
    const redoTurn = redoTurns.at(-1);
    if (!chess || !redoTurn) {
      setMessage(t("msg.alreadyLatest"));
      return;
    }

    stopEngine();
    let replayed = 0;
    try {
      redoTurn.forEach((move) => {
        chess.move({ from: move.from, to: move.to, promotion: move.promotion });
        replayed += 1;
      });
    } catch {
      while (replayed > 0) {
        chess.undo();
        replayed -= 1;
      }
      setMessage(t("msg.redoFail"));
      return;
    }

    autoSearchFenRef.current = chess.fen();
    const history = [...moves, ...redoTurn];
    const latest = history.at(-1);
    setRedoTurns(redoTurns.slice(0, -1));
    setReviewPly(null);
    setBoard(chessToBoard(chess));
    setMoves(history);
    setLastMove(latest ? { from: latest.from, to: latest.to } : null);
    setSelectedSquare(null);
    setPhase(chess.isGameOver() ? "over" : "playing");
    setEngineScoreWhite(null);
    setEvaluation(t("msg.evalWaitingReeval"));
    setMessage(
      chess.isGameOver()
        ? describeEnding(chess, t)
        : "",
    );
  };

  const reviewPreviousMove = () => {
    autoSearchFenRef.current = chessRef.current?.fen() ?? null;
    stopEngine();
    const currentPly = reviewPly ?? moves.length;
    if (currentPly <= 0) {
      setMessage(t("msg.reviewStart"));
      return;
    }
    const previousPly = currentPly - 1;
    setReviewPly(previousPly);
    setSelectedSquare(null);
    setMessage(
      previousPly === 0
        ? t("msg.reviewAtStart", { total: moves.length })
        : t("msg.reviewPly", { ply: previousPly, total: moves.length, move: moveLabel(moves[previousPly - 1], t) }),
    );
  };

  const reviewNextMove = () => {
    if (reviewPly === null) {
      setMessage(t("msg.atLatest"));
      return;
    }
    const nextPly = reviewPly + 1;
    setSelectedSquare(null);
    if (nextPly >= moves.length) {
      setReviewPly(null);
      setMessage(statusMessage(locale));
      return;
    }
    setReviewPly(nextPly);
    setMessage(t("msg.reviewPly", { ply: nextPly, total: moves.length, move: moveLabel(moves[nextPly - 1], t) }));
  };

  const loadStandardPosition = () => {
    autoSearchFenRef.current = null;
    stopEngine();
    chessRef.current = null;
    startingPositionRef.current = null;
    setBoard(chessToBoard(new Chess()));
    setTurn("w");
    setPhase("setup");
    setMoves([]);
    setRedoTurns([]);
    setReviewPly(null);
    setLastMove(null);
    setSelectedPiece(null);
    setSelectedSquare(null);
    setIsStandardSetup(true);
    setEngineScoreWhite(null);
    setEvaluation(t("eval.waiting"));
    setMessage(t("msg.loadedStandardFull"));
  };

  const returnPieceToTray = (square: Square | null) => {
    if (!square || phase !== "setup" || !board[square]) return;
    const piece = board[square];
    setSelectedPiece(null);
    setBoard((current) => {
      const next = { ...current };
      delete next[square];
      return next;
    });
    setIsStandardSetup(false);
    setEngineScoreWhite(null);
    setSelectedSquare(null);
    setMessage(t("msg.returnedToTray", { color: t(colorKey(piece.color)), name: t(pieceKey(piece.type)) }));
  };

  const topbarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const header = topbarRef.current;
    const board = boardRef.current;
    if (!mobile || settingsOpen || !header || !board) return;

    // Starting or resetting from below the fold should leave the entire board visible.
    if (board.getBoundingClientRect().top < 0) board.scrollIntoView({ block: "start" });
    let anchor = window.scrollY;
    header.toggleAttribute("data-hidden", anchor > 0);
    const onScroll = () => {
      // Ignore small movements and the bounce at either end of the page on iOS.
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.max(0, Math.min(window.scrollY, max));
      if (y !== 0 && Math.abs(y - anchor) < 8) return;
      header.toggleAttribute("data-hidden", y > anchor);
      anchor = y;
    };

    // Finish a short swipe without fighting the user's finger or moving the board offscreen.
    const settleHeader = () => {
      const height = header.offsetHeight;
      if (window.scrollY <= 0 || window.scrollY >= height) return;
      const hide = header.hasAttribute("data-hidden") && !header.matches(":has(:focus-visible)");
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: hide ? height : 0, behavior: reduced ? "instant" : "smooth" });
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", settleHeader);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", settleHeader);
      header.removeAttribute("data-hidden");
    };
  }, [mobile, settingUp, settingsOpen]);

  const shareButton = (
    <button className="share-board-button" disabled={settingUp && Boolean(setupError)}
      onClick={settingUp ? shareSetupPosition : shareGame}>
      <span aria-hidden="true">↗</span> {t(settingUp ? "action.shareSetup" : "action.share")}
    </button>
  );

  const flipButton = (
    <button
      className="flip-board-button"
      onClick={() => setIsFlipped((value) => !value)}
      aria-label={t("flip.aria")}
      title={t("flip.title")}
    >
      <span className="flip-side-icon" aria-hidden="true">
        <PieceArt piece={{ color: "w", type: "p" }} className="flip-side-piece" />
        <b>⇅</b>
        <PieceArt piece={{ color: "b", type: "p" }} className="flip-side-piece" />
      </span>
      <span className="flip-label">{t("flip.label")}</span>
    </button>
  );

  const coachEntry = (
    <AiCoachEntry
      open={coachOpen}
      docked={coachDocked}
      onToggle={() => setCoachOpen((value) => !value)}
    />
  );

  const boardSize = (
    <div className="board-resize">
      <label>
        <span>
          {t("resize.label")}
          {boardHeight !== null && <output>{boardHeight} px</output>}
        </span>
        <input className="range" type="range" min={BOARD_HEIGHT_MIN} max={BOARD_HEIGHT_MAX} step={5}
          value={boardHeight ?? BOARD_HEIGHT_MAX} aria-label={t("resize.aria")}
          onChange={(event) => changeBoardHeight(Number(event.target.value))} />
      </label>
      <button className="ghost-button" disabled={boardHeight === null} onClick={() => changeBoardHeight(null)}>
        {t("resize.auto")}
      </button>
    </div>
  );

  const shareResult = (
    <>
      {shareFeedback && <div className="share-feedback" role="status">{shareFeedback}</div>}
      {shareLink && (
        <div className={`share-link-result${shareExpired ? " expired" : ""}`}>
          {shareExpired ? (
            <span role="status">{t("share.expired")}</span>
          ) : (
            <details className="share-link-details"><summary>{t("share.show")}</summary><label>
              <span>{t("share.link")}</span>
              <input readOnly value={shareLink} onFocus={(event) => event.currentTarget.select()} />
            </label></details>
          )}
        </div>
      )}
    </>
  );

  return (
    <main className="app-shell" data-phase={phase} data-engine={engineState} data-setup-settings={settingsOpen || undefined}>
      <header ref={topbarRef} className="topbar">
        {settingsOpen ? (
          <>
            <button type="button" className="back-to-board" ref={backRef} onClick={closeSettings}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="m15 5-7 7 7 7" />
              </svg>
              {t("action.backToBoard")}
            </button>
            <LanguageToggle />
          </>
        ) : (
          <>
            <a className="brand" href="#" aria-label={t("brand.homeAria")}>
              <span className="brand-mark"><PieceArt piece={{ color: "b", type: "n" }} className="brand-piece" /></span>
              <span>
                <strong>{t("brand.name")}</strong>
                <small>{t("brand.tagline")}</small>
              </span>
            </a>
            {settingUp ? (
              <>
                <h1>{t("hero.titleLead")}<em>{t("hero.titleEm")}</em></h1>
                <div className="topbar-tools">
                  <div className="engine-pill" data-state={engineState}>
                    <span className="pulse" />
                    {engineState === "loading" && t("engine.loading")}
                    {engineState === "ready" && t("engine.ready")}
                    {engineState === "thinking" && t("engine.thinking")}
                    {engineState === "error" && t("engine.error")}
                  </div>
                  {!mobileSetup && <><LanguageToggle />{coachEntry}</>}
                </div>
              </>
            ) : (
              <button type="button" className="game-more" aria-haspopup="dialog"
                onClick={() => {
                  gameDialogRef.current?.showModal();
                  alignMoveStrip();
                }}>
                {t("action.more")}
              </button>
            )}
          </>
        )}
      </header>

      <section
        style={{ "--coach-width": `${coachWidth}px` } as CSSProperties}
        className={`workspace${coachOpen && coachDocked ? " with-coach" : ""}`}
      >
        {!settingsOpen && (
          <div className="board-column" ref={boardRef}
            style={boardHeight === null ? undefined : { "--board-user-height": `${boardHeight}px` } as CSSProperties}
          >
            <ChessBoard
              shownRanks={shownRanks}
              shownFiles={shownFiles}
              displayBoard={displayBoard}
              selectedSquare={selectedSquare}
              displayLastMove={displayLastMove}
              legalTargets={legalTargets}
              phase={phase}
              reviewPly={reviewPly}
              onSquareClick={handleSquareClick}
              onReturnPiece={returnPieceToTray}
              onMoveSetupPiece={moveSetupPiece}
              onPlacePiece={placePiece}
            />
          </div>
        )}

        <aside className={`control-panel ${phase}`}>
          {settingsOpen && <h1 className="settings-title">{t("panel.setupHeading")}</h1>}
          {((settingUp && !mobileSetup) || reviewPly !== null || phase === "over") && (
            <div className="turn-banner">
              <div role="status" lang={locale}>
                <h2>{settingUp ? t("turn.setup") : reviewPly !== null ? t("action.review") : t("turn.over")}</h2>
                {message && <small>{message}</small>}
              </div>
              {settingUp && flipButton}
              {reviewPly !== null && (
                <div className="review-banner">
                  <button onClick={() => {
                    setReviewPly(null);
                    setSelectedSquare(null);
                    setMessage(statusMessage(locale));
                  }}>{t("action.returnLive")}</button>
                </div>
              )}
            </div>
          )}

          {settingUp ? (
            <div className="setup-config">
              {!settingsOpen && (
                <>
                  <div className="setup-presets" role="group" aria-label={t("preset.title")}>
                    <button className="ghost-button" onClick={reset}>{t("preset.empty")}</button>
                    <button className="standard-setup-button" onClick={loadStandardPosition}>
                      <PieceArt piece={{ color: "b", type: "p" }} className="preset-piece" />
                      {t("preset.standard")}
                    </button>
                    {mobileSetup && flipButton}
                  </div>

                  <div className="piece-trays">
                    {([topTrayColor, bottomTrayColor]).map((color, index) => (
                      <PieceTray
                        key={color}
                        color={color}
                        placement={index === 0 ? "top" : "bottom"}
                        phase={phase}
                        selectedSquare={selectedSquare}
                        board={board}
                        selectedPiece={selectedPiece}
                        counts={counts}
                        onSelectPiece={setSelectedPiece}
                        onClearSelection={() => setSelectedSquare(null)}
                        onReturnPiece={returnPieceToTray}
                        onMessage={setMessage}
                      />
                    ))}
                  </div>
                </>
              )}

              {(!mobileSetup || settingsOpen) && (
                <>
                  <fieldset>
                    <legend className={settingsOpen ? "settings-label" : "sr-only"}>{t("config.turnLegend")}</legend>
                    <div className="turn-options">
                      <label>
                        <input type="radio" name="turn" checked={turn === "w"} onChange={() => setTurn("w")} />
                        <span><i className="turn-dot w" />{t("config.turnWhite")}</span>
                      </label>
                      <label>
                        <input type="radio" name="turn" checked={turn === "b"} onChange={() => setTurn("b")} />
                        <span><i className="turn-dot b" />{t("config.turnBlack")}</span>
                      </label>
                    </div>
                  </fieldset>
                  <div className="auto-reply-controls">
                    <label className="auto-reply-toggle" title={t("autoReply.hint")}>
                      <input type="checkbox" role="switch" checked={autoReply}
                        onChange={(event) => setAutoReply(event.target.checked)} />
                      {t("autoReply.label")}
                    </label>
                    <label>{t("autoReply.side")}
                      <select value={humanSide} disabled={!autoReply} aria-label={t("autoReply.side")}
                        onChange={(event) => setHumanSide(event.target.value as Color)}>
                        <option value="w">{t("side.white")}</option>
                        <option value="b">{t("side.black")}</option>
                      </select>
                    </label>
                  </div>
                  <label className="time-control">
                    <span>{t("config.timeLegend")}</span>
                    <input className="range" type="range" min="400" max="3000" step="200" value={moveTime}
                      onChange={(event) => setMoveTime(Number(event.target.value))} />
                    <output>{t("config.timeValue", { seconds: (moveTime / 1000).toFixed(1) })}</output>
                  </label>
                  {settingsOpen && boardSize}
                  <div className={`validation ${setupError ? "warning" : "ok"}`} role="status">
                    <span aria-hidden="true">{setupError ? "!" : "✓"}</span>
                    {setupError ? t(setupError) : t("validate.ok")}
                  </div>
                </>
              )}
              {settingsOpen ? (
                <div className="settings-actions">
                  {shareButton}
                  {coachEntry}
                </div>
              ) : (
                <div className="board-primary-actions">
                  <button
                    className="start-button"
                    disabled={Boolean(setupError) || engineState === "loading" || engineState === "error"}
                    onClick={startGame}
                  >
                    {t("start.label")}
                    {mobileSetup ? (
                      <small className="start-side">
                        <PieceArt piece={{ color: turn, type: "p" }} className="start-piece" />
                        {t(turn === "w" ? "start.white" : "start.black")}
                      </small>
                    ) : <span>→</span>}
                  </button>
                  {mobileSetup ? (
                    <button className="open-setup-settings ghost-button" ref={entryRef} onClick={showSettings}>
                      <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"
                        fill="none" strokeLinecap="round" aria-hidden="true">
                        <path d="M3 7h3m6 0h9M3 17h9m6 0h3" />
                        <circle cx="9" cy="7" r="3" /><circle cx="15" cy="17" r="3" />
                      </svg>
                      {t("panel.setupHeading")}
                    </button>
                  ) : shareButton}
                </div>
              )}
              {mobileSetup && !settingsOpen && (
                <small className="setup-notice" role="status" data-warning={Boolean(setupError) || undefined}>
                  {setupError ? t(setupError) : message === t("msg.loadedStandard") || message === t("msg.loadedStandardFull")
                    ? t("editHint.body")
                    : message}
                </small>
              )}
            </div>
          ) : (
            <div className="board-controls">
              {chanceBar}
              {phase === "playing" && reviewPly === null && engineState !== "thinking" && message && (
                <small className="play-message" role="status">{message}</small>
              )}
              <div className="board-primary-actions">
                <button className="ai-step-button" disabled={phase !== "playing" || reviewPly !== null || engineState !== "ready"}
                  aria-label={engineState === "thinking" ? t("engine.thinking") : t("action.aiStepFor", { side: t(sideKey(currentTurn)) })}
                  onClick={() => { setSelectedSquare(null); makeEngineMove(); }}>
                  {engineState === "thinking" ? t("action.thinking") : t("action.aiStep")}
                </button>
                <button className="ai-auto-button"
                  aria-pressed={autoEnabled} aria-label={autoLabel} title={autoLabel}
                  disabled={phase !== "playing" || reviewPly !== null || (!autoEnabled && engineState !== "ready")}
                  onClick={toggleAutoPlay}>
                  <PieceArt piece={{ color: autoSide, type: "p" }} className="auto-piece" />
                  {t(autoEnabled ? "action.stopAuto" : "action.auto")}
                </button>
                <button className="history-button undo-button" disabled={!canUndo} onClick={undoLastTurn}>
                  {t("action.undo")}
                </button>
                <button className="history-button redo-button" disabled={!canRedo} onClick={redoLastTurn}>
                  {t("action.redo")}
                </button>
              </div>

              <div className="history-action-row" role="group" aria-label={t("action.review")} title={t("review.idle")}>
                <button className="history-button review-button" disabled={!canReviewBack} onClick={reviewPreviousMove}>
                  <span className="history-icon compact" aria-hidden="true">←</span>
                  <span>{t("action.prev")}</span>
                </button>
                <button className="history-button review-button" disabled={!canReviewForward} onClick={reviewNextMove}>
                  <span>{t("action.next")}</span>
                  <span className="history-icon compact" aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          )}

          {settingUp && (!mobileSetup || settingsOpen) && (
            <>
              {shareResult}
              <section className="board-insights">
                {settingsOpen && <h2 className="settings-label">{t("panel.statusHeading")}</h2>}
                <PositionDashboard
                  dashboardCounts={dashboardCounts}
                  materialDelta={materialDelta}
                >
                  {chanceBar}
                </PositionDashboard>
              </section>

              {!settingsOpen && boardSize}
            </>
          )}
          {!settingUp && (
            <dialog ref={gameDialogRef} className="game-dialog" aria-label={t("action.more")}>
              <div className="game-dialog-heading">
                <strong>{t("action.more")}</strong>
                <button className="ghost-button" onClick={() => gameDialogRef.current?.close()}>
                  {t("action.close")}
                </button>
              </div>
              <div className="move-list">
                <div className="move-list-heading">
                  <span>{t("moves.heading")}</span>
                  <small>{t("moves.count", { count: moves.length })}</small>
                </div>
                {moves.length === 0 ? (
                  <p>{t("moves.empty")}</p>
                ) : (
                  <ol ref={moveStripRef}>
                    {moves.map((move, index) => (
                      <li key={`${move.lan}-${index}`} aria-current={index + 1 === (reviewPly ?? moves.length) ? "step" : undefined}>
                        <span>{index + 1}</span>{moveLabel(move, t)}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              {reviewPly === null && phase === "playing" && (
                <div className="evaluation-card"><strong>{evaluation}</strong><small>{t("eval.note")}</small></div>
              )}
              <div className="play-actions">
                {shareButton}
                {flipButton}
              </div>
              {shareResult}
              {coachAvailable && (
                <button className="ghost-button" onClick={() => {
                  gameDialogRef.current?.close();
                  setCoachOpen(!coachOpen);
                }}>{t(coachOpen ? "coach.collapse" : "coach.title")}</button>
              )}
              <div className="position-reset-actions">
                <strong>{t("action.endPlay")}</strong>
                <button className="ghost-button" onClick={editAgain}>{t("action.resetSetup")}</button>
                <button className="ghost-button" onClick={editFromCurrentPosition}>{t("action.resetFromCurrent")}</button>
              </div>
            </dialog>
          )}
        </aside>

        <AiCoach
          snapshot={coachSnapshot}
          open={coachOpen && (!mobileSetup || settingsOpen)}
          docked={coachDocked}
          onClose={() => setCoachOpen(false)}
          settingsLocked={!settingUp}
          onConfiguredChange={setCoachAvailable}
          width={coachWidth}
          onWidthChange={settingUp ? setCoachWidth : undefined}
        />
      </section>

      {settingUp && (!mobileSetup || settingsOpen) && (
        <footer>
          <div className="footer-meta">
            <span>{t("footer.note")}</span>
            <span>{t("footer.engine")}</span>
          </div>
          <DonateButton />
        </footer>
      )}
    </main>
  );
}
