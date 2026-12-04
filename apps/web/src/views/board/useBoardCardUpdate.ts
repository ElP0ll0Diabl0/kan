import { t } from "@lingui/core/macro";

import type { GetBoardByIdInput } from "@kan/api/types";

import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";

/** The card fields the board-level views (list, calendar, timeline) change. */
export interface BoardCardPatch {
  dueDate?: Date | null;
  startDate?: Date | null;
  completed?: boolean;
}

/**
 * card.update with an optimistic patch of the cached board, shared by the
 * board views so a drag or toggle is reflected immediately and rolled back on
 * error.
 */
export function useBoardCardUpdate(queryParams: GetBoardByIdInput) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();

  const mutation = api.card.update.useMutation({
    onMutate: async (args) => {
      await utils.board.byId.cancel();
      const previous = utils.board.byId.getData(queryParams);
      utils.board.byId.setData(queryParams, (old) =>
        old
          ? {
              ...old,
              lists: old.lists.map((list) => ({
                ...list,
                cards: list.cards.map((card) => {
                  if (card.publicId !== args.cardPublicId) return card;
                  return {
                    ...card,
                    ...(args.dueDate !== undefined && {
                      dueDate: args.dueDate,
                    }),
                    ...(args.startDate !== undefined && {
                      startDate: args.startDate,
                    }),
                    ...(args.completed !== undefined && {
                      completedAt: args.completed ? new Date() : null,
                    }),
                  };
                }),
              })),
            }
          : old,
      );
      return { previous };
    },
    onError: (error, _args, context) => {
      utils.board.byId.setData(queryParams, context?.previous);
      showPopup({
        header: t`Unable to update card`,
        message:
          error.data?.code === "BAD_REQUEST"
            ? error.message
            : t`Please try again later, or contact customer support.`,
        icon: "error",
      });
    },
    onSettled: async (_data, _error, args) => {
      await Promise.all([
        utils.board.byId.invalidate(queryParams),
        utils.card.byId.invalidate({ cardPublicId: args.cardPublicId }),
      ]);
    },
  });

  return {
    updateCard: (cardPublicId: string, patch: BoardCardPatch) =>
      mutation.mutate({ cardPublicId, ...patch }),
    isPending: mutation.isPending,
  };
}
