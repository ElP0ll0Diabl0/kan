import { beforeEach, describe, expect, it, vi } from "vitest";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as listRepo from "@kan/db/repository/list.repo";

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

const { boardRouter } = await import("../src/routers/board");
const { cardRouter } = await import("../src/routers/card");
const { createInnerTRPCContext } = await import("../src/trpc");

type Seed = Awaited<ReturnType<typeof seedTestData>>;

describe("board router: filters, resources, activity, card links", () => {
  let db: TestDbClient;
  let seed: Seed;
  let boardPublicId: string;
  let todo: { publicId: string };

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

  const boards = () => boardRouter.createCaller(ctx());
  const cards = () => cardRouter.createCaller(ctx());

  const newCard = (title: string) =>
    cards().create({
      title,
      description: "",
      listPublicId: todo.publicId,
      labelPublicIds: [],
      memberPublicIds: [],
      position: "end",
    });

  const cardTitles = async (
    filters: { search?: string; completion?: "open" | "completed" } = {},
  ) => {
    const board = await boards().byId({ boardPublicId, ...filters });
    return board.lists
      .flatMap((list) => list.cards.map((card) => card.title))
      .sort();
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
    boardPublicId = board.publicId;
    todo = (await listRepo.create(db, {
      name: "To do",
      createdBy: seed.user.id,
      boardId: board.id,
    }))!;
  });

  it("filters cards by title search, case-insensitively and literally", async () => {
    await newCard("Write launch plan");
    await newCard("Review PLAN draft");
    await newCard("100% coverage");
    await newCard("Unrelated");

    expect(await cardTitles({ search: "plan" })).toEqual([
      "Review PLAN draft",
      "Write launch plan",
    ]);
    // `%` is matched literally, not as a wildcard.
    expect(await cardTitles({ search: "%" })).toEqual(["100% coverage"]);
    expect(await cardTitles({ search: "nothing matches" })).toEqual([]);
    expect(await cardTitles()).toHaveLength(4);
  });

  it("filters cards by completion state", async () => {
    const shipped = await newCard("Shipped");
    await newCard("In progress");
    await cards().update({ cardPublicId: shipped.publicId, completed: true });

    expect(await cardTitles({ completion: "completed" })).toEqual(["Shipped"]);
    expect(await cardTitles({ completion: "open" })).toEqual(["In progress"]);
    expect(await cardTitles({ completion: "open", search: "ship" })).toEqual(
      [],
    );
  });

  it("adds, lists and removes board resources", async () => {
    const resource = await boards().addResource({
      boardPublicId,
      title: "Spec",
      url: "https://example.com/spec",
    });
    expect(resource).toMatchObject({
      title: "Spec",
      url: "https://example.com/spec",
    });

    expect(await boards().resources({ boardPublicId })).toHaveLength(1);

    await boards().removeResource({
      boardPublicId,
      resourcePublicId: resource.publicId,
    });
    expect(await boards().resources({ boardPublicId })).toEqual([]);
  });

  it("rejects non-web resource links", async () => {
    await expect(
      boards().addResource({
        boardPublicId,
        title: "Bad",
        url: "javascript:alert(1)",
      }),
    ).rejects.toThrow();
  });

  it("flags milestones and reports recent board activity", async () => {
    const card = await newCard("Beta release");
    const updated = await cards().update({
      cardPublicId: card.publicId,
      isMilestone: true,
    });
    expect(updated.isMilestone).toBe(true);

    const board = await boards().byId({ boardPublicId });
    expect(board.lists[0]?.cards[0]?.isMilestone).toBe(true);

    const activity = await boards().activity({ boardPublicId });
    expect(activity.map((item) => item.type)).toEqual([
      "card.updated.milestone.added",
      "card.created",
    ]);
    expect(activity[0]?.card).toEqual({
      publicId: card.publicId,
      title: "Beta release",
    });

    await cards().update({ cardPublicId: card.publicId, isMilestone: false });
    const latest = await boards().activity({ boardPublicId, limit: 1 });
    expect(latest.map((item) => item.type)).toEqual([
      "card.updated.milestone.removed",
    ]);
  });

  it("omits activity from deleted cards", async () => {
    const card = await newCard("Temporary");
    await cards().delete({ cardPublicId: card.publicId });
    expect(await boards().activity({ boardPublicId })).toEqual([]);
  });

  it("returns blocking links between the board's cards in stored direction", async () => {
    const design = await newCard("Design");
    const build = await newCard("Build");
    const release = await newCard("Release");

    // Created from the blocked card's side; stored as design -> build.
    await cards().addLink({
      cardPublicId: build.publicId,
      targetCardPublicId: design.publicId,
      type: "blocked_by",
    });
    const relates = await cards().addLink({
      cardPublicId: build.publicId,
      targetCardPublicId: release.publicId,
      type: "relates_to",
    });

    const links = await boards().cardLinks({ boardPublicId });
    expect(links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "blocks",
          sourceCardPublicId: design.publicId,
          targetCardPublicId: build.publicId,
        }),
        expect.objectContaining({ type: "relates_to" }),
      ]),
    );
    expect(links).toHaveLength(2);

    // Removed links and links to deleted cards drop out.
    await cards().removeLink({
      cardPublicId: build.publicId,
      linkPublicId: relates.publicId,
    });
    await cards().delete({ cardPublicId: design.publicId });
    expect(await boards().cardLinks({ boardPublicId })).toEqual([]);
  });

  it("exposes card creation dates for analytics", async () => {
    const before = Date.now();
    await newCard("Fresh");
    const board = await boards().byId({ boardPublicId });
    const createdAt = board.lists[0]?.cards[0]?.createdAt;
    expect(createdAt).toBeInstanceOf(Date);
    expect(createdAt!.getTime()).toBeGreaterThanOrEqual(before - 60_000);
  });
});
