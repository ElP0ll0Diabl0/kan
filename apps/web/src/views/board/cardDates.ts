import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";

interface DatedCard {
  startDate: Date | null;
  dueDate: Date | null;
}

/**
 * The calendar days a card occupies: start date through due date. A card with
 * only one of the two occupies that single day; a card with neither has no span.
 */
export const cardSpan = (
  card: DatedCard,
): { start: Date; end: Date } | null => {
  const first = card.startDate ?? card.dueDate;
  const last = card.dueDate ?? card.startDate;
  if (!first || !last) return null;
  const start = startOfDay(first);
  const end = startOfDay(last);
  return start <= end ? { start, end } : { start: end, end: start };
};

/**
 * Shifts a card's dates by whole days, keeping their time of day, and
 * optionally moves only one edge. Returns just the fields that change.
 */
export const shiftCardDates = (
  card: DatedCard,
  startDelta: number,
  endDelta: number,
): { startDate?: Date; dueDate?: Date } => {
  const patch: { startDate?: Date; dueDate?: Date } = {};

  if (card.startDate && card.dueDate) {
    if (startDelta) patch.startDate = addDays(card.startDate, startDelta);
    if (endDelta) patch.dueDate = addDays(card.dueDate, endDelta);
    return patch;
  }

  // Single-date card: moving shifts that date; stretching an edge adds the
  // missing one so the card becomes a range.
  const only = (card.dueDate ?? card.startDate)!;
  if (startDelta === endDelta) {
    if (card.dueDate) patch.dueDate = addDays(only, endDelta);
    else patch.startDate = addDays(only, startDelta);
    return patch;
  }
  patch.startDate = addDays(only, startDelta);
  patch.dueDate = addDays(only, endDelta);
  return patch;
};

/** Days from `card`'s anchor (due date, else start date) to `day`. */
export const daysToMoveOnto = (card: DatedCard, day: Date) => {
  const anchor = card.dueDate ?? card.startDate;
  return anchor ? differenceInCalendarDays(day, anchor) : 0;
};
