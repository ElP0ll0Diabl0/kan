import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as listRepo from "@kan/db/repository/list.repo";
import * as schema from "@kan/db/schema";

import type { TestDbClient } from "./test-db";
import { createTestDb, seedTestData } from "./test-db";

vi.mock("../src/utils/webhook", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/utils/webhook")>()),
  sendWebhooksForWorkspace: vi.fn(async () => undefined),
}));
vi.mock("../src/utils/notifications", () => ({
  dispatchNotification: vi.fn(async () => undefined),
  sendMentionEmails: vi.fn(async () => undefined),
}));

const { cardRouter } = await import("../src/routers/card");
const { reportRouter } = await import("../src/routers/report");
const { createInnerTRPCContext } = await import("../src/trpc");

type Seed = Awaited<ReturnType<typeof seedTestData>>;
type User = { id: string; name: string | null; email: string };

describe("report router: workspace report", () => {
  let db: TestDbClient;
  let seed: Seed;

  const ctx = (user: User) =>
    createInnerTRPCContext({
      db: db as never,
      user: {
        id: user.id,
        name: user.name ?? "User",
        email: user.email,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never,
      auth: {} as never,
      headers: new Headers(),
    });

  const cards = () => cardRouter.createCaller(ctx(seed.user));
  const report = (user: User = seed.user) =>
    reportRouter
      .createCaller(ctx(user))
      .workspace({ workspacePublicId: seed.workspace.publicId });

  const makeBoard = async (name: string, slug: string) => {
    const board = (await boardRepo.create(db, {
      name,
      createdBy: seed.user.id,
      workspaceId: seed.workspace.id,
      slug,
    }))!;
    const list = (await listRepo.create(db, {
      name: "To do",
      createdBy: seed.user.id,
      boardId: board.id,
    }))!;
    return { board, list };
  };

  const makeCard = (
    listPublicId: string,
    title: string,
    dates: { startDate?: Date; dueDate?: Date } = {},
  ) =>
    cards().create({
      title,
      description: "",
      listPublicId,
      labelPublicIds: [],
      memberPublicIds: [],
      position: "end",
      ...dates,
    });

  beforeEach(async () => {
    db = await createTestDb();
    seed = await seedTestData(db);
  });

  it("returns visible boards with progress, dated cards and their links", async () => {
    const { board, list } = await makeBoard("Launch", "launch");
    const design = await makeCard(list.publicId, "Design", {
      startDate: new Date("2026-12-01T00:00:00"),
      dueDate: new Date("2026-12-05T00:00:00"),
    });
    const build = await makeCard(list.publicId, "Build", {
      dueDate: new Date("2026-12-12T00:00:00"),
    });
    await makeCard(list.publicId, "Undated");
    await cards().update({ cardPublicId: design.publicId, completed: true });
    await cards().addLink({
      cardPublicId: design.publicId,
      targetCardPublicId: build.publicId,
      type: "blocks",
    });

    // Archived and template boards are left out.
    const { board: archived } = await makeBoard("Old", "old");
    await db
      .update(schema.boards)
      .set({ isArchived: true })
      .where(eq(schema.boards.id, archived.id));
    await boardRepo.create(db, {
      name: "Template",
      createdBy: seed.user.id,
      workspaceId: seed.workspace.id,
      slug: "template",
      type: "template",
    });

    const result = await report();

    expect(result.boards).toEqual([
      expect.objectContaining({
        publicId: board.publicId,
        name: "Launch",
        cardCount: 3,
        completedCount: 1,
        canEditCards: true,
      }),
    ]);
    expect(result.cards.map((card) => card.title).sort()).toEqual([
      "Build",
      "Design",
    ]);
    expect(result.cards[0]).toMatchObject({
      boardPublicId: board.publicId,
      listName: "To do",
    });
    expect(result.links).toEqual([
      expect.objectContaining({
        type: "blocks",
        sourceCardPublicId: design.publicId,
        targetCardPublicId: build.publicId,
      }),
    ]);
    expect(result.truncated).toBe(false);
  });

  it("hides restricted boards from workspace members who are not on them", async () => {
    const { board: open } = await makeBoard("Open", "open");
    const { board: secret } = await makeBoard("Secret", "secret");
    await db
      .update(schema.boards)
      .set({ accessLevel: "restricted" })
      .where(eq(schema.boards.id, secret.id));

    const [member] = await db
      .insert(schema.users)
      .values({
        id: randomUUID(),
        name: "Member",
        email: "member@example.com",
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();
    await db.insert(schema.workspaceMembers).values({
      publicId: "wm0000000002",
      email: member!.email,
      workspaceId: seed.workspace.id,
      userId: member!.id,
      createdBy: seed.user.id,
      role: "member",
      status: "active",
      createdAt: new Date(),
    });

    const asMember = await report(member!);
    expect(asMember.boards.map((board) => board.publicId)).toEqual([
      open.publicId,
    ]);

    const asAdmin = await report();
    expect(asAdmin.boards.map((board) => board.publicId).sort()).toEqual(
      [open.publicId, secret.publicId].sort(),
    );
  });

  it("rejects users outside the workspace", async () => {
    const [outsider] = await db
      .insert(schema.users)
      .values({
        id: randomUUID(),
        name: "Outsider",
        email: "outsider@example.com",
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    await expect(report(outsider!)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
