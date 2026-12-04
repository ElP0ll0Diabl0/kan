import Link from "next/link";
import { useRouter } from "next/router";
import { t } from "@lingui/core/macro";
import {
  HiOutlineInformationCircle,
  HiOutlineListBullet,
  HiOutlineViewColumns,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { BoardTab } from "../boardTabs";
import { boardTabHref } from "../boardTabs";

export default function BoardTabs({
  boardPublicId,
  activeTab,
}: {
  boardPublicId: string;
  activeTab: BoardTab;
}) {
  const router = useRouter();

  const tabs: { key: BoardTab; label: string; icon: React.ReactNode }[] = [
    {
      key: "overview",
      label: t`Overview`,
      icon: <HiOutlineInformationCircle className="h-4 w-4" />,
    },
    {
      key: "board",
      label: t`Board`,
      icon: <HiOutlineViewColumns className="h-4 w-4" />,
    },
    {
      key: "list",
      label: t`List`,
      icon: <HiOutlineListBullet className="h-4 w-4" />,
    },
  ];

  return (
    <nav
      aria-label={t`Board views`}
      className="-mb-px flex gap-1 overflow-x-auto"
    >
      {tabs.map((tab) => {
        const isActive = tab.key === activeTab;
        return (
          <Link
            key={tab.key}
            href={boardTabHref(boardPublicId, tab.key, router.query)}
            aria-current={isActive ? "page" : undefined}
            className={twMerge(
              "flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "border-light-1000 text-light-1000 dark:border-dark-1000 dark:text-dark-1000"
                : "border-transparent text-light-900 hover:border-light-600 hover:text-light-1000 dark:text-dark-900 dark:hover:border-dark-600 dark:hover:text-dark-1000",
            )}
          >
            {tab.icon}
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
