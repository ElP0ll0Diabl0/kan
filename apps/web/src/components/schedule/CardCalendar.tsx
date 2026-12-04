import { t } from "@lingui/core/macro";
import {
  addMonths,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { useMemo, useRef, useState } from "react";
import {
  HiCheckCircle,
  HiChevronLeft,
  HiChevronRight,
  HiExclamationCircle,
  HiOutlineInboxStack,
  HiXMark,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { DatePatch, ScheduleItem } from "./types";
import { useLocalisation } from "~/hooks/useLocalisation";
import { cardSpan, daysToMoveOnto, shiftCardDates } from "~/utils/cardDates";

interface CalendarCard {
  card: ScheduleItem;
  start: Date;
  end: Date;
}

interface WeekSegment {
  item: CalendarCard;
  startCol: number;
  endCol: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

const MAX_LANES = 3;
const LANE_HEIGHT = 24;
const DAY_HEADER_HEIGHT = 28;
const DRAG_TYPE = "application/x-kan-card";

interface CardCalendarProps {
  items: ScheduleItem[];
  onChange: (item: ScheduleItem, patch: DatePatch) => void;
  onOpenCard: (cardPublicId: string) => void;
  /** Show the side panel of undated cards (default true). */
  showUnscheduledPanel?: boolean;
  /** Extra controls rendered at the end of the toolbar. */
  toolbar?: React.ReactNode;
}

/**
 * Month calendar of cards: multi-day cards span their start-to-due range, and
 * editable cards can be dragged between days or onto a day from the
 * unscheduled panel.
 */
export default function CardCalendar({
  items,
  onChange,
  onOpenCard,
  showUnscheduledPanel = true,
  toolbar,
}: CardCalendarProps) {
  const { dateLocale } = useLocalisation();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [expandedDay, setExpandedDay] = useState<Date | null>(null);
  const [showUnscheduled, setShowUnscheduled] = useState(true);
  const [dropTarget, setDropTarget] = useState<Date | null>(null);
  // While dragging, bars let pointer events through so busy days stay droppable.
  const [isDragging, setIsDragging] = useState(false);
  // dragover can't read the payload, so remember what is being dragged.
  const draggingId = useRef<string | null>(null);
  const dragHandlers = (cardPublicId: string) => ({
    onDragStart: (e: React.DragEvent) => {
      draggingId.current = cardPublicId;
      e.dataTransfer.setData(DRAG_TYPE, cardPublicId);
      e.dataTransfer.effectAllowed = "move";
      // Defer: changing the DOM during dragstart can cancel the drag.
      setTimeout(() => setIsDragging(true), 0);
    },
    onDragEnd: () => {
      draggingId.current = null;
      setIsDragging(false);
      setDropTarget(null);
    },
  });

  const weekStartsOn = dateLocale.options?.weekStartsOn ?? 1;
  const today = startOfDay(new Date());

  const { scheduled, unscheduled, cardsById } = useMemo(() => {
    const scheduled: CalendarCard[] = [];
    const unscheduled: ScheduleItem[] = [];
    const cardsById = new Map<string, ScheduleItem>();
    for (const card of items) {
      cardsById.set(card.publicId, card);
      const span = cardSpan(card);
      if (span) scheduled.push({ card, ...span });
      else unscheduled.push(card);
    }
    scheduled.sort(
      (a, b) =>
        a.start.getTime() - b.start.getTime() ||
        b.end.getTime() - a.end.getTime(),
    );
    return { scheduled, unscheduled, cardsById };
  }, [items]);

  const weeks = useMemo(() => {
    const days = eachDayOfInterval({
      start: startOfWeek(startOfMonth(month), { weekStartsOn }),
      end: endOfWeek(endOfMonth(month), { weekStartsOn }),
    });
    const result: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) result.push(days.slice(i, i + 7));
    return result;
  }, [month, weekStartsOn]);

  const layoutWeek = (week: Date[]) => {
    const weekStart = week[0]!;
    const weekEnd = week[6]!;
    const laneEnds: number[] = [];
    const segments: WeekSegment[] = [];
    const hiddenPerDay = new Array<number>(7).fill(0);

    for (const item of scheduled) {
      if (item.end < weekStart || item.start > weekEnd) continue;
      const startCol = Math.max(
        0,
        differenceInCalendarDays(item.start, weekStart),
      );
      const endCol = Math.min(6, differenceInCalendarDays(item.end, weekStart));
      let lane = laneEnds.findIndex((end) => end < startCol);
      if (lane === -1) lane = laneEnds.length;
      if (lane >= MAX_LANES) {
        for (let col = startCol; col <= endCol; col++) hiddenPerDay[col]!++;
        continue;
      }
      laneEnds[lane] = endCol;
      segments.push({
        item,
        startCol,
        endCol,
        lane,
        continuesBefore: item.start < weekStart,
        continuesAfter: item.end > weekEnd,
      });
    }
    return { segments, hiddenPerDay };
  };

  const cardsOnDay = (day: Date) =>
    scheduled.filter((item) => item.start <= day && item.end >= day);

  const handleDrop = (day: Date, cardPublicId: string) => {
    const card = cardsById.get(cardPublicId);
    if (!card?.canEdit) return;
    if (!card.dueDate && !card.startDate) {
      onChange(card, { dueDate: startOfDay(day) });
      return;
    }
    const delta = daysToMoveOnto(card, day);
    if (delta !== 0) onChange(card, shiftCardDates(card, delta, delta));
  };

  const weekdayLabels = weeks[0]!.map((day) =>
    format(day, "EEE", { locale: dateLocale }),
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="min-w-[10rem] text-base font-semibold text-light-1000 dark:text-dark-1000">
            {format(month, "LLLL yyyy", { locale: dateLocale })}
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMonth((m) => addMonths(m, -1))}
              aria-label={t`Previous month`}
              className="rounded-md p-1.5 text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
            >
              <HiChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setMonth(startOfMonth(new Date()))}
              className="rounded-md border-[1px] border-light-300 px-2.5 py-1 text-xs font-medium text-light-1000 hover:bg-light-200 dark:border-dark-300 dark:text-dark-1000 dark:hover:bg-dark-200"
            >
              {t`Today`}
            </button>
            <button
              type="button"
              onClick={() => setMonth((m) => addMonths(m, 1))}
              aria-label={t`Next month`}
              className="rounded-md p-1.5 text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
            >
              <HiChevronRight className="h-4 w-4" />
            </button>
          </div>
          {toolbar}
          {showUnscheduledPanel && (
            <button
              type="button"
              onClick={() => setShowUnscheduled((v) => !v)}
              aria-pressed={showUnscheduled}
              className="ml-auto inline-flex items-center gap-1.5 rounded-md border-[1px] border-light-300 px-2.5 py-1 text-xs font-medium text-light-1000 hover:bg-light-200 dark:border-dark-300 dark:text-dark-1000 dark:hover:bg-dark-200"
            >
              <HiOutlineInboxStack className="h-4 w-4" />
              {t`Unscheduled`} ({unscheduled.length})
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border-[1px] border-light-300 dark:border-dark-300">
          <div className="min-w-[720px]">
            <div className="sticky top-0 z-10 grid grid-cols-7 border-b-[1px] border-light-300 bg-light-50 dark:border-dark-300 dark:bg-dark-50">
              {weekdayLabels.map((label) => (
                <div
                  key={label}
                  className="px-2 py-1.5 text-xs font-medium text-light-900 dark:text-dark-900"
                >
                  {label}
                </div>
              ))}
            </div>

            {weeks.map((week) => {
              const { segments, hiddenPerDay } = layoutWeek(week);
              const weekKey = week[0]!.toISOString();
              return (
                <div
                  key={weekKey}
                  className="relative grid grid-cols-7 border-b-[1px] border-light-300 last:border-b-0 dark:border-dark-300"
                  style={{
                    minHeight: DAY_HEADER_HEIGHT + MAX_LANES * LANE_HEIGHT + 24,
                  }}
                >
                  {week.map((day, col) => {
                    const isToday = isSameDay(day, today);
                    const inMonth = isSameMonth(day, month);
                    const isDropTarget =
                      dropTarget !== null && isSameDay(dropTarget, day);
                    const hidden = hiddenPerDay[col]!;
                    const isExpanded =
                      expandedDay !== null && isSameDay(expandedDay, day);
                    return (
                      <div
                        key={day.toISOString()}
                        onDragOver={(e) => {
                          if (!draggingId.current) return;
                          if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (!isDropTarget) setDropTarget(day);
                        }}
                        onDragLeave={() => setDropTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDropTarget(null);
                          const id = e.dataTransfer.getData(DRAG_TYPE);
                          if (id) handleDrop(day, id);
                        }}
                        className={twMerge(
                          "relative border-r-[1px] border-light-300 last:border-r-0 dark:border-dark-300",
                          !inMonth && "bg-light-100 dark:bg-dark-100",
                          isDropTarget && "bg-light-200 dark:bg-dark-200",
                        )}
                      >
                        <div className="flex h-7 items-center px-1.5">
                          <span
                            className={twMerge(
                              "flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs",
                              isToday
                                ? "bg-light-1000 font-semibold text-light-50 dark:bg-dark-1000 dark:text-dark-50"
                                : inMonth
                                  ? "text-light-1000 dark:text-dark-1000"
                                  : "text-light-800 dark:text-dark-800",
                            )}
                          >
                            {format(day, "d")}
                          </span>
                        </div>
                        {hidden > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedDay(day)}
                            className="absolute bottom-1 left-1.5 rounded px-1 text-[11px] font-medium text-light-900 hover:bg-light-200 hover:text-light-1000 dark:text-dark-900 dark:hover:bg-dark-200 dark:hover:text-dark-1000"
                          >
                            {t`+${hidden} more`}
                          </button>
                        )}
                        {isExpanded && (
                          <DayPopover
                            day={day}
                            items={cardsOnDay(day)}
                            onClose={() => setExpandedDay(null)}
                            onOpenCard={onOpenCard}
                            alignRight={col >= 5}
                          />
                        )}
                      </div>
                    );
                  })}

                  {segments.map((segment) => (
                    <CalendarBar
                      key={`${segment.item.card.publicId}-${weekKey}`}
                      segment={segment}
                      today={today}
                      draggable={segment.item.card.canEdit}
                      passThrough={isDragging}
                      dragHandlers={dragHandlers(segment.item.card.publicId)}
                      onOpen={() => onOpenCard(segment.item.card.publicId)}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {showUnscheduledPanel && showUnscheduled && (
        <aside className="hidden w-64 flex-shrink-0 flex-col rounded-lg border-[1px] border-light-300 dark:border-dark-300 lg:flex">
          <div className="border-b-[1px] border-light-300 px-3 py-2 dark:border-dark-300">
            <h3 className="text-sm font-semibold text-light-1000 dark:text-dark-1000">
              {t`Unscheduled`}
            </h3>
            <p className="text-xs text-light-900 dark:text-dark-900">
              {unscheduled.some((card) => card.canEdit)
                ? t`Drag a card onto a day to set its due date.`
                : t`Cards without a start or due date.`}
            </p>
          </div>
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {unscheduled.length === 0 && (
              <li className="px-1 py-2 text-xs text-light-900 dark:text-dark-900">
                {t`Every card has a date.`}
              </li>
            )}
            {unscheduled.map((card) => (
              <li key={card.publicId}>
                <button
                  type="button"
                  draggable={card.canEdit}
                  {...dragHandlers(card.publicId)}
                  onClick={() => onOpenCard(card.publicId)}
                  className={twMerge(
                    "w-full rounded-md border-[1px] border-light-300 bg-light-50 px-2 py-1.5 text-left hover:bg-light-200 dark:border-dark-300 dark:bg-dark-50 dark:hover:bg-dark-200",
                    card.canEdit && "cursor-grab active:cursor-grabbing",
                  )}
                >
                  <span
                    className={twMerge(
                      "block truncate text-xs font-medium text-light-1000 dark:text-dark-1000",
                      card.completedAt && "line-through opacity-60",
                    )}
                  >
                    {card.title}
                  </span>
                  <span className="block truncate text-[11px] text-light-900 dark:text-dark-900">
                    {card.context}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}

function CalendarBar({
  segment,
  today,
  draggable,
  passThrough,
  dragHandlers,
  onOpen,
}: {
  segment: WeekSegment;
  today: Date;
  draggable: boolean;
  passThrough: boolean;
  dragHandlers: {
    onDragStart: (e: React.DragEvent) => void;
    onDragEnd: () => void;
  };
  onOpen: () => void;
}) {
  const { item, startCol, endCol, lane } = segment;
  const { card } = item;
  const isComplete = !!card.completedAt;
  const isOverdue =
    !isComplete && card.dueDate ? isBefore(card.dueDate, today) : false;
  const stripe = card.colourCode;
  const span = endCol - startCol + 1;

  return (
    <button
      type="button"
      draggable={draggable}
      {...dragHandlers}
      onClick={onOpen}
      title={`${card.title} · ${card.context}${isOverdue ? ` · ${t`Overdue`}` : ""}`}
      className={twMerge(
        "absolute flex items-center gap-1 overflow-hidden border-[1px] border-light-300 bg-light-50 px-1.5 text-left text-xs text-light-1000 shadow-sm hover:bg-light-200 dark:border-dark-400 dark:bg-dark-200 dark:text-dark-1000 dark:hover:bg-dark-300",
        segment.continuesBefore ? "rounded-l-none" : "rounded-l-md",
        segment.continuesAfter ? "rounded-r-none" : "rounded-r-md",
        draggable && "cursor-grab active:cursor-grabbing",
        passThrough && "pointer-events-none",
      )}
      style={{
        top: DAY_HEADER_HEIGHT + lane * LANE_HEIGHT,
        height: LANE_HEIGHT - 4,
        left: `calc(${(startCol / 7) * 100}% + 3px)`,
        width: `calc(${(span / 7) * 100}% - 6px)`,
        borderLeft: stripe ? `3px solid ${stripe}` : undefined,
      }}
    >
      {card.isMilestone && (
        <span
          aria-label={t`Milestone`}
          className="h-2 w-2 flex-shrink-0 rotate-45 bg-amber-500"
        />
      )}
      {isComplete && (
        <HiCheckCircle
          aria-label={t`Completed`}
          className="h-3.5 w-3.5 flex-shrink-0 text-green-600 dark:text-green-500"
        />
      )}
      {isOverdue && (
        <HiExclamationCircle
          aria-label={t`Overdue`}
          className="h-3.5 w-3.5 flex-shrink-0 text-red-600 dark:text-red-500"
        />
      )}
      <span
        className={twMerge(
          "truncate",
          isComplete && "text-light-900 line-through dark:text-dark-900",
        )}
      >
        {card.title}
      </span>
    </button>
  );
}

function DayPopover({
  day,
  items,
  onClose,
  onOpenCard,
  alignRight,
}: {
  day: Date;
  items: CalendarCard[];
  onClose: () => void;
  onOpenCard: (cardPublicId: string) => void;
  alignRight: boolean;
}) {
  const { dateLocale } = useLocalisation();
  return (
    <div
      role="dialog"
      aria-label={format(day, "PPP", { locale: dateLocale })}
      className={twMerge(
        "absolute top-1 z-20 w-60 rounded-lg border-[1px] border-light-300 bg-light-50 p-2 shadow-lg dark:border-dark-300 dark:bg-dark-100",
        alignRight ? "right-1" : "left-1",
      )}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-light-1000 dark:text-dark-1000">
          {format(day, "EEE d MMM", { locale: dateLocale })}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t`Close`}
          className="rounded p-0.5 text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
        >
          <HiXMark className="h-4 w-4" />
        </button>
      </div>
      <ul className="max-h-60 space-y-0.5 overflow-y-auto">
        {items.map(({ card }) => (
          <li key={card.publicId}>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCard(card.publicId);
              }}
              className="w-full rounded px-1.5 py-1 text-left hover:bg-light-200 dark:hover:bg-dark-200"
            >
              <span
                className={twMerge(
                  "block truncate text-xs text-light-1000 dark:text-dark-1000",
                  card.completedAt && "line-through opacity-60",
                )}
              >
                {card.title}
              </span>
              <span className="block truncate text-[11px] text-light-900 dark:text-dark-900">
                {card.context}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
