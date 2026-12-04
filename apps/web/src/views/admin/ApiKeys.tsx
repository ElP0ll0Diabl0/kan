import { t } from "@lingui/core/macro";
import { formatDistanceToNow } from "date-fns";
import { useState } from "react";

import type { RouterOutputs } from "~/utils/api";
import Input from "~/components/Input";
import LoadingSpinner from "~/components/LoadingSpinner";
import { PageHead } from "~/components/PageHead";
import Toggle from "~/components/Toggle";
import { useDebounce } from "~/hooks/useDebounce";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { ConfirmDialog } from "./components/ConfirmDialog";

type AdminApiKey = RouterOutputs["admin"]["apiKeys"]["list"][number];

const th =
  "px-3 py-3 text-left text-sm font-semibold text-light-900 dark:text-dark-900";
const td = "px-3 py-3 text-sm text-light-1000 dark:text-dark-1000";

const relative = (date: Date | string | null) =>
  date ? formatDistanceToNow(new Date(date), { addSuffix: true }) : null;

export function ApiKeys() {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const { data, isLoading } = api.admin.apiKeys.list.useQuery();
  const [revoking, setRevoking] = useState<AdminApiKey | null>(null);
  const [search, setSearch] = useState("");
  const [query] = useDebounce(search.trim().toLowerCase(), 200);

  const setEnabled = api.admin.apiKeys.setEnabled.useMutation({
    onMutate: async ({ ref, enabled }) => {
      await utils.admin.apiKeys.list.cancel();
      const previous = utils.admin.apiKeys.list.getData();
      utils.admin.apiKeys.list.setData(undefined, (old) =>
        old?.map((key) => (key.ref === ref ? { ...key, enabled } : key)),
      );
      return { previous };
    },
    onError: (error, _input, context) => {
      utils.admin.apiKeys.list.setData(undefined, context?.previous);
      showPopup({
        header: t`Unable to update API key`,
        message: error.message,
        icon: "error",
      });
    },
    onSettled: () => utils.admin.apiKeys.list.invalidate(),
  });
  const revoke = api.admin.apiKeys.delete.useMutation({
    onSuccess: async () => {
      await utils.admin.apiKeys.list.invalidate();
      setRevoking(null);
    },
    onError: (error) =>
      showPopup({
        header: t`Unable to revoke API key`,
        message: error.message,
        icon: "error",
      }),
  });

  const keys = (data ?? []).filter(
    (key) =>
      !query ||
      [key.name, key.owner.name, key.owner.email].some((value) =>
        value?.toLowerCase().includes(query),
      ),
  );
  const now = Date.now();

  return (
    <>
      <PageHead title={t`Admin | API keys`} />

      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-dark-1000">
            {t`API keys`}
          </h2>
          <p className="mt-1 text-xs text-light-900 dark:text-dark-900">
            {t`Every personal API key on this instance. Disable a key to block it straight away while keeping it for the owner to see, or revoke it to delete it. Keys are created by each user under Your account → API.`}
          </p>
        </div>
        <div className="w-full max-w-xs">
          <Input
            placeholder={t`Search by key or owner`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="overflow-x-auto shadow ring-1 ring-black ring-opacity-5 sm:rounded-lg">
        <table className="min-w-full divide-y divide-light-600 dark:divide-dark-600">
          <thead className="bg-light-300 dark:bg-dark-200">
            <tr>
              <th className={`${th} pl-4`}>{t`Key`}</th>
              <th className={th}>{t`Owner`}</th>
              <th className={th}>{t`Last used`}</th>
              <th className={th}>{t`Created`}</th>
              <th className={th}>{t`Enabled`}</th>
              <th className={`${th} text-right`}>{t`Actions`}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-600 bg-light-50 dark:divide-dark-600 dark:bg-dark-100">
            {isLoading && (
              <tr>
                <td colSpan={6} className="py-8">
                  <div className="flex justify-center">
                    <LoadingSpinner />
                  </div>
                </td>
              </tr>
            )}
            {!isLoading && keys.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-8 text-center text-sm text-light-900 dark:text-dark-900"
                >
                  {query ? t`No matching API keys` : t`No API keys`}
                </td>
              </tr>
            )}
            {keys.map((key) => {
              const expired =
                key.expiresAt && new Date(key.expiresAt).getTime() < now;
              return (
                <tr key={key.ref}>
                  <td className={`${td} pl-4`}>
                    <p className="font-medium">{key.name ?? t`Untitled key`}</p>
                    <p className="text-xs text-light-900 dark:text-dark-900">
                      {key.start && <code>{key.start}…</code>}
                      {expired && (
                        <span className="ml-2 rounded bg-light-200 px-1.5 py-0.5 dark:bg-dark-200">
                          {t`Expired`}
                        </span>
                      )}
                    </p>
                  </td>
                  <td className={td}>
                    <p>{key.owner.name ?? key.owner.email}</p>
                    {key.owner.name && (
                      <p className="text-xs text-light-900 dark:text-dark-900">
                        {key.owner.email}
                      </p>
                    )}
                  </td>
                  <td className={`${td} text-light-900 dark:text-dark-900`}>
                    {relative(key.lastRequest) ?? t`Never`}
                  </td>
                  <td className={`${td} text-light-900 dark:text-dark-900`}>
                    {new Date(key.createdAt).toLocaleDateString()}
                  </td>
                  <td className={td}>
                    <Toggle
                      label={t`Enabled`}
                      showLabel={false}
                      isChecked={key.enabled}
                      onChange={() =>
                        setEnabled.mutate({
                          ref: key.ref,
                          enabled: !key.enabled,
                        })
                      }
                    />
                  </td>
                  <td className={`${td} text-right`}>
                    <button
                      type="button"
                      onClick={() => setRevoking(key)}
                      className="text-light-900 hover:text-neutral-900 dark:text-dark-900 dark:hover:text-dark-1000"
                    >
                      {t`Revoke`}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {revoking && (
        <ConfirmDialog
          isOpen
          title={
            revoking.name ? t`Revoke ${revoking.name}?` : t`Revoke this key?`
          }
          message={t`Anything using this key will stop working immediately. This can't be undone; the owner would need to create a new key.`}
          confirmLabel={t`Revoke key`}
          isLoading={revoke.isPending}
          onConfirm={() => revoke.mutate({ ref: revoking.ref })}
          onClose={() => setRevoking(null)}
        />
      )}
    </>
  );
}
