import { TRPCError } from "@trpc/server";
import { z } from "zod";

import * as apiKeyRepo from "@kan/db/repository/apiKey.repo";
import * as permissionRepo from "@kan/db/repository/permission.repo";
import * as roleTemplateRepo from "@kan/db/repository/roleTemplate.repo";
import * as webhookRepo from "@kan/db/repository/webhook.repo";
import * as workspaceRepo from "@kan/db/repository/workspace.repo";
import { webhookEvents } from "@kan/db/schema";
import { createLogger } from "@kan/logger";
import { allPermissions, roles } from "@kan/shared";

import { createTRPCRouter, superAdminProcedure } from "../trpc";
import { opaqueRef } from "../utils/encryption";
import { webhookUrlSchema } from "../utils/webhook";

const log = createLogger("admin-governance");

const roleNameInput = z.enum(roles as [string, ...string[]]);
const permissionInput = z.enum(
  allPermissions as unknown as [string, ...string[]],
);
/** Permissions per system role; roles left out are not touched on apply. */
const templatePermissionsInput = z
  .record(roleNameInput, z.array(permissionInput))
  .refine((value) => Object.keys(value).length > 0, {
    message: "A template must cover at least one role",
  });

const getWorkspaceOrThrow = async (
  db: Parameters<typeof workspaceRepo.getByPublicId>[0],
  workspacePublicId: string,
) => {
  const workspace = await workspaceRepo.getByPublicId(db, workspacePublicId);
  if (!workspace)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `Workspace with public ID ${workspacePublicId} not found`,
    });
  return workspace;
};

/** The system roles of a workspace with their granted permissions. */
const getWorkspaceRolePermissions = async (
  db: Parameters<typeof permissionRepo.getRolesByWorkspaceId>[0],
  workspaceId: number,
) => {
  const workspaceRoles = await permissionRepo.getRolesByWorkspaceId(
    db,
    workspaceId,
  );
  const systemRoles = workspaceRoles
    .filter((role) => role.isSystem)
    .sort((a, b) => b.hierarchyLevel - a.hierarchyLevel);
  return Promise.all(
    systemRoles.map(async (role) => ({
      name: role.name,
      description: role.description,
      permissions: await permissionRepo.getPermissionsByRoleId(db, role.id),
    })),
  );
};

/** Role templates applied across workspaces, plus per-workspace role edits. */
export const adminRoleTemplateRouter = createTRPCRouter({
  list: superAdminProcedure
    .input(z.void())
    .query(({ ctx }) => roleTemplateRepo.getAll(ctx.db)),

  create: superAdminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(100),
        description: z.string().trim().max(500).nullish(),
        permissions: templatePermissionsInput.optional(),
        /** Start from a workspace's current role permissions. */
        fromWorkspacePublicId: z.string().min(12).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      let permissions = input.permissions;
      if (input.fromWorkspacePublicId) {
        const workspace = await getWorkspaceOrThrow(
          ctx.db,
          input.fromWorkspacePublicId,
        );
        const current = await getWorkspaceRolePermissions(ctx.db, workspace.id);
        permissions = Object.fromEntries(
          current.map((role) => [role.name, role.permissions]),
        );
      }
      if (!permissions)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Provide permissions or a workspace to copy them from",
        });

      const template = await roleTemplateRepo.create(ctx.db, {
        name: input.name,
        description: input.description,
        permissions,
        createdBy: ctx.user.id,
      });
      log.info(
        { templatePublicId: template?.publicId, by: ctx.user.id },
        "Role template created",
      );
      return template;
    }),

  update: superAdminProcedure
    .input(
      z.object({
        templatePublicId: z.string().min(12),
        name: z.string().trim().min(1).max(100).optional(),
        description: z.string().trim().max(500).nullish(),
        permissions: templatePermissionsInput.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { templatePublicId, ...changes } = input;
      const updated = await roleTemplateRepo.update(
        ctx.db,
        templatePublicId,
        changes,
      );
      if (!updated)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Template not found",
        });
      return { success: true };
    }),

  delete: superAdminProcedure
    .input(z.object({ templatePublicId: z.string().min(12) }))
    .mutation(async ({ ctx, input }) => {
      const deleted = await roleTemplateRepo.softDelete(
        ctx.db,
        input.templatePublicId,
      );
      if (!deleted)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Template not found",
        });
      log.info(
        { templatePublicId: input.templatePublicId, by: ctx.user.id },
        "Role template deleted",
      );
      return { success: true };
    }),

  /** Sets (or clears, with null) the template used for new workspaces. */
  setDefault: superAdminProcedure
    .input(z.object({ templatePublicId: z.string().min(12).nullable() }))
    .mutation(async ({ ctx, input }) => {
      if (input.templatePublicId) {
        const template = await roleTemplateRepo.getByPublicId(
          ctx.db,
          input.templatePublicId,
        );
        if (!template)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Template not found",
          });
      }
      await roleTemplateRepo.setDefault(ctx.db, input.templatePublicId);
      return { success: true };
    }),

  /** Overwrites the system-role permissions of the given workspaces. */
  applyToWorkspaces: superAdminProcedure
    .input(
      z.object({
        templatePublicId: z.string().min(12),
        workspacePublicIds: z.array(z.string().min(12)).min(1).max(500),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const template = await roleTemplateRepo.getByPublicId(
        ctx.db,
        input.templatePublicId,
      );
      if (!template)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Template not found",
        });

      let applied = 0;
      const missing: string[] = [];
      for (const workspacePublicId of input.workspacePublicIds) {
        const workspace = await workspaceRepo.getByPublicId(
          ctx.db,
          workspacePublicId,
        );
        if (!workspace) {
          missing.push(workspacePublicId);
          continue;
        }
        await ctx.db.transaction((tx) =>
          roleTemplateRepo.applyToWorkspace(
            tx as unknown as typeof ctx.db,
            workspace.id,
            template.permissions,
          ),
        );
        applied++;
      }
      log.info(
        {
          templatePublicId: template.publicId,
          applied,
          missing: missing.length,
          by: ctx.user.id,
        },
        "Role template applied",
      );
      return { applied, missing };
    }),

  workspaceRoles: superAdminProcedure
    .input(z.object({ workspacePublicId: z.string().min(12) }))
    .query(async ({ ctx, input }) => {
      const workspace = await getWorkspaceOrThrow(
        ctx.db,
        input.workspacePublicId,
      );
      return getWorkspaceRolePermissions(ctx.db, workspace.id);
    }),

  setWorkspaceRolePermissions: superAdminProcedure
    .input(
      z.object({
        workspacePublicId: z.string().min(12),
        roleName: roleNameInput,
        permissions: z.array(permissionInput),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const workspace = await getWorkspaceOrThrow(
        ctx.db,
        input.workspacePublicId,
      );
      const updated = await roleTemplateRepo.applyToWorkspace(
        ctx.db,
        workspace.id,
        { [input.roleName]: input.permissions },
      );
      if (updated.length === 0)
        throw new TRPCError({ code: "NOT_FOUND", message: "Role not found" });
      return { success: true };
    }),
});

