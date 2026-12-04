import { t } from "@lingui/core/macro";
import { format, isBefore, isSameYear, startOfDay } from "date-fns";
import { useMemo, useState } from "react";
import {
  HiCheckCircle,
  HiChevronDown,
  HiChevronRight,
  HiChevronUpDown,
  HiMiniArrowDown,
  HiMiniArrowUp,
  HiOutlinePlusSmall,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { GetBoardByIdInput, GetBoardByIdOutput } from "@kan/api/types";

import Avatar from "~/components/Avatar";
import Badge from "~/components/Badge";
import LabelIcon from "~/components/LabelIcon";
import { useLocalisation } from "~/hooks/useLocalisation";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { getAvatarUrl } from "~/utils/helpers";

type Board = NonNullable<GetBoardByIdOutput>;
type BoardCard = Board["lists"][number]["cards"][number];

type SortKey = "manual" | "title" | "startDate" | "dueDate";
type SortDirection = "asc" | "desc";

interface BoardListViewProps {
  board: Board;
  queryParams: GetBoardByIdInput;
  canEditCard: boolean;
  canCreateCard: boolean;
  onOpenCard: (cardPublicId: string) => void;
  onAddCard: (listPublicId: string) => void;
}

export default function BoardListView({
  board,
  queryParams,
  canEditCard,
  canCreateCard,
  onOpenCard,
  onAddCard,
}: BoardListViewProps) {
  const { dateLocale } = useLocalisation();
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: "manual",
    direction: "asc",
  });

  const toggleComplete = api.card.update.useMutation({
    onMutate: async (args) => {
      await utils.board.byId.cancel();
      const previous = utils.board.byId.getData(queryParams);
      utils.board.byId.setData(queryParams, (old) =>
        old
          ? {
              ...old,
              lists: old.lists.map((list) => ({
                ...list,
                cards: list.cards.map((card) =>
                  card.publicId === args.cardPublicId
                    ? {
                        ...card,
                        completedAt: args.completed ? new Date() : null,
                      }
                    : card,
                ),
              })),
            }
          : old,
      );
      return { previous };
    },
    onError: (_error, _args, context) => {
      utils.board.byId.setData(queryParams, context?.previous);
      showPopup({
        header: t`Unable to update card`,
        message: t`Please try again later, or contact customer support.`,
        icon: "error",
      });
    },
    onSettled: async () => {
      await utils.board.byId.invalidate(queryParams);
    },
  });

  const sortCards = useMemo(() => {
    return (cards: BoardCard[]) => {
      if (sort.key === "manual") return cards;
      const key = sort.key;
      const dir = sort.direction === "asc" ? 1 : -1;
      return [...cards].sort((a, b) => {
        if (key === "title") return dir * a.title.localeCompare(b.title);
        const av = a[key];
        const bv = b[key];
        // Cards without the date always sort last, whichever the direction.
        if (!av && !bv) return 0;
        if (!av) return 1;
        if (!bv) return -1;
        return dir * (av.getTime() - bv.getTime());
      });
    };
  }, [sort]);

  const toggleSort = (key: SortKey) =>
    setSort((current) =>
      current.key !== key
        ? { key, direction: "asc" }
        : current.direction === "asc"
          ? { key, direction: "desc" }
          : { key: "manual", direction: "asc" },
    );

  const toggleGroup = (listPublicId: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(listPublicId)) next.delete(listPublicId);
      else next.add(listPublicId);
      return next;
    });

  const now = new Date();
  const formatShort = (date: Date) =>
    format(date, isSameYear(date, now) ? "MMM d" : "MMM d, yyyy", {
      locale: dateLocale,
    });

  const SortHeader = ({
    sortKey,
    children,
    className,
  }: {
    sortKey: SortKey;
    children: React.ReactNode;
    className?: string;
  }) => {
    const active = sort.key === sortKey;
    return (
      <th
        scope="col"
        aria-sort={
          active
            ? sort.direction === "asc"
              ? "ascending"
              : "descending"
            : "none"
        }
        className={twMerge("px-3 py-2 text-left font-medium", className)}
      >
        <button
          type="button"
          onClick={() => toggleSort(sortKey)}
          className="inline-flex items-center gap-1 hover:text-light-1000 dark:hover:text-dark-1000"
        >
          {children}
          {active ? (
            sort.direction === "asc" ? (
              <HiMiniArrowUp className="h-3.5 w-3.5" />
            ) : (
              <HiMiniArrowDown className="h-3.5 w-3.5" />
            )
          ) : (
            <HiChevronUpDown className="h-3.5 w-3.5 opacity-50" />
          )}
        </button>
      </th>
    );
  };

  const totalCards = board.lists.reduce((n, l) => n + l.cards.length, 0);

  return (
    <div className="h-full overflow-auto px-4 pb-10 md:px-8">
      <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-light-100 text-xs text-light-900 dark:bg-dark-50 dark:text-dark-900">
          <tr>
            <SortHeader
              sortKey="title"
              className="w-[44%] border-b border-light-300 dark:border-dark-300"
            >
              {t`Name`}
            </SortHeader>
            <th
              scope="col"
              className="border-b border-light-300 px-3 py-2 text-left font-medium dark:border-dark-300"
            >
              {t`Assignees`}
            </th>
            <SortHeader
              sortKey="startDate"
              className="border-b border-light-300 dark:border-dark-300"
            >
              {t`Start`}
            </SortHeader>
            <SortHeader
              sortKey="dueDate"
              className="border-b border-light-300 dark:border-dark-300"
            >
              {t`Due`}
            </SortHeader>
            <th
              scope="col"
              className="border-b border-light-300 px-3 py-2 text-left font-medium dark:border-dark-300"
            >
              {t`Labels`}
            </th>
            <th
              scope="col"
              className="border-b border-light-300 px-3 py-2 text-left font-medium dark:border-dark-300"
            >
              {t`Checklist`}
            </th>
          </tr>
        </thead>
        {board.lists.map((list) => {
          const isCollapsed = collapsed.has(list.publicId);
          const cards = sortCards(list.cards);
          return (
            <tbody key={list.publicId}>
              <tr>
                <th
                  colSpan={6}
                  scope="rowgroup"
                  className="border-b border-light-300 px-1 pb-1 pt-5 text-left dark:border-dark-300"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(list.publicId)}
                    aria-expanded={!isCollapsed}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-sm font-semibold text-light-1000 hover:bg-light-200 dark:text-dark-1000 dark:hover:bg-dark-100"
                  >
                    {isCollapsed ? (
                      <HiChevronRight className="h-4 w-4" />
                    ) : (
                      <HiChevronDown className="h-4 w-4" />
                    )}
                    {list.name}
                    <span className="ml-1 text-xs font-normal text-light-900 dark:text-dark-900">
                      {list.cards.length}
                    </span>
                    {list.isDone && (
                      <span className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-green-600/10 px-1.5 text-[10px] font-medium text-green-700 dark:text-green-400">
                        <HiCheckCircle className="h-3 w-3" />
                        {t`Done`}
                      </span>
                    )}
                  </button>
                </th>
              </tr>
              {!isCollapsed &&
                cards.map((card) => {
                  const isComplete = !!card.completedAt;
                  const isOverdue =
                    !isComplete &&
                    !!card.dueDate &&
                    isBefore(card.dueDate, startOfDay(now));
                  const doneItems = card.checklists.reduce(
                    (n, c) => n + c.items.filter((i) => i.completed).length,
                    0,
                  );
                  const totalItems = card.checklists.reduce(
                    (n, c) => n + c.items.length,
                    0,
                  );
                  return (
                    <tr
                      key={card.publicId}
                      className="group cursor-pointer hover:bg-light-200/60 dark:hover:bg-dark-100/60"
                      onClick={() => onOpenCard(card.publicId)}
                    >
                      <td className="border-b border-light-200 px-3 py-2 dark:border-dark-200">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canEditCard}
                            aria-label={
                              isComplete ? t`Mark incomplete` : t`Mark complete`
                            }
                            aria-pressed={isComplete}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleComplete.mutate({
                                cardPublicId: card.publicId,
                                completed: !isComplete,
                              });
                            }}
                            className="flex-shrink-0 rounded-full disabled:cursor-not-allowed"
                          >
                            {isComplete ? (
                              <HiCheckCircle className="h-5 w-5 text-green-600 dark:text-green-500" />
                            ) : (
                              <span className="block h-[18px] w-[18px] rounded-full border-[1.5px] border-light-600 hover:border-green-600 dark:border-dark-600" />
                            )}
                          </button>
                          {card.isMilestone && (
                            <span
                              aria-label={t`Milestone`}
                              title={t`Milestone`}
                              className="h-2.5 w-2.5 flex-shrink-0 rotate-45 bg-amber-500"
                            />
                          )}
                          {card.cardNumber !== null && (
                            <span className="flex-shrink-0 text-xs text-light-900 dark:text-dark-900">
                              {board.workspace.cardPrefix}-{card.cardNumber}
                            </span>
                          )}
                          <span
                            className={twMerge(
                              "truncate text-light-1000 dark:text-dark-1000",
                              isComplete && "text-light-900 dark:text-dark-900",
                            )}
                          >
                            {card.title}
                          </span>
                        </div>
                      </td>
                      <td className="border-b border-light-200 px-3 py-2 dark:border-dark-200">
                        <div className="flex -space-x-1">
                          {card.members.map((member) => (
                            <Avatar
                              key={member.publicId}
                              size="xs"
                              name={member.user?.name ?? ""}
                              email={member.user?.email ?? member.email}
                              imageUrl={
                                member.user?.image
                                  ? getAvatarUrl(member.user.image)
                                  : undefined
                              }
                            />
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap border-b border-light-200 px-3 py-2 text-light-900 dark:border-dark-200 dark:text-dark-900">
                        {card.startDate ? formatShort(card.startDate) : ""}
                      </td>
                      <td
                        className={twMerge(
                          "whitespace-nowrap border-b border-light-200 px-3 py-2 dark:border-dark-200",
                          isOverdue
                            ? "text-red-600 dark:text-red-400"
                            : "text-light-900 dark:text-dark-900",
                        )}
                      >
                        {card.dueDate ? formatShort(card.dueDate) : ""}
                      </td>
                      <td className="border-b border-light-200 px-3 py-2 dark:border-dark-200">
                        <div className="flex flex-wrap gap-0.5">
                          {card.labels.map((label) => (
                            <Badge
                              key={label.publicId}
                              value={label.name}
                              iconLeft={
                                <LabelIcon colourCode={label.colourCode} />
                              }
                            />
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap border-b border-light-200 px-3 py-2 text-xs text-light-900 dark:border-dark-200 dark:text-dark-900">
                        {totalItems > 0 ? `${doneItems}/${totalItems}` : ""}
                      </td>
                    </tr>
                  );
                })}
              {!isCollapsed && canCreateCard && (
                <tr>
                  <td colSpan={6} className="px-3 py-1.5">
                    <button
                      type="button"
                      onClick={() => onAddCard(list.publicId)}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-100"
                    >
                      <HiOutlinePlusSmall className="h-4 w-4" />
                      {t`Add card`}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
      {totalCards === 0 && (
        <p className="mt-8 text-center text-sm text-light-900 dark:text-dark-900">
          {t`No cards match the current filters`}
        </p>
      )}
    </div>
  );
}
