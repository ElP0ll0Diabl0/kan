import { desc, eq } from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import { apikey } from "@kan/db/schema";

/** Every API key on the instance with its owner, for admin oversight. */
export const getAllWithOwners = (db: dbClient) =>
  db.query.apikey.findMany({
    columns: {
      id: true,
      name: true,
      start: true,
      prefix: true,
      enabled: true,
      lastRequest: true,
      expiresAt: true,
      createdAt: true,
    },
    with: {
      user: { columns: { name: true, email: true } },
    },
    orderBy: desc(apikey.createdAt),
  });

export const setEnabled = (db: dbClient, id: number, enabled: boolean) =>
  db
    .update(apikey)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(apikey.id, id));

export const hardDelete = (db: dbClient, id: number) =>
  db.delete(apikey).where(eq(apikey.id, id));
