import Link from "next/link";
import { useRouter } from "next/router";
import { t } from "@lingui/core/macro";
import { useMemo } from "react";
import {
  HiOutlineBars3BottomLeft,
  HiOutlineCalendarDays,
  HiOutlineExclamationTriangle,
  HiOutlineMap,
  HiOutlineRectangleStack,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { GetWorkspaceReportOutput } from "@kan/api/types";

import type { GanttGroup } from "~/components/schedule/GanttChart";
import type { ScheduleItem } from "~/components/schedule/types";
import Button from "~/components/Button";
import CheckboxDropdown from "~/components/CheckboxDropdown";
import { PageHead } from "~/components/PageHead";
import CardCalendar from "~/components/schedule/CardCalendar";
import GanttChart from "~/components/schedule/GanttChart";
import Toggle from "~/components/Toggle";
import { useWorkspace } from "~/providers/workspace";
import { api } from "~/utils/api";
import CardModal from "~/views/card/CardModal";
import RoadmapView from "./RoadmapView";
import { useReportCardUpdate } from "./useReportCardUpdate";

type Report = GetWorkspaceReportOutput;

const REPORT_VIEWS = ["calendar", "roadmap", "gantt"] as const;
type ReportView = (typeof REPORT_VIEWS)[number];

const asArray = (value: string | string[] | undefined) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

export default function ReportsView() {
  const router = useRouter();
  const utils = api.useUtils();
  const { workspace } = useWorkspace();
  const workspacePublicId = workspace.publicId;

  const { data, isLoading, error } = api.report.workspace.useQuery(
    { workspacePublicId },
    { enabled: workspacePublicId.length >= 12 },
  );
  const updateCard = useReportCardUpdate(workspacePublicId);

  // ── URL state: view, board filter, toggles, open card ──
  const view: ReportView = REPORT_VIEWS.includes(
    router.query.view as ReportView,
  )
    ? (router.query.view as ReportView)
    : "calendar";
  const selectedBoards = asArray(router.query.boards);
  const projectsOnly = router.query.projects === "1";
  const hideCompleted = router.query.hideCompleted === "1";
  const cardModalId =
    typeof router.query.card === "string" ? router.query.card : undefined;

  const setQuery = (patch: Record<string, string | string[] | undefined>) => {
    const query = { ...router.query, ...patch };
    for (const [key, value] of Object.entries(query))
      if (value === undefined || (Array.isArray(value) && value.length === 0))
        delete query[key];
    void router.replace({ pathname: router.pathname, query }, undefined, {
      shallow: true,
    });
  };

  const openCard = (cardPublicId: string) => setQuery({ card: cardPublicId });
  const closeCard = () => {
    setQuery({ card: undefined });
    void utils.report.workspace.invalidate({ workspacePublicId });
  };

  // ── Filtering ──
  const { boards, cards, boardByPublicId } = useMemo(() => {
    const empty = {
      boards: [] as Report["boards"],
      cards: [] as Report["cards"],
      boardByPublicId: new Map<string, Report["boards"][number]>(),
    };
    if (!data) return empty;
    const boards = data.boards.filter(
      (board) =>
        (!projectsOnly || board.isProject) &&
        (selectedBoards.length === 0 ||
          selectedBoards.includes(board.publicId)),
    );
    const boardByPublicId = new Map(
      boards.map((board) => [board.publicId, board]),
    );
    const cards = data.cards.filter(
      (card) =>
        boardByPublicId.has(card.boardPublicId) &&
        (!hideCompleted || !card.completedAt),
    );
    return { boards, cards, boardByPublicId };
    // selectedBoards is derived from the query each render; key on its value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, projectsOnly, hideCompleted, selectedBoards.join(",")]);

  const toItem = (card: Report["cards"][number]): ScheduleItem => {
    const board = boardByPublicId.get(card.boardPublicId);
    return {
      publicId: card.publicId,
      title: card.title,
      startDate: card.startDate,
      dueDate: card.dueDate,
      completedAt: card.completedAt,
      isMilestone: card.isMilestone,
      colourCode: card.colourCode,
      context: `${board?.name ?? ""} · ${card.listName}`,
      canEdit: board?.canEditCards ?? false,
    };
  };

  const items = useMemo(
    () => cards.map(toItem),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, boardByPublicId],
  );

  const ganttGroups = useMemo<GanttGroup[]>(() => {
    const itemsByBoard = new Map<string, ScheduleItem[]>();
    cards.forEach((card, i) => {
      const list = itemsByBoard.get(card.boardPublicId) ?? [];
      list.push(items[i]!);
      itemsByBoard.set(card.boardPublicId, list);
    });
    return boards
      .filter((board) => itemsByBoard.has(board.publicId))
      .map((board) => ({
        key: board.publicId,
        name: board.name,
        href: `/boards/${board.publicId}/${board.isProject ? "timeline" : "overview"}`,
        items: itemsByBoard.get(board.publicId)!,
      }));
  }, [boards, cards, items]);

  const tabs: { key: ReportView; label: string; icon: React.ReactNode }[] = [
    {
      key: "calendar",
      label: t`Calendar`,
      icon: <HiOutlineCalendarDays className="h-4 w-4" />,
    },
    {
      key: "roadmap",
      label: t`Roadmap`,
      icon: <HiOutlineMap className="h-4 w-4" />,
    },
    {
      key: "gantt",
      label: t`Gantt`,
      icon: <HiOutlineBars3BottomLeft className="h-4 w-4" />,
    },
  ];

  const filterCount =
    selectedBoards.length + (projectsOnly ? 1 : 0) + (hideCompleted ? 1 : 0);

  const filters = (
    <div className="flex flex-wrap items-center gap-3">
      <CheckboxDropdown
        items={(data?.boards ?? [])
          .filter((board) => !projectsOnly || board.isProject)
          .map((board) => ({
            key: board.publicId,
            value: board.name,
            selected: selectedBoards.includes(board.publicId),
          }))}
        handleSelect={(_group, item) =>
          setQuery({
            boards: selectedBoards.includes(item.key)
              ? selectedBoards.filter((id) => id !== item.key)
              : [...selectedBoards, item.key],
          })
        }
        menuSpacing="md"
        position="left"
      >
        <Button
          variant="secondary"
          size="sm"
          iconLeft={<HiOutlineRectangleStack />}
          disabled={!data}
        >
          {selectedBoards.length
            ? t`${selectedBoards.length} boards`
            : t`All boards`}
        </Button>
      </CheckboxDropdown>
      <Toggle
        label={t`Projects only`}
        isChecked={projectsOnly}
        onChange={() => setQuery({ projects: projectsOnly ? undefined : "1" })}
      />
      {view !== "roadmap" && (
        <Toggle
          label={t`Hide completed`}
          isChecked={hideCompleted}
          onChange={() =>
            setQuery({ hideCompleted: hideCompleted ? undefined : "1" })
          }
        />
      )}
      {filterCount > 0 && (
        <button
          type="button"
          onClick={() =>
            setQuery({
              boards: undefined,
              projects: undefined,
              hideCompleted: undefined,
            })
          }
          className="text-xs text-light-900 underline hover:text-light-1000 dark:text-dark-900 dark:hover:text-dark-1000"
        >
          {t`Clear filters`}
        </button>
      )}
    </div>
  );

  return (
    <>
      <PageHead title={t`Reports | ${workspace.name ?? t`Workspace`}`} />
      <div className="flex h-full min-h-0 flex-col">
        <div className="px-5 pt-6 md:px-8 md:pt-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-bold tracking-tight text-neutral-900 dark:text-dark-1000 sm:text-[1.2rem]">
                {t`Reports`}
              </h1>
              <p className="text-xs text-light-900 dark:text-dark-900">
                {t`Dated cards and projects across every board you can see in this workspace.`}
              </p>
            </div>
            {filters}
          </div>
          <nav
            aria-label={t`Report views`}
            className="mb-4 flex gap-1 border-b border-light-300 dark:border-dark-300"
          >
            {tabs.map((tab) => (
              <Link
                key={tab.key}
                href={{
                  pathname: router.pathname,
                  query: { ...router.query, view: tab.key },
                }}
                shallow
                replace
                aria-current={view === tab.key ? "page" : undefined}
                className={twMerge(
                  "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                  view === tab.key
                    ? "border-light-1000 text-light-1000 dark:border-dark-1000 dark:text-dark-1000"
                    : "border-transparent text-light-900 hover:border-light-600 hover:text-light-1000 dark:text-dark-900 dark:hover:border-dark-600 dark:hover:text-dark-1000",
                )}
              >
                {tab.icon}
                {tab.label}
              </Link>
            ))}
          </nav>
          {data?.truncated && (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-light-1000 dark:text-dark-1000">
              <HiOutlineExclamationTriangle className="h-4 w-4 text-amber-600" />
              {t`This workspace has more dated cards than a report can show at once. Filter by board to see them all.`}
            </p>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col px-5 pb-5 md:px-8">
          {error ? (
            <p className="text-sm text-light-900 dark:text-dark-900">
              {error.data?.code === "FORBIDDEN"
                ? t`You don't have permission to view reports in this workspace.`
                : t`Unable to load reports. Please try again later.`}
            </p>
          ) : isLoading || !data ? (
            <div className="h-96 animate-pulse rounded-lg bg-light-200 dark:bg-dark-100" />
          ) : view === "calendar" ? (
            <CardCalendar
              items={items}
              onChange={(item, patch) => updateCard(item.publicId, patch)}
              onOpenCard={openCard}
              showUnscheduledPanel={false}
            />
          ) : view === "roadmap" ? (
            <RoadmapView boards={boards} cards={cards} onOpenCard={openCard} />
          ) : (
            <GanttChart
              groups={ganttGroups}
              links={data.links}
              onChange={(item, patch) => updateCard(item.publicId, patch)}
              onOpenCard={openCard}
              labelHeader={t`Board / card`}
              emptyMessage={t`No dated cards match the current filters.`}
            />
          )}
        </div>
      </div>

      {cardModalId && (
        <CardModal cardPublicId={cardModalId} onClose={closeCard} />
      )}
    </>
  );
}
