import { relations } from "drizzle-orm";
import {
  bigserial,
  boolean,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { users } from "./users";

/** Permissions granted to each system role (admin, member, guest). */
export type RoleTemplatePermissions = Record<string, string[]>;

/**
 * Instance-wide role permission templates, managed by super-admins and
 * applied to workspaces' system roles. The default template (at most one) is
 * applied to every new workspace.
 */
export const roleTemplates = pgTable("role_template", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  publicId: varchar("publicId", { length: 12 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  permissions: jsonb("permissions").$type<RoleTemplatePermissions>().notNull(),
  isDefault: boolean("isDefault").notNull().default(false),
  createdBy: uuid("createdBy").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt"),
  deletedAt: timestamp("deletedAt"),
}).enableRLS();

export const roleTemplatesRelations = relations(roleTemplates, ({ one }) => ({
  createdByUser: one(users, {
    fields: [roleTemplates.createdBy],
    references: [users.id],
  }),
}));
