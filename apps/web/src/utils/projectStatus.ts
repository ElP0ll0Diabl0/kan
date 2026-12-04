import { t } from "@lingui/core/macro";

import type { GetBoardByIdOutput } from "@kan/api/types";

export type ProjectStatus = NonNullable<
  NonNullable<GetBoardByIdOutput>["projectStatus"]
>;

export const STATUS_STYLES: Record<ProjectStatus, string> = {
  on_track: "bg-green-600/15 text-green-700 dark:text-green-400",
  at_risk: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  off_track: "bg-red-600/15 text-red-700 dark:text-red-400",
  on_hold: "bg-light-300 text-light-1000 dark:bg-dark-300 dark:text-dark-1000",
  complete: "bg-blue-600/15 text-blue-700 dark:text-blue-400",
};

export const statusLabel = (status: ProjectStatus) => {
  switch (status) {
    case "on_track":
      return t`On track`;
    case "at_risk":
      return t`At risk`;
    case "off_track":
      return t`Off track`;
    case "on_hold":
      return t`On hold`;
    case "complete":
      return t`Complete`;
  }
};

export const PROJECT_STATUSES: ProjectStatus[] = [
  "on_track",
  "at_risk",
  "off_track",
  "on_hold",
  "complete",
];
