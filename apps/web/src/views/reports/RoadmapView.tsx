import Link from "next/link";
import { t } from "@lingui/core/macro";
import { format, startOfDay } from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";

import type { GetWorkspaceReportOutput } from "@kan/api/types";

import type { Zoom } from "~/components/schedule/timeScale";
import {
  DAY_WIDTH,
  HEADER_HEIGHT,
  makeXOf,
  TimeScaleGrid,
  TimeScaleHeader,
  TodayLine,
  totalDaysOf,
  useTimeRange,
  ZoomControl,
} from "~/components/schedule/timeScale";
import { useLocalisation } from "~/hooks/useLocalisation";
import { cardSpan } from "~/utils/cardDates";
import { STATUS_STYLES, statusLabel } from "~/utils/projectStatus";

type Report = GetWorkspaceReportOutput;
type ReportBoard = Report["boards"][number];
type ReportCard = Report["cards"][number];

const ROW_HEIGHT = 56;
const BAR_HEIGHT = 16;
const LABEL_WIDTH = 300;

/**
 * Bar colours: completed work in series blue, remaining work in the lighter
 * step of the same ramp (validated light/dark).
 */
const VIZ_VARS =
  "[--done:#257de0] [--remaining:#84b9f3] dark:[--done:#338ced] dark:[--remaining:#1757ac]";

interface RoadmapRow {
  board: ReportBoard;
  span: { start: Date; end: Date } | null;
  /** True when the span comes from card dates rather than project dates. */
  derived: boolean;
  milestones: ReportCard[];
  progress: number;
}

