import { beforeEach, describe, expect, it, vi } from "vitest";

import * as permissionRepo from "@kan/db/repository/permission.repo";
import * as webhookRepo from "@kan/db/repository/webhook.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";
import * as schema from "@kan/db/schema";

import type { TestDbClient } from "./test-db";
import { createTestDb, seedTestData } from "./test-db";

vi.mock("../src/utils/notifications", () => ({
  dispatchNotification: vi.fn(async () => undefined),
  sendMentionEmails: vi.fn(async () => undefined),
  EVENT_DEFAULT_ENABLED: {},
  EVENT_DEFAULT_TEAMS_ENABLED: {},
}));

const { adminRouter } = await import("../src/routers/admin");
const { webhookRouter } = await import("../src/routers/webhook");
const { createInnerTRPCContext } = await import("../src/trpc");

type Seed = Awaited<ReturnType<typeof seedTestData>>;

describe("admin governance: role templates, webhooks, API keys", () => {
  let db: TestDbClient;
  let seed: Seed;

  const ctx = (role: "admin" | "user") =>
    createInnerTRPCContext({
      db: db as never,
      user: {
        id: seed.user.id,
        name: "Admin",
        email: seed.user.email,
        role,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never,
      auth: {} as never,
      headers: new Headers(),
    });
  const admin = () => adminRouter.createCaller(ctx("admin"));

  const newWorkspace = (name: string, slug: string) =>
    workspaceRepo.create(db, {
      name,
      slug,
      createdBy: seed.user.id,
      createdByEmail: seed.user.email,
    });

  const memberPermissions = async (workspacePublicId: string) => {
    const roles = await admin().roleTemplates.workspaceRoles({
      workspacePublicId,
    });
    return roles.find((role) => role.name === "member")?.permissions ?? [];
  };

  beforeEach(async () => {
    db = await createTestDb();
    seed = await seedTestData(db);
  });

  it("rejects non-admins", async () => {
    await expect(
      adminRouter.createCaller(ctx("user")).roleTemplates.list(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("creates a template from a workspace, applies it, and uses the default for new workspaces", async () => {
    const source = (await newWorkspace("Source", "source"))!;
    const target = (await newWorkspace("Target", "target"))!;

    // Tighten "member" in the source workspace, then capture it as a template.
    const sourceId = (await workspaceRepo.getByPublicId(db, source.publicId))!
      .id;
    const memberRole = await permissionRepo.getRoleByWorkspaceIdAndName(
      db,
      sourceId,
      "member",
    );
    await permissionRepo.setRolePermissions(db, memberRole!.id, [
      "board:view",
      "card:view",
    ]);
    const template = (await admin().roleTemplates.create({
      name: "Read-mostly",
      fromWorkspacePublicId: source.publicId,
    }))!;
    expect(template.permissions.member?.sort()).toEqual([
      "board:view",
      "card:view",
    ]);

    expect((await memberPermissions(target.publicId)).length).toBeGreaterThan(
      2,
    );
    const result = await admin().roleTemplates.applyToWorkspaces({
      templatePublicId: template.publicId,
      workspacePublicIds: [target.publicId, "missing00000"],
    });
    expect(result).toEqual({ applied: 1, missing: ["missing00000"] });
    expect((await memberPermissions(target.publicId)).sort()).toEqual([
      "board:view",
      "card:view",
    ]);

    await admin().roleTemplates.setDefault({
      templatePublicId: template.publicId,
    });
    const fresh = (await newWorkspace("Fresh", "fresh"))!;
    expect((await memberPermissions(fresh.publicId)).sort()).toEqual([
      "board:view",
      "card:view",
    ]);

    // Deleting the template clears it as the default.
    await admin().roleTemplates.delete({ templatePublicId: template.publicId });
    const after = (await newWorkspace("After", "after"))!;
    expect((await memberPermissions(after.publicId)).length).toBeGreaterThan(2);
  });

  it("delivers global webhooks for every workspace and keeps them out of workspace settings", async () => {
    const global = await admin().webhooks.createGlobal({
      name: "SIEM",
      url: "https://example.com/hook",
      events: ["card.created"],
    });

    const active = await webhookRepo.getActiveByWorkspaceId(
      db,
      seed.workspace.id,
    );
    expect(active).toEqual([
      expect.objectContaining({ publicId: global.publicId, isGlobal: true }),
    ]);

    // Workspace webhook endpoints can't see or change a global webhook.
    const workspaceWebhooks = webhookRouter.createCaller(ctx("user"));
    expect(
      await workspaceWebhooks.list({
        workspacePublicId: seed.workspace.publicId,
      }),
    ).toEqual([]);
    await expect(
      workspaceWebhooks.delete({
        workspacePublicId: seed.workspace.publicId,
        webhookPublicId: global.publicId,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const listed = await admin().webhooks.list();
    expect(listed).toEqual([
      expect.objectContaining({
        publicId: global.publicId,
        isGlobal: true,
        workspace: null,
      }),
    ]);

    await admin().webhooks.update({
      webhookPublicId: global.publicId,
      active: false,
    });
    expect(
      await webhookRepo.getActiveByWorkspaceId(db, seed.workspace.id),
    ).toEqual([]);
  });

  it("lists, disables and revokes API keys by opaque reference", async () => {
    const now = new Date();
    await db.insert(schema.apikey).values({
      name: "CI",
      start: "kan_ab",
      key: "hashed-key",
      userId: seed.user.id,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });

    const [key] = await admin().apiKeys.list();
    expect(key).toMatchObject({
      name: "CI",
      start: "kan_ab",
      enabled: true,
      owner: { email: seed.user.email },
    });
    expect(key).not.toHaveProperty("id");
    expect(key).not.toHaveProperty("key");

    await admin().apiKeys.setEnabled({ ref: key!.ref, enabled: false });
    expect((await admin().apiKeys.list())[0]?.enabled).toBe(false);

    await expect(
      admin().apiKeys.delete({ ref: "not-a-real-ref" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await admin().apiKeys.delete({ ref: key!.ref });
    expect(await admin().apiKeys.list()).toEqual([]);
  });
});