const webhookEventInput = z.enum(webhookEvents);

/** Global webhooks plus oversight of every workspace's webhooks. */
export const adminWebhookRouter = createTRPCRouter({
  list: superAdminProcedure.input(z.void()).query(async ({ ctx }) => {
    const webhooks = await webhookRepo.getAllForAdmin(ctx.db);
    return webhooks.map(({ createdByUser, ...webhook }) => ({
      ...webhook,
      isGlobal: webhook.workspace === null,
      createdBy: createdByUser
        ? { name: createdByUser.name, email: createdByUser.email }
        : null,
    }));
  }),

  createGlobal: superAdminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(255),
        url: webhookUrlSchema,
        secret: z.string().max(512).optional(),
        events: z.array(webhookEventInput).min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const webhook = await webhookRepo.create(ctx.db, {
        ...input,
        workspaceId: null,
        createdBy: ctx.user.id,
      });
      if (!webhook)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Unable to create webhook",
        });
      log.info(
        { webhookPublicId: webhook.publicId, by: ctx.user.id },
        "Global webhook created",
      );
      return webhook;
    }),

  update: superAdminProcedure
    .input(
      z.object({
        webhookPublicId: z.string().min(12),
        name: z.string().trim().min(1).max(255).optional(),
        url: webhookUrlSchema.optional(),
        secret: z.string().max(512).optional(),
        events: z.array(webhookEventInput).min(1).optional(),
        active: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { webhookPublicId, ...changes } = input;
      const webhook = await webhookRepo.update(
        ctx.db,
        webhookPublicId,
        changes,
      );
      if (!webhook)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Webhook not found",
        });
      return webhook;
    }),

  delete: superAdminProcedure
    .input(z.object({ webhookPublicId: z.string().min(12) }))
    .mutation(async ({ ctx, input }) => {
      const webhook = await webhookRepo.getByPublicId(
        ctx.db,
        input.webhookPublicId,
      );
      if (!webhook)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Webhook not found",
        });
      await webhookRepo.hardDelete(ctx.db, input.webhookPublicId);
      log.info(
        { webhookPublicId: input.webhookPublicId, by: ctx.user.id },
        "Webhook deleted by admin",
      );
      return { success: true };
    }),
});

const API_KEY_SCOPE = "apiKey";

/** Oversight of every user's API keys. Keys are referred to by opaque refs. */
export const adminApiKeyRouter = createTRPCRouter({
  list: superAdminProcedure.input(z.void()).query(async ({ ctx }) => {
    const keys = await apiKeyRepo.getAllWithOwners(ctx.db);
    return keys.map(({ id, user, ...key }) => ({
      ref: opaqueRef(API_KEY_SCOPE, id),
      ...key,
      enabled: key.enabled ?? true,
      owner: { name: user.name, email: user.email },
    }));
  }),

  setEnabled: superAdminProcedure
    .input(z.object({ ref: z.string().min(1).max(64), enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const id = await resolveApiKeyRef(ctx.db, input.ref);
      await apiKeyRepo.setEnabled(ctx.db, id, input.enabled);
      log.info(
        { enabled: input.enabled, by: ctx.user.id },
        "API key enabled state changed by admin",
      );
      return { success: true };
    }),

  delete: superAdminProcedure
    .input(z.object({ ref: z.string().min(1).max(64) }))
    .mutation(async ({ ctx, input }) => {
      const id = await resolveApiKeyRef(ctx.db, input.ref);
      await apiKeyRepo.hardDelete(ctx.db, id);
      log.info({ by: ctx.user.id }, "API key revoked by admin");
      return { success: true };
    }),
});

async function resolveApiKeyRef(
  db: Parameters<typeof apiKeyRepo.getAllWithOwners>[0],
  ref: string,
) {
  const keys = await apiKeyRepo.getAllWithOwners(db);
  const match = keys.find((key) => opaqueRef(API_KEY_SCOPE, key.id) === ref);
  if (!match)
    throw new TRPCError({ code: "NOT_FOUND", message: "API key not found" });
  return match.id;
}
