import { z } from "zod";

import { boardCardLinkSchema, projectStatusSchema } from "./board";

const reportPersonSchema = z.object({
  publicId: z.string(),
  name: z.string().nullable(),
  email: z.string(),
  image: z.string().nullable(),
});

export const reportBoardSchema = z.object({
  publicId: z.string(),
  name: z.string(),
  isProject: z.boolean(),
  projectStatus: projectStatusSchema.nullable(),
  projectStartDate: z.date().nullable(),
  projectEndDate: z.date().nullable(),
  projectOwner: reportPersonSchema.nullable(),
  cardCount: z.number(),
  completedCount: z.number(),
  canEditCards: z.boolean(),
});

export const reportCardSchema = z.object({
  publicId: z.string(),
  title: z.string(),
  startDate: z.date().nullable(),
  dueDate: z.date().nullable(),
  completedAt: z.date().nullable(),
  isMilestone: z.boolean(),
  boardPublicId: z.string(),
  listName: z.string(),
  colourCode: z.string().nullable(),
  members: z.array(reportPersonSchema),
});

export const workspaceReportSchema = z.object({
  boards: z.array(reportBoardSchema),
  cards: z.array(reportCardSchema),
  links: z.array(boardCardLinkSchema),
  truncated: z.boolean(),
});
