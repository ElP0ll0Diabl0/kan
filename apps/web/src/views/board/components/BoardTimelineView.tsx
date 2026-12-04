import { t } from "@lingui/core/macro";
import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isWeekend,
  max as maxDate,
  min as minDate,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  HiCheckCircle,
  HiChevronDown,
  HiChevronRight,
  HiExclamationCircle,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { GetBoardByIdInput, GetBoardByIdOutput } from "@kan/api/types";

import { useLocalisation } from "~/hooks/useLocalisation";
import { api } from "~/utils/api";
import { cardSpan, shiftCardDates } from "../cardDates";
import { useBoardCardUpdate } from "../useBoardCardUpdate";

type Board = NonNullable<GetBoardByIdOutput>;
type BoardCard = Board["lists"][number]["cards"][number];

type Zoom = "week" | "month" | "quarter";

const DAY_WIDTH: Record<Zoom, number> = { week: 36, month: 14, quarter: 5 };
const ROW_HEIGHT = 36;
const BAR_HEIGHT = 20;
const HEADER_HEIGHT = 52;
const LABEL_WIDTH = 280;
/** Days added to the duration of a card scheduled by clicking its row. */
const NEW_SCHEDULE_LENGTH = 2;

type Row =
  | { kind: "group"; listPublicId: string; name: string; count: number }
  | { kind: "card"; card: BoardCard; listName: string };

interface DragState {
  cardPublicId: string;
  mode: "move" | "start" | "end";
  originX: number;
  startDelta: number;
  endDelta: number;
  moved: boolean;
}

interface BoardTimelineViewProps {
  board: Board;
  queryParams: GetBoardByIdInput;
  canEditCard: boolean;
  onOpenCard: (cardPublicId: string) => void;
}

