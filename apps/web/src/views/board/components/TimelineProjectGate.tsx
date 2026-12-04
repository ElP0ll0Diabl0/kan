import { t } from "@lingui/core/macro";
import { HiOutlineBars3BottomLeft } from "react-icons/hi2";

import Button from "~/components/Button";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";

/** Shown on the Timeline tab of a board that is not a project board. */
export default function TimelineProjectGate({
  boardPublicId,
  canEditBoard,
}: {
  boardPublicId: string;
  canEditBoard: boolean;
}) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const convert = api.board.update.useMutation({
    onSuccess: async () => {
      await utils.board.byId.invalidate();
    },
    onError: () =>
      showPopup({
        header: t`Unable to update board`,
        message: t`Please try again later, or contact customer support.`,
        icon: "error",
      }),
  });

  return (
    <div className="mx-auto mt-12 max-w-md px-5 text-center">
      <HiOutlineBars3BottomLeft className="mx-auto h-8 w-8 text-light-800 dark:text-dark-800" />
      <h2 className="mt-3 text-base font-semibold text-light-1000 dark:text-dark-1000">
        {t`Timeline is available on project boards`}
      </h2>
      <p className="mt-1 text-sm text-light-900 dark:text-dark-900">
        {t`Project boards add a timeline with dependencies and milestones, plus a status, owner and dates on the Overview.`}
      </p>
      {canEditBoard ? (
        <div className="mt-4 flex justify-center">
          <Button
            onClick={() => convert.mutate({ boardPublicId, isProject: true })}
            isLoading={convert.isPending}
          >
            {t`Convert to project`}
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-xs text-light-900 dark:text-dark-900">
          {t`Ask a board admin to convert this board to a project.`}
        </p>
      )}
    </div>
  );
}
