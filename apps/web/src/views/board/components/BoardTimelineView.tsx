import { t } from "@lingui/core/macro";
import { useMemo } from "react";

import type { GetBoardByIdInput, GetBoardByIdOutput } from "@kan/api/types";

import type { GanttGroup } from "~/components/schedule/GanttChart";
import GanttChart from "~/components/schedule/GanttChart";
import { api } from "~/utils/api";
import { boardScheduleItems } from "../scheduleItems";
import { useBoardCardUpdate } from "../useBoardCardUpdate";

type Board = NonNullable<GetBoardByIdOutput>;

interface BoardTimelineViewProps {
  board: Board;
  queryParams: GetBoardByIdInput;
  canEditCard: boolean;
  onOpenCard: (cardPublicId: string) => void;
}

export default function BoardTimelineView({
  board,
  queryParams,
  canEditCard,
  onOpenCard,
}: BoardTimelineViewProps) {
  const { updateCard } = useBoardCardUpdate(queryParams);
  const { data: links } = api.board.cardLinks.useQuery({
    boardPublicId: board.publicId,
  });

  const groups = useMemo<GanttGroup[]>(() => {
    const items = boardScheduleItems(board, canEditCard);
    let offset = 0;
    return board.lists.map((list) => {
      const group = {
        key: list.publicId,
        name: list.name,
        items: items.slice(offset, offset + list.cards.length),
      };
      offset += list.cards.length;
      return group;
    });
  }, [board, canEditCard]);

  const markers = useMemo(
    () => [
      ...(board.projectStartDate
        ? [{ date: board.projectStartDate, label: t`Project start` }]
        : []),
      ...(board.projectEndDate
        ? [
            {
              date: board.projectEndDate,
              label: t`Project end`,
              edge: "end" as const,
            },
          ]
        : []),
    ],
    [board.projectStartDate, board.projectEndDate],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col px-5 pb-5 md:px-8">
      <GanttChart
        groups={groups}
        links={links}
        markers={markers}
        onChange={(item, patch) => updateCard(item.publicId, patch)}
        onOpenCard={onOpenCard}
      />
    </div>
  );
}
