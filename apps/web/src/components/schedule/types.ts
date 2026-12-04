/** A card as the shared calendar and gantt components see it. */
export interface ScheduleItem {
  publicId: string;
  title: string;
  startDate: Date | null;
  dueDate: Date | null;
  completedAt: Date | null;
  isMilestone: boolean;
  /** Colour of the card's first label, used as a stripe. */
  colourCode: string | null;
  /** Where the card lives, e.g. its list, or "Board · List" in reports. */
  context: string;
  canEdit: boolean;
}

export interface DatePatch {
  startDate?: Date | null;
  dueDate?: Date | null;
}

export interface ScheduleLink {
  publicId: string;
  type: "blocks" | "relates_to" | "duplicates";
  sourceCardPublicId: string;
  targetCardPublicId: string;
}
