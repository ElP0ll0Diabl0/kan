import Link from "next/link";
import { useRouter } from "next/router";
import { t } from "@lingui/core/macro";
import {
  HiOutlineBars3BottomLeft,
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineInformationCircle,
  HiOutlineListBullet,
  HiOutlineViewColumns,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

import type { BoardTab } from "../boardTabs";
import { boardTabHref, PROJECT_ONLY_TABS } from "../boardTabs";

export default function BoardTabs({
  boardPublicId,
  activeTab,
  isProject,
}: {
  boardPublicId: string;
  activeTab: BoardTab;
  isProject: boolean;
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
    {
      key: "timeline",
      label: t`Timeline`,
      icon: <HiOutlineBars3BottomLeft className="h-4 w-4" />,
    },
    {
      key: "calendar",
      label: t`Calendar`,
      icon: <HiOutlineCalendarDays className="h-4 w-4" />,
    },
    {
      key: "analytics",
      label: t`Analytics`,
      icon: <HiOutlineChartBar className="h-4 w-4" />,
    },
  ];

  const visibleTabs = tabs.filter(
    (tab) =>
      isProject ||
      !PROJECT_ONLY_TABS.includes(tab.key) ||
      tab.key === activeTab,
  );

  return (
    <nav
      aria-label={t`Board views`}
      className="-mb-px flex gap-1 overflow-x-auto"
    >
      {visibleTabs.map((tab) => {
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
