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
import { PositionDashboard } from "./components/position-dashboard";
import { ChessBoard } from "./components/chess-board";
import { DonateButton } from "./components/donate-button";
import { LanguageToggle } from "./components/language-toggle";
import { AiCoach, AiCoachEntry } from "./components/ai-coach";
import { useMediaQuery } from "./lib/use-media-query";
import type { CoachSnapshot } from "./lib/coach-prompt";

type Phase = "setup" | "playing" | "over";
type StartingPosition = { board: BoardMap; turn: Color; isStandard: boolean; fen: string };
type PlayedMove = Move & { playedBy?: "human" | "engine" };

// 移动端推演态棋盘高度的调整范围（与 globals.css 的 clamp 保持一致）
const BOARD_HEIGHT_MIN = 230;
const BOARD_HEIGHT_MAX = 340;
const BOARD_HEIGHT_KEY = "board.height";

const clampBoardHeight = (value: number) =>
  Math.min(BOARD_HEIGHT_MAX, Math.max(BOARD_HEIGHT_MIN, Math.round(value)));

export default function Home() {
  const { t, locale } = useI18n();
  const [board, setBoard] = useState<BoardMap>(() => chessToBoard(new Chess()));
  const [phase, setPhase] = useState<Phase>("setup");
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
  const autoSearchFenRef = useRef<string | null>(null);
  const [moveTime, setMoveTime] = useState(1200);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isStandardSetup, setIsStandardSetup] = useState(true);
  // AI 教练面板：宽屏停靠为工作区第三列，窄屏为抽屉；聊天记录常驻不随开合丢失
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachWidth, setCoachWidth] = useState(380);
  // 移动端推演态「重新配置」小菜单的展开状态
  const [reconfigOpen, setReconfigOpen] = useState(false);
  const coachDocked = useMediaQuery("(min-width: 1240px), (min-width: 1024px) and (orientation: landscape)");
  // 移动端聊天面板：进入推演自动展开，回到布局阶段自动收起（恢复抽屉形态）
  const coachMobile = useMediaQuery("(max-width: 680px)");
  const chessRef = useRef<Chess | null>(null);
  const startingPositionRef = useRef<StartingPosition | null>(null);
  // 分享链接恢复来源：记录恢复时的着法数，供语言切换后的消息重派生识别
  const restoredInfoRef = useRef<{ count: number } | null>(null);
  const outcomeHandlerRef = useRef<(outcome: EngineOutcome) => void>(() => {});
  // 移动端推演态：着法横向条自动滚到最新一步
  const moveStripRef = useRef<HTMLOListElement | null>(null);
  // 棋盘高度（px）：挂载后从本地存储恢复，未自定义时取视口高的 1/3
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
            setMessage(t("msg.simulateTurn", { side: t(sideKey(chess.turn())) }));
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
  const shownRanks = isFlipped ? [...ranks].reverse() : ranks;  const topTrayColor: Color = isFlipped ? "w" : "b";
  const bottomTrayColor: Color = isFlipped ? "b" : "w";
  const currentTurn = displayState.turnToMove;
  const canUndo = moves.length > 0;
  const canRedo = redoTurns.length > 0;
  const canReviewBack = moves.length > 0 && (reviewPly ?? moves.length) > 0;
  const canReviewForward = reviewPly !== null;
  const winChances = useMemo(() => {
    const chess = chessRef.current;
    if (reviewPly === null && phase === "over" && chess?.isCheckmate()) {
      return chess.turn() === "w" ? { w: 0, b: 100 } : { w: 100, b: 0 };
    }
    if (reviewPly === null && phase === "over" && chess?.isDraw()) return { w: 50, b: 50 };

    if (reviewPly === null && phase !== "setup" && engineScoreWhite?.mate !== undefined) {
      if (engineScoreWhite.mate > 0) return { w: 99, b: 1 };
      if (engineScoreWhite.mate < 0) return { w: 1, b: 99 };
      return { w: 50, b: 50 };
    }

    const centipawns =
      reviewPly === null && phase !== "setup" && engineScoreWhite?.cp !== undefined
        ? engineScoreWhite.cp
        : materialDelta.w * 100;
    const rawWhite = 100 / (1 + Math.exp(-centipawns / 240));
    const white = Math.max(1, Math.min(99, Math.round(rawWhite)));
    return { w: white, b: 100 - white };
  }, [engineScoreWhite, materialDelta, moves, phase, reviewPly]);
  const chanceSource =
    reviewPly !== null
      ? t("chance.review", { ply: reviewPly, total: moves.length })
      : phase === "over"
        ? t("chance.result")
        : phase !== "setup" && engineScoreWhite
          ? t("chance.engine")
          : t("chance.material");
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
      // 挂载后语言探测会重跑本派生，恢复来源标记让分享消息不被回合提示冲掉；
      // 对局继续（着法数变化）后标记自然过期
      const restored = restoredInfoRef.current;
      if (restored && chess && chess.history({ verbose: true }).length === restored.count) {
        const locT: TranslateFn = (k, p) => translate(loc, k, p);
        if (chess.isGameOver()) return describeEnding(chess, locT);
        return restored.count > 0
          ? translate(loc, "msg.sharedRestored", { count: restored.count })
          : translate(loc, "msg.sharedPosition");
      }
      if ((phase === "over" || phase === "playing") && chess?.isGameOver()) {
        const locT: TranslateFn = (k, p) => translate(loc, k, p);
        return describeEnding(chess, locT);
      }
      if (phase === "setup") {
        if (Object.keys(board).length === 0) return translate(loc, "msg.cleared");
        return translate(loc, isStandardSetup ? "msg.loadedStandard" : "msg.backToSetup");
      }
      const turnNow = chess?.turn() ?? turn;
      return translate(loc, "msg.simulateTurn", { side: translate(loc, sideKey(turnNow)) });
    },
    [board, isStandardSetup, phase, turn],
  );
  useEffect(() => {
    setMessage(statusMessage(locale));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  // 移动端着法横条：新着法落子后滚到最右侧
  useEffect(() => {
    const el = moveStripRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [moves]);

  // 移动端：推演开始自动展开聊天面板（与棋盘共存），回到布局自动收起
  useEffect(() => {
    if (!coachMobile) return;
    setCoachOpen(phase === "playing" || phase === "over");
  }, [phase, coachMobile]);

  // 棋盘高度：优先恢复用户上次拖动的值，否则默认视口高的 1/3（钳制在范围内）
  useEffect(() => {
    let saved: number | null = null;
    try {
      const raw = window.localStorage.getItem(BOARD_HEIGHT_KEY);
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed)) saved = clampBoardHeight(parsed);
    } catch {
      // localStorage 不可用（私密模式等），走默认值
    }
    setBoardHeight(clampBoardHeight(saved ?? window.innerHeight / 3));
  }, []);

  const changeBoardHeight = useCallback((value: number) => {
    const next = clampBoardHeight(value);
    setBoardHeight(next);
    try {
      window.localStorage.setItem(BOARD_HEIGHT_KEY, String(next));
    } catch {
      // 写入失败只影响下次恢复，本次拖动仍然生效
    }
  }, []);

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
      restoredInfoRef.current = { count: history.length };
      startingPositionRef.current = {
        fen: shared.fen,
        board: startingBoard,
        turn: startChess.turn(),
        // 摆棋模式只会产出「标准开局=KQkq」或「自定义=-」两种易位权
        isStandard: (shared.fen.split(/\s+/)[2] ?? "-") !== "-",
      };
      chessRef.current = chess;
      setMoveTime(shared.moveTime);
      setBoard(chessToBoard(chess));
      setMoves(history);
      setRedoTurns([]);
      setReviewPly(null);
      setLastMove(last ? { from: last.from, to: last.to } : null);
      setSelectedPiece(null);
      setSelectedSquare(null);
      setPhase(chess.isGameOver() ? "over" : "playing");
      setCoachOpen(true);
      setEngineScoreWhite(null);
      setEvaluation(t("msg.evalWaiting"));
      setMessage(
        chess.isGameOver()
          ? describeEnding(chess, t)
          : history.length > 0
            ? t("msg.sharedRestored", { count: history.length })
            : t("msg.sharedPosition"),
      );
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
  }, [urlReady, phase, board, turn, isStandardSetup, setupError, moves, moveTime]);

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
      setMessage(copied ? t("msg.shareCopied") : t("msg.shareCopyFail"));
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
    if (!moving) return;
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
        setMessage(t("msg.simulateTurn", { side: t(sideKey(chess.turn())) }));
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
      setAutoReply(false);
    autoSearchFenRef.current = null;
    stopEngine();
      setMoves([]);
      setRedoTurns([]);
      setReviewPly(null);
      setLastMove(null);
      setSelectedPiece(null);
      setSelectedSquare(null);
      setPhase(chess.isGameOver() ? "over" : "playing");
      setCoachOpen(true);
      setEngineScoreWhite(null);
      setEvaluation(t("msg.evalWaiting"));
      if (chess.isGameOver()) {
        setMessage(describeEnding(chess, t));
      } else {
        setMessage(t("msg.simulateTurn", { side: t(sideKey(chess.turn())) }));
      }
    } catch {
      setMessage(t("msg.initFailed"));
    }
  };

  const reset = () => {
    setAutoReply(false);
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

    setAutoReply(false);
    autoSearchFenRef.current = null;
    stopEngine();
    const last = moves.at(-1);
    const undone = chess.undo();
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
    setMessage(t("msg.undone"));
  };

  const redoLastTurn = () => {
    const chess = chessRef.current;
    const redoTurn = redoTurns.at(-1);
    if (!chess || !redoTurn) {
      setMessage(t("msg.alreadyLatest"));
      return;
    }

    setAutoReply(false);
    autoSearchFenRef.current = null;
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
        : t("msg.redoneTurn"),
    );
  };

  const reviewPreviousMove = () => {
    setAutoReply(false);
    autoSearchFenRef.current = null;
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
      const latest = moves.at(-1);
      setMessage(
        latest ? t("msg.backToCurrent", { move: moveLabel(latest, t) }) : t("msg.backToCurrentPlain"),
      );
      return;
    }
    setReviewPly(nextPly);
    setMessage(t("msg.reviewPly", { ply: nextPly, total: moves.length, move: moveLabel(moves[nextPly - 1], t) }));
  };

  const loadStandardPosition = () => {
    setAutoReply(false);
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
    if (!square || phase !== "setup") return;
    const piece = board[square];
    setBoard((current) => {
      const next = { ...current };
      delete next[square];
      return next;
    });
    setIsStandardSetup(false);
    setEngineScoreWhite(null);
    setSelectedSquare(null);
    if (piece)
      setMessage(
        t("msg.returnedToTray", { color: t(colorKey(piece.color)), name: t(pieceKey(piece.type)) }),
      );
  };

  const shareButton = (
            <button className="share-board-button" disabled={phase === "setup" && Boolean(setupError)}
              onClick={phase === "setup" ? shareSetupPosition : shareGame}>
              <span aria-hidden="true">↗</span> {t(phase === "setup" ? "action.shareSetup" : "action.share")}
            </button>
  );

  return (
    <main className="app-shell" data-phase={phase}>
      <header className="topbar">
        <a className="brand" href="#" aria-label={t("brand.homeAria")}>
          <span className="brand-mark"><PieceArt piece={{ color: "b", type: "n" }} className="brand-piece" /></span>
          <span>
            <strong>{t("brand.name")}</strong>
            <small>{t("brand.tagline")}</small>
          </span>
        </a>
        <div className="topbar-tools">
          <div className="engine-pill" data-state={engineState}>
            <span className="pulse" />
            {engineState === "loading" && t("engine.loading")}
            {engineState === "ready" && t("engine.ready")}
            {engineState === "thinking" && t("engine.thinking")}
            {engineState === "error" && t("engine.error")}
          </div>
          <LanguageToggle />
          <AiCoachEntry
            open={coachOpen}
            docked={coachDocked}
            onToggle={() => setCoachOpen((value) => !value)}
          />
        </div>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">{t("hero.eyebrow")}</p>
          <h1>{t("hero.titleLead")}<em>{t("hero.titleEm")}</em></h1>
          <p className="hero-copy">{t("hero.copy")}</p>
        </div>
        <div className="stepper" aria-label={t("stepper.aria")}>
          {[
            ["01", t("stepper.place")],
            ["02", t("stepper.side")],
            ["03", t("stepper.start")],
          ].map(([number, label], index) => (
            <div className={phase === "setup" ? (index === 0 ? "active" : "") : index === 2 ? "active" : ""} key={number}>
              <span>{number}</span>
              <small>{label}</small>
            </div>
          ))}
        </div>
      </section>

      <section
        style={{ "--coach-width": `${coachWidth}px` } as CSSProperties}
        className={`workspace${coachOpen && coachDocked ? " with-coach" : ""}${coachOpen && !coachDocked ? " coach-open" : ""}`}
      >
        {/* 移动端推演态：开局配置折叠成摘要条，点「重新配置」才能修改 */}
        {phase !== "setup" && (
          <div className="config-summary-bar">
            <div className="summary-chips">
              <span className="summary-chip acid">
                {t("mode.manual")}
              </span>
              <span className="summary-chip">
                {(startingPositionRef.current?.turn ?? turn) === "w"
                  ? t("summary.whiteFirst")
                  : t("summary.blackFirst")}
              </span>
              <span className="summary-chip">
                {t("summary.time", { seconds: (moveTime / 1000).toFixed(1) })}
              </span>
              <span className="summary-chip">
                {startingPositionRef.current?.isStandard === false
                  ? t("summary.customLayout")
                  : t("summary.standardLayout")}
              </span>
            </div>
            <button
              type="button"
              className="summary-reconfig"
              aria-expanded={reconfigOpen}
              aria-haspopup="menu"
              onClick={() => setReconfigOpen((value) => !value)}
            >
              {t("summary.reconfig")}
            </button>
            {reconfigOpen && (
              <>
                <div
                  className="summary-menu-backdrop"
                  onClick={() => setReconfigOpen(false)}
                  aria-hidden="true"
                />
                <div className="summary-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setReconfigOpen(false);
                      editAgain();
                    }}
                  >
                    {t("action.resetSetup")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setReconfigOpen(false);
                      editFromCurrentPosition();
                    }}
                  >
                    {t("action.resetFromCurrent")}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        <div className="board-column">
          <div className="turn-banner">
            <div>
              <span className={`turn-dot ${currentTurn}`} />
              <strong>
                {phase === "setup"
                  ? t("turn.setup")
                  : phase === "over"
                    ? t("turn.over")
                    : t("turn.current", { side: t(sideKey(displayState.turnToMove)) })}
              </strong>
              <small>{message}</small>
            </div>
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
          </div>

          {phase === "setup" && (
            <div className="board-preset-bar">
              <span>
                <strong>{t("preset.title")}</strong>
                <small>{t("preset.hint")}</small>
              </span>
              <div className="setup-presets" aria-label={t("preset.title")}>
                <button className="ghost-button" onClick={reset}>{t("preset.empty")}</button>
                <button className="standard-setup-button" onClick={loadStandardPosition}>
                  <PieceArt piece={{ color: "b", type: "p" }} className="preset-piece" />
                  {t("preset.standard")}
                </button>
              </div>
            </div>
          )}

          {phase === "setup" && (
            <PieceTray
              color={topTrayColor}
              placement="top"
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
          )}

          <div
            className="board-area"
            style={
              // 滑杆高度仅移动端推演态消费（见 globals.css）；桌面端不注入，避免棋盘被压矮盖住按钮行
              phase !== "setup" && boardHeight !== null
                ? ({ "--board-user-height": `${boardHeight}px` } as CSSProperties)
                : undefined
            }
          >
            <ChessBoard
              shownRanks={shownRanks}
              shownFiles={shownFiles}
              displayBoard={displayBoard}
              board={board}
              selectedSquare={selectedSquare}
              displayLastMove={displayLastMove}
              legalTargets={legalTargets}
              phase={phase}
              reviewPly={reviewPly}
              onSquareClick={handleSquareClick}
              onSelectSquare={setSelectedSquare}
              onClearPiece={() => setSelectedPiece(null)}
              onMoveSetupPiece={moveSetupPiece}
              onPlacePiece={placePiece}
            />
          </div>

          {phase !== "setup" && (
            <div className="board-resize">
              <span>{t("resize.label")}</span>
              <input
                className="range"
                type="range"
                min={BOARD_HEIGHT_MIN}
                max={BOARD_HEIGHT_MAX}
                step={5}
                value={boardHeight ?? 285}
                aria-label={t("resize.aria")}
                title={t("resize.label")}
                onChange={(event) => changeBoardHeight(Number(event.target.value))}
              />
            </div>
          )}

          {phase === "setup" && (
            <PieceTray
              color={bottomTrayColor}
              placement="bottom"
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
          )}

          <div className="board-controls">
            {shareFeedback && <div className="share-feedback" role="status">{shareFeedback}</div>}
            {reviewPly !== null && (
              <div className="review-banner" role="status">
                <span>{t("review.active", { ply: reviewPly, total: moves.length })}</span>
                <button onClick={() => { setReviewPly(null); setSelectedSquare(null); setMessage(t("msg.backToCurrentPlain")); }}>{t("action.returnLive")}</button>
              </div>
            )}
          {phase !== "setup" && <div className="auto-reply-controls">
            <label className="auto-reply-toggle">
              <input type="checkbox" role="switch" checked={autoReply} disabled={phase !== "playing" || reviewPly !== null}
                onChange={(event) => { stopEngine(); autoSearchFenRef.current = null; setAutoReply(event.target.checked); setSelectedSquare(null); }} />
              {t("autoReply.label")}
            </label>
            <label>{t("autoReply.side")}
              <select value={humanSide} aria-label={t("autoReply.side")}
                onChange={(event) => { stopEngine(); autoSearchFenRef.current = null; setHumanSide(event.target.value as Color); setSelectedSquare(null); }}>
                <option value="w">{t("side.white")}</option>
                <option value="b">{t("side.black")}</option>
              </select>
            </label>
            <small>{t("autoReply.hint")}</small>
          </div>}
          <div className="board-primary-actions">
            {phase !== "setup" && (
              <button className="ai-step-button" disabled={phase !== "playing" || reviewPly !== null || engineState !== "ready"}
                onClick={() => { setSelectedSquare(null); makeEngineMove(); }}>
                {engineState === "thinking" ? t("engine.thinking") : t("action.aiStepFor", { side: t(sideKey(currentTurn)) })}
              </button>
            )}
            {phase !== "setup" && <div className="primary-history">
                    <button className="history-button undo-button" disabled={!canUndo} onClick={undoLastTurn}>
                      <span className="history-icon" aria-hidden="true">↶</span>
                      <span>{t("action.undo")}</span>
                    </button>
                    <button className="history-button redo-button" disabled={!canRedo} onClick={redoLastTurn}>
                      <span className="history-icon" aria-hidden="true">↷</span>
                      <span>{t("action.redo")}</span>
                    </button>
            </div>}
            {phase === "setup" && shareButton}
          </div>

          {phase !== "setup" && (
            <div className="board-actions">
              <div className="play-actions">
                <div className="history-action-group">
                  <small>{t("action.review")}</small>
                  <div className="history-action-row">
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
                {shareButton}
                <details className="position-reset-actions compact"><summary>{t("action.more")}</summary>
                  <button className="ghost-button" onClick={editAgain}>{t("action.resetSetup")}</button>
                  <button className="ghost-button current-position-button" onClick={editFromCurrentPosition}>
                    {t("action.resetFromCurrent")}
                  </button>
                </details>
              </div>
              <span>{reviewPly === null ? t("review.idle") : t("review.active", { ply: reviewPly, total: moves.length })}</span>
            </div>
          )}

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

          </div>

          <section className="board-insights">

          <PositionDashboard
            placement="board"
            dashboardCounts={dashboardCounts}
            materialDelta={materialDelta}
            winChances={winChances}
            chanceSource={chanceSource}
          />
          </section>
        </div>

        <aside className={`control-panel ${phase}`}>
          <div className="control-heading">
            <span className="tiny-label">{t("panel.configLabel")}</span>
            <h2>{phase === "setup" ? t("panel.setupHeading") : t("panel.statusHeading")}</h2>
          </div>

          {phase === "setup" && (
            selectedSquare && board[selectedSquare] ? (
              <div className="selection-toolbar" aria-live="polite">
                <span className="selection-piece">
                  <PieceArt piece={board[selectedSquare]} className="selection-piece-art" />
                </span>
                <div>
                  <strong>{t("select.selected", { square: selectedSquare })}</strong>
                  <small>{t("select.hint")}</small>
                </div>
                <button
                  className="cancel-button"
                  onClick={() => {
                    setSelectedSquare(null);
                    setMessage(t("msg.cancelSelectContinue"));
                  }}
                  aria-label={t("select.cancelAria")}
                >
                  ×
                </button>
                <button className="return-button" onClick={() => returnPieceToTray(selectedSquare)}>{t("select.return")}</button>
              </div>
            ) : (
              <div className="edit-hint-card">
                <strong>{t("editHint.title")}</strong>
                <small>{t("editHint.body")}</small>
              </div>
            )
          )}

          <PositionDashboard
            placement="control"
            dashboardCounts={dashboardCounts}
            materialDelta={materialDelta}
            winChances={winChances}
            chanceSource={chanceSource}
          />

          {phase === "setup" ? (
            <div className="setup-config">
              <p className="manual-play-hint">{t("mode.help")}</p>

              <fieldset>
                <legend>{t("config.turnLegend")}</legend>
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

              <fieldset>
                <div className="range-label">
                  <legend>{t("config.timeLegend")}</legend>
                  <output>{t("config.timeValue", { seconds: (moveTime / 1000).toFixed(1) })}</output>
                </div>
                <input
                  className="range"
                  type="range"
                  min="400"
                  max="3000"
                  step="200"
                  value={moveTime}
                  onChange={(event) => setMoveTime(Number(event.target.value))}
                />
                <div className="range-scale"><span>{t("config.timeFast")}</span><span>{t("config.timeDeep")}</span></div>
              </fieldset>

              <div className={`validation ${setupError ? "warning" : "ok"}`}>
                <span>{setupError ? "!" : "✓"}</span>
                <div>
                  <strong>{setupError ? t("validate.notReady") : t("validate.ready")}</strong>
                  <small>{setupError ? t(setupError) : t("validate.ok")}</small>
                </div>
              </div>

              <button
                className="start-button"
                disabled={Boolean(setupError) || engineState === "loading" || engineState === "error"}
                onClick={startGame}
              >
                {t("start.label")} <span>→</span>
              </button>


            </div>
          ) : (
            <div className="play-status">
              <div className="evaluation-card">
                <span className="tiny-label">{t("eval.label")}</span>
                <strong>{evaluation}</strong>
                <small>{t("eval.note")}</small>
              </div>
              <div className="move-list">
                <div className="move-list-heading"><span>{t("moves.heading")}</span><small>{t("moves.count", { count: moves.length })}</small></div>
                {moves.length === 0 ? (
                  <p>{t("moves.empty")}</p>
                ) : (
                  <ol ref={moveStripRef}>
                    {moves.map((move, index) => <li key={`${move.lan}-${index}`}><span>{index + 1}</span>{moveLabel(move, t)}</li>)}
                  </ol>
                )}
              </div>
              <div className="position-reset-actions panel-actions">
                <button className="start-button secondary" onClick={editAgain}>{t("action.resetSetup")} <span>↗</span></button>
                <button className="start-button secondary current-position-button" onClick={editFromCurrentPosition}>
                  {t("action.resetFromCurrent")} <span>↗</span>
                </button>
              </div>
            </div>
          )}
        </aside>

        <AiCoach
          snapshot={coachSnapshot}
          open={coachOpen}
          docked={coachDocked}
          onClose={() => setCoachOpen(false)}
          onOpen={() => setCoachOpen(true)}
          width={coachWidth}
          onWidthChange={setCoachWidth}
        />
      </section>

      <footer>
        <div className="footer-meta">
          <span>{t("footer.note")}</span>
          <span>{t("footer.engine")}</span>
        </div>
        <DonateButton />
      </footer>
    </main>
  );
}
