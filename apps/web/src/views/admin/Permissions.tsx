import { t } from "@lingui/core/macro";
import { useState } from "react";
import {
  HiOutlineCheckBadge,
  HiOutlinePlusSmall,
  HiOutlineXMark,
} from "react-icons/hi2";

import { getDefaultPermissions } from "@kan/shared";

import type { RolePermissionMap } from "./components/PermissionMatrix";
import Button from "~/components/Button";
import Input from "~/components/Input";
import LoadingSpinner from "~/components/LoadingSpinner";
import Modal from "~/components/modal";
import { PageHead } from "~/components/PageHead";
import { useDebounce } from "~/hooks/useDebounce";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import {
  ORDERED_ROLES,
  PermissionMatrix,
  roleLabel,
} from "./components/PermissionMatrix";

interface Template {
  publicId: string;
  name: string;
  description: string | null;
  permissions: RolePermissionMap;
  isDefault: boolean;
}

const kanDefaults = (): RolePermissionMap =>
  Object.fromEntries(
    ORDERED_ROLES.map((role) => [role, [...getDefaultPermissions(role)]]),
  );

export function Permissions() {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const { data: templates, isLoading } =
    api.admin.roleTemplates.list.useQuery();

  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [applying, setApplying] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState<Template | null>(null);

  const onError = (header: string) => (error: { message: string }) =>
    showPopup({ header, message: error.message, icon: "error" });
  const invalidate = () => utils.admin.roleTemplates.list.invalidate();

  const setDefault = api.admin.roleTemplates.setDefault.useMutation({
    onSuccess: invalidate,
    onError: onError(t`Unable to change the default template`),
  });
  const remove = api.admin.roleTemplates.delete.useMutation({
    onSuccess: async () => {
      await invalidate();
      setDeleting(null);
    },
    onError: onError(t`Unable to delete template`),
  });

  return (
    <>
      <PageHead title={t`Admin | Permissions`} />

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-dark-1000">
            {t`Role templates`}
          </h2>
          <p className="mt-1 text-xs text-light-900 dark:text-dark-900">
            {t`A template sets what admins, members and guests can do. Apply one to existing workspaces, or make it the default so new workspaces start with it. To change a single workspace, open it from the Workspaces tab.`}
          </p>
        </div>
        <Button
          iconLeft={<HiOutlinePlusSmall className="h-4 w-4" />}
          onClick={() => setEditing("new")}
        >
          {t`New template`}
        </Button>
      </div>

      {isLoading ? (
        <div className="flex h-40 items-center justify-center">
          <LoadingSpinner size="lg" />
        </div>
      ) : !templates?.length ? (
        <div className="rounded-lg border border-dashed border-light-600 p-8 text-center dark:border-dark-600">
          <p className="text-sm font-medium text-neutral-900 dark:text-dark-1000">
            {t`No role templates yet`}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-light-900 dark:text-dark-900">
            {t`New workspaces use Kan's built-in role permissions. Create a template to standardise roles across workspaces.`}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {templates.map((template) => (
            <li
              key={template.publicId}
              className="rounded-lg border border-light-300 bg-light-50 p-4 dark:border-dark-300 dark:bg-dark-50"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-neutral-900 dark:text-dark-1000">
                      {template.name}
                    </p>
                    {template.isDefault && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-light-200 px-2 py-0.5 text-[11px] font-medium text-light-1000 dark:bg-dark-200 dark:text-dark-1000">
                        <HiOutlineCheckBadge className="h-3.5 w-3.5" />
                        {t`Default for new workspaces`}
                      </span>
                    )}
                  </div>
                  {template.description && (
                    <p className="mt-0.5 text-xs text-light-900 dark:text-dark-900">
                      {template.description}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-light-900 dark:text-dark-900">
                    {ORDERED_ROLES.filter((role) => template.permissions[role])
                      .map(
                        (role) =>
                          `${roleLabel(role)}: ${template.permissions[role]?.length ?? 0}`,
                      )
                      .join(" · ")}{" "}
                    {t`permissions`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setApplying(template)}
                  >
                    {t`Apply to workspaces`}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditing(template)}
                  >
                    {t`Edit`}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    isLoading={
                      setDefault.isPending &&
                      setDefault.variables.templatePublicId ===
                        (template.isDefault ? null : template.publicId)
                    }
                    onClick={() =>
                      setDefault.mutate({
                        templatePublicId: template.isDefault
                          ? null
                          : template.publicId,
                      })
                    }
                  >
                    {template.isDefault ? t`Unset default` : t`Make default`}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleting(template)}
                  >
                    {t`Delete`}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <TemplateEditorModal
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {applying && (
        <ApplyTemplateModal
          template={applying}
          onClose={() => setApplying(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          isOpen
          title={t`Delete ${deleting.name}?`}
          message={
            deleting.isDefault
              ? t`New workspaces will go back to Kan's built-in role permissions. Workspaces it was applied to keep their current permissions.`
              : t`Workspaces it was applied to keep their current permissions.`
          }
          confirmLabel={t`Delete`}
          isLoading={remove.isPending}
          onConfirm={() =>
            remove.mutate({ templatePublicId: deleting.publicId })
          }
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function ModalHeader({
  title,
  onClose,
}: {
  title: string;
  onClose: () => void;
}) {
  return (
    <div className="flex items-center justify-between pb-4">
      <h2 className="text-sm font-bold text-neutral-900 dark:text-dark-1000">
        {title}
      </h2>
      <button
        type="button"
        aria-label={t`Close`}
        onClick={onClose}
        className="rounded p-1 hover:bg-light-300 dark:hover:bg-dark-300"
      >
        <HiOutlineXMark className="h-[18px] w-[18px] text-light-900 dark:text-dark-900" />
      </button>
    </div>
  );
}

function TemplateEditorModal({
  template,
  onClose,
}: {
  template: Template | null;
  onClose: () => void;
}) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [permissions, setPermissions] = useState<RolePermissionMap>(
    template?.permissions ?? kanDefaults(),
  );
  const [source, setSource] = useState("");
  const [loadingSource, setLoadingSource] = useState(false);

  const { data: workspaces } = api.admin.listWorkspaces.useQuery(
    { limit: 100 },
    { enabled: !template },
  );

  const onSuccess = async () => {
    await utils.admin.roleTemplates.list.invalidate();
    showPopup({
      header: template ? t`Template saved` : t`Template created`,
      message: template
        ? t`Changes apply the next time the template is applied.`
        : t`Apply it to workspaces or make it the default.`,
      icon: "success",
    });
    onClose();
  };
  const onError = (error: { message: string }) =>
    showPopup({
      header: t`Unable to save template`,
      message: error.message,
      icon: "error",
    });
  const create = api.admin.roleTemplates.create.useMutation({
    onSuccess,
    onError,
  });
  const update = api.admin.roleTemplates.update.useMutation({
    onSuccess,
    onError,
  });

  const copyFrom = async (workspacePublicId: string) => {
    setSource(workspacePublicId);
    if (!workspacePublicId) {
      setPermissions(kanDefaults());
      return;
    }
    setLoadingSource(true);
    try {
      const roles = await utils.admin.roleTemplates.workspaceRoles.fetch({
        workspacePublicId,
      });
      setPermissions(
        Object.fromEntries(roles.map((role) => [role.name, role.permissions])),
      );
    } catch (error) {
      onError(error as { message: string });
    } finally {
      setLoadingSource(false);
    }
  };

  const save = () => {
    const input = {
      name: name.trim(),
      description: description.trim() || null,
      permissions,
    };
    if (template)
      update.mutate({ templatePublicId: template.publicId, ...input });
    else create.mutate(input);
  };

  return (
    <Modal modalSize="lg" isVisible closeOnClickOutside={false}>
      <div className="max-h-[80vh] overflow-y-auto p-5">
        <ModalHeader
          title={template ? t`Edit template` : t`New role template`}
          onClose={onClose}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="template-name"
              className="mb-1 block text-sm font-medium text-light-900 dark:text-dark-900"
            >
              {t`Name`}
            </label>
            <Input
              id="template-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t`e.g. Client workspaces`}
            />
          </div>
          {!template && (
            <div>
              <label
                htmlFor="template-source"
                className="mb-1 block text-sm font-medium text-light-900 dark:text-dark-900"
              >
                {t`Start from`}
              </label>
              <select
                id="template-source"
                value={source}
                disabled={loadingSource}
                onChange={(e) => void copyFrom(e.target.value)}
                className="w-full rounded-md border-0 bg-light-50 py-1.5 pl-2 pr-7 text-sm text-light-1000 ring-1 ring-inset ring-light-300 dark:bg-dark-50 dark:text-dark-1000 dark:ring-dark-300"
              >
                <option value="">{t`Kan defaults`}</option>
                {workspaces?.workspaces.map((workspace) => (
                  <option key={workspace.publicId} value={workspace.publicId}>
                    {t`Copy of ${workspace.name}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="sm:col-span-2">
            <label
              htmlFor="template-description"
              className="mb-1 block text-sm font-medium text-light-900 dark:text-dark-900"
            >
              {t`Description (optional)`}
            </label>
            <Input
              id="template-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-5">
          {loadingSource ? (
            <div className="flex h-40 items-center justify-center">
              <LoadingSpinner />
            </div>
          ) : (
            <PermissionMatrix value={permissions} onChange={setPermissions} />
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button
            onClick={save}
            disabled={!name.trim() || loadingSource}
            isLoading={create.isPending || update.isPending}
          >
            {template ? t`Save template` : t`Create template`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ApplyTemplateModal({
  template,
  onClose,
}: {
  template: Template;
  onClose: () => void;
}) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebounce(search, 300);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const { data, isLoading } = api.admin.listWorkspaces.useQuery({
    limit: 100,
    search: debouncedSearch || undefined,
  });
  const shown = data?.workspaces ?? [];

  // The selection survives searching, so workspaces can be picked in batches.
  const toggle = (publicId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(publicId)) next.delete(publicId);
      else next.add(publicId);
      return next;
    });
  const allShownSelected =
    shown.length > 0 && shown.every((w) => selected.has(w.publicId));

  const apply = api.admin.roleTemplates.applyToWorkspaces.useMutation({
    onSuccess: async ({ applied, missing }) => {
      await utils.admin.roleTemplates.workspaceRoles.invalidate();
      showPopup({
        header: t`Template applied`,
        message:
          missing.length > 0
            ? t`Applied to ${applied} workspaces. ${missing.length} could not be found.`
            : t`Applied to ${applied} workspaces.`,
        icon: "success",
      });
      onClose();
    },
    onError: (error) =>
      showPopup({
        header: t`Unable to apply template`,
        message: error.message,
        icon: "error",
      }),
  });

  const coveredRoles = ORDERED_ROLES.filter(
    (role) => template.permissions[role],
  )
    .map(roleLabel)
    .join(", ");

  return (
    <Modal modalSize="md" isVisible closeOnClickOutside={false}>
      <div className="p-5">
        <ModalHeader title={t`Apply "${template.name}"`} onClose={onClose} />
        <p className="mb-4 text-xs text-light-900 dark:text-dark-900">
          {t`Replaces the ${coveredRoles} permissions in each selected workspace. Custom roles and per-member overrides are not changed.`}
        </p>
        <Input
          placeholder={t`Search workspaces`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="mt-3 flex items-center justify-between text-xs text-light-900 dark:text-dark-900">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={allShownSelected}
              onChange={() =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  for (const w of shown) {
                    if (allShownSelected) next.delete(w.publicId);
                    else next.add(w.publicId);
                  }
                  return next;
                })
              }
              className="h-4 w-4 rounded border-light-400 dark:border-dark-400"
            />
            {t`Select all shown`}
          </label>
          <span>{t`${selected.size} selected`}</span>
        </div>
        <ul className="mt-2 max-h-72 divide-y divide-light-200 overflow-y-auto rounded-md ring-1 ring-light-300 dark:divide-dark-200 dark:ring-dark-300">
          {isLoading && (
            <li className="flex h-20 items-center justify-center">
              <LoadingSpinner />
            </li>
          )}
          {!isLoading && shown.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-light-900 dark:text-dark-900">
              {t`No workspaces found`}
            </li>
          )}
          {shown.map((workspace) => (
            <li key={workspace.publicId}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-light-100 dark:hover:bg-dark-100">
                <input
                  type="checkbox"
                  checked={selected.has(workspace.publicId)}
                  onChange={() => toggle(workspace.publicId)}
                  className="h-4 w-4 rounded border-light-400 dark:border-dark-400"
                />
                <span className="min-w-0 flex-1 truncate text-sm text-light-1000 dark:text-dark-1000">
                  {workspace.name}
                </span>
                <span className="text-xs text-light-900 dark:text-dark-900">
                  {t`${workspace.memberCount} members`}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button
            disabled={selected.size === 0}
            isLoading={apply.isPending}
            onClick={() =>
              apply.mutate({
                templatePublicId: template.publicId,
                workspacePublicIds: [...selected],
              })
            }
          >
            {t`Apply to ${selected.size} workspaces`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
