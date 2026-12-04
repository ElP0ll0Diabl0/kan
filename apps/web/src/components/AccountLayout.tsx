import Link from "next/link";
import { useRouter } from "next/router";
import { t } from "@lingui/core/macro";
import {
  HiOutlineBellAlert,
  HiOutlineCodeBracketSquare,
  HiOutlinePuzzlePiece,
  HiOutlineUser,
} from "react-icons/hi2";
import { twMerge } from "tailwind-merge";

export type AccountTab = "profile" | "notifications" | "api" | "integrations";

const ACCOUNT_TABS: {
  key: AccountTab;
  href: string;
  label: () => string;
  icon: React.ReactNode;
}[] = [
  {
    key: "profile",
    href: "/account",
    label: () => t`Profile`,
    icon: <HiOutlineUser className="h-4 w-4" />,
  },
  {
    key: "notifications",
    href: "/account/notifications",
    label: () => t`Notifications`,
    icon: <HiOutlineBellAlert className="h-4 w-4" />,
  },
  {
    key: "api",
    href: "/account/api",
    label: () => t`API keys`,
    icon: <HiOutlineCodeBracketSquare className="h-4 w-4" />,
  },
  {
    key: "integrations",
    href: "/account/integrations",
    label: () => t`Integrations`,
    icon: <HiOutlinePuzzlePiece className="h-4 w-4" />,
  },
];

/**
 * Personal settings that follow the user across workspaces (profile, their
 * own notifications, API keys and connected accounts), kept apart from the
 * workspace settings that admins manage.
 */
export function AccountLayout({
  children,
  currentTab,
}: {
  children: React.ReactNode;
  currentTab: AccountTab;
}) {
  const router = useRouter();
  const tabs = ACCOUNT_TABS.filter(
    // The notifications tab ships with per-user notification preferences.
    (tab) => tab.key !== "notifications" || ACCOUNT_NOTIFICATIONS_ENABLED,
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <div className="h-full overflow-y-auto">
        <div className="m-auto max-w-[1100px] px-5 py-6 md:px-28 md:py-12">
          <div className="mb-8">
            <h1 className="font-bold tracking-tight text-neutral-900 dark:text-dark-1000 sm:text-[1.2rem]">
              {t`Your account`}
            </h1>
            <p className="text-sm text-light-900 dark:text-dark-900">
              {t`Personal settings that apply in every workspace.`}
            </p>
          </div>

          <div className="sm:hidden">
            <select
              aria-label={t`Account section`}
              value={currentTab}
              onChange={(e) => {
                const tab = tabs.find((item) => item.key === e.target.value);
                if (tab) void router.push(tab.href);
              }}
              className="mb-4 w-full rounded-lg border-0 bg-light-50 py-2 pl-3 text-sm text-light-1000 ring-1 ring-inset ring-light-300 dark:bg-dark-50 dark:text-dark-1000 dark:ring-dark-300"
            >
              {tabs.map((tab) => (
                <option key={tab.key} value={tab.key}>
                  {tab.label()}
                </option>
              ))}
            </select>
          </div>
          <nav
            aria-label={t`Account sections`}
            className="-mb-px hidden space-x-8 border-b border-light-300 dark:border-dark-300 sm:flex"
          >
            {tabs.map((tab) => (
              <Link
                key={tab.key}
                href={tab.href}
                aria-current={tab.key === currentTab ? "page" : undefined}
                className={twMerge(
                  "flex items-center gap-1.5 whitespace-nowrap border-b-2 px-1 py-4 text-sm font-medium transition-colors",
                  tab.key === currentTab
                    ? "border-light-1000 text-light-1000 dark:border-dark-1000 dark:text-dark-1000"
                    : "border-transparent text-light-900 hover:border-light-600 hover:text-light-1000 dark:text-dark-900 dark:hover:text-dark-1000",
                )}
              >
                {tab.icon}
                {tab.label()}
              </Link>
            ))}
          </nav>
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Flipped on when per-user notification preferences land (Phase 3). */
const ACCOUNT_NOTIFICATIONS_ENABLED = false;
