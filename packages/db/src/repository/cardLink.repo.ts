import { and, desc, eq, ilike, inArray, isNull, ne, or } from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import type { CardLinkType } from "@kan/db/schema";
import { boards, cardLinks, cards, lists } from "@kan/db/schema";
import { generateUID } from "@kan/shared/utils";

/** A link type as seen from one card ("blocked_by" is "blocks" reversed). */
export type DirectionalCardLinkType =
  | CardLinkType
  | "blocked_by"
  | "duplicated_by";

const INVERSE: Record<CardLinkType, DirectionalCardLinkType> = {
  blocks: "blocked_by",
  relates_to: "relates_to",
  duplicates: "duplicated_by",
};

/**
 * Normalises a directional link type into the stored row shape: the stored
 * type plus whether the viewing card is the source of the row.
 */
export const toStoredLink = (
  type: DirectionalCardLinkType,
): { type: CardLinkType; viewerIsSource: boolean } => {
  switch (type) {
    case "blocked_by":
      return { type: "blocks", viewerIsSource: false };
    case "duplicated_by":
      return { type: "duplicates", viewerIsSource: false };
    default:
      return { type, viewerIsSource: true };
  }
};

/** The link type as seen from the other end of the link. */
export const inverseDirectionalType = (
  type: DirectionalCardLinkType,
): DirectionalCardLinkType => {
  const stored = toStoredLink(type);
  return stored.viewerIsSource ? INVERSE[stored.type] : stored.type;
};

const linkedCardColumns = {
  columns: {
    id: true,
    publicId: true,
    title: true,
    cardNumber: true,
    dueDate: true,
    completedAt: true,
    deletedAt: true,
  },
  with: {
    list: {
      columns: { publicId: true, name: true },
      with: {
        board: {
          columns: { publicId: true, name: true, deletedAt: true },
        },
      },
    },
  },
} as const;

/**
 * All active links touching a card, each expressed from that card's point of
 * view. Links to deleted cards (or cards on deleted boards) are omitted.
 */
export const getForCard = async (db: dbClient, cardId: number) => {
  const rows = await db.query.cardLinks.findMany({
    columns: {
      publicId: true,
      type: true,
      sourceCardId: true,
      targetCardId: true,
      createdAt: true,
    },
    with: {
      sourceCard: linkedCardColumns,
      targetCard: linkedCardColumns,
    },
    where: and(
      isNull(cardLinks.deletedAt),
      or(
        eq(cardLinks.sourceCardId, cardId),
        eq(cardLinks.targetCardId, cardId),
      ),
    ),
    orderBy: (cardLinks, { asc }) => [asc(cardLinks.createdAt)],
  });

  return rows.flatMap((row) => {
    const viewerIsSource = row.sourceCardId === cardId;
    const other = viewerIsSource ? row.targetCard : row.sourceCard;
    if (other.deletedAt || other.list.board.deletedAt) return [];

    return [
      {
        publicId: row.publicId,
        type: viewerIsSource
          ? (row.type as DirectionalCardLinkType)
          : INVERSE[row.type],
        card: {
          id: other.id,
          publicId: other.publicId,
          title: other.title,
          cardNumber: other.cardNumber,
          dueDate: other.dueDate,
          completedAt: other.completedAt,
          list: {
            publicId: other.list.publicId,
            name: other.list.name,
            board: {
              publicId: other.list.board.publicId,
              name: other.list.board.name,
            },
          },
        },
      },
    ];
  });
};

/**
 * Active links whose cards both sit on live lists of the given boards, in
 * stored (source -> target) direction. Used to draw dependencies on timelines.
 */
export const getForBoards = async (db: dbClient, boardIds: number[]) => {
  if (boardIds.length === 0) return [];

  const boardCardIds = db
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

  const rows = await db.query.cardLinks.findMany({
    columns: { publicId: true, type: true },
    with: {
      sourceCard: { columns: { publicId: true } },
      targetCard: { columns: { publicId: true } },
    },
    where: and(
      isNull(cardLinks.deletedAt),
      inArray(cardLinks.sourceCardId, boardCardIds),
      inArray(cardLinks.targetCardId, boardCardIds),
    ),
    orderBy: (cardLinks, { asc }) => [asc(cardLinks.createdAt)],
  });

  return rows.map((row) => ({
    publicId: row.publicId,
    type: row.type,
    sourceCardPublicId: row.sourceCard.publicId,
    targetCardPublicId: row.targetCard.publicId,
  }));
};