export default function RoadmapView({
  boards,
  cards,
  onOpenCard,
}: {
  boards: ReportBoard[];
  cards: ReportCard[];
  onOpenCard: (cardPublicId: string) => void;
}) {
  const { dateLocale } = useLocalisation();
  const [zoom, setZoom] = useState<Zoom>("month");
  const scrollRef = useRef<HTMLDivElement>(null);
  const weekStartsOn = dateLocale.options?.weekStartsOn ?? 1;

  const rows = useMemo<RoadmapRow[]>(() => {
    const cardsByBoard = new Map<string, ReportCard[]>();
    for (const card of cards) {
      const list = cardsByBoard.get(card.boardPublicId) ?? [];
      list.push(card);
      cardsByBoard.set(card.boardPublicId, list);
    }

    return boards
      .map((board) => {
        const boardCards = cardsByBoard.get(board.publicId) ?? [];
        let start: Date | null = board.projectStartDate
          ? startOfDay(board.projectStartDate)
          : null;
        let end: Date | null = board.projectEndDate
          ? startOfDay(board.projectEndDate)
          : null;
        const derived = !start || !end;
        if (derived) {
          for (const card of boardCards) {
            const span = cardSpan(card);
            if (!span) continue;
            if (!board.projectStartDate && (!start || span.start < start))
              start = span.start;
            if (!board.projectEndDate && (!end || span.end > end))
              end = span.end;
          }
        }
        return {
          board,
          span: start && end && start <= end ? { start, end } : null,
          derived,
          milestones: boardCards.filter(
            (card) => card.isMilestone && card.dueDate,
          ),
          progress: board.cardCount
            ? board.completedCount / board.cardCount
            : 0,
        };
      })
      .sort((a, b) => {
        // Scheduled boards first, in start order; then the rest by name.
        if (a.span && b.span)
          return a.span.start.getTime() - b.span.start.getTime();
        if (a.span) return -1;
        if (b.span) return 1;
        return a.board.name.localeCompare(b.board.name);
      });
  }, [boards, cards]);

  const rangeDates = useMemo(
    () =>
      rows.flatMap((row) => [
        ...(row.span ? [row.span.start, row.span.end] : []),
        ...row.milestones.map((card) => card.dueDate!),
      ]),
    [rows],
  );
  const range = useTimeRange(rangeDates, zoom, weekStartsOn);
  const dayWidth = DAY_WIDTH[zoom];
  const totalWidth = totalDaysOf(range) * dayWidth;
  const xOf = makeXOf(range, dayWidth);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(
      0,
      xOf(new Date()) - (el.clientWidth - LABEL_WIDTH) / 3,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  return (
    <div className={twMerge("flex min-h-0 min-w-0 flex-1 flex-col", VIZ_VARS)}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <ZoomControl
          zoom={zoom}
          onChange={setZoom}
          options={["week", "month", "quarter"]}
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-light-900 dark:text-dark-900">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-[var(--done)]" />
            {t`Completed`}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-[var(--remaining)]" />
            {t`Remaining`}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm border-[1.5px] border-dashed border-light-800 dark:border-dark-800" />
            {t`Dates from cards`}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rotate-45 bg-amber-500" />
            {t`Milestone`}
          </span>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-auto rounded-lg border-[1px] border-light-300 dark:border-dark-300"
      >
        <div style={{ width: LABEL_WIDTH + totalWidth }}>
          <div
            className="sticky top-0 z-20 flex border-b-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50"
            style={{ height: HEADER_HEIGHT }}
          >
            <div
              className="sticky left-0 z-30 flex items-end border-r-[1px] border-light-300 bg-light-50 px-3 pb-1.5 text-xs font-medium text-light-900 dark:border-dark-300 dark:bg-dark-50 dark:text-dark-900"
              style={{ width: LABEL_WIDTH, minWidth: LABEL_WIDTH }}
            >
              {t`Board`}
            </div>
            <TimeScaleHeader
              range={range}
              zoom={zoom}
              dayWidth={dayWidth}
              weekStartsOn={weekStartsOn}
              dateLocale={dateLocale}
            />
          </div>

          <div className="flex">
            <div
              className="sticky left-0 z-10 border-r-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50"
              style={{ width: LABEL_WIDTH, minWidth: LABEL_WIDTH }}
            >
              {rows.map(({ board, progress }) => (
                <div
                  key={board.publicId}
                  className="flex flex-col justify-center gap-1 border-b-[1px] border-light-200 px-3 dark:border-dark-200"
                  style={{ height: ROW_HEIGHT }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Link
                      href={`/boards/${board.publicId}/overview`}
                      className="truncate text-sm font-medium text-light-1000 hover:underline dark:text-dark-1000"
                    >
                      {board.name}
                    </Link>
                    <span className="ml-auto flex-shrink-0 text-xs tabular-nums text-light-900 dark:text-dark-900">
                      {Math.round(progress * 100)}%
                    </span>
                  </div>
                  <div className="flex min-w-0 items-center gap-2 text-xs text-light-900 dark:text-dark-900">
                    {board.projectStatus && (
                      <span
                        className={twMerge(
                          "flex-shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium",
                          STATUS_STYLES[board.projectStatus],
                        )}
                      >
                        {statusLabel(board.projectStatus)}
                      </span>
                    )}
                    <span className="truncate">
                      {board.projectOwner
                        ? (board.projectOwner.name ?? board.projectOwner.email)
                        : t`${board.completedCount} of ${board.cardCount} cards done`}
                    </span>
                  </div>
                </div>
              ))}
              {rows.length === 0 && (
                <p className="p-3 text-sm text-light-900 dark:text-dark-900">
                  {t`No boards match the current filters.`}
                </p>
              )}
            </div>

            <div
              className="relative"
              style={{
                width: totalWidth,
                height: Math.max(rows.length * ROW_HEIGHT, ROW_HEIGHT * 3),
              }}
            >
              <TimeScaleGrid
                range={range}
                zoom={zoom}
                dayWidth={dayWidth}
                weekStartsOn={weekStartsOn}
              />

              {rows.map((row, index) => {
                const top = index * ROW_HEIGHT;
                const { board, span } = row;
                const left = span ? xOf(span.start) : 0;
                const width = span ? xOf(span.end) + dayWidth - left : 0;
                const dates = span
                  ? `${format(span.start, "PP", { locale: dateLocale })} – ${format(span.end, "PP", { locale: dateLocale })}`
                  : "";
                return (
                  <div
                    key={board.publicId}
                    className="absolute inset-x-0 border-b-[1px] border-light-200 dark:border-dark-200"
                    style={{ top, height: ROW_HEIGHT }}
                  >
                    {span ? (
                      <Link
                        href={`/boards/${board.publicId}/${board.isProject ? "timeline" : "overview"}`}
                        title={`${board.name} · ${dates} · ${t`${Math.round(row.progress * 100)}% complete`}${row.derived ? ` · ${t`Dates from cards`}` : ""}`}
                        className={twMerge(
                          "absolute flex gap-[2px] overflow-hidden rounded",
                          row.derived &&
                            "outline-dashed outline-[1.5px] outline-offset-1 outline-light-800 dark:outline-dark-800",
                        )}
                        style={{
                          left,
                          width: Math.max(width, 6),
                          top: (ROW_HEIGHT - BAR_HEIGHT) / 2,
                          height: BAR_HEIGHT,
                        }}
                      >
                        {row.progress > 0 && (
                          <span
                            className="h-full bg-[var(--done)]"
                            style={{ width: `${row.progress * 100}%` }}
                          />
                        )}
                        {row.progress < 1 && (
                          <span className="h-full flex-1 bg-[var(--remaining)]" />
                        )}
                      </Link>
                    ) : (
                      <span
                        className="sticky left-3 flex h-full items-center text-xs text-light-900 dark:text-dark-900"
                        style={{ width: "fit-content" }}
                      >
                        {t`No dates yet`}
                      </span>
                    )}

                    {row.milestones.map((card) => (
                      <button
                        key={card.publicId}
                        type="button"
                        onClick={() => onOpenCard(card.publicId)}
                        title={`${card.title} · ${format(card.dueDate!, "PP", { locale: dateLocale })}`}
                        aria-label={t`Milestone: ${card.title}`}
                        className={twMerge(
                          "absolute h-3 w-3 rotate-45 rounded-[2px] border-2 border-amber-600 bg-amber-500 dark:border-amber-400",
                          card.completedAt && "opacity-50",
                        )}
                        style={{
                          left:
                            xOf(startOfDay(card.dueDate!)) + dayWidth / 2 - 6,
                          top: (ROW_HEIGHT - BAR_HEIGHT) / 2 + BAR_HEIGHT + 3,
                        }}
                      />
                    ))}
                  </div>
                );
              })}

              <TodayLine range={range} dayWidth={dayWidth} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
