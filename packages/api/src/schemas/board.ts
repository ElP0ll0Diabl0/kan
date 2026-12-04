import { z } from "zod";

import {
  checklistResponseSchema,
  labelSchema,
  workspaceMemberSchema,
} from "./common";

// ─── board.all ───────────────────────────────────────────────
export const boardListItemSchema = z.object({
  publicId: z.string(),
  name: z.string(),
  favorite: z.boolean(),
  lists: z.array(
    z.object({
      publicId: z.string(),
      name: z.string(),
      index: z.number(),
    }),
  ),
  labels: z.array(labelSchema),
});

// ─── Card sub-object inside board detail (byId) ─────────────
const boardCardMemberSchema = z.object({
  publicId: z.string(),
  email: z.string(),
  user: z
    .object({
      name: z.string().nullable(),
      email: z.string(),
      image: z.string().nullable(),
    })
    .nullable(),
});

const boardDetailCardSchema = z.object({
  publicId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  index: z.number(),
  cardNumber: z.number().nullable(),
  dueDate: z.date().nullable(),
  startDate: z.date().nullable(),
  completedAt: z.date().nullable(),
  isMilestone: z.boolean(),
  createdAt: z.date(),
  labels: z.array(labelSchema),
  members: z.array(boardCardMemberSchema),
  attachments: z.array(z.object({ publicId: z.string() })),
  checklists: z.array(checklistResponseSchema),
  comments: z.array(z.object({ publicId: z.string() })),
});

// ─── board.byId ──────────────────────────────────────────────
export const projectStatusSchema = z.enum([
  "on_track",
  "at_risk",
  "off_track",
  "on_hold",
  "complete",
]);

export const boardDetailSchema = z.object({
  publicId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  slug: z.string(),
  visibility: z.enum(["private", "public"]),
  isArchived: z.boolean(),
  favorite: z.boolean(),
  isProject: z.boolean(),
  projectStatus: projectStatusSchema.nullable(),
  projectStartDate: z.date().nullable(),
  projectEndDate: z.date().nullable(),
  projectOwner: z.object({ publicId: z.string() }).nullable(),
  workspace: z.object({
    publicId: z.string(),
    cardPrefix: z.string(),
    members: z.array(workspaceMemberSchema),
  }),
  labels: z.array(labelSchema),
  lists: z.array(
    z.object({
      publicId: z.string(),
      name: z.string(),
      index: z.number(),
      isDone: z.boolean(),
      cards: z.array(boardDetailCardSchema),
    }),
  ),
  allLists: z.array(
    z.object({
      publicId: z.string(),
      name: z.string(),
    }),
  ),
});

// ─── Card sub-object inside board detail (bySlug — no members) ─
const boardSlugCardSchema = z.object({
  publicId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  index: z.number(),
  dueDate: z.date().nullable(),
  startDate: z.date().nullable(),
  completedAt: z.date().nullable(),
  labels: z.array(labelSchema),
  attachments: z.array(z.object({ publicId: z.string() })),
  checklists: z.array(checklistResponseSchema),
  comments: z.array(z.object({ publicId: z.string() })),
});

// ─── board.bySlug ────────────────────────────────────────────
export const boardBySlugSchema = z.object({
  publicId: z.string(),
  name: z.string(),
  slug: z.string(),
  visibility: z.string(),
  workspace: z.object({
    publicId: z.string(),
    name: z.string(),
    slug: z.string(),
  }),
  labels: z.array(labelSchema),
  lists: z.array(
    z.object({
      publicId: z.string(),
      name: z.string(),
      index: z.number(),
      isDone: z.boolean(),
      cards: z.array(boardSlugCardSchema),
    }),
  ),
  allLists: z.array(
    z.object({
      publicId: z.string(),
      name: z.string(),
    }),
  ),
});

// ─── board.create / board.createFromSnapshot ─────────────────
export const boardCreateResponseSchema = z.object({
  publicId: z.string(),
  name: z.string(),
});

// ─── board.update ────────────────────────────────────────────
export const boardUpdateResponseSchema = z.union([
  z.object({ success: z.boolean() }),
  z.object({ publicId: z.string(), name: z.string() }),
]);

// ─── board.resources ─────────────────────────────────────────
export const boardResourceSchema = z.object({
  publicId: z.string(),
  title: z.string(),
  url: z.string(),
  createdAt: z.date(),
});

// ─── board.activity ──────────────────────────────────────────
export const boardCardLinkSchema = z.object({
  publicId: z.string(),
  type: z.enum(["blocks", "relates_to", "duplicates"]),
  sourceCardPublicId: z.string(),
  targetCardPublicId: z.string(),
});

export const boardActivityItemSchema = z.object({
  publicId: z.string(),
  type: z.string(),
  createdAt: z.date(),
  toTitle: z.string().nullable(),
  fromTitle: z.string().nullable(),
  toDueDate: z.date().nullable(),
  toStartDate: z.date().nullable(),
  linkType: z.string().nullable(),
  card: z.object({ publicId: z.string(), title: z.string() }),
  user: z
    .object({
      name: z.string().nullable(),
      email: z.string(),
      image: z.string().nullable(),
    })
    .nullable(),
  fromList: z.object({ name: z.string() }).nullable(),
  toList: z.object({ name: z.string() }).nullable(),
  label: z.object({ name: z.string() }).nullable(),
  member: z
    .object({
      publicId: z.string(),
      user: z
        .object({ name: z.string().nullable(), email: z.string() })
        .nullable(),
    })
    .nullable(),
  relatedCard: z.object({ publicId: z.string(), title: z.string() }).nullable(),
});
