import { useMemo } from "react";

import type { GetBoardByIdInput, GetBoardByIdOutput } from "@kan/api/types";

import CardCalendar from "~/components/schedule/CardCalendar";
import { boardScheduleItems } from "../scheduleItems";
import { useBoardCardUpdate } from "../useBoardCardUpdate";

type Board = NonNullable<GetBoardByIdOutput>;

interface BoardCalendarViewProps {
  board: Board;
  queryParams: GetBoardByIdInput;
  canEditCard: boolean;
  onOpenCard: (cardPublicId: string) => void;
}

export default function BoardCalendarView({
  board,
  queryParams,
  canEditCard,
  onOpenCard,
}: BoardCalendarViewProps) {
  const { updateCard } = useBoardCardUpdate(queryParams);
  const items = useMemo(
    () => boardScheduleItems(board, canEditCard),
    [board, canEditCard],
  );

  return (
    <div className="flex min-h-0 flex-1 px-5 pb-5 md:px-8">
      <CardCalendar
        items={items}
        onChange={(item, patch) => updateCard(item.publicId, patch)}
        onOpenCard={onOpenCard}
      />
    </div>
  );
}