export default function BoardTimelineView({
  board,
  queryParams,
  canEditCard,
  onOpenCard,
}: BoardTimelineViewProps) {
  const { dateLocale } = useLocalisation();
  const { updateCard } = useBoardCardUpdate(queryParams);
  const [zoom, setZoom] = useState<Zoom>("week");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hover, setHover] = useState<{ row: number; day: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);

  const { data: links } = api.board.cardLinks.useQuery({
    boardPublicId: board.publicId,
  });

  const dayWidth = DAY_WIDTH[zoom];
  const today = startOfDay(new Date());
  const weekStartsOn = dateLocale.options?.weekStartsOn ?? 1;

  // ── Date range: every scheduled card, the project window and today ──
  const range = useMemo(() => {
    const dates: Date[] = [today];
    for (const list of board.lists)
      for (const card of list.cards) {
        const span = cardSpan(card);
        if (span) dates.push(span.start, span.end);
      }
    if (board.projectStartDate) dates.push(startOfDay(board.projectStartDate));
    if (board.projectEndDate) dates.push(startOfDay(board.projectEndDate));

    const padBefore = zoom === "quarter" ? 30 : zoom === "month" ? 14 : 7;
    const minSpan = zoom === "quarter" ? 270 : zoom === "month" ? 120 : 42;
    let start = startOfWeek(addDays(minDate(dates), -padBefore), {
      weekStartsOn,
    });
    let end = endOfWeek(addDays(maxDate(dates), padBefore * 2), {
      weekStartsOn,
    });
    if (zoom === "quarter") {
      start = startOfMonth(start);
      end = endOfMonth(end);
    }
    if (differenceInCalendarDays(end, start) < minSpan)
      end = addDays(start, minSpan);
    return { start: startOfDay(start), end: startOfDay(end) };
    // `today` only changes at midnight; recomputing on zoom/data is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, zoom, weekStartsOn]);

  const totalDays = differenceInCalendarDays(range.end, range.start) + 1;
  const totalWidth = totalDays * dayWidth;
  const xOf = (date: Date) =>
    differenceInCalendarDays(date, range.start) * dayWidth;

  // ── Rows ──
  const rows = useMemo(() => {
    const result: Row[] = [];
    for (const list of board.lists) {
      result.push({
        kind: "group",
        listPublicId: list.publicId,
        name: list.name,
        count: list.cards.length,
      });
      if (collapsed.has(list.publicId)) continue;
      for (const card of list.cards)
        result.push({ kind: "card", card, listName: list.name });
    }
    return result;
  }, [board.lists, collapsed]);

  /** The span a card is drawn with, including an in-progress drag. */
  const displaySpan = (card: BoardCard) => {
    const span = cardSpan(card);
    if (!span) return null;
    if (drag?.cardPublicId !== card.publicId) return span;
    const start = addDays(span.start, drag.startDelta);
    const end = addDays(span.end, drag.endDelta);
    return start <= end ? { start, end } : { start, end: start };
  };

  // ── Scroll to today on first render and on zoom change ──
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(
      0,
      xOf(today) - (el.clientWidth - LABEL_WIDTH) / 3,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  const scrollToToday = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      left: Math.max(0, xOf(today) - (el.clientWidth - LABEL_WIDTH) / 3),
      behavior: "smooth",
    });
  };

  // ── Dragging bars ──
  const beginDrag = (
    e: React.PointerEvent,
    card: BoardCard,
    mode: DragState["mode"],
  ) => {
    if (!canEditCard || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({
      cardPublicId: card.publicId,
      mode,
      originX: e.clientX,
      startDelta: 0,
      endDelta: 0,
      moved: false,
    });
  };

  const onDragMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const days = Math.round((e.clientX - drag.originX) / dayWidth);
    const moved = drag.moved || Math.abs(e.clientX - drag.originX) > 3;
    const startDelta = drag.mode === "end" ? 0 : days;
    const endDelta = drag.mode === "start" ? 0 : days;
    if (
      startDelta !== drag.startDelta ||
      endDelta !== drag.endDelta ||
      moved !== drag.moved
    )
      setDrag({ ...drag, startDelta, endDelta, moved });
  };

  const endDrag = (card: BoardCard) => {
    if (!drag) return;
    const { startDelta, endDelta, moved } = drag;
    setDrag(null);
    if (moved) suppressClick.current = true;
    if (!startDelta && !endDelta) return;

    const span = cardSpan(card)!;
    // Resizing past the other edge collapses to a single day.
    const newStart = addDays(span.start, startDelta);
    const newEnd = addDays(span.end, endDelta);
    if (newStart > newEnd) {
      const clamp =
        drag.mode === "start"
          ? differenceInCalendarDays(span.end, span.start)
          : -differenceInCalendarDays(span.end, span.start);
      if (clamp === 0) return;
      updateCard(
        card.publicId,
        drag.mode === "start"
          ? shiftCardDates(card, clamp, 0)
          : shiftCardDates(card, 0, clamp),
      );
      return;
    }
    updateCard(card.publicId, shiftCardDates(card, startDelta, endDelta));
  };

  const scheduleAt = (card: BoardCard, dayIndex: number) => {
    const start = addDays(range.start, dayIndex);
    updateCard(card.publicId, {
      startDate: start,
      dueDate: addDays(start, NEW_SCHEDULE_LENGTH),
    });
  };

  // ── Header tiers ──
  const months = eachMonthOfInterval(range);
  const days = zoom === "week" ? eachDayOfInterval(range) : [];
  const weekStarts =
    zoom === "month"
      ? eachDayOfInterval(range).filter((d) => d.getDay() === weekStartsOn)
      : [];

  // ── Positions for dependency arrows ──
  const rowIndexByCard = new Map<string, number>();
  rows.forEach((row, index) => {
    if (row.kind === "card") rowIndexByCard.set(row.card.publicId, index);
  });
  const cardByPublicId = new Map<string, BoardCard>();
  for (const list of board.lists)
    for (const card of list.cards) cardByPublicId.set(card.publicId, card);

  const arrows = (links ?? [])
    .filter((link) => link.type === "blocks")
    .flatMap((link) => {
      const source = cardByPublicId.get(link.sourceCardPublicId);
      const target = cardByPublicId.get(link.targetCardPublicId);
      const sourceRow = rowIndexByCard.get(link.sourceCardPublicId);
      const targetRow = rowIndexByCard.get(link.targetCardPublicId);
      if (
        !source ||
        !target ||
        sourceRow === undefined ||
        targetRow === undefined
      )
        return [];
      const sourceSpan = displaySpan(source);
      const targetSpan = displaySpan(target);
      if (!sourceSpan || !targetSpan) return [];
      const x1 = xOf(sourceSpan.end) + dayWidth;
      const y1 = sourceRow * ROW_HEIGHT + ROW_HEIGHT / 2;
      const x2 = xOf(targetSpan.start);
      const y2 = targetRow * ROW_HEIGHT + ROW_HEIGHT / 2;
      const conflict = targetSpan.start <= sourceSpan.end;
      const gap = 8;
      const path =
        x2 - x1 >= gap * 2
          ? `M ${x1} ${y1} H ${x1 + gap} V ${y2} H ${x2 - 1}`
          : `M ${x1} ${y1} H ${x1 + gap} V ${
              y2 + (y2 > y1 ? -ROW_HEIGHT / 2 : ROW_HEIGHT / 2)
            } H ${x2 - gap} V ${y2} H ${x2 - 1}`;
      return [{ id: link.publicId, path, conflict, source, target }];
    });

  const projectStartX = board.projectStartDate
    ? xOf(startOfDay(board.projectStartDate))
    : null;
  const projectEndX = board.projectEndDate
    ? xOf(startOfDay(board.projectEndDate)) + dayWidth
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col px-5 pb-5 md:px-8">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={t`Zoom`}
          className="inline-flex rounded-md border-[1px] border-light-300 p-0.5 dark:border-dark-300"
        >
          {(
            [
              ["week", t`Weeks`],
              ["month", t`Months`],
              ["quarter", t`Quarters`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={zoom === key}
              onClick={() => setZoom(key)}
              className={twMerge(
                "rounded px-2.5 py-1 text-xs font-medium",
                zoom === key
                  ? "bg-light-200 text-light-1000 dark:bg-dark-300 dark:text-dark-1000"
                  : "text-light-900 hover:text-light-1000 dark:text-dark-900 dark:hover:text-dark-1000",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={scrollToToday}
          className="rounded-md border-[1px] border-light-300 px-2.5 py-1 text-xs font-medium text-light-1000 hover:bg-light-200 dark:border-dark-300 dark:text-dark-1000 dark:hover:bg-dark-200"
        >
          {t`Today`}
        </button>
        {canEditCard && (
          <span className="ml-auto hidden text-xs text-light-900 dark:text-dark-900 md:inline">
            {t`Drag bars to reschedule, drag their edges to change dates, or click an empty row to schedule a card.`}
          </span>
        )}
      </div>

      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-auto rounded-lg border-[1px] border-light-300 dark:border-dark-300"
      >
        <div style={{ width: LABEL_WIDTH + totalWidth }}>
          {/* Header */}
          <div
            className="sticky top-0 z-20 flex border-b-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50"
            style={{ height: HEADER_HEIGHT }}
          >
            <div
              className="sticky left-0 z-30 flex items-end border-r-[1px] border-light-300 bg-light-50 px-3 pb-1.5 text-xs font-medium text-light-900 dark:border-dark-300 dark:bg-dark-50 dark:text-dark-900"
              style={{ width: LABEL_WIDTH, minWidth: LABEL_WIDTH }}
            >
              {t`Card`}
            </div>
            <div className="relative" style={{ width: totalWidth }}>
              {months.map((month) => {
                const start = maxDate([month, range.start]);
                const end = minDate([endOfMonth(month), range.end]);
                const left = xOf(start);
                const width = xOf(end) + dayWidth - left;
                return (
                  <div
                    key={month.toISOString()}
                    className="absolute top-0 h-6 truncate border-l-[1px] border-light-300 px-1.5 pt-1 text-xs font-medium text-light-1000 dark:border-dark-300 dark:text-dark-1000"
                    style={{ left, width }}
                  >
                    {format(
                      month,
                      zoom === "quarter" ? "MMM yy" : "LLLL yyyy",
                      { locale: dateLocale },
                    )}
                  </div>
                );
              })}
              {days.map((day) => (
                <div
                  key={day.toISOString()}
                  className={twMerge(
                    "absolute bottom-0 flex h-6 flex-col items-center justify-center text-[10px] leading-none",
                    isWeekend(day)
                      ? "text-light-800 dark:text-dark-800"
                      : "text-light-900 dark:text-dark-900",
                  )}
                  style={{ left: xOf(day), width: dayWidth }}
                >
                  <span>{format(day, "EEEEE", { locale: dateLocale })}</span>
                  <span
                    className={twMerge(
                      "mt-0.5",
                      day.getTime() === today.getTime() &&
                        "rounded-full bg-light-1000 px-1 font-semibold text-light-50 dark:bg-dark-1000 dark:text-dark-50",
                    )}
                  >
                    {format(day, "d")}
                  </span>
                </div>
              ))}
              {weekStarts.map((day) => (
                <div
                  key={day.toISOString()}
                  className="absolute bottom-0 h-6 border-l-[1px] border-light-300 pl-1 pt-1.5 text-[10px] text-light-900 dark:border-dark-300 dark:text-dark-900"
                  style={{ left: xOf(day), width: 7 * dayWidth }}
                >
                  {format(day, "d MMM", { locale: dateLocale })}
                </div>
              ))}
              {/* In week zoom today's date is highlighted in the day row instead. */}
              {zoom !== "week" && (
                <div
                  className="absolute bottom-0.5 z-10 -translate-x-1/2 rounded-full bg-light-1000 px-1.5 py-0.5 text-[10px] font-medium text-light-50 dark:bg-dark-1000 dark:text-dark-50"
                  style={{ left: xOf(today) + dayWidth / 2 }}
                >
                  {t`Today`}
                </div>
              )}
            </div>
          </div>

          {/* Body */}
          <div className="flex">
            <div
              className="sticky left-0 z-10 border-r-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50"
              style={{ width: LABEL_WIDTH, minWidth: LABEL_WIDTH }}
            >
              {rows.map((row) =>
                row.kind === "group" ? (
                  <button
                    key={`g-${row.listPublicId}`}
                    type="button"
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current);
                        if (next.has(row.listPublicId))
                          next.delete(row.listPublicId);
                        else next.add(row.listPublicId);
                        return next;
                      })
                    }
                    aria-expanded={!collapsed.has(row.listPublicId)}
                    className="flex w-full items-center gap-1.5 border-b-[1px] border-light-200 bg-light-100 px-2 text-left text-xs font-semibold text-light-1000 dark:border-dark-200 dark:bg-dark-100 dark:text-dark-1000"
                    style={{ height: ROW_HEIGHT }}
                  >
                    {collapsed.has(row.listPublicId) ? (
                      <HiChevronRight className="h-3.5 w-3.5" />
                    ) : (
                      <HiChevronDown className="h-3.5 w-3.5" />
                    )}
                    <span className="truncate">{row.name}</span>
                    <span className="font-normal text-light-900 dark:text-dark-900">
                      {row.count}
                    </span>
                  </button>
                ) : (
                  <button
                    key={row.card.publicId}
                    type="button"
                    onClick={() => onOpenCard(row.card.publicId)}
                    className="flex w-full items-center gap-1.5 border-b-[1px] border-light-200 px-3 pl-7 text-left text-sm text-light-1000 hover:bg-light-100 dark:border-dark-200 dark:text-dark-1000 dark:hover:bg-dark-100"
                    style={{ height: ROW_HEIGHT }}
                  >
                    {row.card.completedAt && (
                      <HiCheckCircle
                        aria-label={t`Completed`}
                        className="h-4 w-4 flex-shrink-0 text-green-600 dark:text-green-500"
                      />
                    )}
                    <span
                      className={twMerge(
                        "truncate",
                        row.card.completedAt &&
                          "text-light-900 line-through dark:text-dark-900",
                      )}
                    >
                      {row.card.title}
                    </span>
                  </button>
                ),
              )}
              {rows.length === 0 && (
                <p className="p-3 text-sm text-light-900 dark:text-dark-900">
                  {t`No cards match the current filters.`}
                </p>
              )}
            </div>

            <div
              className="relative"
              style={{
                width: totalWidth,
                height: Math.max(rows.length * ROW_HEIGHT, ROW_HEIGHT * 4),
              }}
              onPointerLeave={() => setHover(null)}
            >
              {/* Weekend shading and gridlines */}
              {zoom === "week" &&
                days.map((day) =>
                  isWeekend(day) ? (
                    <div
                      key={`we-${day.toISOString()}`}
                      className="absolute inset-y-0 bg-light-100 dark:bg-dark-100"
                      style={{ left: xOf(day), width: dayWidth }}
                    />
                  ) : null,
                )}
              {(zoom === "month" ? weekStarts : months).map((date) => (
                <div
                  key={`grid-${date.toISOString()}`}
                  className="absolute inset-y-0 border-l-[1px] border-light-200 dark:border-dark-200"
                  style={{ left: xOf(maxDate([date, range.start])) }}
                />
              ))}

              {/* Project window */}
              {projectStartX !== null && (
                <ProjectMarker x={projectStartX} label={t`Project start`} />
              )}
              {projectEndX !== null && (
                <ProjectMarker x={projectEndX} label={t`Project end`} />
              )}

              {/* Rows */}
              {rows.map((row, index) => {
                const top = index * ROW_HEIGHT;
                if (row.kind === "group")
                  return (
                    <div
                      key={`gt-${row.listPublicId}`}
                      className="absolute inset-x-0 border-b-[1px] border-light-200 bg-light-100/60 dark:border-dark-200 dark:bg-dark-100/60"
                      style={{ top, height: ROW_HEIGHT }}
                    />
                  );

                const { card } = row;
                const span = displaySpan(card);
                const isComplete = !!card.completedAt;
                const isOverdue =
                  !isComplete && card.dueDate
                    ? isBefore(card.dueDate, today)
                    : false;

                if (!span) {
                  const hoverDay = hover?.row === index ? hover.day : null;
                  return (
                    <div
                      key={`t-${card.publicId}`}
                      className={twMerge(
                        "absolute inset-x-0 border-b-[1px] border-light-200 dark:border-dark-200",
                        canEditCard && "cursor-copy",
                      )}
                      style={{ top, height: ROW_HEIGHT }}
                      onPointerMove={(e) => {
                        if (!canEditCard) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const day = Math.floor(
                          (e.clientX - rect.left) / dayWidth,
                        );
                        if (hover?.row !== index || hover.day !== day)
                          setHover({ row: index, day });
                      }}
                      onClick={() => {
                        if (canEditCard && hoverDay !== null)
                          scheduleAt(card, hoverDay);
                      }}
                    >
                      {hoverDay !== null && (
                        <div
                          className="pointer-events-none absolute rounded border-[1px] border-dashed border-light-700 dark:border-dark-700"
                          style={{
                            left: hoverDay * dayWidth,
                            width: (NEW_SCHEDULE_LENGTH + 1) * dayWidth,
                            top: (ROW_HEIGHT - BAR_HEIGHT) / 2,
                            height: BAR_HEIGHT,
                          }}
                        />
                      )}
                    </div>
                  );
                }

                const left = xOf(span.start);
                const width = xOf(span.end) + dayWidth - left;
                const isDragging = drag?.cardPublicId === card.publicId;
                const stripe = card.labels[0]?.colourCode;

                return (
                  <div
                    key={`t-${card.publicId}`}
                    className="absolute inset-x-0 border-b-[1px] border-light-200 dark:border-dark-200"
                    style={{ top, height: ROW_HEIGHT }}
                  >
                    {card.isMilestone ? (
                      <button
                        type="button"
                        title={`${card.title} · ${format(span.end, "PP", { locale: dateLocale })}`}
                        aria-label={t`Milestone: ${card.title}`}
                        onPointerDown={(e) => beginDrag(e, card, "move")}
                        onPointerMove={onDragMove}
                        onPointerUp={() => endDrag(card)}
                        onPointerCancel={() => setDrag(null)}
                        onClick={() => {
                          if (suppressClick.current) {
                            suppressClick.current = false;
                            return;
                          }
                          onOpenCard(card.publicId);
                        }}
                        className={twMerge(
                          "absolute h-3.5 w-3.5 rotate-45 rounded-[2px] border-2 border-amber-600 bg-amber-500 dark:border-amber-400",
                          isComplete && "opacity-50",
                          canEditCard && "cursor-grab active:cursor-grabbing",
                        )}
                        style={{
                          left: xOf(span.end) + dayWidth / 2 - 7,
                          top: ROW_HEIGHT / 2 - 7,
                          touchAction: "none",
                        }}
                      />
                    ) : (
                      <div
                        role="button"
                        tabIndex={0}
                        title={`${card.title} · ${format(span.start, "PP", { locale: dateLocale })} – ${format(span.end, "PP", { locale: dateLocale })}${isOverdue ? ` · ${t`Overdue`}` : ""}`}
                        onPointerDown={(e) => beginDrag(e, card, "move")}
                        onPointerMove={onDragMove}
                        onPointerUp={() => endDrag(card)}
                        onPointerCancel={() => setDrag(null)}
                        onClick={() => {
                          if (suppressClick.current) {
                            suppressClick.current = false;
                            return;
                          }
                          onOpenCard(card.publicId);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onOpenCard(card.publicId);
                          }
                        }}
                        className={twMerge(
                          "group absolute flex items-center rounded-md bg-[#257de0] text-white shadow-sm dark:bg-[#338ced]",
                          isComplete && "bg-[#84b9f3] dark:bg-[#1757ac]",
                          isDragging &&
                            "ring-2 ring-light-1000 dark:ring-dark-1000",
                          canEditCard && "cursor-grab active:cursor-grabbing",
                        )}
                        style={{
                          left,
                          width: Math.max(width, 6),
                          top: (ROW_HEIGHT - BAR_HEIGHT) / 2,
                          height: BAR_HEIGHT,
                          boxShadow: stripe
                            ? `inset 3px 0 0 ${stripe}`
                            : undefined,
                          touchAction: "none",
                        }}
                      >
                        {canEditCard && (
                          <>
                            <span
                              aria-hidden="true"
                              onPointerDown={(e) => beginDrag(e, card, "start")}
                              className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize rounded-l-md group-hover:bg-black/20"
                            />
                            <span
                              aria-hidden="true"
                              onPointerDown={(e) => beginDrag(e, card, "end")}
                              className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize rounded-r-md group-hover:bg-black/20"
                            />
                          </>
                        )}
                      </div>
                    )}
                    <span
                      className={twMerge(
                        "pointer-events-none absolute flex items-center gap-1 whitespace-nowrap text-xs text-light-1000 dark:text-dark-1000",
                        isComplete && "text-light-900 dark:text-dark-900",
                      )}
                      style={{
                        left:
                          (card.isMilestone
                            ? xOf(span.end) + dayWidth
                            : left + width) + 6,
                        top: 0,
                        height: ROW_HEIGHT,
                      }}
                    >
                      {isOverdue && (
                        <HiExclamationCircle
                          aria-label={t`Overdue`}
                          className="h-3.5 w-3.5 text-red-600 dark:text-red-500"
                        />
                      )}
                      {card.title}
                    </span>
                  </div>
                );
              })}

              {/* Dependencies */}
              {arrows.length > 0 && (
                <svg
                  className="pointer-events-none absolute inset-0 overflow-visible"
                  width={totalWidth}
                  height={rows.length * ROW_HEIGHT}
                  aria-hidden="true"
                >
                  <defs>
                    {(["ok", "conflict"] as const).map((kind) => (
                      <marker
                        key={kind}
                        id={`timeline-arrow-${kind}`}
                        viewBox="0 0 8 8"
                        refX="7"
                        refY="4"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto"
                      >
                        <path
                          d="M0,0 L8,4 L0,8 z"
                          className={
                            kind === "conflict"
                              ? "fill-red-600 dark:fill-red-500"
                              : "fill-light-800 dark:fill-dark-800"
                          }
                        />
                      </marker>
                    ))}
                  </defs>
                  {arrows.map((arrow) => (
                    <path
                      key={arrow.id}
                      d={arrow.path}
                      fill="none"
                      strokeWidth={1.5}
                      markerEnd={`url(#timeline-arrow-${arrow.conflict ? "conflict" : "ok"})`}
                      className={
                        arrow.conflict
                          ? "stroke-red-600 dark:stroke-red-500"
                          : "stroke-light-800 dark:stroke-dark-800"
                      }
                    />
                  ))}
                </svg>
              )}

              {/* Today */}
              <div
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-light-1000/70 dark:bg-dark-1000/70"
                style={{ left: xOf(today) + dayWidth / 2 - 1 }}
              />
            </div>
          </div>
        </div>
      </div>

      {arrows.some((arrow) => arrow.conflict) && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-light-1000 dark:text-dark-1000">
          <HiExclamationCircle className="h-4 w-4 text-red-600 dark:text-red-500" />
          {t`Some cards start before the cards blocking them are due. Conflicting dependencies are shown in red.`}
        </p>
      )}
    </div>
  );
}

function ProjectMarker({ x, label }: { x: number; label: string }) {
  return (
    <div
      className="pointer-events-none absolute inset-y-0 border-l-[1.5px] border-dashed border-light-800 dark:border-dark-800"
      style={{ left: x }}
    >
      <span className="absolute left-1 top-1 whitespace-nowrap rounded bg-light-200 px-1 text-[10px] font-medium text-light-1000 dark:bg-dark-200 dark:text-dark-1000">
        {label}
      </span>
    </div>
  );
}
