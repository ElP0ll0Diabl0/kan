import { t } from "@lingui/core/macro";
import {
  addDays,
  addWeeks,
  differenceInCalendarDays,
  format,
  isBefore,
  startOfDay,
  startOfWeek,
} from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineCheckCircle,
  HiOutlineExclamationCircle,
  HiOutlineRectangleStack,
  HiOutlineTableCells,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { GetBoardByIdOutput } from "@kan/api/types";

import { useLocalisation } from "~/hooks/useLocalisation";

type Board = NonNullable<GetBoardByIdOutput>;

const WEEKS = 12;
const MAX_BAR_ROWS = 10;

/**
 * Chart colours (validated light/dark pairs). "Completed" is always series 1;
 * "Created" is series 2; open work is a neutral remainder.
 */
const VIZ_VARS =
  "[--series-1:#257de0] [--series-2:#f47230] [--remainder:#d4d4d4] [--grid:#ececec] " +
  "dark:[--series-1:#338ced] dark:[--series-2:#e76624] dark:[--remainder:#4a4a4a] dark:[--grid:#2a2a2a]";

interface StackRow {
  key: string;
  label: string;
  swatch?: string;
  completed: number;
  open: number;
}

export default function BoardAnalyticsView({ board }: { board: Board }) {
  const { dateLocale } = useLocalisation();
  const weekStartsOn = dateLocale.options?.weekStartsOn ?? 1;

  const stats = useMemo(() => {
    const today = startOfDay(new Date());
    const weekAhead = addDays(today, 7);
    const cards = board.lists.flatMap((list) => list.cards);

    const isDone = (card: (typeof cards)[number]) => !!card.completedAt;

    const byList: StackRow[] = board.lists.map((list) => ({
      key: list.publicId,
      label: list.name,
      completed: list.cards.filter(isDone).length,
      open: list.cards.filter((card) => !isDone(card)).length,
    }));

    const assignees = new Map<string, StackRow>();
    const unassigned: StackRow = {
      key: "__unassigned",
      label: t`Unassigned`,
      completed: 0,
      open: 0,
    };
    for (const card of cards) {
      const field = isDone(card) ? "completed" : "open";
      if (card.members.length === 0) unassigned[field]++;
      for (const member of card.members) {
        const row = assignees.get(member.publicId) ?? {
          key: member.publicId,
          label: member.user?.name || member.user?.email || member.email,
          completed: 0,
          open: 0,
        };
        row[field]++;
        assignees.set(member.publicId, row);
      }
    }
    const byAssignee = foldRows(
      [...assignees.values()].sort(
        (a, b) => b.open + b.completed - (a.open + a.completed),
      ),
    );
    if (unassigned.open + unassigned.completed > 0) byAssignee.push(unassigned);

    const labels = new Map<string, StackRow>();
    for (const card of cards)
      for (const label of card.labels) {
        const row = labels.get(label.publicId) ?? {
          key: label.publicId,
          label: label.name,
          swatch: label.colourCode ?? undefined,
          completed: 0,
          open: 0,
        };
        row[isDone(card) ? "completed" : "open"]++;
        labels.set(label.publicId, row);
      }
    const byLabel = foldRows(
      [...labels.values()].sort(
        (a, b) => b.open + b.completed - (a.open + a.completed),
      ),
    );

    const firstWeek = startOfWeek(addWeeks(today, -(WEEKS - 1)), {
      weekStartsOn,
    });
    const weeks = Array.from({ length: WEEKS }, (_, i) => ({
      start: addWeeks(firstWeek, i),
      created: 0,
      completed: 0,
    }));
    const weekIndex = (date: Date) => {
      const index = Math.round(
        differenceInCalendarDays(
          startOfWeek(date, { weekStartsOn }),
          firstWeek,
        ) / 7,
      );
      return index >= 0 && index < WEEKS ? index : -1;
    };
    for (const card of cards) {
      const created = weekIndex(card.createdAt);
      if (created !== -1) weeks[created]!.created++;
      if (card.completedAt) {
        const completed = weekIndex(card.completedAt);
        if (completed !== -1) weeks[completed]!.completed++;
      }
    }

    const completed = cards.filter(isDone).length;
    return {
      total: cards.length,
      completed,
      open: cards.length - completed,
      overdue: cards.filter(
        (card) =>
          !isDone(card) && card.dueDate && isBefore(card.dueDate, today),
      ).length,
      dueSoon: cards.filter(
        (card) =>
          !isDone(card) &&
          card.dueDate &&
          !isBefore(card.dueDate, today) &&
          isBefore(card.dueDate, weekAhead),
      ).length,
      milestones: cards.filter((card) => card.isMilestone).length,
      milestonesDone: cards.filter((card) => card.isMilestone && isDone(card))
        .length,
      byList,
      byAssignee,
      byLabel,
      weeks,
    };
  }, [board.lists, weekStartsOn]);

  const percent = stats.total
    ? Math.round((stats.completed / stats.total) * 100)
    : 0;

  return (
    <div className={twMerge("px-5 pb-8 md:px-8", VIZ_VARS)}>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          icon={<HiOutlineRectangleStack />}
          label={t`Total cards`}
          value={stats.total}
        />
        <StatTile
          icon={<HiOutlineCheckCircle />}
          label={t`Completed`}
          value={stats.completed}
          detail={t`${percent}% of cards`}
        />
        <StatTile
          icon={<HiOutlineChartBar />}
          label={t`Open`}
          value={stats.open}
        />
        <StatTile
          icon={
            <HiOutlineExclamationCircle className="text-red-600 dark:text-red-500" />
          }
          label={t`Overdue`}
          value={stats.overdue}
        />
        <StatTile
          icon={<HiOutlineCalendarDays />}
          label={t`Due in the next 7 days`}
          value={stats.dueSoon}
          detail={
            stats.milestones
              ? t`${stats.milestonesDone} of ${stats.milestones} milestones done`
              : undefined
          }
        />
      </div>

      {stats.total === 0 ? (
        <p className="rounded-lg border-[1px] border-dashed border-light-400 p-8 text-center text-sm text-light-900 dark:border-dark-400 dark:text-dark-900">
          {t`No cards match the current filters.`}
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard
            title={t`Created vs completed`}
            subtitle={t`Cards per week, last ${WEEKS} weeks`}
            className="xl:col-span-2"
            table={
              <DataTable
                headers={[t`Week of`, t`Created`, t`Completed`]}
                rows={stats.weeks.map((week) => [
                  format(week.start, "d MMM", { locale: dateLocale }),
                  week.created,
                  week.completed,
                ])}
              />
            }
          >
            <TrendChart weeks={stats.weeks} />
          </ChartCard>

          <ChartCard
            title={t`Progress by list`}
            subtitle={t`Completed and open cards in each list`}
            table={<StackTable rows={stats.byList} firstHeader={t`List`} />}
          >
            <StackedBars rows={stats.byList} />
          </ChartCard>

          <ChartCard
            title={t`Workload by assignee`}
            subtitle={t`Cards assigned to each member`}
            table={
              <StackTable rows={stats.byAssignee} firstHeader={t`Assignee`} />
            }
          >
            <StackedBars rows={stats.byAssignee} />
          </ChartCard>

          {stats.byLabel.length > 0 && (
            <ChartCard
              title={t`Cards by label`}
              subtitle={t`Completed and open cards with each label`}
              table={<StackTable rows={stats.byLabel} firstHeader={t`Label`} />}
            >
              <StackedBars rows={stats.byLabel} />
            </ChartCard>
          )}
        </div>
      )}
    </div>
  );
}

