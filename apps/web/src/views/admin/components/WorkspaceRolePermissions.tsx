import { t } from "@lingui/core/macro";
import { useEffect, useMemo, useState } from "react";

import type { RolePermissionMap } from "./PermissionMatrix";
import Button from "~/components/Button";
import LoadingSpinner from "~/components/LoadingSpinner";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { ORDERED_ROLES, PermissionMatrix } from "./PermissionMatrix";

const sameSet = (a: string[] = [], b: string[] = []) =>
  a.length === b.length && a.every((value) => b.includes(value));

/**
 * Edit a workspace's admin/member/guest permissions directly, or overwrite
 * them from a role template. Changes are saved together.
 */
export function WorkspaceRolePermissions({
  workspacePublicId,
}: {
  workspacePublicId: string;
}) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const { data: roles, isLoading } =
    api.admin.roleTemplates.workspaceRoles.useQuery({ workspacePublicId });
  const { data: templates } = api.admin.roleTemplates.list.useQuery();

  const saved = useMemo<RolePermissionMap>(
    () =>
      Object.fromEntries(
        (roles ?? []).map((role) => [role.name, role.permissions]),
      ),
    [roles],
  );
  const [draft, setDraft] = useState<RolePermissionMap>(saved);
  useEffect(() => setDraft(saved), [saved]);

  const columns = ORDERED_ROLES.filter((role) => saved[role]);
  const changedRoles = columns.filter(
    (role) => !sameSet(draft[role], saved[role]),
  );

  const onError = (header: string) => (error: { message: string }) =>
    showPopup({ header, message: error.message, icon: "error" });

  const setRole =
    api.admin.roleTemplates.setWorkspaceRolePermissions.useMutation();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      for (const role of changedRoles) {
        await setRole.mutateAsync({
          workspacePublicId,
          roleName: role,
          permissions: draft[role] ?? [],
        });
      }
      showPopup({
        header: t`Permissions saved`,
        message: t`Members of this workspace have the new permissions now.`,
        icon: "success",
      });
    } catch (error) {
      onError(t`Unable to save permissions`)(error as { message: string });
    } finally {
      setSaving(false);
      await utils.admin.roleTemplates.workspaceRoles.invalidate({
        workspacePublicId,
      });
    }
  };

  const apply = api.admin.roleTemplates.applyToWorkspaces.useMutation({
    onSuccess: async () => {
      await utils.admin.roleTemplates.workspaceRoles.invalidate({
        workspacePublicId,
      });
      showPopup({
        header: t`Template applied`,
        message: t`The workspace's role permissions now match the template.`,
        icon: "success",
      });
    },
    onError: onError(t`Unable to apply template`),
  });

  if (isLoading)
    return (
      <div className="flex h-32 items-center justify-center">
        <LoadingSpinner />
      </div>
    );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        {templates && templates.length > 0 ? (
          <label className="flex items-center gap-2 text-xs text-light-900 dark:text-dark-900">
            {t`Apply a template`}
            <select
              value=""
              disabled={apply.isPending || saving}
              onChange={(e) => {
                if (!e.target.value) return;
                apply.mutate({
                  templatePublicId: e.target.value,
                  workspacePublicIds: [workspacePublicId],
                });
              }}
              className="rounded-md border-0 bg-light-50 py-1 pl-2 pr-7 text-sm text-light-1000 ring-1 ring-inset ring-light-300 dark:bg-dark-50 dark:text-dark-1000 dark:ring-dark-300"
            >
              <option value="">{t`Choose…`}</option>
              {templates.map((template) => (
                <option key={template.publicId} value={template.publicId}>
                  {template.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          {changedRoles.length > 0 && (
            <span className="text-xs text-light-900 dark:text-dark-900">
              {t`Unsaved changes`}
            </span>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={changedRoles.length === 0 || saving}
            onClick={() => setDraft(saved)}
          >
            {t`Reset`}
          </Button>
          <Button
            size="sm"
            disabled={changedRoles.length === 0}
            isLoading={saving}
            onClick={() => void save()}
          >
            {t`Save permissions`}
          </Button>
        </div>
      </div>
      <PermissionMatrix
        value={draft}
        onChange={setDraft}
        columns={columns}
        disabled={saving || apply.isPending}
      />
    </div>
  );
}
