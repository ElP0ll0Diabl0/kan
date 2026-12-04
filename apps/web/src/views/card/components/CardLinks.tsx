import Link from "next/link";
import { t } from "@lingui/core/macro";
import { useEffect, useMemo, useState } from "react";
import {
  HiCheckCircle,
  HiMiniPlus,
  HiOutlineLink,
  HiXMark,
} from "react-icons/hi2";

import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { invalidateCard } from "~/utils/cardInvalidation";

type LinkType =
  | "blocks"
  | "blocked_by"
  | "relates_to"
  | "duplicates"
  | "duplicated_by";

interface CardLink {
  publicId: string;
  type: LinkType;
  card: {
    publicId: string;
    title: string;
    cardNumber: number | null;
    completedAt: Date | null;
    list: { name: string; board: { publicId: string; name: string } };
  };
}

interface CardLinksProps {
  cardPublicId: string;
  /** The list the current card is in; new linked cards are created here. */
  listPublicId: string;
  boardPublicId: string;
  cardPrefix: string;
  links: CardLink[];
  canEdit: boolean;
}

const TYPE_ORDER: LinkType[] = [
  "blocked_by",
  "blocks",
  "relates_to",
  "duplicates",
  "duplicated_by",
];

const typeLabel = (type: LinkType) => {
  switch (type) {
    case "blocks":
      return t`Blocks`;
    case "blocked_by":
      return t`Blocked by`;
    case "relates_to":
      return t`Relates to`;
    case "duplicates":
      return t`Duplicates`;
    case "duplicated_by":
      return t`Duplicated by`;
  }
};

const useDebounced = <T,>(value: T, delayMs: number) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
};

