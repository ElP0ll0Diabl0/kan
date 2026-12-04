import { t } from "@lingui/core/macro";

import type { Permission, Role } from "@kan/shared";
import { permissionCategories, roleHierarchy, roles } from "@kan/shared";

import { getPermissionLabels } from "~/utils/permissionLabels";

export type RolePermissionMap = Partial<Record<Role, string[]>>;

export const roleLabel = (role: string) =>
  role === "admin"
    ? t`Admin`
    : role === "member"
      ? t`Member`
      : role === "guest"
        ? t`Guest`
        : role;

/** Roles from highest to lowest, the order columns are shown in. */
export const ORDERED_ROLES: Role[] = [...roles].sort(
  (a, b) => roleHierarchy[b] - roleHierarchy[a],
);

/**
 * Permission × role checkbox grid, grouped by category. Each category header
 * toggles the whole category for a role.
 */
export function PermissionMatrix({
  value,
  onChange,
  columns = ORDERED_ROLES,
  disabled,
}: {
  value: RolePermissionMap;
  onChange: (next: RolePermissionMap) => void;
  columns?: Role[];
  disabled?: boolean;
}) {
  const labels = getPermissionLabels();
  const has = (role: Role, permission: Permission) =>
    (value[role] ?? []).includes(permission);

  const set = (role: Role, permissions: readonly Permission[], on: boolean) => {
    const current = new Set(value[role] ?? []);
    for (const permission of permissions) {
      if (on) current.add(permission);
      else current.delete(permission);
    }
    onChange({ ...value, [role]: [...current].sort() });
  };

  return (
    <div className="overflow-x-auto rounded-lg ring-1 ring-light-300 dark:ring-dark-300">
      <table className="min-w-full text-sm">
        <thead className="bg-light-200 dark:bg-dark-200">
          <tr>
            <th className="py-2 pl-4 pr-3 text-left font-semibold text-light-900 dark:text-dark-900">
              {t`Permission`}
            </th>
            {columns.map((role) => (
              <th
                key={role}
                className="w-24 px-3 py-2 text-center font-semibold text-light-900 dark:text-dark-900"
              >
                {roleLabel(role)}
              </th>
            ))}
          </tr>
        </thead>
        {Object.entries(permissionCategories).map(([key, category]) => (
          <tbody
            key={key}
            className="divide-y divide-light-200 border-t border-light-300 dark:divide-dark-200 dark:border-dark-300"
          >
            <tr className="bg-light-100 dark:bg-dark-100">
              <th
                scope="rowgroup"
                className="py-1.5 pl-4 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-light-900 dark:text-dark-900"
              >
                {category.label}
              </th>
              {columns.map((role) => {
                const all = category.permissions.every((p) => has(role, p));
                const some = category.permissions.some((p) => has(role, p));
                return (
                  <td key={role} className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={t`All ${category.label} permissions for ${roleLabel(role)}`}
                      checked={all}
                      ref={(el) => {
                        if (el) el.indeterminate = some && !all;
                      }}
                      disabled={disabled}
                      onChange={() => set(role, category.permissions, !all)}
                      className="h-4 w-4 rounded border-light-400 dark:border-dark-400"
                    />
                  </td>
                );
              })}
            </tr>
            {category.permissions.map((permission) => (
              <tr key={permission}>
                <td className="py-1.5 pl-8 pr-3 text-light-1000 dark:text-dark-1000">
                  {labels[permission]}
                </td>
                {columns.map((role) => (
                  <td key={role} className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${labels[permission]} (${roleLabel(role)})`}
                      checked={has(role, permission)}
                      disabled={disabled}
                      onChange={(e) =>
                        set(role, [permission], e.target.checked)
                      }
                      className="h-4 w-4 rounded border-light-400 dark:border-dark-400"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
