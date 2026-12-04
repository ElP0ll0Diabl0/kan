import { t } from "@lingui/core/macro";
import { twMerge } from "tailwind-merge";

import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { invalidateCard } from "~/utils/cardInvalidation";

interface MilestoneToggleProps {
  cardPublicId: string;
  isMilestone: boolean;
  disabled?: boolean;
}

/** Flags a card as a milestone (shown on the board Overview and timelines). */
export function MilestoneToggle({
  cardPublicId,
  isMilestone,
  disabled = false,
}: MilestoneToggleProps) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();

  const updateCard = api.card.update.useMutation({
    onMutate: async (update) => {
      await utils.card.byId.cancel({ cardPublicId });
      const previousCard = utils.card.byId.getData({ cardPublicId });
      utils.card.byId.setData({ cardPublicId }, (oldCard) =>
        oldCard
          ? {
              ...oldCard,
              isMilestone: update.isMilestone ?? oldCard.isMilestone,
            }
          : oldCard,
      );
      return { previousCard };
    },
    onError: (_error, _update, context) => {
      utils.card.byId.setData({ cardPublicId }, context?.previousCard);
      showPopup({
        header: t`Unable to update card`,
        message: t`Please try again later, or contact customer support.`,
        icon: "error",
      });
    },
    onSettled: async () => {
      await invalidateCard(utils, cardPublicId);
      await utils.board.byId.invalidate();
    },
  });

  return (
    <button
      type="button"
      disabled={disabled || updateCard.isPending}
      aria-pressed={isMilestone}
      onClick={() =>
        updateCard.mutate({ cardPublicId, isMilestone: !isMilestone })
      }
      className={twMerge(
        "inline-flex items-center gap-1.5 rounded-md border-[1px] px-2.5 py-1 text-xs font-medium transition-colors",
        isMilestone
          ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          : "border-light-300 text-light-900 dark:border-dark-300 dark:text-dark-900",
        disabled
          ? "cursor-not-allowed opacity-60"
          : isMilestone
            ? "hover:bg-amber-500/20"
            : "hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400",
      )}
    >
      <span
        aria-hidden="true"
        className={twMerge(
          "h-2.5 w-2.5 rotate-45 border-2 border-current",
          isMilestone && "bg-current",
        )}
      />
      {isMilestone ? t`Milestone` : t`Mark as milestone`}
    </button>
  );
}