/** Keeps the largest rows and folds the rest into "Other". */
function foldRows(rows: StackRow[]): StackRow[] {
  if (rows.length <= MAX_BAR_ROWS) return rows;
  const kept = rows.slice(0, MAX_BAR_ROWS - 1);
  const rest = rows.slice(MAX_BAR_ROWS - 1);
  kept.push({
    key: "__other",
    label: t`Other (${rest.length})`,
    completed: rest.reduce((sum, row) => sum + row.completed, 0),
    open: rest.reduce((sum, row) => sum + row.open, 0),
  });
  return kept;
}

function StatTile({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border-[1px] border-light-300 p-4 dark:border-dark-300">
      <div className="flex items-center gap-1.5 text-xs font-medium text-light-900 dark:text-dark-900 [&>svg]:h-4 [&>svg]:w-4">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-light-1000 dark:text-dark-1000">
        {value}
      </div>
      {detail && (
        <div className="mt-0.5 text-xs text-light-900 dark:text-dark-900">
          {detail}
        </div>
      )}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  table,
  className,
  children,
}: {
  title: string;
  subtitle: string;
  table: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section
      className={twMerge(
        "rounded-lg border-[1px] border-light-300 p-4 dark:border-dark-300",
        className,
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-light-1000 dark:text-dark-1000">
            {title}
          </h3>
          <p className="text-xs text-light-900 dark:text-dark-900">
            {subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-light-900 hover:bg-light-200 hover:text-light-1000 dark:text-dark-900 dark:hover:bg-dark-200 dark:hover:text-dark-1000"
        >
          {showTable ? (
            <HiOutlineChartBar className="h-4 w-4" />
          ) : (
            <HiOutlineTableCells className="h-4 w-4" />
          )}
          {showTable ? t`Chart` : t`Table`}
        </button>
      </div>
      {showTable ? table : children}
    </section>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-light-900 dark:text-dark-900">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ background: item.color }}
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function StackedBars({ rows }: { rows: StackRow[] }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const maxTotal = Math.max(1, ...rows.map((row) => row.completed + row.open));

  return (
    <div>
      <Legend
        items={[
          { label: t`Completed`, color: "var(--series-1)" },
          { label: t`Open`, color: "var(--remainder)" },
        ]}
      />
      <ul className="space-y-1.5">
        {rows.map((row) => {
          const total = row.completed + row.open;
          const completedPct = (row.completed / maxTotal) * 100;
          const openPct = (row.open / maxTotal) * 100;
          const isHovered = hovered === row.key;
          return (
            <li
              key={row.key}
              className="relative grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-2"
              onMouseEnter={() => setHovered(row.key)}
              onMouseLeave={() => setHovered(null)}
            >
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-light-1000 dark:text-dark-1000">
                {row.swatch && (
                  <span
                    className="h-2 w-2 flex-shrink-0 rounded-full"
                    style={{ background: row.swatch }}
                  />
                )}
                <span className="truncate" title={row.label}>
                  {row.label}
                </span>
              </span>
              <span
                className={twMerge(
                  "flex h-3.5 gap-[2px] rounded",
                  isHovered &&
                    "outline outline-1 outline-offset-2 outline-light-600 dark:outline-dark-600",
                )}
              >
                {row.completed > 0 && (
                  <span
                    className="h-full rounded-l-[4px] last:rounded-r-[4px]"
                    style={{
                      width: `${completedPct}%`,
                      background: "var(--series-1)",
                    }}
                  />
                )}
                {row.open > 0 && (
                  <span
                    className="h-full rounded-r-[4px] first:rounded-l-[4px]"
                    style={{
                      width: `${openPct}%`,
                      background: "var(--remainder)",
                    }}
                  />
                )}
              </span>
              <span className="text-right text-xs tabular-nums text-light-900 dark:text-dark-900">
                {total}
              </span>
              {isHovered && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute -top-8 left-36 z-10 whitespace-nowrap rounded-md bg-light-1000 px-2 py-1 text-xs text-light-50 shadow dark:bg-dark-1000 dark:text-dark-50"
                >
                  {row.label}: {t`${row.completed} completed`} ·{" "}
                  {t`${row.open} open`}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry?.contentRect.width ?? 0),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function TrendChart({
  weeks,
}: {
  weeks: { start: Date; created: number; completed: number }[];
}) {
  const { dateLocale } = useLocalisation();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const height = 200;
  const margin = { top: 12, right: 72, bottom: 24, left: 28 };
  const plotWidth = Math.max(0, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const maxValue = Math.max(
    4,
    ...weeks.flatMap((week) => [week.created, week.completed]),
  );
  const niceMax = Math.ceil(maxValue / 4) * 4;
  const x = (i: number) =>
    margin.left + (weeks.length > 1 ? (i / (weeks.length - 1)) * plotWidth : 0);
  const y = (value: number) =>
    margin.top + plotHeight - (value / niceMax) * plotHeight;
  const line = (key: "created" | "completed") =>
    weeks
      .map((week, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(week[key])}`)
      .join(" ");

  const last = weeks.length - 1;
  const ticks = [0, niceMax / 4, niceMax / 2, (3 * niceMax) / 4, niceMax];
  const series = [
    {
      key: "completed" as const,
      label: t`Completed`,
      color: "var(--series-1)",
    },
    { key: "created" as const, label: t`Created`, color: "var(--series-2)" },
  ];
  // Keep the end labels apart when the two lines finish close together.
  const endY = series.map((s) => y(weeks[last]?.[s.key] ?? 0));
  if (Math.abs(endY[0]! - endY[1]!) < 14) {
    const mid = (endY[0]! + endY[1]!) / 2;
    const order = endY[0]! <= endY[1]! ? [-7, 7] : [7, -7];
    endY[0] = mid + order[0]!;
    endY[1] = mid + order[1]!;
  }

  const hovered = hoverIndex !== null ? weeks[hoverIndex] : undefined;

  return (
    <div>
      <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
      <div ref={ref} className="relative">
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={t`Line chart of cards created and completed per week`}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const px = e.clientX - rect.left - margin.left;
              const i = Math.round((px / plotWidth) * (weeks.length - 1));
              setHoverIndex(Math.min(Math.max(i, 0), weeks.length - 1));
            }}
            onMouseLeave={() => setHoverIndex(null)}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={margin.left}
                  x2={margin.left + plotWidth}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="var(--grid)"
                />
                <text
                  x={margin.left - 6}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-light-900 text-[10px] tabular-nums dark:fill-dark-900"
                >
                  {tick}
                </text>
              </g>
            ))}
            {weeks.map((week, i) =>
              i % 2 === last % 2 ? (
                <text
                  key={week.start.toISOString()}
                  x={x(i)}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-light-900 text-[10px] dark:fill-dark-900"
                >
                  {format(week.start, "d MMM", { locale: dateLocale })}
                </text>
              ) : null,
            )}
            {hoverIndex !== null && (
              <line
                x1={x(hoverIndex)}
                x2={x(hoverIndex)}
                y1={margin.top}
                y2={margin.top + plotHeight}
                className="stroke-light-600 dark:stroke-dark-600"
              />
            )}
            {series.map((s, si) => (
              <g key={s.key}>
                <path
                  d={line(s.key)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {hoverIndex !== null && (
                  <circle
                    cx={x(hoverIndex)}
                    cy={y(weeks[hoverIndex]![s.key])}
                    r={4}
                    fill={s.color}
                    className="stroke-light-50 dark:stroke-dark-50"
                    strokeWidth={2}
                  />
                )}
                <text
                  x={x(last) + 8}
                  y={endY[si]}
                  dominantBaseline="middle"
                  className="fill-light-1000 text-[11px] dark:fill-dark-1000"
                >
                  {s.label} {weeks[last]?.[s.key]}
                </text>
              </g>
            ))}
          </svg>
        )}
        {hovered && hoverIndex !== null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-light-1000 px-2 py-1 text-xs text-light-50 shadow dark:bg-dark-1000 dark:text-dark-50"
            style={{ left: x(hoverIndex) }}
          >
            <div className="font-medium">
              {t`Week of ${format(hovered.start, "d MMM", { locale: dateLocale })}`}
            </div>
            <div>
              {t`Completed`}: {hovered.completed} · {t`Created`}:{" "}
              {hovered.created}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StackTable({
  rows,
  firstHeader,
}: {
  rows: StackRow[];
  firstHeader: string;
}) {
  return (
    <DataTable
      headers={[firstHeader, t`Completed`, t`Open`, t`Total`]}
      rows={rows.map((row) => [
        row.label,
        row.completed,
        row.open,
        row.completed + row.open,
      ])}
    />
  );
}

function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-light-50 dark:bg-dark-50">
          <tr>
            {headers.map((header, i) => (
              <th
                key={header}
                scope="col"
                className={twMerge(
                  "border-b-[1px] border-light-300 py-1.5 font-medium text-light-900 dark:border-dark-300 dark:text-dark-900",
                  i > 0 && "text-right",
                )}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr
              key={r}
              className="border-b-[1px] border-light-200 last:border-b-0 dark:border-dark-200"
            >
              {row.map((cell, i) => (
                <td
                  key={i}
                  className={twMerge(
                    "py-1.5 text-light-1000 dark:text-dark-1000",
                    i > 0 && "text-right tabular-nums",
                  )}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
