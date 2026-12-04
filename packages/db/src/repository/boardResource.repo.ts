import { and, asc, eq, isNull } from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import { boardResources } from "@kan/db/schema";
import { generateUID } from "@kan/shared/utils";

export const getAllByBoardId = async (db: dbClient, boardId: number) => {
  return db.query.boardResources.findMany({
    columns: { publicId: true, title: true, url: true, createdAt: true },
    where: and(
      eq(boardResources.boardId, boardId),
      isNull(boardResources.deletedAt),
    ),
    orderBy: asc(boardResources.createdAt),
  });
};

export const create = async (
  db: dbClient,
  input: { boardId: number; title: string; url: string; createdBy: string },
) => {
  const [result] = await db
    .insert(boardResources)
    .values({
      publicId: generateUID(),
      boardId: input.boardId,
      title: input.title,
      url: input.url,
      createdBy: input.createdBy,
    })
    .returning({
      publicId: boardResources.publicId,
      title: boardResources.title,
      url: boardResources.url,
      createdAt: boardResources.createdAt,
    });

  return result;
};

export const getByPublicId = async (db: dbClient, publicId: string) => {
  return db.query.boardResources.findFirst({
    columns: { id: true, publicId: true, boardId: true },
    where: and(
      eq(boardResources.publicId, publicId),
      isNull(boardResources.deletedAt),
    ),
  });
};

export const softDelete = async (
  db: dbClient,
  args: { id: number; deletedBy: string },
) => {
  const [result] = await db
    .update(boardResources)
    .set({ deletedAt: new Date(), deletedBy: args.deletedBy })
    .where(
      and(eq(boardResources.id, args.id), isNull(boardResources.deletedAt)),
    )
    .returning({ publicId: boardResources.publicId });

  return result;
};
