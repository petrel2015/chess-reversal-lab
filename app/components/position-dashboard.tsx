"use client";

import type { ReactNode } from "react";
import type { Color, PieceSymbol } from "chess.js";
import { formatMaterialDelta, pieceOrder } from "../lib/chess-utils";
import { sideKey, useI18n } from "../lib/i18n";
import { PieceArt } from "./piece-art";

export type PositionDashboardProps = {
  dashboardCounts: Record<Color, Record<PieceSymbol, number>>;
  materialDelta: Record<Color, number>;
  children: ReactNode;
};

type WinChanceBarProps = {
  whiteChance: number;
  source: string;
  turn: Color | null;
  moveCount: number | null;
};

export function WinChanceBar({ whiteChance, source, turn, moveCount }: WinChanceBarProps) {
  const { t } = useI18n();
  // Round once in hundredths of a percent so both displayed sides always total 100.00%.
  const hundredths = Math.round(whiteChance * 100);
  const white = (hundredths / 100).toFixed(2);
  const black = ((10000 - hundredths) / 100).toFixed(2);
  const turnText = turn ? t("turn.current", { side: t(sideKey(turn)) }) : "";
  const pawn = (color: Color) => (
    <span className="chance-side" data-side={color} data-turn={turn === color || undefined}
      title={turn === color ? turnText : t(sideKey(color))}>
      <PieceArt piece={{ color, type: "p" }} className="chance-piece" />
    </span>
  );

  return (
    <div className="win-chance" title={t("dash.note")}>
      <span className="sr-only" role="status">{turnText}</span>
      {pawn("w")}
      <div className="chance-meter">
        <div className="chance-labels">
          <strong aria-hidden="true">{white}%</strong>
          <span>
            {moveCount !== null && <span className="ply-count">{t("chance.moveCount", { count: moveCount })} · </span>}
            {source}
          </span>
          <strong aria-hidden="true">{black}%</strong>
        </div>
        <div
          className="chance-track"
          role="progressbar"
          aria-label={t("dash.chanceAria", { w: white, b: black })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={hundredths / 100}
        >
          <span style={{ width: `${white}%` }} />
        </div>
      </div>
      {pawn("b")}
    </div>
  );
}

export function PositionDashboard({
  dashboardCounts,
  materialDelta,
  children,
}: PositionDashboardProps) {
  const { t } = useI18n();
  return (
    <section
      className="position-dashboard"
      aria-label={t("dash.aria")}
    >
      {children}
      <small className="chance-note">{t("dash.note")}</small>
      <details className="material-details">
        <summary>{t("dash.materialDetails")}</summary>
      <div className="material-list">
        {(["w", "b"] as Color[]).map((color) => (
          <div className={`material-side ${color}`} key={color}>
            <div className="material-label">
              <span className={`turn-dot ${color}`} />
              <strong>{t(sideKey(color))}</strong>
              <small className={materialDelta[color] > 0 ? "positive" : materialDelta[color] < 0 ? "negative" : ""}>
                {t("dash.materialDelta", { value: formatMaterialDelta(materialDelta[color]) })}
              </small>
            </div>
            <div className="material-pieces" aria-label={t("dash.sidePiecesAria", { side: t(sideKey(color)) })}>
              {pieceOrder.map((type) => (
                dashboardCounts[color][type] > 0 && (
                  <span className="material-piece" key={type}>
                    <PieceArt piece={{ color, type }} className="material-piece-art" />
                    <b>{dashboardCounts[color][type]}</b>
                  </span>
                )
              ))}
              {Object.values(dashboardCounts[color]).every((count) => count === 0) && <em>{t("dash.noPieces")}</em>}
            </div>
          </div>
        ))}
      </div>
      </details>
    </section>
  );
}
