import { TRPCError } from "@trpc/server";
import { z } from "zod";

import * as boardRepo from "@kan/db/repository/board.repo";
import * as cardRepo from "@kan/db/repository/card.repo";
import * as cardActivityRepo from "@kan/db/repository/cardActivity.repo";
import * as cardCommentRepo from "@kan/db/repository/cardComment.repo";
import * as cardLinkRepo from "@kan/db/repository/cardLink.repo";
import * as checklistRepo from "@kan/db/repository/checklist.repo";
import * as labelRepo from "@kan/db/repository/label.repo";
import * as listRepo from "@kan/db/repository/list.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";
import { generateAttachmentUrl, generateAvatarUrl } from "@kan/shared/utils";

import type { CardLinkDirectionalType } from "../schemas";
import {
  activityItemSchema,
  cardCreateResponseSchema,
  cardDetailSchema,
  cardLinkDirectionalTypes,
  cardUpdateResponseSchema,
  commentDeleteResponseSchema,
  commentResponseSchema,
} from "../schemas";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../trpc";
import { mergeActivities } from "../utils/activities";
import {
  bulkCreateWithWebhook as bulkCreateCardActivity,
  createWithWebhook as createCardActivity,
} from "../utils/cardActivityHook";
import {
  dispatchNotification,
  sendMentionEmails,
} from "../utils/notifications";
import {
  assertBoardPermission,
  assertMemberCanAccessBoard,
  memberCanAccessBoard,
} from "../utils/permissions";
import {
  createCardWebhookPayload,
  sendWebhooksForWorkspace,
} from "../utils/webhook";

/** Rejects a start date that falls after the due date. */
const assertDateOrder = (
  startDate: Date | null | undefined,
  dueDate: Date | null | undefined,
) => {
  if (startDate && dueDate && startDate.getTime() > dueDate.getTime()) {
    throw new TRPCError({
      message: "Start date must be on or before the due date",
      code: "BAD_REQUEST",
    });
  }
};

