import type { ParsedUrlQuery } from "querystring";

/**
 * Board-level views, addressed as /boards/<id>/<tab>. "board" (the kanban) is
 * the default when no tab segment is present, so existing links keep working.
 */
export const BOARD_TABS = ["overview", "board", "list"] as const;
export type BoardTab = (typeof BOARD_TABS)[number];

export const DEFAULT_BOARD_TAB: BoardTab = "board";

export const parseBoardTab = (segment: string | undefined): BoardTab =>
  BOARD_TABS.includes(segment as BoardTab)
    ? (segment as BoardTab)
    : DEFAULT_BOARD_TAB;

/** Query keys that describe the card filter and should follow tab changes. */
export const FILTER_QUERY_KEYS = [
  "members",
  "labels",
  "lists",
  "dueDate",
  "status",
  "q",
] as const;

export const boardTabHref = (
  boardPublicId: string,
  tab: BoardTab,
  query: ParsedUrlQuery,
) => {
  const params = new URLSearchParams();
  for (const key of FILTER_QUERY_KEYS) {
    const value = query[key];
    if (Array.isArray(value)) value.forEach((v) => params.append(key, v));
    else if (typeof value === "string" && value) params.set(key, value);
  }
  const search = params.toString();
  const path =
    tab === DEFAULT_BOARD_TAB
      ? `/boards/${boardPublicId}`
      : `/boards/${boardPublicId}/${tab}`;
  return search ? `${path}?${search}` : path;
};
