import { beforeEach, describe, expect, it } from "vitest";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as cardRepo from "@kan/db/repository/card.repo";
import * as cardLinkRepo from "@kan/db/repository/cardLink.repo";
import * as labelRepo from "@kan/db/repository/label.repo";
import * as listRepo from "@kan/db/repository/list.repo";
import * as schema from "@kan/db/schema";

import type { TestDbClient } from "./test-db";
import { createTestDb, seedTestData } from "./test-db";

type Seed = Awaited<ReturnType<typeof seedTestData>>;

const noFilters = {
  members: [] as string[],
  labels: [] as string[],
  lists: [] as string[],
  dueDate: [],
  type: undefined,
};

describe("phase 1: dates, completion, links", () => {
  let db: TestDbClient;
  let seed: Seed;
  let board: { id: number; publicId: string };
  let todo: { id: number; publicId: string };
  let done: { id: number; publicId: string };

  const makeCard = async (title: string, listId = todo.id) =>
    cardRepo.create(db, {
      title,
      description: "",
      createdBy: seed.user.id,
      listId,
      workspaceId: seed.workspace.id,
      position: "end",
    });

  beforeEach(async () => {
    db = await createTestDb();
    seed = await seedTestData(db);
    const created = await boardRepo.create(db, {
      name: "Board",
      createdBy: seed.user.id,
      workspaceId: seed.workspace.id,
      slug: "board",
    });
    board = created!;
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
  });

  describe("card dates and completion columns", () => {
    it("round-trips startDate and completedAt through update", async () => {
      const card = await makeCard("Plan");
      const start = new Date("2027-01-04T00:00:00Z");
      const completedAt = new Date("2027-01-10T12:00:00Z");

      const updated = await cardRepo.update(
        db,
        { startDate: start, completedAt, completedBy: seed.user.id },
        { cardPublicId: card.publicId },
      );

      expect(updated?.startDate?.toISOString()).toBe(start.toISOString());
      expect(updated?.completedAt?.toISOString()).toBe(
        completedAt.toISOString(),
      );

      const reopened = await cardRepo.update(
        db,
        { completedAt: null, completedBy: null },
        { cardPublicId: card.publicId },
      );
      expect(reopened?.completedAt).toBeNull();
      // Untouched fields are preserved.
      expect(reopened?.startDate?.toISOString()).toBe(start.toISOString());
    });
  });

  describe("done lists", () => {
    it("completeOpenCards completes only open cards in that list", async () => {
      const inDone = await makeCard("Shipped", done.id);
      const alreadyDone = await makeCard("Old", done.id);
      const elsewhere = await makeCard("Elsewhere", todo.id);
      const earlier = new Date("2026-01-01T00:00:00Z");
      await cardRepo.update(
        db,
        { completedAt: earlier },
        { cardPublicId: alreadyDone.publicId },
      );

      await listRepo.update(
        db,
        { isDone: true },
        { listPublicId: done.publicId },
      );
      const completed = await listRepo.completeOpenCards(db, {
        listId: done.id,
        completedBy: seed.user.id,
      });

      expect(completed.map((c) => c.id)).toEqual([inDone.id]);
      const reloadedOld = await cardRepo.getByPublicId(
        db,
        alreadyDone.publicId,
      );
      expect(reloadedOld?.completedAt?.toISOString()).toBe(
        earlier.toISOString(),
      );
      const reloadedElsewhere = await cardRepo.getByPublicId(
        db,
        elsewhere.publicId,
      );
      expect(reloadedElsewhere?.completedAt).toBeNull();
      expect(reloadedElsewhere?.list.isDone).toBe(false);
    });
  });

  describe("card links", () => {
    it("maps directional types to stored rows and back", () => {
      expect(cardLinkRepo.toStoredLink("blocked_by")).toEqual({
        type: "blocks",
        viewerIsSource: false,
      });
      expect(cardLinkRepo.toStoredLink("duplicates")).toEqual({
        type: "duplicates",
        viewerIsSource: true,
      });
      expect(cardLinkRepo.inverseDirectionalType("blocks")).toBe("blocked_by");
      expect(cardLinkRepo.inverseDirectionalType("blocked_by")).toBe("blocks");
      expect(cardLinkRepo.inverseDirectionalType("relates_to")).toBe(
        "relates_to",
      );
      expect(cardLinkRepo.inverseDirectionalType("duplicated_by")).toBe(
        "duplicates",
      );
    });

    it("shows each side of a link from its own point of view", async () => {
      const a = await makeCard("A");
      const b = await makeCard("B");
      await cardLinkRepo.create(db, {
        sourceCardId: a.id,
        targetCardId: b.id,
        type: "blocks",
        createdBy: seed.user.id,
      });

      const fromA = await cardLinkRepo.getForCard(db, a.id);
      const fromB = await cardLinkRepo.getForCard(db, b.id);

      expect(fromA).toHaveLength(1);
      expect(fromA[0]?.type).toBe("blocks");
      expect(fromA[0]?.card.publicId).toBe(b.publicId);
      expect(fromA[0]?.card.list.board.publicId).toBe(board.publicId);
      expect(fromB[0]?.type).toBe("blocked_by");
      expect(fromB[0]?.card.publicId).toBe(a.publicId);
    });

    it("finds relates_to links in either direction", async () => {
      const a = await makeCard("A");
      const b = await makeCard("B");
      await cardLinkRepo.create(db, {
        sourceCardId: a.id,
        targetCardId: b.id,
        type: "relates_to",
        createdBy: seed.user.id,
      });

      const reversed = await cardLinkRepo.findActive(db, {
        sourceCardId: b.id,
        targetCardId: a.id,
        type: "relates_to",
      });
      const reversedBlocks = await cardLinkRepo.findActive(db, {
        sourceCardId: b.id,
        targetCardId: a.id,
        type: "blocks",
      });

      expect(reversed).toBeDefined();
      expect(reversedBlocks).toBeUndefined();
    });

    it("rejects a duplicate active link but allows relinking after removal", async () => {
      const a = await makeCard("A");
      const b = await makeCard("B");
      const args = {
        sourceCardId: a.id,
        targetCardId: b.id,
        type: "blocks" as const,
        createdBy: seed.user.id,
      };
      const first = await cardLinkRepo.create(db, args);

      await expect(cardLinkRepo.create(db, args)).rejects.toThrow();

      await cardLinkRepo.softDelete(db, {
        linkId: first!.id,
        deletedBy: seed.user.id,
      });
      expect(await cardLinkRepo.getForCard(db, a.id)).toHaveLength(0);
      await expect(cardLinkRepo.create(db, args)).resolves.toBeDefined();
    });

    it("hides links to deleted cards", async () => {
      const a = await makeCard("A");
      const b = await makeCard("B");
      await cardLinkRepo.create(db, {
        sourceCardId: a.id,
        targetCardId: b.id,
        type: "relates_to",
        createdBy: seed.user.id,
      });

      await cardRepo.softDelete(db, {
        cardId: b.id,
        deletedAt: new Date(),
        deletedBy: seed.user.id,
      });

      expect(await cardLinkRepo.getForCard(db, a.id)).toHaveLength(0);
    });

    it("searches linkable cards by title and number, excluding self", async () => {
      const a = await makeCard("Firewall rules");
      const b = await makeCard("Firewall audit");
      const c = await makeCard("Unrelated");

      const byTitle = await cardLinkRepo.searchLinkableCards(db, {
        workspaceId: seed.workspace.id,
        excludeCardId: a.id,
        query: "firewall",
        limit: 10,
      });
      expect(byTitle.map((r) => r.publicId)).toEqual([b.publicId]);

      const byNumber = await cardLinkRepo.searchLinkableCards(db, {
        workspaceId: seed.workspace.id,
        excludeCardId: a.id,
        query: `#${c.cardNumber}`,
        limit: 10,
      });
      expect(byNumber.map((r) => r.publicId)).toEqual([c.publicId]);

      const wildcard = await cardLinkRepo.searchLinkableCards(db, {
        workspaceId: seed.workspace.id,
        excludeCardId: a.id,
        query: "%",
        limit: 10,
      });
      expect(wildcard).toHaveLength(0);
    });
  });

  describe("board filters (phase 0 regression)", () => {
    it("returns no cards when a label filter matches nothing on this board", async () => {
      await makeCard("Has no label");
      const label = await labelRepo.create(db, {
        name: "Unused",
        colourCode: "#0d9488",
        createdBy: seed.user.id,
        boardId: board.id,
      });

      const result = await boardRepo.getByPublicId(
        db,
        board.publicId,
        seed.user.id,
        { ...noFilters, labels: [label!.publicId] },
      );

      const cardCount = result?.lists.reduce(
        (sum, list) => sum + list.cards.length,
        0,
      );
      expect(cardCount).toBe(0);
    });

    it("returns every card when no filter is set, with new fields", async () => {
      await makeCard("One");
      await makeCard("Two", done.id);

      const result = await boardRepo.getByPublicId(
        db,
        board.publicId,
        seed.user.id,
        noFilters,
      );

      const cards = result?.lists.flatMap((list) => list.cards) ?? [];
      expect(cards).toHaveLength(2);
      expect(cards[0]).toHaveProperty("startDate", null);
      expect(cards[0]).toHaveProperty("completedAt", null);
      expect(result?.lists[0]).toHaveProperty("isDone", false);
      expect(result).toHaveProperty("isProject", false);
    });

    it("only matches label filters against cards on the same board", async () => {
      const other = (await boardRepo.create(db, {
        name: "Other",
        createdBy: seed.user.id,
        workspaceId: seed.workspace.id,
        slug: "other",
      }))!;
      const otherList = (await listRepo.create(db, {
        name: "Other list",
        createdBy: seed.user.id,
        boardId: other.id,
      }))!;
      const otherCard = await makeCard("Other card", otherList.id);
      const label = await labelRepo.create(db, {
        name: "Shared",
        colourCode: "#0d9488",
        createdBy: seed.user.id,
        boardId: other.id,
      });
      await db
        .insert(schema.cardsToLabels)
        .values({ cardId: otherCard.id, labelId: label!.id });
      await makeCard("Mine");

      const result = await boardRepo.getByPublicId(
        db,
        board.publicId,
        seed.user.id,
        { ...noFilters, labels: [label!.publicId] },
      );

      const cards = result?.lists.flatMap((list) => list.cards) ?? [];
      expect(cards).toHaveLength(0);
    });
  });
});
