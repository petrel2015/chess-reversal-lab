"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Color, PieceSymbol, Square } from "chess.js";
import { type BoardMap, files, ranks } from "../lib/chess-utils";
import { colorKey, pieceKey, useI18n } from "../lib/i18n";
import { PieceArt } from "./piece-art";

export type ChessBoardProps = {
  shownRanks: readonly number[];
  shownFiles: readonly string[];
  displayBoard: BoardMap;
  selectedSquare: Square | null;
  displayLastMove: { from: Square; to: Square } | null;
  legalTargets: Set<Square>;
  phase: string;
  reviewPly: number | null;
  onSquareClick: (square: Square) => void;
  onReturnPiece: (square: Square) => void;
  onMoveSetupPiece: (from: Square, to: Square) => void;
  onPlacePiece: (square: Square, piece: { color: Color; type: PieceSymbol }) => void;
};

type PieceDrag = {
  id: number;
  from: Square;
  startX: number;
  startY: number;
  active: boolean;
};

export function ChessBoard({
  shownRanks,
  shownFiles,
  displayBoard,
  selectedSquare,
  displayLastMove,
  legalTargets,
  phase,
  reviewPly,
  onSquareClick,
  onReturnPiece,
  onMoveSetupPiece,
  onPlacePiece,
}: ChessBoardProps) {
  const { t } = useI18n();
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<PieceDrag | null>(null);
  const ignoreClick = useRef(false);
  const [preview, setPreview] = useState<{
    from: Square; to: Square | null; x: number; y: number; size: number;
  } | null>(null);
  const editing = phase === "setup" && reviewPly === null;

  function cancelDrag() {
    drag.current = null;
    setPreview(null);
  }

  useEffect(() => {
    if (!editing) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) {
        ignoreClick.current = true;
        cancelDrag();
      }
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancelDrag);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancelDrag);
    };
  }, [editing]);

  // Pointer capture keeps the source square as the event target even off the board.
  // Resolve the release point against the visible grid, including a flipped view.
  function targetAt(x: number, y: number, rect: DOMRect): Square | null {
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return null;
    const file = shownFiles[Math.floor((x - rect.left) * 8 / rect.width)];
    const rank = shownRanks[Math.floor((y - rect.top) * 8 / rect.height)];
    return `${file}${rank}` as Square;
  }

  function trackPiece(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!editing || !current || current.id !== event.pointerId || !grid.current) return;
    const { clientX: x, clientY: y } = event;
    if (!current.active && Math.hypot(x - current.startX, y - current.startY) < 6) return;
    current.active = true;
    ignoreClick.current = true;
    const rect = grid.current.getBoundingClientRect();
    setPreview({ from: current.from, to: targetAt(x, y, rect), x, y, size: rect.width / 8 });
  }

  function dropPiece(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    cancelDrag();
    if (!editing || !current.active || !grid.current) return;
    const to = targetAt(event.clientX, event.clientY, grid.current.getBoundingClientRect());
    if (to === null) onReturnPiece(current.from);
    else if (to !== current.from) onMoveSetupPiece(current.from, to);
  }

  return (
    <div className="board-wrap">
      <div ref={grid} className="chessboard" role="grid" aria-label={t("board.aria")}>
        {shownRanks.flatMap((rank, rankIndex) =>
          shownFiles.map((file, fileIndex) => {
            const square = `${file}${rank}` as Square;
            const piece = displayBoard[square];
            const dark = (files.indexOf(file as (typeof files)[number]) + ranks.indexOf(rank as (typeof ranks)[number])) % 2 === 1;
            const selected = reviewPly === null && selectedSquare === square;
            const moved = displayLastMove?.from === square || displayLastMove?.to === square;
            const legalTarget = legalTargets.has(square);
            return (
              <button
                className={`square ${dark ? "dark" : "light"} ${selected ? "selected" : ""} ${moved ? "last-move" : ""} ${legalTarget ? "legal-target" : ""}`}
                key={square}
                role="gridcell"
                data-square={square}
                data-draggable={editing && piece ? "true" : undefined}
                data-dragging={preview?.from === square || undefined}
                data-target={preview?.to === square || undefined}
                onClick={(event) => {
                  if (!ignoreClick.current || event.detail === 0) onSquareClick(square);
                }}
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  ignoreClick.current = false;
                  if (!editing || !piece) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = {
                    id: event.pointerId, from: square, active: false,
                    startX: event.clientX, startY: event.clientY,
                  };
                }}
                onPointerMove={trackPiece}
                onPointerUp={dropPiece}
                onLostPointerCapture={(event) => {
                  if (drag.current?.id === event.pointerId) cancelDrag();
                }}
                onPointerCancel={cancelDrag}
                onDragOver={(event) => editing && event.preventDefault()}
                onDrop={(event) => {
                  if (!editing) return;
                  event.preventDefault();
                  const data = event.dataTransfer.getData("application/chess-piece");
                  if (data.length === 2) onPlacePiece(square, { color: data[0] as Color, type: data[1] as PieceSymbol });
                }}
                aria-label={
                  piece
                    ? t("board.squarePiece", {
                        square,
                        color: t(colorKey(piece.color)),
                        name: t(pieceKey(piece.type)),
                      })
                    : t("board.squareEmpty", { square })
                }
              >
                {fileIndex === 0 && <span className="rank-label">{rank}</span>}
                {rankIndex === 7 && <span className="file-label">{file}</span>}
                {piece && <PieceArt piece={piece} className="board-piece" />}
              </button>
            );
          }),
        )}
      </div>
      {editing && preview && displayBoard[preview.from] && (
        <div className="drag-preview" aria-hidden="true">
          <div className="drag-ghost" style={{ left: preview.x, top: preview.y, width: preview.size }}>
            <PieceArt piece={displayBoard[preview.from]} className="board-piece" />
          </div>
          {preview.to === null && (
            <span style={{
              left: `clamp(5.5em, ${preview.x}px, 100% - 5.5em)`,
              top: Math.max(38, preview.y - preview.size / 2 - 6),
            }}>
              {t("tray.releaseRemove")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
