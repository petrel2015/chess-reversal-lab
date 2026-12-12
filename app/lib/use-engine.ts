"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Chess } from "chess.js";
import { translate, type Locale, type TranslateFn } from "./i18n";

export type EngineState = "loading" | "ready" | "thinking" | "error";
export type EngineScore = { cp?: number; mate?: number };

function fromWhiteSide(score: EngineScore, side: "w" | "b"): EngineScore {
  const sign = side === "w" ? 1 : -1;
  return score.mate !== undefined ? { mate: score.mate * sign } : { cp: (score.cp ?? 0) * sign };
}

export type EngineOutcome =
  | { kind: "moved"; uci: string }
  | { kind: "nomove" }
  | { kind: "stale"; score: EngineScore };

export type UseEngineOptions = {
  chessRef: React.MutableRefObject<Chess | null>;
  moveTime: number;
  locale: Locale;
  t: TranslateFn;
  onOutcome: (outcome: EngineOutcome) => void;
  onMessage: (message: string) => void;
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function useEngine({
  chessRef,
  moveTime,
  t,
  onOutcome,
  onMessage,
}: UseEngineOptions) {
  const [engineState, setEngineState] = useState<EngineState>("loading");
  const [evaluation, setEvaluation] = useState(() => translate("zh", "eval.waiting"));
  const [engineScoreWhite, setEngineScoreWhite] = useState<EngineScore | null>(null);
  // Intermediate scores drive only the live bar, never the committed evaluation or coach.
  const [searchScoreWhite, setSearchScoreWhite] = useState<EngineScore | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const activeSearchFenRef = useRef<string | null>(null);
  const searchBusyRef = useRef(false);
  const searchSideRef = useRef<"w" | "b">("w");
  const pendingScoreRef = useRef<EngineScore>({});

  const updateEvaluation = useCallback(
    (rawScore: EngineScore) => {
      const score = fromWhiteSide(rawScore, searchSideRef.current);
      setEngineScoreWhite(score);
      if (score.mate !== undefined) {
        const favorable = score.mate > 0;
        setEvaluation(
          favorable
            ? t("eval.mateWin", { n: Math.abs(score.mate) })
            : t("eval.mateLoss", { n: Math.abs(score.mate) }),
        );
        return;
      }
      const pawns = (score.cp ?? 0) / 100;
      if (pawns > 2.5) setEvaluation(t("eval.bigAdv", { n: pawns.toFixed(1) }));
      else if (pawns > 0.6) setEvaluation(t("eval.slightAdv", { n: pawns.toFixed(1) }));
      else if (pawns < -2.5) setEvaluation(t("eval.bigDis", { n: pawns.toFixed(1) }));
      else if (pawns < -0.6) setEvaluation(t("eval.slightDis", { n: pawns.toFixed(1) }));
      else
        setEvaluation(
          t("eval.equal", { sign: pawns >= 0 ? "+" : "", n: pawns.toFixed(1) }),
        );
    },
    [t],
  );

  const makeEngineMove = useCallback(() => {
    const chess = chessRef.current;
    const worker = workerRef.current;
    if (!chess || chess.isGameOver() || searchBusyRef.current || engineState !== "ready") return;
    if (!worker) {
      onMessage(t("msg.engineLoadFail"));
      return;
    }
    searchBusyRef.current = true;
    searchSideRef.current = chess.turn();
    activeSearchFenRef.current = chess.fen();
    pendingScoreRef.current = {};
    setEngineState("thinking");
    onMessage(t("msg.aiCalculating", { side: t(chess.turn() === "w" ? "side.white" : "side.black") }));
    worker.postMessage(`position fen ${chess.fen()}`);
    worker.postMessage(`go movetime ${moveTime}`);
  }, [chessRef, engineState, moveTime, onMessage, t]);

  // The worker must live for the whole page lifetime. Recreating it (which the
  // old dep list did on every locale/winner-side change) kills a mid-init
  // Stockfish WASM compile and can leave the engine stuck in "loading" with no
  // retry. All changing callbacks are read through refs instead.
  const tRef = useRef(t);
  const onMessageRef = useRef(onMessage);
  const onOutcomeRef = useRef(onOutcome);
  const updateEvaluationRef = useRef(updateEvaluation);
  useEffect(() => {
    tRef.current = t;
    onMessageRef.current = onMessage;
    onOutcomeRef.current = onOutcome;
    updateEvaluationRef.current = updateEvaluation;
  });

  useEffect(() => {
    const worker = new Worker(`${basePath}/engine/stockfish.js`);
    workerRef.current = worker;
    worker.onmessage = (event) => {
      const line = String(event.data);
      if (line === "uciok") {
        worker.postMessage("setoption name Hash value 32");
        worker.postMessage("isready");
      }
      if (line === "readyok") setEngineState("ready");
      const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
      if (scoreMatch && activeSearchFenRef.current && !/lowerbound|upperbound/.test(line)) {
        const value = Number(scoreMatch[2]);
        pendingScoreRef.current =
          scoreMatch[1] === "mate" ? { mate: value } : { cp: value };
        if (chessRef.current?.fen() === activeSearchFenRef.current) {
          setSearchScoreWhite(fromWhiteSide(pendingScoreRef.current, searchSideRef.current));
        }
      }
      if (line.startsWith("bestmove ")) {
        setSearchScoreWhite(null);
        searchBusyRef.current = false;
        const chess = chessRef.current;
        if (!chess) {
          activeSearchFenRef.current = null;
          setEngineState("ready");
          return;
        }
        const uci = line.split(" ")[1];
        if (!uci || uci === "(none)") {
          activeSearchFenRef.current = null;
          setEngineState("ready");
          onOutcomeRef.current({ kind: "nomove" });
          return;
        }
        const searchedFen = activeSearchFenRef.current;
        activeSearchFenRef.current = null;
        if (!searchedFen || chess.fen() !== searchedFen) {
          setEngineState("ready");
          onOutcomeRef.current({ kind: "stale", score: pendingScoreRef.current });
          return;
        }
        setEngineState("ready");
        const score = pendingScoreRef.current;
        if (score.cp !== undefined || score.mate !== undefined) {
          updateEvaluationRef.current(score);
        } else {
          setEngineScoreWhite(null);
          setEvaluation(tRef.current("msg.evalWaitingReeval"));
        }
        onOutcomeRef.current({ kind: "moved", uci });
      }
    };
    worker.onerror = () => {
      setSearchScoreWhite(null);
      setEngineState("error");
      onMessageRef.current(tRef.current("msg.engineLoadFailStockfish"));
    };
    worker.postMessage("uci");
    return () => {
      worker.postMessage("quit");
      worker.terminate();
    };
  }, [chessRef]);

  const stopEngine = useCallback(() => {
    setSearchScoreWhite(null);
    if (searchBusyRef.current) workerRef.current?.postMessage("stop");
    activeSearchFenRef.current = null;
  }, []);

  return {
    engineState,
    evaluation,
    engineScoreWhite,
    searchScoreWhite,
    makeEngineMove,
    setEngineState,
    setEvaluation,
    setEngineScoreWhite,
    stopEngine,
    updateEvaluation,
  };
}
