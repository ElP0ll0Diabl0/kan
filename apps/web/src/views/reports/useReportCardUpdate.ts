import { t } from "@lingui/core/macro";

import type { DatePatch } from "~/components/schedule/types";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";

/**
 * card.update for cards shown in workspace reports, with an optimistic patch
 * of the cached report so drags land immediately and roll back on error.
 */
export function useReportCardUpdate(workspacePublicId: string) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const input = { workspacePublicId };

  const mutation = api.card.update.useMutation({
    onMutate: async (args) => {
      await utils.report.workspace.cancel(input);
      const previous = utils.report.workspace.getData(input);
      utils.report.workspace.setData(input, (old) =>
        old
          ? {
              ...old,
              cards: old.cards.map((card) =>
                card.publicId === args.cardPublicId
                  ? {
                      ...card,
                      ...(args.startDate !== undefined && {
                        startDate: args.startDate,
                      }),
                      ...(args.dueDate !== undefined && {
                        dueDate: args.dueDate,
                      }),
                    }
                  : card,
              ),
            }
          : old,
      );
      return { previous };
    },
    onError: (error, _args, context) => {
      utils.report.workspace.setData(input, context?.previous);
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
        utils.report.workspace.invalidate(input),
        utils.card.byId.invalidate({ cardPublicId: args.cardPublicId }),
        utils.board.byId.invalidate(),
      ]);
    },
  });

  return (cardPublicId: string, patch: DatePatch) =>
    mutation.mutate({ cardPublicId, ...patch });
}
