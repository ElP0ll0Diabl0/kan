import { t } from "@lingui/core/macro";
import { format, formatDistanceToNow, isBefore, startOfDay } from "date-fns";
import { useEffect, useState } from "react";
import {
  HiCheckCircle,
  HiMiniPlus,
  HiOutlineArrowTopRightOnSquare,
  HiOutlineCalendar,
  HiOutlineLink,
  HiOutlinePresentationChartBar,
  HiOutlineUsers,
  HiXMark,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { GetBoardByIdOutput } from "@kan/api/types";

import Avatar from "~/components/Avatar";
import Button from "~/components/Button";
import DateSelector from "~/components/DateSelector";
import Editor from "~/components/Editor";
import { useLocalisation } from "~/hooks/useLocalisation";
import { useModal } from "~/providers/modal";
import { usePopup } from "~/providers/popup";
import { useWorkspace } from "~/providers/workspace";
import { api } from "~/utils/api";
import { formatMemberDisplayName, getAvatarUrl } from "~/utils/helpers";
import { getActivityText } from "~/views/card/components/ActivityList";

type Board = NonNullable<GetBoardByIdOutput>;
type ProjectStatus = NonNullable<Board["projectStatus"]>;

interface BoardOverviewProps {
  boardPublicId: string;
  canEditBoard: boolean;
  onOpenCard: (cardPublicId: string) => void;
}

const sectionTitle =
  "mb-3 text-sm font-semibold text-light-1000 dark:text-dark-1000";
const panel =
  "rounded-lg border border-light-300 bg-light-50 p-4 dark:border-dark-300 dark:bg-dark-50";

const STATUS_STYLES: Record<ProjectStatus, string> = {
  on_track: "bg-green-600/15 text-green-700 dark:text-green-400",
  at_risk: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  off_track: "bg-red-600/15 text-red-700 dark:text-red-400",
  on_hold: "bg-light-300 text-light-1000 dark:bg-dark-300 dark:text-dark-1000",
  complete: "bg-blue-600/15 text-blue-700 dark:text-blue-400",
};

const statusLabel = (status: ProjectStatus) => {
  switch (status) {
    case "on_track":
      return t`On track`;
    case "at_risk":
      return t`At risk`;
    case "off_track":
      return t`Off track`;
    case "on_hold":
      return t`On hold`;
    case "complete":
      return t`Complete`;
  }
};

const PROJECT_STATUSES: ProjectStatus[] = [
  "on_track",
  "at_risk",
  "off_track",
  "on_hold",
  "complete",
];

export default function BoardOverview({
  boardPublicId,
  canEditBoard,
  onOpenCard,
}: BoardOverviewProps) {
  const utils = api.useUtils();
  const { showPopup } = usePopup();

  // Overview always summarises the whole board, ignoring view filters.
  const { data: board } = api.board.byId.useQuery({
    boardPublicId,
    type: "regular",
  });

  const updateBoard = api.board.update.useMutation({
    onSuccess: async () => {
      await utils.board.byId.invalidate();
    },
    onError: (error) => {
      showPopup({
        header: t`Unable to update board`,
        message:
          error.data?.code === "BAD_REQUEST"
            ? error.message
            : t`Please try again later, or contact customer support.`,
        icon: "error",
      });
    },
  });

  if (!board) {
    return (
      <div className="mx-auto grid max-w-6xl gap-6 px-4 md:px-8 lg:grid-cols-[1fr_320px]">
        <div className="h-64 animate-pulse rounded-lg bg-light-200 dark:bg-dark-100" />
        <div className="h-64 animate-pulse rounded-lg bg-light-200 dark:bg-dark-100" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-4 pb-12 md:px-8">
      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          <SummaryTiles board={board} />
          <DescriptionSection
            board={board}
            canEdit={canEditBoard}
            onSave={(description) =>
              updateBoard.mutate({ boardPublicId, description })
            }
          />
          {board.isProject ? (
            <ProjectDetails
              board={board}
              canEdit={canEditBoard}
              onUpdate={(fields) =>
                updateBoard.mutate({ boardPublicId, ...fields })
              }
            />
          ) : (
            canEditBoard && (
              <div className={twMerge(panel, "flex items-center gap-3")}>
                <HiOutlinePresentationChartBar className="h-6 w-6 flex-shrink-0 text-light-900 dark:text-dark-900" />
                <p className="flex-1 text-sm text-light-900 dark:text-dark-900">
                  {t`Track status, an owner, and start and end dates by making this a project board.`}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    updateBoard.mutate({ boardPublicId, isProject: true })
                  }
                >
                  {t`Convert to project`}
                </Button>
              </div>
            )
          )}
          <MembersSection
            boardPublicId={boardPublicId}
            canEdit={canEditBoard}
          />
          <ResourcesSection
            boardPublicId={boardPublicId}
            canEdit={canEditBoard}
          />
          <MilestonesSection board={board} onOpenCard={onOpenCard} />
        </div>
        <ActivitySection
          boardPublicId={boardPublicId}
          onOpenCard={onOpenCard}
        />
      </div>
    </div>
  );
}

function SummaryTiles({ board }: { board: Board }) {
  const cards = board.lists.flatMap((list) => list.cards);
  const today = startOfDay(new Date());
  const completed = cards.filter((c) => c.completedAt).length;
  const overdue = cards.filter(
    (c) => !c.completedAt && c.dueDate && isBefore(c.dueDate, today),
  ).length;

  const tiles = [
    { label: t`Total cards`, value: cards.length },
    { label: t`Completed`, value: completed },
    { label: t`Open`, value: cards.length - completed },
    { label: t`Overdue`, value: overdue, alert: overdue > 0 },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} className={panel}>
          <p className="text-xs text-light-900 dark:text-dark-900">
            {tile.label}
          </p>
          <p
            className={twMerge(
              "mt-1 text-2xl font-semibold tabular-nums text-light-1000 dark:text-dark-1000",
              tile.alert && "text-red-600 dark:text-red-400",
            )}
          >
            {tile.value}
          </p>
        </div>
      ))}
    </div>
  );
}

