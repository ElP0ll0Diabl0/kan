import { beforeEach, describe, expect, it, vi } from "vitest";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as listRepo from "@kan/db/repository/list.repo";
import * as schema from "@kan/db/schema";

import type { TestDbClient } from "./test-db";
import { createTestDb, seedTestData } from "./test-db";

// Delivery side effects are fire-and-forget and irrelevant here.
vi.mock("../src/utils/webhook", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/utils/webhook")>()),
  sendWebhooksForWorkspace: vi.fn(async () => undefined),
}));
vi.mock("../src/utils/notifications", () => ({
  dispatchNotification: vi.fn(async () => undefined),
  sendMentionEmails: vi.fn(async () => undefined),
}));

const { cardRouter } = await import("../src/routers/card");
const { listRouter } = await import("../src/routers/list");
const { createInnerTRPCContext } = await import("../src/trpc");

type Seed = Awaited<ReturnType<typeof seedTestData>>;

describe("card router: completion, start dates, links", () => {
  let db: TestDbClient;
  let seed: Seed;
  let todo: { publicId: string };
  let done: { publicId: string };

  const ctx = () =>
    createInnerTRPCContext({
      db: db as never,
      user: {
        id: seed.user.id,
        name: seed.user.name ?? "Test User",
        email: seed.user.email,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never,
      auth: {} as never,
      headers: new Headers(),
    });

  const cards = () => cardRouter.createCaller(ctx());
  const lists = () => listRouter.createCaller(ctx());

  const newCard = (title: string, listPublicId = todo.publicId) =>
    cards().create({
      title,
      description: "",
      listPublicId,
      labelPublicIds: [],
      memberPublicIds: [],
      position: "end",
    });

  const activityTypes = async (cardPublicId: string) => {
    const card = await db.query.cards.findFirst({
      where: (c, { eq }) => eq(c.publicId, cardPublicId),
      with: { activities: { columns: { type: true, linkType: true } } },
    });
    return card?.activities ?? [];
  };

  beforeEach(async () => {
    db = await createTestDb();
    seed = await seedTestData(db);
    const board = (await boardRepo.create(db, {
      name: "Board",
      createdBy: seed.user.id,
      workspaceId: seed.workspace.id,
      slug: "board",
    }))!;
    todo = (await listRepo.create(db, {
      name: "To do",
      createdBy: seed.user.id,
      boardId: board.id,
    }))!;
    done = (await listRepo.create(db, {
      name: "Done",
      createdBy: seed.user.id,
      boardId: board.id,
    }))!;
    await lists().update({ listPublicId: done.publicId, isDone: true });
  });

  it("completes a card moved into a Done list and reopens it on the way out", async () => {
    const { publicId } = await newCard("Ship it");

    const moved = await cards().update({
      cardPublicId: publicId,
      listPublicId: done.publicId,
      index: 0,
    });
    expect(moved.completedAt).not.toBeNull();

    const back = await cards().update({
      cardPublicId: publicId,
      listPublicId: todo.publicId,
      index: 0,
    });
    expect(back.completedAt).toBeNull();

    const types = (await activityTypes(publicId)).map((a) => a.type);
    expect(types).toContain("card.completed");
    expect(types).toContain("card.uncompleted");
  });

  it("keeps a manually completed card complete when moved between ordinary lists", async () => {
    const other = await lists().update({
      listPublicId: todo.publicId,
      name: "To do",
    });
    expect(other.publicId).toBe(todo.publicId);

    const { publicId } = await newCard("Manual");
    const completed = await cards().update({
      cardPublicId: publicId,
      completed: true,
    });
    expect(completed.completedAt).not.toBeNull();

    // Moving within an ordinary list leaves completion alone.
    const reordered = await cards().update({
      cardPublicId: publicId,
      listPublicId: todo.publicId,
      index: 0,
    });
    expect(reordered.completedAt).not.toBeNull();
  });

  it("creates cards in a Done list as already complete", async () => {
    const { publicId } = await newCard("Born done", done.publicId);
    const card = await cards().byId({ cardPublicId: publicId });
    expect(card.completedAt).not.toBeNull();
    expect(card.list.isDone).toBe(true);
  });

  it("completes existing cards when a list is flagged Done", async () => {
    const { publicId } = await newCard("Waiting");
    await lists().update({ listPublicId: todo.publicId, isDone: true });
    const card = await cards().byId({ cardPublicId: publicId });
    expect(card.completedAt).not.toBeNull();
  });

  it("records start date changes and rejects a start after the due date", async () => {
    const { publicId } = await newCard("Dated");
    const start = new Date("2027-03-01T00:00:00Z");
    const due = new Date("2027-03-10T00:00:00Z");

    await cards().update({ cardPublicId: publicId, startDate: start });
    await cards().update({ cardPublicId: publicId, dueDate: due });

    await expect(
      cards().update({
        cardPublicId: publicId,
        startDate: new Date("2027-04-01T00:00:00Z"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const card = await cards().byId({ cardPublicId: publicId });
    expect(card.startDate?.toISOString()).toBe(start.toISOString());
    const types = (await activityTypes(publicId)).map((a) => a.type);
    expect(types).toContain("card.updated.startDate.added");
  });

  it("links cards, shows both sides, and logs activity on each card", async () => {
    const a = await newCard("Upgrade firewall");
    const b = await newCard("Change window approval");

    await cards().addLink({
      cardPublicId: a.publicId,
      targetCardPublicId: b.publicId,
      type: "blocked_by",
    });

    const cardA = await cards().byId({ cardPublicId: a.publicId });
    const cardB = await cards().byId({ cardPublicId: b.publicId });
    expect(cardA.links).toEqual([
      expect.objectContaining({
        type: "blocked_by",
        card: expect.objectContaining({ publicId: b.publicId }),
      }),
    ]);
    expect(cardB.links[0]?.type).toBe("blocks");
    // Internal ids never leave the API.
    expect(cardA.links[0]?.card).not.toHaveProperty("id");

    expect(await activityTypes(a.publicId)).toContainEqual({
      type: "card.updated.link.added",
      linkType: "blocked_by",
    });
    expect(await activityTypes(b.publicId)).toContainEqual({
      type: "card.updated.link.added",
      linkType: "blocks",
    });

    await expect(
      cards().addLink({
        cardPublicId: b.publicId,
        targetCardPublicId: a.publicId,
        type: "blocks",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await cards().removeLink({
      cardPublicId: b.publicId,
      linkPublicId: cardB.links[0]!.publicId,
    });
    expect((await cards().byId({ cardPublicId: a.publicId })).links).toEqual(
      [],
    );
  });

  it("refuses to link a card to itself or across workspaces", async () => {
    const a = await newCard("Solo");
    await expect(
      cards().addLink({
        cardPublicId: a.publicId,
        targetCardPublicId: a.publicId,
        type: "relates_to",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const [otherWorkspace] = await db
      .insert(schema.workspaces)
      .values({
        publicId: "wsother12345",
        name: "Other",
        slug: "other-ws",
        ownerId: seed.user.id,
      })
      .returning();
    const otherBoard = (await boardRepo.create(db, {
      name: "Elsewhere",
      createdBy: seed.user.id,
      workspaceId: otherWorkspace!.id,
      slug: "elsewhere",
    }))!;
    const otherList = (await listRepo.create(db, {
      name: "List",
      createdBy: seed.user.id,
      boardId: otherBoard.id,
    }))!;
    const [foreign] = await db
      .insert(schema.cards)
      .values({
        publicId: "cardforeign1",
        title: "Foreign",
        index: 0,
        listId: otherList.id,
      })
      .returning();

    await expect(
      cards().addLink({
        cardPublicId: a.publicId,
        targetCardPublicId: foreign!.publicId,
        type: "relates_to",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
