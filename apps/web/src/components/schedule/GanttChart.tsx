import Link from "next/link";
import { t } from "@lingui/core/macro";
import {
  addDays,
  differenceInCalendarDays,
  format,
  isBefore,
  startOfDay,
} from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  HiCheckCircle,
  HiChevronDown,
  HiChevronRight,
  HiExclamationCircle,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { Zoom } from "./timeScale";
import type { DatePatch, ScheduleItem, ScheduleLink } from "./types";
import { useLocalisation } from "~/hooks/useLocalisation";
import { cardSpan, shiftCardDates } from "~/utils/cardDates";
import {
  DateMarker,
  DAY_WIDTH,
  HEADER_HEIGHT,
  makeXOf,
  TimeScaleGrid,
  TimeScaleHeader,
  TodayLine,
  totalDaysOf,
  useTimeRange,
  ZoomControl,
} from "./timeScale";

const ROW_HEIGHT = 36;
const BAR_HEIGHT = 20;
const LABEL_WIDTH = 280;
/** Days added to the duration of a card scheduled by clicking its row. */
const NEW_SCHEDULE_LENGTH = 2;

export interface GanttGroup {
  key: string;
  name: string;
  /** Optional link for the group name (e.g. to a board). */
  href?: string;
  items: ScheduleItem[];
}

type Row =
  | { kind: "group"; group: GanttGroup }
  | { kind: "card"; card: ScheduleItem };

interface DragState {
  cardPublicId: string;
  mode: "move" | "start" | "end";
  originX: number;
  startDelta: number;
  endDelta: number;
  moved: boolean;
}

interface GanttChartProps {
  groups: GanttGroup[];
  links?: ScheduleLink[];
  /** Vertical dashed markers, e.g. a project's start and end. */
  markers?: { date: Date; label: string; edge?: "start" | "end" }[];
  onChange: (item: ScheduleItem, patch: DatePatch) => void;
  onOpenCard: (cardPublicId: string) => void;
  /** Header of the label column. */
  labelHeader?: string;
  /** Extra controls rendered in the toolbar. */
  toolbar?: React.ReactNode;
  emptyMessage?: string;
}

/**
 * Gantt chart of cards in collapsible groups. Editable cards can be dragged
 * to reschedule, resized by their edges, or scheduled by clicking their row;
 * "blocks" links are drawn as arrows, red when the blocked card starts before
 * its blocker ends.
 */