function DescriptionSection({
  board,
  canEdit,
  onSave,
}: {
  board: Board;
  canEdit: boolean;
  onSave: (description: string) => void;
}) {
  const [draft, setDraft] = useState(board.description ?? "");

  useEffect(() => {
    setDraft(board.description ?? "");
  }, [board.description]);

  return (
    <section>
      <h2 className={sectionTitle}>{t`Description`}</h2>
      <div className={twMerge(panel, "min-h-[96px]")}>
        <Editor
          content={board.description}
          readOnly={!canEdit}
          workspaceMembers={[]}
          enableYouTubeEmbed={false}
          placeholder={
            canEdit
              ? t`What is this board for? Add scope, goals, and how the team works here.`
              : undefined
          }
          onChange={canEdit ? setDraft : undefined}
          onBlur={
            canEdit
              ? () => {
                  if (draft !== (board.description ?? "")) onSave(draft);
                }
              : undefined
          }
        />
      </div>
    </section>
  );
}

function DateField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: Date | null;
  disabled: boolean;
  onChange: (date: Date | null) => void;
}) {
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <p className="mb-1 text-xs text-light-900 dark:text-dark-900">{label}</p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 rounded-md border border-light-300 px-2 py-1 text-sm text-light-1000 hover:bg-light-200 disabled:cursor-not-allowed disabled:opacity-60 dark:border-dark-300 dark:text-dark-1000 dark:hover:bg-dark-200"
        >
          <HiOutlineCalendar className="h-4 w-4" />
          {value ? format(value, "MMM d, yyyy") : t`Not set`}
        </button>
        {value && !disabled && (
          <button
            type="button"
            aria-label={t`Clear ${label}`}
            onClick={() => onChange(null)}
            className="rounded p-0.5 text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
          >
            <HiXMark className="h-4 w-4" />
          </button>
        )}
      </div>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-20 mt-1 rounded-md border border-light-200 bg-light-50 shadow-lg dark:border-dark-200 dark:bg-dark-100">
            <DateSelector
              selectedDate={value ?? undefined}
              weekStartsOn={workspace.weekStartDay}
              onDateSelect={(date) => {
                setOpen(false);
                onChange(date ?? null);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

function ProjectDetails({
  board,
  canEdit,
  onUpdate,
}: {
  board: Board;
  canEdit: boolean;
  onUpdate: (fields: {
    projectStatus?: ProjectStatus | null;
    projectOwnerMemberPublicId?: string | null;
    projectStartDate?: Date | null;
    projectEndDate?: Date | null;
  }) => void;
}) {
  const members = board.workspace.members.filter((m) => m.user !== null);

  return (
    <section>
      <h2 className={sectionTitle}>{t`Project`}</h2>
      <div className={twMerge(panel, "flex flex-wrap gap-x-8 gap-y-4")}>
        <div>
          <p className="mb-1 text-xs text-light-900 dark:text-dark-900">
            {t`Status`}
          </p>
          <select
            value={board.projectStatus ?? ""}
            disabled={!canEdit}
            onChange={(e) =>
              onUpdate({
                projectStatus: (e.target.value || null) as ProjectStatus | null,
              })
            }
            aria-label={t`Project status`}
            className={twMerge(
              "rounded-md border-0 py-1 pl-2 pr-8 text-sm font-medium focus:ring-2 focus:ring-light-400 disabled:cursor-not-allowed dark:focus:ring-dark-500",
              board.projectStatus
                ? STATUS_STYLES[board.projectStatus]
                : "bg-light-200 text-light-900 dark:bg-dark-200 dark:text-dark-900",
            )}
          >
            <option value="">{t`Set status`}</option>
            {PROJECT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <p className="mb-1 text-xs text-light-900 dark:text-dark-900">
            {t`Owner`}
          </p>
          <select
            value={board.projectOwner?.publicId ?? ""}
            disabled={!canEdit}
            onChange={(e) =>
              onUpdate({ projectOwnerMemberPublicId: e.target.value || null })
            }
            aria-label={t`Project owner`}
            className="rounded-md border border-light-300 bg-transparent py-1 pl-2 pr-8 text-sm text-light-1000 focus:ring-2 focus:ring-light-400 disabled:cursor-not-allowed dark:border-dark-300 dark:bg-dark-50 dark:text-dark-1000 dark:focus:ring-dark-500"
          >
            <option value="">{t`No owner`}</option>
            {members.map((member) => (
              <option key={member.publicId} value={member.publicId}>
                {formatMemberDisplayName(
                  member.user?.name ?? null,
                  member.user?.email ?? member.email,
                )}
              </option>
            ))}
          </select>
        </div>
        <DateField
          label={t`Start date`}
          value={board.projectStartDate}
          disabled={!canEdit}
          onChange={(projectStartDate) => onUpdate({ projectStartDate })}
        />
        <DateField
          label={t`End date`}
          value={board.projectEndDate}
          disabled={!canEdit}
          onChange={(projectEndDate) => onUpdate({ projectEndDate })}
        />
      </div>
    </section>
  );
}

function MembersSection({
  boardPublicId,
  canEdit,
}: {
  boardPublicId: string;
  canEdit: boolean;
}) {
  const { openModal } = useModal();
  const { data } = api.board.getMembers.useQuery({ boardPublicId });

  const roleLabel = (role: "viewer" | "editor" | "admin") =>
    role === "admin" ? t`Admin` : role === "editor" ? t`Editor` : t`Viewer`;

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className={twMerge(sectionTitle, "mb-0")}>{t`Members`}</h2>
        {canEdit && (
          <Button
            variant="ghost"
            size="xs"
            iconLeft={<HiOutlineUsers />}
            onClick={() => openModal("BOARD_ACCESS")}
          >
            {t`Manage access`}
          </Button>
        )}
      </div>
      <div className={panel}>
        {data?.accessLevel === "workspace" && (
          <p className="mb-3 text-sm text-light-900 dark:text-dark-900">
            {t`Everyone in the workspace can access this board.`}
          </p>
        )}
        {data &&
          data.members.length === 0 &&
          data.accessLevel !== "workspace" && (
            <p className="text-sm text-light-900 dark:text-dark-900">
              {t`No board members yet.`}
            </p>
          )}
        <ul className="flex flex-wrap gap-x-6 gap-y-3">
          {data?.members.map((member) => (
            <li key={member.publicId} className="flex items-center gap-2">
              <Avatar
                size="sm"
                name={member.user.name ?? ""}
                email={member.user.email}
                imageUrl={
                  member.user.image
                    ? getAvatarUrl(member.user.image)
                    : undefined
                }
              />
              <div className="leading-tight">
                <p className="text-sm text-light-1000 dark:text-dark-1000">
                  {member.user.name ?? member.user.email}
                </p>
                <p className="text-xs text-light-900 dark:text-dark-900">
                  {roleLabel(member.role)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ResourcesSection({
  boardPublicId,
  canEdit,
}: {
  boardPublicId: string;
  canEdit: boolean;
}) {
  const utils = api.useUtils();
  const { showPopup } = usePopup();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const { data: resources } = api.board.resources.useQuery({ boardPublicId });

  const onError = (error: {
    message: string;
    data?: { code?: string } | null;
  }) =>
    showPopup({
      header: t`Unable to update resources`,
      message:
        error.data?.code === "BAD_REQUEST"
          ? t`Enter a title and a link starting with http:// or https://`
          : t`Please try again later, or contact customer support.`,
      icon: "error",
    });

  const addResource = api.board.addResource.useMutation({
    onSuccess: async () => {
      setTitle("");
      setUrl("");
      setAdding(false);
      await utils.board.resources.invalidate({ boardPublicId });
    },
    onError,
  });
  const removeResource = api.board.removeResource.useMutation({
    onSettled: () => utils.board.resources.invalidate({ boardPublicId }),
    onError,
  });

  if (!canEdit && resources?.length === 0) return null;

  return (
    <section>
      <h2 className={sectionTitle}>{t`Key resources`}</h2>
      <div className={panel}>
        {resources?.length === 0 && !adding && (
          <p className="mb-2 text-sm text-light-900 dark:text-dark-900">
            {t`Link the documents, runbooks, and dashboards this board depends on.`}
          </p>
        )}
        <ul className="space-y-1">
          {resources?.map((resource) => (
            <li
              key={resource.publicId}
              className="group flex items-center gap-2 text-sm"
            >
              <HiOutlineLink className="h-4 w-4 flex-shrink-0 text-light-900 dark:text-dark-900" />
              <a
                href={resource.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 truncate text-light-1000 hover:underline dark:text-dark-1000"
              >
                {resource.title}
              </a>
              <HiOutlineArrowTopRightOnSquare className="h-3.5 w-3.5 flex-shrink-0 text-light-800 dark:text-dark-800" />
              {canEdit && (
                <button
                  type="button"
                  aria-label={t`Remove resource`}
                  onClick={() =>
                    removeResource.mutate({
                      boardPublicId,
                      resourcePublicId: resource.publicId,
                    })
                  }
                  className="ml-auto rounded p-0.5 text-light-900 opacity-0 group-hover:opacity-100 hover:bg-light-200 focus:opacity-100 dark:text-dark-900 dark:hover:bg-dark-200"
                >
                  <HiXMark className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && !adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="mt-2 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
          >
            <HiMiniPlus className="h-4 w-4" />
            {t`Add link`}
          </button>
        )}
        {canEdit && adding && (
          <form
            className="mt-2 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addResource.mutate({ boardPublicId, title, url });
            }}
          >
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t`Title`}
              aria-label={t`Title`}
              className="min-w-[140px] flex-1 rounded-md border border-light-300 bg-transparent px-2 py-1 text-sm text-light-1000 focus:ring-0 dark:border-dark-300 dark:text-dark-1000"
            />
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              aria-label={t`Link`}
              type="url"
              className="min-w-[200px] flex-[2] rounded-md border border-light-300 bg-transparent px-2 py-1 text-sm text-light-1000 focus:ring-0 dark:border-dark-300 dark:text-dark-1000"
            />
            <Button
              type="submit"
              size="sm"
              isLoading={addResource.isPending}
              disabled={!title.trim() || !url.trim()}
            >
              {t`Add`}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setAdding(false)}
            >
              {t`Cancel`}
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}

function MilestonesSection({
  board,
  onOpenCard,
}: {
  board: Board;
  onOpenCard: (cardPublicId: string) => void;
}) {
  const today = startOfDay(new Date());
  const milestones = board.lists
    .flatMap((list) => list.cards)
    .filter((card) => card.isMilestone)
    .sort((a, b) => {
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.getTime() - b.dueDate.getTime();
    });

  return (
    <section>
      <h2 className={sectionTitle}>{t`Milestones`}</h2>
      <div className={panel}>
        {milestones.length === 0 ? (
          <p className="text-sm text-light-900 dark:text-dark-900">
            {t`Mark a card as a milestone from the card to track it here.`}
          </p>
        ) : (
          <ul className="divide-y divide-light-200 dark:divide-dark-200">
            {milestones.map((card) => {
              const overdue =
                !card.completedAt &&
                !!card.dueDate &&
                isBefore(card.dueDate, today);
              return (
                <li key={card.publicId}>
                  <button
                    type="button"
                    onClick={() => onOpenCard(card.publicId)}
                    className="flex w-full items-center gap-3 py-2 text-left text-sm hover:bg-light-100 dark:hover:bg-dark-100"
                  >
                    {card.completedAt ? (
                      <HiCheckCircle className="h-4 w-4 flex-shrink-0 text-green-600" />
                    ) : (
                      <span className="ml-0.5 h-3 w-3 flex-shrink-0 rotate-45 border-2 border-amber-500" />
                    )}
                    <span
                      className={twMerge(
                        "min-w-0 flex-1 truncate text-light-1000 dark:text-dark-1000",
                        card.completedAt && "text-light-900 dark:text-dark-900",
                      )}
                    >
                      {card.title}
                    </span>
                    <span
                      className={twMerge(
                        "flex-shrink-0 text-xs",
                        overdue
                          ? "text-red-600 dark:text-red-400"
                          : "text-light-900 dark:text-dark-900",
                      )}
                    >
                      {card.dueDate
                        ? format(card.dueDate, "MMM d, yyyy")
                        : t`No due date`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function ActivitySection({
  boardPublicId,
  onOpenCard,
}: {
  boardPublicId: string;
  onOpenCard: (cardPublicId: string) => void;
}) {
  const { dateLocale } = useLocalisation();
  const { data: activities, isLoading } = api.board.activity.useQuery({
    boardPublicId,
    limit: 30,
  });

  return (
    <aside className="lg:border-l lg:border-light-300 lg:pl-6 lg:dark:border-dark-300">
      <h2 className={sectionTitle}>{t`Activity`}</h2>
      {isLoading && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-10 animate-pulse rounded bg-light-200 dark:bg-dark-100"
            />
          ))}
        </div>
      )}
      {activities?.length === 0 && (
        <p className="text-sm text-light-900 dark:text-dark-900">
          {t`No activity yet`}
        </p>
      )}
      <ol className="space-y-4">
        {activities?.map((activity) => {
          const text = getActivityText({
            type: activity.type as Parameters<
              typeof getActivityText
            >[0]["type"],
            toTitle: activity.toTitle,
            fromTitle: activity.fromTitle,
            fromList: activity.fromList?.name ?? null,
            toList: activity.toList?.name ?? null,
            memberName: activity.member?.user?.name ?? null,
            memberEmail: activity.member?.user?.email ?? null,
            isSelf: false,
            label: activity.label?.name ?? null,
            toDueDate: activity.toDueDate,
            toStartDate: activity.toStartDate,
            linkType: activity.linkType,
            relatedCardTitle: activity.relatedCard?.title ?? null,
            dateLocale,
          });
          if (!text) return null;
          const actor =
            activity.user?.name?.trim() || activity.user?.email || t`Someone`;
          return (
            <li key={activity.publicId} className="flex gap-2.5">
              <Avatar
                size="xs"
                name={activity.user?.name ?? ""}
                email={activity.user?.email ?? ""}
                imageUrl={activity.user?.image ?? undefined}
              />
              <div className="min-w-0 text-xs leading-relaxed text-light-900 dark:text-dark-900">
                <p>
                  <span className="font-medium text-light-1000 dark:text-dark-1000">
                    {actor}
                  </span>{" "}
                  {text}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenCard(activity.card.publicId)}
                  className="block max-w-full truncate text-left text-light-1000 hover:underline dark:text-dark-1000"
                >
                  {activity.card.title}
                </button>
                <time
                  dateTime={activity.createdAt.toISOString()}
                  className="text-[11px]"
                >
                  {formatDistanceToNow(activity.createdAt, {
                    addSuffix: true,
                    locale: dateLocale,
                  })}
                </time>
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
