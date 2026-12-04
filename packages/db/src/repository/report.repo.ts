import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
} from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import { boardMembers, boards, cards, lists } from "@kan/db/schema";

/** Upper bound on cards returned for a workspace report. */
export const REPORT_CARD_LIMIT = 5000;

/**
 * Live, non-archived regular boards in a workspace that the user can see:
 * workspace-access boards plus restricted boards they belong to (workspace
 * admins see all). Mirrors the visibility rules of `board.all`.
 */
export const getReportBoards = async (
  db: dbClient,
  workspaceId: number,
  userId: string,
  isWorkspaceAdmin: boolean,
) => {
  const accessFilter = isWorkspaceAdmin
    ? undefined
    : or(
        eq(boards.accessLevel, "workspace"),
        inArray(
          boards.id,
          db
            .select({ boardId: boardMembers.boardId })
            .from(boardMembers)
            .where(
              and(
                eq(boardMembers.userId, userId),
                isNull(boardMembers.deletedAt),
              ),
            ),
        ),
      );

  return db.query.boards.findMany({
    columns: {
      id: true,
      publicId: true,
      name: true,
      accessLevel: true,
      isProject: true,
      projectStatus: true,
      projectStartDate: true,
      projectEndDate: true,
    },
    with: {
      projectOwner: {
        columns: { publicId: true, email: true },
        with: { user: { columns: { name: true, email: true, image: true } } },
      },
    },
    where: and(
      eq(boards.workspaceId, workspaceId),
      isNull(boards.deletedAt),
      eq(boards.type, "regular"),
      eq(boards.isArchived, false),
      accessFilter,
    ),
    orderBy: asc(boards.name),
  });
};

/** Live card ids on live lists of the given boards (a subquery). */
const liveCardsOf = (db: dbClient, boardIds: number[]) =>
  db
    .select({ id: cards.id })
    .from(cards)
    .innerJoin(lists, eq(cards.listId, lists.id))
    .where(
      and(
        inArray(lists.boardId, boardIds),
        isNull(cards.deletedAt),
        isNull(lists.deletedAt),
      ),
    );

/** Card totals and completed counts per board. */
export const getCardCountsByBoard = async (
  db: dbClient,
  boardIds: number[],
) => {
  if (boardIds.length === 0)
    return new Map<number, { total: number; completed: number }>();

  const rows = await db
    .select({
      boardId: lists.boardId,
      total: count(cards.id),
      completed: count(cards.completedAt),
    })
    .from(cards)
    .innerJoin(lists, eq(cards.listId, lists.id))
    .where(
      and(
        inArray(lists.boardId, boardIds),
        isNull(cards.deletedAt),
        isNull(lists.deletedAt),
      ),
    )
    .groupBy(lists.boardId);

  return new Map(
    rows.map((row) => [
      row.boardId,
      { total: Number(row.total), completed: Number(row.completed) },
    ]),
  );
};

/**
 * Cards with a start or due date on the given boards, with their list, board
 * and assignees. Capped at REPORT_CARD_LIMIT (+1 so callers can detect it).
 */
export const getDatedCards = async (db: dbClient, boardIds: number[]) => {
  if (boardIds.length === 0) return [];

  return db.query.cards.findMany({
    columns: {
      publicId: true,
      title: true,
      startDate: true,
      dueDate: true,
      completedAt: true,
      isMilestone: true,
    },
    with: {
      list: {
        columns: { name: true, boardId: true },
      },
      labels: {
        with: {
          label: { columns: { colourCode: true } },
        },
      },
      members: {
        with: {
          member: {
            columns: { publicId: true, email: true, deletedAt: true },
            with: {
              user: { columns: { name: true, email: true, image: true } },
            },
          },
        },
      },
    },
    where: and(
      inArray(cards.id, liveCardsOf(db, boardIds)),
      or(isNotNull(cards.startDate), isNotNull(cards.dueDate)),
    ),
    orderBy: [asc(cards.startDate), asc(cards.dueDate), asc(cards.id)],
    limit: REPORT_CARD_LIMIT + 1,
  });
};