export default function GanttChart({
  groups,
  links = [],
  markers = [],
  onChange,
  onOpenCard,
  labelHeader,
  toolbar,
  emptyMessage,
}: GanttChartProps) {
  const { dateLocale } = useLocalisation();
  const [zoom, setZoom] = useState<Zoom>("week");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hover, setHover] = useState<{ row: number; day: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);

  const dayWidth = DAY_WIDTH[zoom];
  const weekStartsOn = dateLocale.options?.weekStartsOn ?? 1;
  const today = startOfDay(new Date());

  const rangeDates = useMemo(() => {
    const dates: Date[] = markers.map((marker) => marker.date);
    for (const group of groups)
      for (const card of group.items) {
        const span = cardSpan(card);
        if (span) dates.push(span.start, span.end);
      }
    return dates;
  }, [groups, markers]);
  const range = useTimeRange(rangeDates, zoom, weekStartsOn);
  const totalWidth = totalDaysOf(range) * dayWidth;
  const xOf = makeXOf(range, dayWidth);
  const hasEditable = groups.some((group) =>
    group.items.some((card) => card.canEdit),
  );

  const rows = useMemo(() => {
    const result: Row[] = [];
    for (const group of groups) {
      result.push({ kind: "group", group });
      if (collapsed.has(group.key)) continue;
      for (const card of group.items) result.push({ kind: "card", card });
    }
    return result;
  }, [groups, collapsed]);

  /** The span a card is drawn with, including an in-progress drag. */
  const displaySpan = (card: ScheduleItem) => {
    const span = cardSpan(card);
    if (!span) return null;
    if (drag?.cardPublicId !== card.publicId) return span;
    const start = addDays(span.start, drag.startDelta);
    const end = addDays(span.end, drag.endDelta);
    return start <= end ? { start, end } : { start, end: start };
  };

  /** First-to-last date across a group's cards, for its summary bar. */
  const groupSpan = (group: GanttGroup) => {
    let start: Date | null = null;
    let end: Date | null = null;
    for (const card of group.items) {
      const span = displaySpan(card);
      if (!span) continue;
      if (!start || span.start < start) start = span.start;
      if (!end || span.end > end) end = span.end;
    }
    return start && end ? { start, end } : null;
  };

  const scrollToToday = (behavior: ScrollBehavior = "smooth") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      left: Math.max(0, xOf(today) - (el.clientWidth - LABEL_WIDTH) / 3),
      behavior,
    });
  };

  // Scroll to today on first render and on zoom change.
  useEffect(() => {
    scrollToToday("auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  // ── Dragging bars ──
  const beginDrag = (
    e: React.PointerEvent,
    card: ScheduleItem,
    mode: DragState["mode"],
  ) => {
    if (!card.canEdit || e.button !== 0) return;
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

  const endDrag = (card: ScheduleItem) => {
    if (!drag) return;
    const { startDelta, endDelta, moved, mode } = drag;
    setDrag(null);
    if (moved) suppressClick.current = true;
    if (!startDelta && !endDelta) return;

    const span = cardSpan(card)!;
    // Resizing past the other edge collapses to a single day.
    if (addDays(span.start, startDelta) > addDays(span.end, endDelta)) {
      const length = differenceInCalendarDays(span.end, span.start);
      if (length === 0) return;
      onChange(
        card,
        mode === "start"
          ? shiftCardDates(card, length, 0)
          : shiftCardDates(card, 0, -length),
      );
      return;
    }
    onChange(card, shiftCardDates(card, startDelta, endDelta));
  };

  const onBarClick = (card: ScheduleItem) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    onOpenCard(card.publicId);
  };

  const scheduleAt = (card: ScheduleItem, dayIndex: number) => {
    const start = addDays(range.start, dayIndex);
    onChange(card, {
      startDate: start,
      dueDate: addDays(start, NEW_SCHEDULE_LENGTH),
    });
  };

  // ── Dependency arrows ──
  const rowIndexByCard = new Map<string, number>();
  const cardByPublicId = new Map<string, ScheduleItem>();
  rows.forEach((row, index) => {
    if (row.kind === "card") {
      rowIndexByCard.set(row.card.publicId, index);
      cardByPublicId.set(row.card.publicId, row.card);
    }
  });

  const arrows = links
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
      return [{ id: link.publicId, path, conflict }];
    });

  const toggleGroup = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ZoomControl zoom={zoom} onChange={setZoom} />
        <button
          type="button"
          onClick={() => scrollToToday()}
          className="rounded-md border-[1px] border-light-300 px-2.5 py-1 text-xs font-medium text-light-1000 hover:bg-light-200 dark:border-dark-300 dark:text-dark-1000 dark:hover:bg-dark-200"
        >
          {t`Today`}
        </button>
        {toolbar}
        {hasEditable && (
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
              {labelHeader ?? t`Card`}
            </div>
            <TimeScaleHeader
              range={range}
              zoom={zoom}
              dayWidth={dayWidth}
              weekStartsOn={weekStartsOn}
              dateLocale={dateLocale}
            />
          </div>

          {/* Body */}
          <div className="flex">
            <div
              className="sticky left-0 z-10 border-r-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50"
              style={{ width: LABEL_WIDTH, minWidth: LABEL_WIDTH }}
            >
              {rows.map((row) =>
                row.kind === "group" ? (
                  <div
                    key={`g-${row.group.key}`}
                    className="flex items-center gap-1.5 border-b-[1px] border-light-200 bg-light-100 px-2 text-xs font-semibold text-light-1000 dark:border-dark-200 dark:bg-dark-100 dark:text-dark-1000"
                    style={{ height: ROW_HEIGHT }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(row.group.key)}
                      aria-expanded={!collapsed.has(row.group.key)}
                      aria-label={
                        collapsed.has(row.group.key)
                          ? t`Expand ${row.group.name}`
                          : t`Collapse ${row.group.name}`
                      }
                      className="rounded p-0.5 hover:bg-light-200 dark:hover:bg-dark-200"
                    >
                      {collapsed.has(row.group.key) ? (
                        <HiChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <HiChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {row.group.href ? (
                      <Link
                        href={row.group.href}
                        className="truncate hover:underline"
                      >
                        {row.group.name}
                      </Link>
                    ) : (
                      <span className="truncate">{row.group.name}</span>
                    )}
                    <span className="font-normal text-light-900 dark:text-dark-900">
                      {row.group.items.length}
                    </span>
                  </div>
                ) : (
                  <button
                    key={row.card.publicId}
                    type="button"
                    onClick={() => onOpenCard(row.card.publicId)}
                    className="flex w-full items-center gap-1.5 border-b-[1px] border-light-200 px-3 pl-7 text-left text-sm text-light-1000 hover:bg-light-100 dark:border-dark-200 dark:text-dark-1000 dark:hover:bg-dark-100"
                    style={{ height: ROW_HEIGHT }}
                    title={`${row.card.title} · ${row.card.context}`}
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
                  {emptyMessage ?? t`No cards match the current filters.`}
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
              <TimeScaleGrid
                range={range}
                zoom={zoom}
                dayWidth={dayWidth}
                weekStartsOn={weekStartsOn}
              />

              {markers.map((marker) => (
                <DateMarker
                  key={`${marker.label}-${marker.date.toISOString()}`}
                  x={xOf(marker.date) + (marker.edge === "end" ? dayWidth : 0)}
                  label={marker.label}
                />
              ))}

              {rows.map((row, index) => {
                const top = index * ROW_HEIGHT;

                if (row.kind === "group") {
                  const span = groupSpan(row.group);
                  return (
                    <div
                      key={`gt-${row.group.key}`}
                      className="absolute inset-x-0 border-b-[1px] border-light-200 bg-light-100/60 dark:border-dark-200 dark:bg-dark-100/60"
                      style={{ top, height: ROW_HEIGHT }}
                    >
                      {span && (
                        <div
                          aria-hidden="true"
                          className="absolute h-1.5 rounded-full bg-light-700 dark:bg-dark-700"
                          style={{
                            left: xOf(span.start),
                            width: xOf(span.end) + dayWidth - xOf(span.start),
                            top: ROW_HEIGHT / 2 - 3,
                          }}
                        />
                      )}
                    </div>
                  );
                }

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
                        card.canEdit && "cursor-copy",
                      )}
                      style={{ top, height: ROW_HEIGHT }}
                      onPointerMove={(e) => {
                        if (!card.canEdit) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const day = Math.floor(
                          (e.clientX - rect.left) / dayWidth,
                        );
                        if (hover?.row !== index || hover.day !== day)
                          setHover({ row: index, day });
                      }}
                      onClick={() => {
                        if (card.canEdit && hoverDay !== null)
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
                const dragHandlers = {
                  onPointerMove: onDragMove,
                  onPointerUp: () => endDrag(card),
                  onPointerCancel: () => setDrag(null),
                  onClick: () => onBarClick(card),
                };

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
                        {...dragHandlers}
                        className={twMerge(
                          "absolute h-3.5 w-3.5 rotate-45 rounded-[2px] border-2 border-amber-600 bg-amber-500 dark:border-amber-400",
                          isComplete && "opacity-50",
                          card.canEdit && "cursor-grab active:cursor-grabbing",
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
                        {...dragHandlers}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onOpenCard(card.publicId);
                          }
                        }}
                        className={twMerge(
                          "group absolute flex items-center rounded-md bg-[#257de0] shadow-sm dark:bg-[#338ced]",
                          isComplete && "bg-[#84b9f3] dark:bg-[#1757ac]",
                          isDragging &&
                            "ring-2 ring-light-1000 dark:ring-dark-1000",
                          card.canEdit && "cursor-grab active:cursor-grabbing",
                        )}
                        style={{
                          left,
                          width: Math.max(width, 6),
                          top: (ROW_HEIGHT - BAR_HEIGHT) / 2,
                          height: BAR_HEIGHT,
                          boxShadow: card.colourCode
                            ? `inset 3px 0 0 ${card.colourCode}`
                            : undefined,
                          touchAction: "none",
                        }}
                      >
                        {card.canEdit && (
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
                        id={`gantt-arrow-${kind}`}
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
                      markerEnd={`url(#gantt-arrow-${arrow.conflict ? "conflict" : "ok"})`}
                      className={
                        arrow.conflict
                          ? "stroke-red-600 dark:stroke-red-500"
                          : "stroke-light-800 dark:stroke-dark-800"
                      }
                    />
                  ))}
                </svg>
              )}

              <TodayLine range={range} dayWidth={dayWidth} />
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