export const cardRouter = createTRPCRouter({
  create: protectedProcedure
    .meta({
      openapi: {
        summary: "Create a card",
        method: "POST",
        path: "/cards",
        description: "Creates a new card for a given list",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        title: z.string().min(1).max(2000),
        description: z.string().max(10000),
        listPublicId: z.string().min(12),
        labelPublicIds: z.array(z.string().min(12)),
        memberPublicIds: z.array(z.string().min(12)),
        position: z.enum(["start", "end"]),
        dueDate: z.date().nullable().optional(),
        startDate: z.date().nullable().optional(),
      }),
    )
    .output(cardCreateResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const list = await listRepo.getWorkspaceAndListIdByListPublicId(
        ctx.db,
        input.listPublicId,
      );

      if (!list)
        throw new TRPCError({
          message: `List with public ID ${input.listPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        list.boardPublicId,
        "card:create",
      );

      assertDateOrder(input.startDate, input.dueDate);

      const newCard = await cardRepo.create(ctx.db, {
        title: input.title,
        description: input.description,
        createdBy: userId,
        listId: list.id,
        workspaceId: list.workspaceId,
        position: input.position,
        dueDate: input.dueDate ?? null,
        startDate: input.startDate ?? null,
        // A card created straight into a "Done" list is born complete.
        completedAt: list.isDone ? new Date() : null,
        completedBy: list.isDone ? userId : null,
      });

      const newCardId = newCard.id;

      if (!newCardId)
        throw new TRPCError({
          message: `Failed to create card`,
          code: "INTERNAL_SERVER_ERROR",
        });

      if (newCardId && input.labelPublicIds.length) {
        const labels = await labelRepo.getAllByPublicIds(
          ctx.db,
          input.labelPublicIds,
        );

        if (!labels.length)
          throw new TRPCError({
            message: `Labels with public IDs (${input.labelPublicIds.join(", ")}) not found`,
            code: "NOT_FOUND",
          });

        const labelsInsert = labels.map((label) => ({
          cardId: newCardId,
          labelId: label.id,
        }));

        const cardLabels = await cardRepo.bulkCreateCardLabelRelationships(
          ctx.db,
          labelsInsert,
        );

        if (!cardLabels.length)
          throw new TRPCError({
            message: `Failed to create card label relationships`,
            code: "INTERNAL_SERVER_ERROR",
          });

        const cardActivitesInsert = cardLabels.map((cardLabel) => ({
          type: "card.updated.label.added" as const,
          cardId: cardLabel.cardId,
          labelId: cardLabel.labelId,
          createdBy: userId,
        }));

        await bulkCreateCardActivity(ctx.db, cardActivitesInsert);
      }

      if (newCardId && input.memberPublicIds.length) {
        const members = await workspaceRepo.getAllMembersByPublicIds(
          ctx.db,
          input.memberPublicIds,
        );

        if (!members.length)
          throw new TRPCError({
            message: `Members with public IDs (${input.memberPublicIds.join(", ")}) not found`,
            code: "NOT_FOUND",
          });

        // On a restricted board, only members with board access are assignable.
        const boardAccess = await boardRepo.getAccessByPublicId(
          ctx.db,
          list.boardPublicId,
        );

        if (!boardAccess)
          throw new TRPCError({
            message: `Board with public ID ${list.boardPublicId} not found`,
            code: "NOT_FOUND",
          });

        for (const member of members) {
          await assertMemberCanAccessBoard(ctx.db, boardAccess, member.id);
        }

        const membersInsert = members.map((member) => ({
          cardId: newCardId,
          workspaceMemberId: member.id,
        }));

        const cardMembers =
          await cardRepo.bulkCreateCardWorkspaceMemberRelationships(
            ctx.db,
            membersInsert,
          );

        if (!cardMembers.length)
          throw new TRPCError({
            message: `Failed to create card member relationships`,
            code: "INTERNAL_SERVER_ERROR",
          });

        const cardActivitesInsert = cardMembers.map((cardMember) => ({
          type: "card.updated.member.added" as const,
          cardId: cardMember.cardId,
          workspaceMemberId: cardMember.workspaceMemberId,
          createdBy: userId,
        }));

        await bulkCreateCardActivity(ctx.db, cardActivitesInsert);
      }

      if (input.description) {
        sendMentionEmails({
          db: ctx.db,
          cardPublicId: newCard.publicId,
          commentHtml: input.description,
          commenterUserId: userId,
        }).catch((error) => {
          console.error("Failed to send mention emails:", error);
        });
      }

      dispatchNotification(ctx.db, {
        event: "card.created",
        actorUserId: userId,
        cardPublicId: newCard.publicId,
      }).catch((error) => {
        console.error("Failed to dispatch card.created notification:", error);
      });

      // Fire webhooks (non-blocking)
      sendWebhooksForWorkspace(
        ctx.db,
        list.workspaceId,
        createCardWebhookPayload(
          "card.created",
          {
            id: String(newCard.id),
            publicId: newCard.publicId,
            title: input.title,
            description: input.description,
            dueDate: input.dueDate ?? null,
            listId: list.publicId,
          },
          {
            boardId: list.boardPublicId,
            boardName: list.boardName,
            listName: list.name,
            user: ctx.user
              ? { id: ctx.user.id, name: ctx.user.name }
              : undefined,
          },
        ),
      ).catch((error) => {
        console.error("Webhook delivery failed:", error);
      });

      return newCard;
    }),
  addComment: protectedProcedure
    .meta({
      openapi: {
        summary: "Add a comment to a card",
        method: "POST",
        path: "/cards/{cardPublicId}/comments",
        description: "Adds a comment to a card",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        comment: z.string().min(1),
      }),
    )
    .output(commentResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "comment:create",
      );

      const newComment = await cardCommentRepo.create(ctx.db, {
        comment: input.comment,
        createdBy: userId,
        cardId: card.id,
      });

      if (!newComment?.id)
        throw new TRPCError({
          message: `Failed to create comment`,
          code: "INTERNAL_SERVER_ERROR",
        });

      await createCardActivity(ctx.db, {
        type: "card.updated.comment.added" as const,
        cardId: card.id,
        commentId: newComment.id,
        toComment: newComment.comment,
        createdBy: userId,
      });

      sendMentionEmails({
        db: ctx.db,
        cardPublicId: input.cardPublicId,
        commentHtml: input.comment,
        commenterUserId: userId,
        commentId: newComment.id,
      }).catch((error) => {
        console.error("Failed to send mention emails:", error);
      });

      dispatchNotification(ctx.db, {
        event: "card.comment.added",
        actorUserId: userId,
        cardPublicId: input.cardPublicId,
        commentId: newComment.id,
        commentExcerpt: input.comment
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 200),
      }).catch((error) => {
        console.error(
          "Failed to dispatch card.comment.added notification:",
          error,
        );
      });

      return newComment;
    }),
  updateComment: protectedProcedure
    .meta({
      openapi: {
        summary: "Update a comment",
        method: "PUT",
        path: "/cards/{cardPublicId}/comments/{commentPublicId}",
        description: "Updates a comment",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        commentPublicId: z.string().min(12),
        comment: z.string().min(1),
      }),
    )
    .output(commentResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      const existingComment = await cardCommentRepo.getByPublicId(
        ctx.db,
        input.commentPublicId,
      );

      if (!existingComment)
        throw new TRPCError({
          message: `Comment with public ID ${input.commentPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "comment:edit",
        existingComment.createdBy,
      );

      const updatedComment = await cardCommentRepo.update(ctx.db, {
        id: existingComment.id,
        comment: input.comment,
      });

      if (!updatedComment?.id)
        throw new TRPCError({
          message: `Failed to update comment`,
          code: "INTERNAL_SERVER_ERROR",
        });

      await createCardActivity(ctx.db, {
        type: "card.updated.comment.updated" as const,
        cardId: card.id,
        commentId: updatedComment.id,
        fromComment: existingComment.comment,
        toComment: updatedComment.comment,
        createdBy: userId,
      });

      sendMentionEmails({
        db: ctx.db,
        cardPublicId: input.cardPublicId,
        commentHtml: input.comment,
        commenterUserId: userId,
        commentId: updatedComment.id,
      }).catch((error) => {
        console.error("Failed to send mention emails:", error);
      });

      return updatedComment;
    }),
  deleteComment: protectedProcedure
    .meta({
      openapi: {
        summary: "Delete a comment",
        method: "DELETE",
        path: "/cards/{cardPublicId}/comments/{commentPublicId}",
        description: "Deletes a comment",
        tags: ["Cards"],
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        commentPublicId: z.string().min(12),
      }),
    )
    .output(commentDeleteResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      const existingComment = await cardCommentRepo.getByPublicId(
        ctx.db,
        input.commentPublicId,
      );

      if (!existingComment)
        throw new TRPCError({
          message: `Comment with public ID ${input.commentPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "comment:delete",
        existingComment.createdBy,
      );

      const deletedComment = await cardCommentRepo.softDelete(ctx.db, {
        commentId: existingComment.id,
        deletedAt: new Date(),
        deletedBy: userId,
      });

      if (!deletedComment)
        throw new TRPCError({
          message: `Failed to delete comment`,
          code: "INTERNAL_SERVER_ERROR",
        });

      await createCardActivity(ctx.db, {
        type: "card.updated.comment.deleted" as const,
        cardId: card.id,
        commentId: existingComment.id,
        createdBy: userId,
      });

      return { publicId: input.commentPublicId };
    }),
  addOrRemoveLabel: protectedProcedure
    .meta({
      openapi: {
        summary: "Add or remove a label from a card",
        method: "PUT",
        path: "/cards/{cardPublicId}/labels/{labelPublicId}",
        description: "Adds or removes a label from a card",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        labelPublicId: z.string().min(12),
      }),
    )
    .output(z.object({ newLabel: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:edit",
      );

      const label = await labelRepo.getByPublicId(ctx.db, input.labelPublicId);

      if (!label)
        throw new TRPCError({
          message: `Label with public ID ${input.labelPublicId} not found`,
          code: "NOT_FOUND",
        });

      const cardLabelIds = { cardId: card.id, labelId: label.id };

      const existingLabel = await cardRepo.getCardLabelRelationship(
        ctx.db,
        cardLabelIds,
      );

      if (existingLabel) {
        const deletedCardLabelRelationship =
          await cardRepo.hardDeleteCardLabelRelationship(ctx.db, cardLabelIds);

        if (!deletedCardLabelRelationship)
          throw new TRPCError({
            message: `Failed to remove label from card`,
            code: "INTERNAL_SERVER_ERROR",
          });

        await createCardActivity(ctx.db, {
          type: "card.updated.label.removed" as const,
          cardId: card.id,
          labelId: label.id,
          createdBy: userId,
        });

        return { newLabel: false };
      }

      const newCardLabelRelationship =
        await cardRepo.createCardLabelRelationship(ctx.db, cardLabelIds);

      if (!newCardLabelRelationship)
        throw new TRPCError({
          message: `Failed to add label to card`,
          code: "INTERNAL_SERVER_ERROR",
        });

      await createCardActivity(ctx.db, {
        type: "card.updated.label.added" as const,
        cardId: card.id,
        labelId: label.id,
        createdBy: userId,
      });

      return { newLabel: true };
    }),
  addOrRemoveMember: protectedProcedure
    .meta({
      openapi: {
        summary: "Add or remove a member from a card",
        method: "PUT",
        path: "/cards/{cardPublicId}/members/{workspaceMemberPublicId}",
        description: "Adds or removes a member from a card",
        tags: ["Cards"],
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        workspaceMemberPublicId: z.string().min(12),
      }),
    )
    .output(z.object({ newMember: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:edit",
      );

      const member = await workspaceRepo.getMemberByPublicId(
        ctx.db,
        input.workspaceMemberPublicId,
      );

      if (!member)
        throw new TRPCError({
          message: `Member with public ID ${input.workspaceMemberPublicId} not found`,
          code: "NOT_FOUND",
        });

      const cardMemberIds = { cardId: card.id, memberId: member.id };

      const existingMember = await cardRepo.getCardMemberRelationship(
        ctx.db,
        cardMemberIds,
      );

      if (existingMember) {
        const deletedCardMemberRelationship =
          await cardRepo.hardDeleteCardMemberRelationship(
            ctx.db,
            cardMemberIds,
          );

        if (!deletedCardMemberRelationship.success)
          throw new TRPCError({
            message: `Failed to remove member from card`,
            code: "INTERNAL_SERVER_ERROR",
          });

        await createCardActivity(ctx.db, {
          type: "card.updated.member.removed" as const,
          cardId: card.id,
          workspaceMemberId: member.id,
          createdBy: userId,
        });

        dispatchNotification(ctx.db, {
          event: "card.member.removed",
          actorUserId: userId,
          cardPublicId: input.cardPublicId,
          targetWorkspaceMemberId: member.id,
        }).catch((error) => {
          console.error(
            "Failed to dispatch card.member.removed notification:",
            error,
          );
        });

        return { newMember: false };
      }

      // Adding (not removing): on a restricted board the assignee must have
      // board access. Removal is always permitted.
      const boardAccess = await boardRepo.getAccessByPublicId(
        ctx.db,
        card.boardPublicId,
      );

      if (!boardAccess)
        throw new TRPCError({
          message: `Board with public ID ${card.boardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertMemberCanAccessBoard(ctx.db, boardAccess, member.id);

      const newCardMemberRelationship =
        await cardRepo.createCardMemberRelationship(ctx.db, cardMemberIds);

      if (!newCardMemberRelationship.success)
        throw new TRPCError({
          message: `Failed to add member to card`,
          code: "INTERNAL_SERVER_ERROR",
        });

      await createCardActivity(ctx.db, {
        type: "card.updated.member.added" as const,
        cardId: card.id,
        workspaceMemberId: member.id,
        createdBy: userId,
      });

      dispatchNotification(ctx.db, {
        event: "card.member.added",
        actorUserId: userId,
        cardPublicId: input.cardPublicId,
        targetWorkspaceMemberId: member.id,
      }).catch((error) => {
        console.error(
          "Failed to dispatch card.member.added notification:",
          error,
        );
      });

      return { newMember: true };
    }),
  byId: publicProcedure
    .meta({
      openapi: {
        summary: "Get a card by public ID",
        method: "GET",
        path: "/cards/{cardPublicId}",
        description: "Retrieves a card by its public ID",
        tags: ["Cards"],
      },
    })
    .input(z.object({ cardPublicId: z.string().min(12) }))
    .output(cardDetailSchema)
    .query(async ({ ctx, input }) => {
      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      if (card.workspaceVisibility === "private") {
        const userId = ctx.user?.id;

        if (!userId)
          throw new TRPCError({
            message: `User not authenticated`,
            code: "UNAUTHORIZED",
          });

        await assertBoardPermission(
          ctx.db,
          userId,
          card.boardPublicId,
          "card:view",
        );
      }

      const result = await cardRepo.getWithListAndMembersByPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!result)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      // Generate URLs for all attachments
      const attachmentsWithUrls = await Promise.all(
        result.attachments.map(async (attachment) => {
          const url = await generateAttachmentUrl(attachment.s3Key);
          return {
            publicId: attachment.publicId,
            contentType: attachment.contentType,
            s3Key: attachment.s3Key,
            originalFilename: attachment.originalFilename,
            size: attachment.size,
            url,
          };
        }),
      );

      // On a restricted board only members who can access it may be assigned,
      // so the assignable member list is filtered to match the server guard.
      const boardAccess = await boardRepo.getAccessByPublicId(
        ctx.db,
        card.boardPublicId,
      );

      const assignableMembers = boardAccess
        ? (
            await Promise.all(
              (result.list.board.workspace?.members ?? []).map(
                async (member) =>
                  [
                    member,
                    await memberCanAccessBoard(ctx.db, boardAccess, member.id),
                  ] as const,
              ),
            )
          )
            .filter(([, canAccess]) => canAccess)
            .map(([member]) => member)
        : (result.list.board.workspace?.members ?? []);

      // Generate presigned URLs for workspace member avatars
      const workspaceWithAvatarUrls = result.list.board.workspace
        ? {
            ...result.list.board.workspace,
            members: await Promise.all(
              assignableMembers.map(async (member) => {
                if (!member.user?.image) {
                  return member;
                }

                const avatarUrl = await generateAvatarUrl(member.user.image);
                return {
                  ...member,
                  user: {
                    ...member.user,
                    image: avatarUrl,
                  },
                };
              }),
            ),
          }
        : result.list.board.workspace;

      // Only expose links to cards the viewer could open themselves. Anonymous
      // viewers of a public board only see links within that board.
      const allLinks = await cardLinkRepo.getForCard(ctx.db, result.id);
      const viewerId = ctx.user?.id;
      const boardAccessCache = new Map<string, Promise<boolean>>();
      const canSeeBoard = (boardPublicId: string) => {
        if (boardPublicId === card.boardPublicId) return Promise.resolve(true);
        if (!viewerId) return Promise.resolve(false);
        let cached = boardAccessCache.get(boardPublicId);
        if (!cached) {
          cached = assertBoardPermission(
            ctx.db,
            viewerId,
            boardPublicId,
            "card:view",
          ).then(
            () => true,
            () => false,
          );
          boardAccessCache.set(boardPublicId, cached);
        }
        return cached;
      };
      const visibleLinks = (
        await Promise.all(
          allLinks.map(async (link) =>
            (await canSeeBoard(link.card.list.board.publicId)) ? link : null,
          ),
        )
      ).filter((link): link is NonNullable<typeof link> => link !== null);

      return {
        ...result,
        links: visibleLinks,
        attachments: attachmentsWithUrls,
        list: {
          ...result.list,
          board: {
            ...result.list.board,
            workspace: workspaceWithAvatarUrls,
          },
        },
      };
    }),
  getActivities: publicProcedure
    .meta({
      openapi: {
        summary: "Get paginated card activities",
        method: "GET",
        path: "/cards/{cardPublicId}/activities",
        description:
          "Retrieves paginated activities for a card with merged frequent changes",
        tags: ["Cards"],
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        limit: z.number().min(1).max(100).optional().default(10),
        cursor: z.string().datetime().optional(), // ISO datetime string
        direction: z
          .enum(["forward", "backward"])
          .optional()
          .default("forward"),
        commentsOnly: z.boolean().optional().default(false),
      }),
    )
    .output(
      z.object({
        activities: z.array(activityItemSchema),
        hasMore: z.boolean(),
        nextCursor: z.string().datetime().nullable(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      if (card.workspaceVisibility === "private") {
        const userId = ctx.user?.id;

        if (!userId)
          throw new TRPCError({
            message: `User not authenticated`,
            code: "UNAUTHORIZED",
          });

        await assertBoardPermission(
          ctx.db,
          userId,
          card.boardPublicId,
          "card:view",
        );
      }

      const cursor = input.cursor ? new Date(input.cursor) : undefined;
      const result = await cardActivityRepo.getPaginatedActivities(
        ctx.db,
        card.id,
        {
          limit: input.limit,
          cursor,
          direction: input.direction,
          commentsOnly: input.commentsOnly,
        },
      );

      // Generate presigned URLs for user avatars in activities
      const activitiesWithAvatarUrls = await Promise.all(
        result.activities.map(async (activity) => {
          const updatedActivity = { ...activity };

          // Generate presigned URL for activity user avatar
          if (activity.user?.image) {
            const userAvatarUrl = await generateAvatarUrl(activity.user.image);
            updatedActivity.user = {
              ...activity.user,
              image: userAvatarUrl,
            };
          }

          // Generate presigned URL for member user avatar (if exists)
          if (activity.member?.user?.image) {
            const memberAvatarUrl = await generateAvatarUrl(
              activity.member.user.image,
            );
            updatedActivity.member = {
              ...activity.member,
              user: {
                ...activity.member.user,
                image: memberAvatarUrl,
              },
            };
          }

          return updatedActivity;
        }),
      );

      const mergedActivities = mergeActivities(activitiesWithAvatarUrls);

      return {
        activities: mergedActivities,
        hasMore: result.hasMore,
        nextCursor: result.nextCursor?.toISOString() ?? null,
      };
    }),
  update: protectedProcedure
    .meta({
      openapi: {
        summary: "Update a card",
        method: "PUT",
        path: "/cards/{cardPublicId}",
        description: "Updates a card by its public ID",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        title: z.string().min(1).max(2000).optional(),
        description: z.string().optional(),
        index: z.number().optional(),
        listPublicId: z.string().min(12).optional(),
        dueDate: z.date().nullable().optional(),
        startDate: z.date().nullable().optional(),
        completed: z.boolean().optional(),
        isMilestone: z.boolean().optional(),
      }),
    )
    .output(cardUpdateResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:edit",
        card.createdBy,
      );

      const existingCard = await cardRepo.getByPublicId(
        ctx.db,
        input.cardPublicId,
      );

      let newListId: number | undefined;
      let newList:
        | {
            id: number;
            publicId: string;
            name: string;
            boardId: number;
            index: number;
            isDone: boolean;
          }
        | undefined;

      if (input.listPublicId) {
        newList = await listRepo.getByPublicId(ctx.db, input.listPublicId);

        if (!newList)
          throw new TRPCError({
            message: `List with public ID ${input.listPublicId} not found`,
            code: "NOT_FOUND",
          });

        newListId = newList.id;
      }

      if (!existingCard) {
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });
      }

      let result:
        | {
            id: number;
            title: string;
            description: string | null;
            publicId: string;
            dueDate: Date | null;
            startDate: Date | null;
            completedAt: Date | null;
            isMilestone: boolean;
          }
        | undefined;

      const previousDueDate = existingCard.dueDate;
      const previousStartDate = existingCard.startDate;

      assertDateOrder(
        input.startDate !== undefined ? input.startDate : previousStartDate,
        input.dueDate !== undefined ? input.dueDate : previousDueDate,
      );

      const startDateChanged =
        input.startDate !== undefined &&
        previousStartDate?.getTime() !== input.startDate?.getTime();

      // Completion: an explicit toggle wins; otherwise moving into a "Done"
      // list completes the card and moving out of one reopens it.
      const movingToNewList = Boolean(
        newList && existingCard.listId !== newList.id,
      );
      const wasCompleted = existingCard.completedAt !== null;
      let completionChange: "completed" | "uncompleted" | null = null;
      if (input.completed === true && !wasCompleted) {
        completionChange = "completed";
      } else if (input.completed === false && wasCompleted) {
        completionChange = "uncompleted";
      } else if (input.completed === undefined && movingToNewList && newList) {
        if (newList.isDone && !wasCompleted) {
          completionChange = "completed";
        } else if (
          !newList.isDone &&
          existingCard.list.isDone &&
          wasCompleted
        ) {
          completionChange = "uncompleted";
        }
      }

      // `description: ""` is a deliberate clear, so compare against undefined.
      const descriptionChanged =
        input.description !== undefined &&
        (existingCard.description ?? "") !== input.description;

      if (
        input.title ||
        input.description !== undefined ||
        input.dueDate !== undefined ||
        input.startDate !== undefined ||
        input.isMilestone !== undefined ||
        completionChange !== null
      ) {
        result = await cardRepo.update(
          ctx.db,
          {
            ...(input.title && { title: input.title }),
            ...(input.description !== undefined && {
              description: input.description,
            }),
            ...(input.dueDate !== undefined && { dueDate: input.dueDate }),
            ...(input.startDate !== undefined && {
              startDate: input.startDate,
            }),
            ...(input.isMilestone !== undefined && {
              isMilestone: input.isMilestone,
            }),
            ...(completionChange === "completed" && {
              completedAt: new Date(),
              completedBy: userId,
            }),
            ...(completionChange === "uncompleted" && {
              completedAt: null,
              completedBy: null,
            }),
          },
          { cardPublicId: input.cardPublicId },
        );
      }

      if (input.index !== undefined || newListId !== undefined) {
        result = await cardRepo.reorder(ctx.db, {
          cardId: existingCard.id,
          newIndex: input.index,
          newListId: newListId,
        });
      }

      if (!result)
        throw new TRPCError({
          message: `Failed to update card`,
          code: "INTERNAL_SERVER_ERROR",
        });

      const activities = [];

      if (input.title && existingCard.title !== input.title) {
        activities.push({
          type: "card.updated.title" as const,
          cardId: result.id,
          createdBy: userId,
          fromTitle: existingCard.title,
          toTitle: input.title,
        });
      }

      if (descriptionChanged && input.description !== undefined) {
        activities.push({
          type: "card.updated.description" as const,
          cardId: result.id,
          createdBy: userId,
          fromDescription: existingCard.description ?? undefined,
          toDescription: input.description,
        });
      }

      if (descriptionChanged && input.description) {
        sendMentionEmails({
          db: ctx.db,
          cardPublicId: input.cardPublicId,
          commentHtml: input.description,
          commenterUserId: userId,
        }).catch((error) => {
          console.error("Failed to send mention emails:", error);
        });
      }

      if (
        input.dueDate !== undefined &&
        previousDueDate?.getTime() !== input.dueDate?.getTime()
      ) {
        let activityType:
          | "card.updated.dueDate.added"
          | "card.updated.dueDate.updated"
          | "card.updated.dueDate.removed";

        if (!previousDueDate) {
          activityType = "card.updated.dueDate.added";
        } else if (!input.dueDate) {
          activityType = "card.updated.dueDate.removed";
        } else {
          activityType = "card.updated.dueDate.updated";
        }

        activities.push({
          type: activityType,
          cardId: result.id,
          createdBy: userId,
          fromDueDate: previousDueDate ?? undefined,
          toDueDate: input.dueDate ?? undefined,
        });
      }

      if (startDateChanged) {
        activities.push({
          type: !previousStartDate
            ? ("card.updated.startDate.added" as const)
            : !input.startDate
              ? ("card.updated.startDate.removed" as const)
              : ("card.updated.startDate.updated" as const),
          cardId: result.id,
          createdBy: userId,
          fromStartDate: previousStartDate ?? undefined,
          toStartDate: input.startDate ?? undefined,
        });
      }

      if (newListId && existingCard.listId !== newListId) {
        activities.push({
          type: "card.updated.list" as const,
          cardId: result.id,
          createdBy: userId,
          fromListId: existingCard.listId,
          toListId: newListId,
        });
      }

      if (
        input.isMilestone !== undefined &&
        input.isMilestone !== existingCard.isMilestone
      ) {
        activities.push({
          type: input.isMilestone
            ? ("card.updated.milestone.added" as const)
            : ("card.updated.milestone.removed" as const),
          cardId: result.id,
          createdBy: userId,
        });
      }

      if (completionChange) {
        activities.push({
          type:
            completionChange === "completed"
              ? ("card.completed" as const)
              : ("card.uncompleted" as const),
          cardId: result.id,
          createdBy: userId,
        });
      }

      if (activities.length > 0) {
        await bulkCreateCardActivity(ctx.db, activities);
      }

      // Build changes object for webhook
      const webhookChanges: Record<string, { from: unknown; to: unknown }> = {};
      if (input.title && existingCard.title !== input.title) {
        webhookChanges.title = { from: existingCard.title, to: input.title };
      }
      if (descriptionChanged) {
        webhookChanges.description = {
          from: existingCard.description,
          to: input.description,
        };
      }
      if (
        input.dueDate !== undefined &&
        previousDueDate?.getTime() !== input.dueDate?.getTime()
      ) {
        webhookChanges.dueDate = { from: previousDueDate, to: input.dueDate };
      }
      if (startDateChanged) {
        webhookChanges.startDate = {
          from: previousStartDate,
          to: input.startDate,
        };
      }
      if (completionChange) {
        webhookChanges.completedAt = {
          from: existingCard.completedAt,
          to: result.completedAt,
        };
      }
      const movedToNewList = Boolean(
        newListId && existingCard.listId !== newListId,
      );
      const currentWebhookListPublicId = movedToNewList
        ? input.listPublicId!
        : existingCard.list.publicId;
      const currentWebhookListName = movedToNewList
        ? (newList?.name ?? card.listName)
        : existingCard.list.name;

      if (movedToNewList) {
        webhookChanges.listId = {
          from: existingCard.list.publicId,
          to: input.listPublicId!,
        };
      }

      // Fire webhooks (non-blocking)
      sendWebhooksForWorkspace(
        ctx.db,
        card.workspaceId,
        createCardWebhookPayload(
          movedToNewList ? "card.moved" : "card.updated",
          {
            id: String(result.id),
            publicId: result.publicId,
            title: result.title,
            description: result.description,
            dueDate: result.dueDate,
            startDate: result.startDate,
            completedAt: result.completedAt,
            listId: currentWebhookListPublicId,
          },
          {
            boardId: card.boardPublicId,
            boardName: card.boardName,
            listName: currentWebhookListName,
            user: ctx.user
              ? { id: ctx.user.id, name: ctx.user.name }
              : undefined,
            changes:
              Object.keys(webhookChanges).length > 0
                ? webhookChanges
                : undefined,
          },
        ),
      ).catch((error) => {
        console.error("Webhook delivery failed:", error);
      });

      // Notify assigned members of card lifecycle changes (opt-in rule).
      if (Object.keys(webhookChanges).length > 0) {
        const fieldLabels: Record<string, string> = {
          title: "title",
          description: "description",
          dueDate: "due date",
          startDate: "start date",
          completedAt: "completion",
          listId: "list",
        };
        const changeSummary = `Updated: ${Object.keys(webhookChanges)
          .map((key) => fieldLabels[key] ?? key)
          .join(", ")}.`;

        dispatchNotification(ctx.db, {
          event: movedToNewList ? "card.moved" : "card.updated",
          actorUserId: userId,
          cardPublicId: input.cardPublicId,
          changeSummary,
        }).catch((error) => {
          console.error("Failed to dispatch card update notification:", error);
        });
      }

      return result;
    }),
  delete: protectedProcedure
    .meta({
      openapi: {
        summary: "Delete a card",
        method: "DELETE",
        path: "/cards/{cardPublicId}",
        description: "Deletes a card by its public ID",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
      }),
    )
    .output(z.object({ success: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:delete",
        card.createdBy,
      );

      // Fetch full card data before delete for webhook
      const fullCard = await cardRepo.getByPublicId(ctx.db, input.cardPublicId);

      // Capture assigned members before the soft-delete so we can still notify
      // them that the card was deleted.
      const cardWithMembers = await cardRepo.getWithListAndMembersByPublicId(
        ctx.db,
        input.cardPublicId,
      );
      const deletedCardRecipients = (cardWithMembers?.members ?? [])
        .map((m) => {
          const recipientUserId = m.user?.id;
          const email = m.email;
          if (!recipientUserId || !email) return null;
          return {
            userId: recipientUserId,
            email,
            name: m.user?.name?.trim() || email,
          };
        })
        .filter(
          (r): r is { userId: string; email: string; name: string } =>
            r !== null,
        );

      const deletedAt = new Date();

      await cardRepo.softDelete(ctx.db, {
        cardId: card.id,
        deletedAt,
        deletedBy: userId,
      });

      await createCardActivity(ctx.db, {
        type: "card.archived",
        cardId: card.id,
        createdBy: userId,
      });

      // Fire webhooks (non-blocking)
      if (fullCard) {
        sendWebhooksForWorkspace(
          ctx.db,
          card.workspaceId,
          createCardWebhookPayload(
            "card.deleted",
            {
              id: String(fullCard.id),
              publicId: fullCard.publicId,
              title: fullCard.title,
              description: fullCard.description,
              dueDate: fullCard.dueDate,
              listId: fullCard.list.publicId,
            },
            {
              boardId: card.boardPublicId,
              boardName: card.boardName,
              listName: fullCard.list.name,
              user: ctx.user
                ? { id: ctx.user.id, name: ctx.user.name }
                : undefined,
            },
          ),
        ).catch((error) => {
          console.error("Webhook delivery failed:", error);
        });
      }

      if (fullCard && deletedCardRecipients.length > 0) {
        dispatchNotification(ctx.db, {
          event: "card.deleted",
          actorUserId: userId,
          workspaceId: card.workspaceId,
          cardTitle: fullCard.title,
          boardName: card.boardName,
          recipients: deletedCardRecipients,
        }).catch((error) => {
          console.error("Failed to dispatch card.deleted notification:", error);
        });
      }

      return { success: true };
    }),
  duplicate: protectedProcedure
    .meta({
      openapi: {
        summary: "Duplicate a card",
        method: "POST",
        path: "/cards/{cardPublicId}/duplicate",
        description: "Duplicates a card to a target list with optional options",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        listPublicId: z.string().min(12),
        index: z.number().int().min(0).optional(),
        title: z.string().min(1).max(2000).optional(),
        copyLabels: z.boolean(),
        copyMembers: z.boolean(),
        copyChecklists: z.boolean(),
      }),
    )
    .output(
      z.object({
        publicId: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const sourceCardMeta = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!sourceCardMeta)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        sourceCardMeta.boardPublicId,
        "card:view",
      );

      const targetList = await listRepo.getWorkspaceAndListIdByListPublicId(
        ctx.db,
        input.listPublicId,
      );

      if (!targetList)
        throw new TRPCError({
          message: `List with public ID ${input.listPublicId} not found`,
          code: "NOT_FOUND",
        });

      if (targetList.workspaceId !== sourceCardMeta.workspaceId)
        throw new TRPCError({
          message: `Target list must be in the same workspace`,
          code: "BAD_REQUEST",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        targetList.boardPublicId,
        "card:create",
      );

      const sourceCard = await cardRepo.getWithListAndMembersByPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!sourceCard)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      const newCard = await cardRepo.create(ctx.db, {
        title: input.title ?? sourceCard.title,
        description: sourceCard.description ?? "",
        createdBy: userId,
        listId: targetList.id,
        workspaceId: targetList.workspaceId,
        position: "end",
        dueDate: sourceCard.dueDate ?? null,
        startDate: sourceCard.startDate ?? null,
        completedAt: targetList.isDone ? new Date() : null,
        completedBy: targetList.isDone ? userId : null,
      });

      if (input.index !== undefined && input.index >= 0) {
        await cardRepo.reorder(ctx.db, {
          cardId: newCard.id,
          newIndex: input.index,
          newListId: targetList.id,
        });
      }

      if (input.copyLabels && sourceCard.labels?.length) {
        const labelPublicIds = sourceCard.labels.map((l) => l.publicId);
        const labels = await labelRepo.getAllByPublicIds(
          ctx.db,
          labelPublicIds,
        );
        if (labels.length) {
          const labelsInsert = labels.map((label) => ({
            cardId: newCard.id,
            labelId: label.id,
          }));
          await cardRepo.bulkCreateCardLabelRelationships(ctx.db, labelsInsert);
          const cardActivitesInsert = labels.map((cardLabel) => ({
            type: "card.updated.label.added" as const,
            cardId: newCard.id,
            labelId: cardLabel.id,
            createdBy: userId,
          }));
          await bulkCreateCardActivity(ctx.db, cardActivitesInsert);
        }
      }

      if (input.copyMembers && sourceCard.members?.length) {
        const memberPublicIds = sourceCard.members.map((m) => m.publicId);
        const members = await workspaceRepo.getAllMembersByPublicIds(
          ctx.db,
          memberPublicIds,
        );
        if (members.length) {
          const membersInsert = members.map((member) => ({
            cardId: newCard.id,
            workspaceMemberId: member.id,
          }));
          await cardRepo.bulkCreateCardWorkspaceMemberRelationships(
            ctx.db,
            membersInsert,
          );
          const cardActivitesInsert = members.map((member) => ({
            type: "card.updated.member.added" as const,
            cardId: newCard.id,
            workspaceMemberId: member.id,
            createdBy: userId,
          }));
          await bulkCreateCardActivity(ctx.db, cardActivitesInsert);
        }
      }

      if (input.copyChecklists && sourceCard.checklists?.length) {
        for (const checklist of sourceCard.checklists) {
          const newChecklist = await checklistRepo.create(ctx.db, {
            cardId: newCard.id,
            name: checklist.name,
            createdBy: userId,
          });
          if (!newChecklist?.id) continue;
          if (checklist.items?.length) {
            for (const item of checklist.items) {
              await checklistRepo.createItem(ctx.db, {
                checklistId: newChecklist.id,
                title: item.title,
                createdBy: userId,
                completed: item.completed ?? false,
              });
            }
          }
          await createCardActivity(ctx.db, {
            type: "card.updated.checklist.added",
            cardId: newCard.id,
            toTitle: newChecklist.name,
            createdBy: userId,
          });
        }
      }

      return { publicId: newCard.publicId };
    }),
  addLink: protectedProcedure
    .meta({
      openapi: {
        summary: "Link two cards",
        method: "POST",
        path: "/cards/{cardPublicId}/links",
        description:
          "Links a card to another card in the same workspace. The type is read from the first card's side, e.g. blocked_by means the target card blocks this one.",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        targetCardPublicId: z.string().min(12),
        type: z.enum(cardLinkDirectionalTypes),
      }),
    )
    .output(z.object({ publicId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      if (input.cardPublicId === input.targetCardPublicId)
        throw new TRPCError({
          message: "A card cannot be linked to itself",
          code: "BAD_REQUEST",
        });

      const [card, target] = await Promise.all([
        cardRepo.getWorkspaceAndCardIdByCardPublicId(
          ctx.db,
          input.cardPublicId,
        ),
        cardRepo.getWorkspaceAndCardIdByCardPublicId(
          ctx.db,
          input.targetCardPublicId,
        ),
      ]);

      if (!card || !target)
        throw new TRPCError({
          message: "Card not found",
          code: "NOT_FOUND",
        });

      if (card.workspaceId !== target.workspaceId)
        throw new TRPCError({
          message: "Cards can only be linked within the same workspace",
          code: "BAD_REQUEST",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:edit",
        card.createdBy,
      );
      await assertBoardPermission(
        ctx.db,
        userId,
        target.boardPublicId,
        "card:view",
      );

      const stored = cardLinkRepo.toStoredLink(input.type);
      const sourceCardId = stored.viewerIsSource ? card.id : target.id;
      const targetCardId = stored.viewerIsSource ? target.id : card.id;

      const existing = await cardLinkRepo.findActive(ctx.db, {
        sourceCardId,
        targetCardId,
        type: stored.type,
      });
      if (existing)
        throw new TRPCError({
          message: "These cards are already linked that way",
          code: "CONFLICT",
        });

      const link = await cardLinkRepo.create(ctx.db, {
        sourceCardId,
        targetCardId,
        type: stored.type,
        createdBy: userId,
      });

      if (!link)
        throw new TRPCError({
          message: "Failed to link cards",
          code: "INTERNAL_SERVER_ERROR",
        });

      // Record the link on both cards, each from its own point of view.
      await bulkCreateCardActivity(ctx.db, [
        {
          type: "card.updated.link.added",
          cardId: card.id,
          createdBy: userId,
          relatedCardId: target.id,
          linkType: input.type,
        },
        {
          type: "card.updated.link.added",
          cardId: target.id,
          createdBy: userId,
          relatedCardId: card.id,
          linkType: cardLinkRepo.inverseDirectionalType(input.type),
        },
      ]);

      return { publicId: link.publicId };
    }),
  removeLink: protectedProcedure
    .meta({
      openapi: {
        summary: "Remove a card link",
        method: "DELETE",
        path: "/cards/{cardPublicId}/links/{linkPublicId}",
        description: "Removes a link between two cards",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        linkPublicId: z.string().min(12),
      }),
    )
    .output(z.object({ success: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );
      const link = await cardLinkRepo.getByPublicId(ctx.db, input.linkPublicId);

      if (
        !card ||
        !link ||
        (link.sourceCardId !== card.id && link.targetCardId !== card.id)
      )
        throw new TRPCError({
          message: "Link not found",
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:edit",
        card.createdBy,
      );

      await cardLinkRepo.softDelete(ctx.db, {
        linkId: link.id,
        deletedBy: userId,
      });

      const viewerIsSource = link.sourceCardId === card.id;
      const otherCardId = viewerIsSource
        ? link.targetCardId
        : link.sourceCardId;
      const viewerType: CardLinkDirectionalType = viewerIsSource
        ? link.type
        : (cardLinkRepo.inverseDirectionalType(
            link.type,
          ) as CardLinkDirectionalType);

      await bulkCreateCardActivity(ctx.db, [
        {
          type: "card.updated.link.removed",
          cardId: card.id,
          createdBy: userId,
          relatedCardId: otherCardId,
          linkType: viewerType,
        },
        {
          type: "card.updated.link.removed",
          cardId: otherCardId,
          createdBy: userId,
          relatedCardId: card.id,
          linkType: cardLinkRepo.inverseDirectionalType(viewerType),
        },
      ]);

      return { success: true };
    }),
  searchLinkable: protectedProcedure
    .meta({
      openapi: {
        summary: "Search cards to link",
        method: "GET",
        path: "/cards/{cardPublicId}/links/search",
        description:
          "Finds cards in the same workspace that can be linked to this card, by title or card number",
        tags: ["Cards"],
        protect: true,
      },
    })
    .input(
      z.object({
        cardPublicId: z.string().min(12),
        query: z.string().max(200),
      }),
    )
    .output(
      z.array(
        z.object({
          publicId: z.string(),
          title: z.string(),
          cardNumber: z.number().nullable(),
          completedAt: z.date().nullable(),
          listName: z.string(),
          boardPublicId: z.string(),
          boardName: z.string(),
        }),
      ),
    )
    .query(async ({ ctx, input }) => {
      const userId = ctx.user?.id;

      if (!userId)
        throw new TRPCError({
          message: `User not authenticated`,
          code: "UNAUTHORIZED",
        });

      const card = await cardRepo.getWorkspaceAndCardIdByCardPublicId(
        ctx.db,
        input.cardPublicId,
      );

      if (!card)
        throw new TRPCError({
          message: `Card with public ID ${input.cardPublicId} not found`,
          code: "NOT_FOUND",
        });

      await assertBoardPermission(
        ctx.db,
        userId,
        card.boardPublicId,
        "card:view",
      );

      // Over-fetch, then drop cards on boards the user cannot view.
      const candidates = await cardLinkRepo.searchLinkableCards(ctx.db, {
        workspaceId: card.workspaceId,
        excludeCardId: card.id,
        query: input.query,
        limit: 50,
      });

      const boardIds = [...new Set(candidates.map((c) => c.boardPublicId))];
      const viewable = new Set(
        (
          await Promise.all(
            boardIds.map((boardPublicId) =>
              assertBoardPermission(
                ctx.db,
                userId,
                boardPublicId,
                "card:view",
              ).then(
                () => boardPublicId,
                () => null,
              ),
            ),
          )
        ).filter((id): id is string => id !== null),
      );

      return candidates
        .filter((c) => viewable.has(c.boardPublicId))
        .slice(0, 20);
    }),
});
