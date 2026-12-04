import { and, desc, eq, isNull, or } from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import { workspaceWebhooks } from "@kan/db/schema";
import { generateUID } from "@kan/shared/utils";

import type { WebhookEvent } from "../schema/webhooks";

/** Parse JSON-encoded events column into typed array */
function parseEvents(raw: string): WebhookEvent[] {
  return JSON.parse(raw) as WebhookEvent[];
}

export const create = async (
  db: dbClient,
  webhookInput: {
    /** null creates a global webhook (admin only). */
    workspaceId: number | null;
    name: string;
    url: string;
    secret?: string;
    events: WebhookEvent[];
    createdBy: string;
  },
) => {
  const [webhook] = await db
    .insert(workspaceWebhooks)
    .values({
      publicId: generateUID(),
      workspaceId: webhookInput.workspaceId,
      name: webhookInput.name,
      url: webhookInput.url,
      secret: webhookInput.secret,
      events: JSON.stringify(webhookInput.events),
      createdBy: webhookInput.createdBy,
    })
    .returning({
      publicId: workspaceWebhooks.publicId,
      name: workspaceWebhooks.name,
      url: workspaceWebhooks.url,
      events: workspaceWebhooks.events,
      active: workspaceWebhooks.active,
      createdAt: workspaceWebhooks.createdAt,
    });

  return webhook
    ? {
        ...webhook,
        events: parseEvents(webhook.events),
      }
    : null;
};

export const update = async (
  db: dbClient,
  webhookPublicId: string,
  webhookInput: {
    name?: string;
    url?: string;
    secret?: string;
    events?: WebhookEvent[];
    active?: boolean;
  },
) => {
  const [result] = await db
    .update(workspaceWebhooks)
    .set({
      name: webhookInput.name,
      url: webhookInput.url,
      secret: webhookInput.secret,
      events: webhookInput.events
        ? JSON.stringify(webhookInput.events)
        : undefined,
      active: webhookInput.active,
      updatedAt: new Date(),
    })
    .where(eq(workspaceWebhooks.publicId, webhookPublicId))
    .returning({
      publicId: workspaceWebhooks.publicId,
      name: workspaceWebhooks.name,
      url: workspaceWebhooks.url,
      events: workspaceWebhooks.events,
      active: workspaceWebhooks.active,
      createdAt: workspaceWebhooks.createdAt,
      updatedAt: workspaceWebhooks.updatedAt,
    });

  return result
    ? {
        ...result,
        events: parseEvents(result.events),
      }
    : null;
};

export const getByPublicId = async (db: dbClient, webhookPublicId: string) => {
  const result = await db.query.workspaceWebhooks.findFirst({
    columns: {
      id: true,
      publicId: true,
      workspaceId: true,
      name: true,
      url: true,
      secret: true,
      events: true,
      active: true,
      createdAt: true,
      updatedAt: true,
    },
    where: eq(workspaceWebhooks.publicId, webhookPublicId),
  });

  return result
    ? {
        ...result,
        events: parseEvents(result.events),
      }
    : null;
};

export const getAllByWorkspaceId = async (
  db: dbClient,
  workspaceId: number,
) => {
  const results = await db.query.workspaceWebhooks.findMany({
    columns: {
      publicId: true,
      name: true,
      url: true,
      events: true,
      active: true,
      createdAt: true,
      updatedAt: true,
    },
    where: eq(workspaceWebhooks.workspaceId, workspaceId),
  });

  return results.map((webhook) => ({
    ...webhook,
    events: parseEvents(webhook.events),
  }));
};

/**
 * Returns active webhooks with secrets for server-side delivery (HMAC signing):
 * the workspace's own webhooks plus every active global webhook.
 * DO NOT expose this via tRPC or any client-facing endpoint.
 * Use getAllByWorkspaceId (which omits secrets) for the admin list endpoint.
 */
export const getActiveByWorkspaceId = async (
  db: dbClient,
  workspaceId: number,
) => {
  const results = await db.query.workspaceWebhooks.findMany({
    columns: {
      publicId: true,
      workspaceId: true,
      url: true,
      secret: true,
      events: true,
    },
    where: and(
      or(
        eq(workspaceWebhooks.workspaceId, workspaceId),
        isNull(workspaceWebhooks.workspaceId),
      ),
      eq(workspaceWebhooks.active, true),
    ),
  });

  return results.map(({ workspaceId: ownerId, ...webhook }) => ({
    ...webhook,
    isGlobal: ownerId === null,
    events: parseEvents(webhook.events),
  }));
};

/**
 * Every webhook on the instance (global and per-workspace) for the admin
 * area, without secrets.
 */
export const getAllForAdmin = async (db: dbClient) => {
  const results = await db.query.workspaceWebhooks.findMany({
    columns: {
      publicId: true,
      name: true,
      url: true,
      events: true,
      active: true,
      createdAt: true,
      updatedAt: true,
    },
    with: {
      workspace: { columns: { publicId: true, name: true } },
      createdByUser: { columns: { name: true, email: true } },
    },
    orderBy: desc(workspaceWebhooks.createdAt),
  });

  return results.map((webhook) => ({
    ...webhook,
    events: parseEvents(webhook.events),
  }));
};

export const hardDelete = (db: dbClient, webhookPublicId: string) => {
  return db
    .delete(workspaceWebhooks)
    .where(eq(workspaceWebhooks.publicId, webhookPublicId));
};
