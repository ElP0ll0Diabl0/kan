import { t } from "@lingui/core/macro";
import { HiCheck } from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { invalidateCard } from "~/utils/cardInvalidation";

interface CompletionToggleProps {
  cardPublicId: string;
  completedAt: Date | null | undefined;
  disabled?: boolean;
}

/** "Mark complete" pill for a card; toggles `completedAt` optimistically. */
export function CompletionToggle({
  cardPublicId,
  completedAt,
  disabled = false,
}: CompletionToggleProps) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const isComplete = Boolean(completedAt);

  const updateCard = api.card.update.useMutation({
    onMutate: async (update) => {
      await utils.card.byId.cancel({ cardPublicId });
      const previousCard = utils.card.byId.getData({ cardPublicId });
      utils.card.byId.setData({ cardPublicId }, (oldCard) =>
        oldCard
          ? {
              ...oldCard,
              completedAt: update.completed ? new Date() : null,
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
      aria-pressed={isComplete}
      onClick={() =>
        updateCard.mutate({ cardPublicId, completed: !isComplete })
      }
      className={twMerge(
        "inline-flex items-center gap-1.5 rounded-md border-[1px] px-2.5 py-1 text-xs font-medium transition-colors",
        isComplete
          ? "border-green-600 bg-green-600/10 text-green-700 dark:border-green-500 dark:text-green-400"
          : "border-light-300 text-light-900 dark:border-dark-300 dark:text-dark-900",
        disabled
          ? "cursor-not-allowed opacity-60"
          : isComplete
            ? "hover:bg-green-600/20"
            : "hover:border-green-600 hover:text-green-700 dark:hover:border-green-500 dark:hover:text-green-400",
      )}
    >
      <HiCheck className="h-3.5 w-3.5" />
      {isComplete ? t`Completed` : t`Mark complete`}
    </button>
  );
}
