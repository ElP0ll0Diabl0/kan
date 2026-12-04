import type { Locale } from "date-fns";
import { t } from "@lingui/core/macro";
import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isWeekend,
  max as maxDate,
  min as minDate,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { useMemo } from "react";
import { twMerge } from "tailwind-merge";

export type Zoom = "week" | "month" | "quarter";

export const DAY_WIDTH: Record<Zoom, number> = {
  week: 36,
  month: 14,
  quarter: 5,
};

export const HEADER_HEIGHT = 52;

export interface TimeRange {
  start: Date;
  end: Date;
}

/**
 * The visible date range for a set of dates (plus today), padded and widened
 * to a sensible minimum for the zoom level.
 */
export function useTimeRange(
  dates: Date[],
  zoom: Zoom,
  weekStartsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6,
): TimeRange {
  // Recompute when the set of days changes, not on every new array.
  const key = dates.map((date) => startOfDay(date).getTime()).join(",");
  return useMemo(() => {
    const all = [startOfDay(new Date()), ...dates.map((d) => startOfDay(d))];
    const padBefore = zoom === "quarter" ? 30 : zoom === "month" ? 14 : 7;
    const minSpan = zoom === "quarter" ? 270 : zoom === "month" ? 120 : 42;
    let start = startOfWeek(addDays(minDate(all), -padBefore), {
      weekStartsOn,
    });
    let end = endOfWeek(addDays(maxDate(all), padBefore * 2), {
      weekStartsOn,
    });
    if (zoom === "quarter") {
      start = startOfMonth(start);
      end = endOfMonth(end);
    }
    if (differenceInCalendarDays(end, start) < minSpan)
      end = addDays(start, minSpan);
    return { start: startOfDay(start), end: startOfDay(end) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, zoom, weekStartsOn]);
}

/** Pixel offset of a day from the start of the range. */
export const makeXOf = (range: TimeRange, dayWidth: number) => (date: Date) =>
  differenceInCalendarDays(date, range.start) * dayWidth;

export const totalDaysOf = (range: TimeRange) =>
  differenceInCalendarDays(range.end, range.start) + 1;

export function ZoomControl({
  zoom,
  onChange,
  options = ["week", "month", "quarter"],
}: {
  zoom: Zoom;
  onChange: (zoom: Zoom) => void;
  options?: Zoom[];
}) {
  const labels: Record<Zoom, string> = {
    week: t`Weeks`,
    month: t`Months`,
    quarter: t`Quarters`,
  };
  return (
    <div
      role="group"
      aria-label={t`Zoom`}
      className="inline-flex rounded-md border-[1px] border-light-300 p-0.5 dark:border-dark-300"
    >
      {options.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={zoom === key}
          onClick={() => onChange(key)}
          className={twMerge(
            "rounded px-2.5 py-1 text-xs font-medium",
            zoom === key
              ? "bg-light-200 text-light-1000 dark:bg-dark-300 dark:text-dark-1000"
              : "text-light-900 hover:text-light-1000 dark:text-dark-900 dark:hover:text-dark-1000",
          )}
        >
          {labels[key]}
        </button>
      ))}
    </div>
  );
}

const weekStartsIn = (range: TimeRange, weekStartsOn: number) =>
  eachDayOfInterval(range).filter((d) => d.getDay() === weekStartsOn);

/** Month row above a day (week zoom), week (month zoom) or bare (quarter) row. */
export function TimeScaleHeader({
  range,
  zoom,
  dayWidth,
  weekStartsOn,
  dateLocale,
}: {
  range: TimeRange;
  zoom: Zoom;
  dayWidth: number;
  weekStartsOn: number;
  dateLocale: Locale;
}) {
  const xOf = makeXOf(range, dayWidth);
  const today = startOfDay(new Date());
  const months = eachMonthOfInterval(range);
  const days = zoom === "week" ? eachDayOfInterval(range) : [];
  const weekStarts = zoom === "month" ? weekStartsIn(range, weekStartsOn) : [];

  return (
    <div
      className="relative"
      style={{ width: totalDaysOf(range) * dayWidth, height: HEADER_HEIGHT }}
    >
      {months.map((month) => {
        const start = maxDate([month, range.start]);
        const end = minDate([endOfMonth(month), range.end]);
        const left = xOf(start);
        return (
          <div
            key={month.toISOString()}
            className="absolute top-0 h-6 truncate border-l-[1px] border-light-300 px-1.5 pt-1 text-xs font-medium text-light-1000 dark:border-dark-300 dark:text-dark-1000"
            style={{ left, width: xOf(end) + dayWidth - left }}
          >
            {format(month, zoom === "quarter" ? "MMM yy" : "LLLL yyyy", {
              locale: dateLocale,
            })}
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
  );
}

/** Weekend shading (week zoom) and week/month gridlines for the body. */
export function TimeScaleGrid({
  range,
  zoom,
  dayWidth,
  weekStartsOn,
}: {
  range: TimeRange;
  zoom: Zoom;
  dayWidth: number;
  weekStartsOn: number;
}) {
  const xOf = makeXOf(range, dayWidth);
  const lines =
    zoom === "month"
      ? weekStartsIn(range, weekStartsOn)
      : eachMonthOfInterval(range);
  return (
    <>
      {zoom === "week" &&
        eachDayOfInterval(range).map((day) =>
          isWeekend(day) ? (
            <div
              key={`we-${day.toISOString()}`}
              className="absolute inset-y-0 bg-light-100 dark:bg-dark-100"
              style={{ left: xOf(day), width: dayWidth }}
            />
          ) : null,
        )}
      {lines.map((date) => (
        <div
          key={`grid-${date.toISOString()}`}
          className="absolute inset-y-0 border-l-[1px] border-light-200 dark:border-dark-200"
          style={{ left: xOf(maxDate([date, range.start])) }}
        />
      ))}
    </>
  );
}

export function TodayLine({
  range,
  dayWidth,
}: {
  range: TimeRange;
  dayWidth: number;
}) {
  const x = makeXOf(range, dayWidth)(startOfDay(new Date()));
  return (
    <div
      className="pointer-events-none absolute inset-y-0 w-0.5 bg-light-1000/70 dark:bg-dark-1000/70"
      style={{ left: x + dayWidth / 2 - 1 }}
    />
  );
}

export function DateMarker({ x, label }: { x: number; label: string }) {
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
