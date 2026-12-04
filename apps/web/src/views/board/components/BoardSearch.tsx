import { useRouter } from "next/router";
import { t } from "@lingui/core/macro";
import { useEffect, useRef, useState } from "react";
import { HiMagnifyingGlass, HiMiniXMark } from "react-icons/hi2";

/** Title search for the board/list views; kept in the `q` query param. */
export default function BoardSearch() {
  const router = useRouter();
  const urlValue = typeof router.query.q === "string" ? router.query.q : "";
  const [value, setValue] = useState(urlValue);
  const lastPushed = useRef(urlValue);

  // Follow external changes (e.g. "clear filters" or back/forward).
  useEffect(() => {
    if (urlValue !== lastPushed.current) {
      lastPushed.current = urlValue;
      setValue(urlValue);
    }
  }, [urlValue]);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed === lastPushed.current) return;
    const timer = setTimeout(() => {
      lastPushed.current = trimmed;
      const { q: _q, ...rest } = router.query;
      void router.replace(
        {
          pathname: router.pathname,
          query: trimmed ? { ...rest, q: trimmed } : rest,
        },
        undefined,
        { shallow: true },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [value, router]);

  return (
    <div className="relative">
      <HiMagnifyingGlass className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-light-900 dark:text-dark-900" />
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t`Search cards`}
        aria-label={t`Search cards`}
        className="h-9 w-40 rounded-md border-0 bg-light-50 py-1.5 pl-8 pr-7 text-sm text-light-1000 shadow-sm ring-1 ring-inset ring-light-300 placeholder:text-light-800 focus:ring-2 focus:ring-inset focus:ring-light-400 dark:bg-dark-50 dark:text-dark-1000 dark:ring-dark-300 dark:placeholder:text-dark-800 dark:focus:ring-dark-500 lg:w-52 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => setValue("")}
          aria-label={t`Clear search`}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-light-900 hover:bg-light-200 dark:text-dark-900 dark:hover:bg-dark-200"
        >
          <HiMiniXMark className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
