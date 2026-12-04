import { TRPCError } from "@trpc/server";
import { z } from "zod";

import * as cardLinkRepo from "@kan/db/repository/cardLink.repo";
import * as reportRepo from "@kan/db/repository/report.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";

import { workspaceReportSchema } from "../schemas";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  assertBoardPermission,
  assertPermission,
  hasPermission,
  isWorkspaceAdmin,
} from "../utils/permissions";

type Person = {
  publicId: string;
  email: string;
  user: { name: string | null; email: string; image: string | null } | null;
};

const toPerson = (member: Person) => ({
  publicId: member.publicId,
  name: member.user?.name ?? null,
  email: member.user?.email ?? member.email,
  image: member.user?.image ?? null,
});

export const reportRouter = createTRPCRouter({
  workspace: protectedProcedure
    .meta({
      openapi: {
        summary: "Get workspace report data",
        method: "GET",
        path: "/workspaces/{workspacePublicId}/report",
        description:
          "Returns the boards a user can see in a workspace, with project details and progress, plus their dated cards and the dependencies between them, for the calendar, roadmap and gantt reports",
        tags: ["Workspaces"],
        protect: true,
      },
    })
    .input(z.object({ workspacePublicId: z.string().min(12) }))
    .output(workspaceReportSchema)
    .query(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const workspace = await workspaceRepo.getByPublicId(
        ctx.db,
        input.workspacePublicId,
      );

      if (!workspace)
        throw new TRPCError({
          message: `Workspace with public ID ${input.workspacePublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertPermission(ctx.db, userId, workspace.id, "board:view");

      const boards = await reportRepo.getReportBoards(
        ctx.db,
        workspace.id,
        userId,
        await isWorkspaceAdmin(ctx.db, userId, workspace.id),
      );
      const boardIds = boards.map((board) => board.id);

      // Workspace-access boards share the workspace-level answer; restricted
      // boards depend on board membership, so check those individually.
      const canEditWorkspaceBoards = await hasPermission(
        ctx.db,
        userId,
        workspace.id,
        "card:edit",
      );
      const canEditByBoardId = new Map<number, boolean>();
      await Promise.all(
        boards.map(async (board) => {
          canEditByBoardId.set(
            board.id,
            board.accessLevel === "workspace"
              ? canEditWorkspaceBoards
              : await assertBoardPermission(
                  ctx.db,
                  userId,
                  board.publicId,
                  "card:edit",
                ).then(
                  () => true,
                  () => false,
                ),
          );
        }),
      );

      const [counts, datedCards, links] = await Promise.all([
        reportRepo.getCardCountsByBoard(ctx.db, boardIds),
        reportRepo.getDatedCards(ctx.db, boardIds),
        cardLinkRepo.getForBoards(ctx.db, boardIds),
      ]);

      const truncated = datedCards.length > reportRepo.REPORT_CARD_LIMIT;
      const cards = datedCards.slice(0, reportRepo.REPORT_CARD_LIMIT);
      const boardPublicIdById = new Map(
        boards.map((board) => [board.id, board.publicId]),
      );
      const returnedCardIds = new Set(cards.map((card) => card.publicId));

      return {
        boards: boards.map((board) => ({
          publicId: board.publicId,
          name: board.name,
          isProject: board.isProject,
          projectStatus: board.projectStatus,
          projectStartDate: board.projectStartDate,
          projectEndDate: board.projectEndDate,
          projectOwner: board.projectOwner
            ? toPerson(board.projectOwner)
            : null,
          cardCount: counts.get(board.id)?.total ?? 0,
          completedCount: counts.get(board.id)?.completed ?? 0,
          canEditCards: canEditByBoardId.get(board.id) ?? false,
        })),
        cards: cards.map((card) => ({
          publicId: card.publicId,
          title: card.title,
          startDate: card.startDate,
          dueDate: card.dueDate,
          completedAt: card.completedAt,
          isMilestone: card.isMilestone,
          boardPublicId: boardPublicIdById.get(card.list.boardId) ?? "",
          listName: card.list.name,
          colourCode: card.labels[0]?.label.colourCode ?? null,
          members: card.members
            .filter(({ member }) => !member.deletedAt)
            .map(({ member }) => toPerson(member)),
        })),
        links: links.filter(
          (link) =>
            returnedCardIds.has(link.sourceCardPublicId) &&
            returnedCardIds.has(link.targetCardPublicId),
        ),
        truncated,
      };
    }),
});