export function CardLinks({
  cardPublicId,
  listPublicId,
  boardPublicId,
  cardPrefix,
  links,
  canEdit,
}: CardLinksProps) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const [isAdding, setIsAdding] = useState(false);
  const [linkType, setLinkType] = useState<LinkType>("relates_to");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query, 250);
  const newCardTitle = query.trim();

  const search = api.card.searchLinkable.useQuery(
    { cardPublicId, query: debouncedQuery },
    { enabled: isAdding },
  );

  const alreadyLinked = useMemo(
    () => new Set(links.map((link) => `${link.type}:${link.card.publicId}`)),
    [links],
  );

  const refresh = async (otherCardPublicId?: string) => {
    await invalidateCard(utils, cardPublicId);
    if (otherCardPublicId) await invalidateCard(utils, otherCardPublicId);
  };

  const onError = (error: {
    message: string;
    data?: { code?: string } | null;
  }) =>
    showPopup({
      header: t`Unable to update links`,
      message:
        error.data?.code === "CONFLICT" || error.data?.code === "BAD_REQUEST"
          ? error.message
          : t`Please try again later, or contact customer support.`,
      icon: "error",
    });

  const addLink = api.card.addLink.useMutation({
    onSuccess: async (_data, variables) => {
      setQuery("");
      setIsAdding(false);
      await refresh(variables.targetCardPublicId);
    },
    onError,
  });

  const removeLink = api.card.removeLink.useMutation({
    onSettled: () => refresh(),
    onError,
  });

  const createCard = api.card.create.useMutation({ onError });

  const handleCreateLinked = async () => {
    if (!newCardTitle) return;
    const created = await createCard.mutateAsync({
      title: newCardTitle,
      description: "",
      listPublicId,
      labelPublicIds: [],
      memberPublicIds: [],
      position: "end",
    });
    addLink.mutate({
      cardPublicId,
      targetCardPublicId: created.publicId,
      type: linkType,
    });
    await utils.board.byId.invalidate();
  };

  const grouped = TYPE_ORDER.map((type) => ({
    type,
    items: links.filter((link) => link.type === type),
  })).filter((group) => group.items.length > 0);

  if (!canEdit && links.length === 0) return null;

  return (
    <div className="mt-6">
      <div className="mb-2 flex items-center gap-2 font-medium text-light-1000 dark:text-dark-1000">
        <HiOutlineLink className="h-4 w-4" />
        <span className="text-sm">{t`Dependencies & links`}</span>
      </div>

      {grouped.map((group) => (
        <div key={group.type} className="mb-3">
          <p className="mb-1 text-xs font-medium text-light-900 dark:text-dark-900">
            {typeLabel(group.type)}
          </p>
          <ul className="space-y-1">
            {group.items.map((link) => (
              <li
                key={link.publicId}
                className="group flex items-center gap-2 rounded-md border-[1px] border-light-300 px-2 py-1.5 text-sm dark:border-dark-300"
              >
                {link.card.completedAt ? (
                  <HiCheckCircle
                    className="h-4 w-4 flex-shrink-0 text-green-600"
                    aria-label={t`Completed`}
                  />
                ) : (
                  <span className="h-4 w-4 flex-shrink-0 rounded-full border-[1.5px] border-light-600 dark:border-dark-600" />
                )}
                <Link
                  href={`/cards/${link.card.publicId}`}
                  className={`min-w-0 flex-1 truncate text-light-1000 hover:underline dark:text-dark-1000 ${link.card.completedAt ? "line-through opacity-70" : ""}`}
                >
                  {link.card.cardNumber !== null && (
                    <span className="mr-1 text-light-900 dark:text-dark-900">
                      {cardPrefix}-{link.card.cardNumber}
                    </span>
                  )}
                  {link.card.title}
                </Link>
                <span className="hidden flex-shrink-0 truncate text-xs text-light-900 dark:text-dark-900 sm:inline">
                  {link.card.list.board.publicId === boardPublicId
                    ? link.card.list.name
                    : `${link.card.list.board.name} · ${link.card.list.name}`}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={t`Remove link`}
                    onClick={() =>
                      removeLink.mutate({
                        cardPublicId,
                        linkPublicId: link.publicId,
                      })
                    }
                    className="rounded p-0.5 text-light-900 opacity-0 group-hover:opacity-100 hover:bg-light-200 focus:opacity-100 dark:text-dark-900 dark:hover:bg-dark-200"
                  >
                    <HiXMark className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {canEdit && !isAdding && (
        <button
          type="button"
          onClick={() => setIsAdding(true)}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
        >
          <HiMiniPlus className="h-4 w-4" />
          {t`Add link`}
        </button>
      )}

      {canEdit && isAdding && (
        <div className="rounded-md border-[1px] border-light-300 p-2 dark:border-dark-300">
          <div className="flex gap-2">
            <select
              value={linkType}
              onChange={(e) => setLinkType(e.target.value as LinkType)}
              aria-label={t`Link type`}
              className="rounded-md border-[1px] border-light-300 bg-transparent py-1 pl-2 pr-7 text-xs text-light-1000 focus:ring-0 dark:border-dark-300 dark:bg-dark-100 dark:text-dark-1000"
            >
              {TYPE_ORDER.map((type) => (
                <option key={type} value={type}>
                  {typeLabel(type)}
                </option>
              ))}
            </select>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setIsAdding(false);
              }}
              placeholder={t`Search cards by title or number`}
              className="min-w-0 flex-1 rounded-md border-[1px] border-light-300 bg-transparent px-2 py-1 text-xs text-light-1000 focus:ring-0 dark:border-dark-300 dark:text-dark-1000"
            />
            <button
              type="button"
              aria-label={t`Cancel`}
              onClick={() => {
                setIsAdding(false);
                setQuery("");
              }}
              className="rounded p-1 text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
            >
              <HiXMark className="h-4 w-4" />
            </button>
          </div>

          <ul className="mt-2 max-h-56 overflow-y-auto">
            {search.isLoading && (
              <li className="px-2 py-1 text-xs text-light-900 dark:text-dark-900">
                {t`Searching…`}
              </li>
            )}
            {search.data?.map((result) => {
              const disabled = alreadyLinked.has(
                `${linkType}:${result.publicId}`,
              );
              return (
                <li key={result.publicId}>
                  <button
                    type="button"
                    disabled={disabled || addLink.isPending}
                    onClick={() =>
                      addLink.mutate({
                        cardPublicId,
                        targetCardPublicId: result.publicId,
                        type: linkType,
                      })
                    }
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-light-200 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-dark-200"
                  >
                    <span className="min-w-0 flex-1 truncate text-light-1000 dark:text-dark-1000">
                      {result.cardNumber !== null && (
                        <span className="mr-1 text-light-900 dark:text-dark-900">
                          {cardPrefix}-{result.cardNumber}
                        </span>
                      )}
                      {result.title}
                    </span>
                    <span className="flex-shrink-0 truncate text-light-900 dark:text-dark-900">
                      {result.boardPublicId === boardPublicId
                        ? result.listName
                        : `${result.boardName} · ${result.listName}`}
                    </span>
                  </button>
                </li>
              );
            })}
            {search.data?.length === 0 && !search.isLoading && (
              <li className="px-2 py-1 text-xs text-light-900 dark:text-dark-900">
                {t`No matching cards`}
              </li>
            )}
            {newCardTitle.length > 0 && (
              <li className="mt-1 border-t-[1px] border-light-300 pt-1 dark:border-dark-300">
                <button
                  type="button"
                  disabled={createCard.isPending || addLink.isPending}
                  onClick={handleCreateLinked}
                  className="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-xs text-light-1000 hover:bg-light-200 disabled:opacity-50 dark:text-dark-1000 dark:hover:bg-dark-200"
                >
                  <HiMiniPlus className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">
                    {t`Create "${newCardTitle}" and link it`}
                  </span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
