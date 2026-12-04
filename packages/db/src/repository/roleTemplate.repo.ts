import { and, asc, eq, isNull } from "drizzle-orm";

import type { dbClient } from "@kan/db/client";
import type { RoleTemplatePermissions } from "@kan/db/schema";
import { roleTemplates } from "@kan/db/schema";
import { generateUID } from "@kan/shared/utils";

import * as permissionRepo from "./permission.repo";

type Permission = Parameters<
  typeof permissionRepo.setRolePermissions
>[2][number];

const columns = {
  publicId: true,
  name: true,
  description: true,
  permissions: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const getAll = (db: dbClient) =>
  db.query.roleTemplates.findMany({
    columns,
    where: isNull(roleTemplates.deletedAt),
    orderBy: asc(roleTemplates.name),
  });

export const getByPublicId = (db: dbClient, publicId: string) =>
  db.query.roleTemplates.findFirst({
    columns,
    where: and(
      eq(roleTemplates.publicId, publicId),
      isNull(roleTemplates.deletedAt),
    ),
  });

/** The template applied to new workspaces, if one is set. */
export const getDefault = (db: dbClient) =>
  db.query.roleTemplates.findFirst({
    columns,
    where: and(
      eq(roleTemplates.isDefault, true),
      isNull(roleTemplates.deletedAt),
    ),
  });

export const create = async (
  db: dbClient,
  input: {
    name: string;
    description?: string | null;
    permissions: RoleTemplatePermissions;
    createdBy: string;
  },
) => {
  const [template] = await db
    .insert(roleTemplates)
    .values({
      publicId: generateUID(),
      name: input.name,
      description: input.description ?? null,
      permissions: input.permissions,
      createdBy: input.createdBy,
    })
    .returning({
      publicId: roleTemplates.publicId,
      name: roleTemplates.name,
      description: roleTemplates.description,
      permissions: roleTemplates.permissions,
      isDefault: roleTemplates.isDefault,
      createdAt: roleTemplates.createdAt,
      updatedAt: roleTemplates.updatedAt,
    });
  return template;
};

export const update = async (
  db: dbClient,
  publicId: string,
  input: {
    name?: string;
    description?: string | null;
    permissions?: RoleTemplatePermissions;
  },
) => {
  const [template] = await db
    .update(roleTemplates)
    .set({ ...input, updatedAt: new Date() })
    .where(
      and(
        eq(roleTemplates.publicId, publicId),
        isNull(roleTemplates.deletedAt),
      ),
    )
    .returning({ publicId: roleTemplates.publicId });
  return template;
};

export const softDelete = async (db: dbClient, publicId: string) => {
  const [template] = await db
    .update(roleTemplates)
    .set({ deletedAt: new Date(), isDefault: false })
    .where(
      and(
        eq(roleTemplates.publicId, publicId),
        isNull(roleTemplates.deletedAt),
      ),
    )
    .returning({ publicId: roleTemplates.publicId });
  return template;
};

/** Makes one template the default for new workspaces (or clears it). */
export const setDefault = (db: dbClient, publicId: string | null) =>
  db.transaction(async (tx) => {
    await tx
      .update(roleTemplates)
      .set({ isDefault: false })
      .where(eq(roleTemplates.isDefault, true));
    if (publicId)
      await tx
        .update(roleTemplates)
        .set({ isDefault: true })
        .where(
          and(
            eq(roleTemplates.publicId, publicId),
            isNull(roleTemplates.deletedAt),
          ),
        );
  });

/**
 * Replaces the permissions of a workspace's system roles with those in the
 * template. Roles the template doesn't mention are left alone. Returns the
 * names of the roles that were updated.
 */
export const applyToWorkspace = async (
  db: dbClient,
  workspaceId: number,
  permissions: RoleTemplatePermissions,
) => {
  const roles = await permissionRepo.getRolesByWorkspaceId(db, workspaceId);
  const updated: string[] = [];
  for (const role of roles) {
    if (!role.isSystem) continue;
    const granted = permissions[role.name];
    if (!granted) continue;
    await permissionRepo.setRolePermissions(
      db,
      role.id,
      granted as Permission[],
    );
    updated.push(role.name);
  }
  return updated;
};
