import type { GetBoardByIdOutput } from "@kan/api/types";

import type { ScheduleItem } from "~/components/schedule/types";

type Board = NonNullable<GetBoardByIdOutput>;

/** Converts a board's cards into the shared schedule shape. */
export const boardScheduleItems = (
  board: Board,
  canEditCard: boolean,
): ScheduleItem[] =>
  board.lists.flatMap((list) =>
    list.cards.map((card) => ({
      publicId: card.publicId,
      title: card.title,
      startDate: card.startDate,
      dueDate: card.dueDate,
      completedAt: card.completedAt,
      isMilestone: card.isMilestone,
      colourCode: card.labels[0]?.colourCode ?? null,
      context: list.name,
      canEdit: canEditCard,
    })),
  );