/** Active links between cards of one board; see getForBoards. */
export const getForBoard = (db: dbClient, boardId: number) =>
  getForBoards(db, [boardId]);

/** Finds an active link between two cards regardless of direction. */
export const findActive = async (
  db: dbClient,
  args: { sourceCardId: number; targetCardId: number; type: CardLinkType },
) => {
  return db.query.cardLinks.findFirst({
    columns: { id: true, publicId: true },
    where: and(
      isNull(cardLinks.deletedAt),
      eq(cardLinks.type, args.type),
      args.type === "relates_to"
        ? or(
            and(
              eq(cardLinks.sourceCardId, args.sourceCardId),
              eq(cardLinks.targetCardId, args.targetCardId),
            ),
            and(
              eq(cardLinks.sourceCardId, args.targetCardId),
              eq(cardLinks.targetCardId, args.sourceCardId),
            ),
          )
        : and(
            eq(cardLinks.sourceCardId, args.sourceCardId),
            eq(cardLinks.targetCardId, args.targetCardId),
          ),
    ),
  });
};

export const create = async (
  db: dbClient,
  args: {
    sourceCardId: number;
    targetCardId: number;
    type: CardLinkType;
    createdBy: string;
  },
) => {
  const [result] = await db
    .insert(cardLinks)
    .values({
      publicId: generateUID(),
      sourceCardId: args.sourceCardId,
      targetCardId: args.targetCardId,
      type: args.type,
      createdBy: args.createdBy,
    })
    .returning({ id: cardLinks.id, publicId: cardLinks.publicId });

  return result;
};

export const getByPublicId = async (db: dbClient, linkPublicId: string) => {
  return db.query.cardLinks.findFirst({
    columns: {
      id: true,
      publicId: true,
      type: true,
      sourceCardId: true,
      targetCardId: true,
    },
    where: and(
      eq(cardLinks.publicId, linkPublicId),
      isNull(cardLinks.deletedAt),
    ),
  });
};

export const softDelete = async (
  db: dbClient,
  args: { linkId: number; deletedBy: string },
) => {
  const [result] = await db
    .update(cardLinks)
    .set({ deletedAt: new Date(), deletedBy: args.deletedBy })
    .where(and(eq(cardLinks.id, args.linkId), isNull(cardLinks.deletedAt)))
    .returning({ id: cardLinks.id });

  return result;
};

/**
 * Cards in a workspace whose title (or card number) matches the query, for the
 * "link a card" picker. Excludes the card being linked from, deleted cards and
 * cards on deleted, archived or template boards.
 */
export const searchLinkableCards = async (
  db: dbClient,
  args: {
    workspaceId: number;
    excludeCardId: number;
    query: string;
    limit: number;
  },
) => {
  const trimmed = args.query.trim();
  const cardNumber = /^#?\d+$/.test(trimmed)
    ? Number(trimmed.replace("#", ""))
    : null;
  const escaped = trimmed.replace(/[\\%_]/g, (c) => `\\${c}`);

  return db
    .select({
      publicId: cards.publicId,
      title: cards.title,
      cardNumber: cards.cardNumber,
      completedAt: cards.completedAt,
      listName: lists.name,
      boardPublicId: boards.publicId,
      boardName: boards.name,
    })
    .from(cards)
    .innerJoin(lists, eq(cards.listId, lists.id))
    .innerJoin(boards, eq(lists.boardId, boards.id))
    .where(
      and(
        eq(boards.workspaceId, args.workspaceId),
        eq(boards.type, "regular"),
        eq(boards.isArchived, false),
        isNull(boards.deletedAt),
        isNull(lists.deletedAt),
        isNull(cards.deletedAt),
        ne(cards.id, args.excludeCardId),
        trimmed.length === 0
          ? undefined
          : or(
              ilike(cards.title, `%${escaped}%`),
              cardNumber !== null
                ? eq(cards.cardNumber, cardNumber)
                : undefined,
            ),
      ),
    )
    .orderBy(desc(cards.createdAt))
    .limit(args.limit);
};
