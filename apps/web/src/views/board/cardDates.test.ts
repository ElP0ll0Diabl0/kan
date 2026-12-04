import { describe, expect, it } from "vitest";

import { cardSpan, daysToMoveOnto, shiftCardDates } from "./cardDates";

const d = (iso: string) => new Date(iso);

describe("cardSpan", () => {
  it("spans start through due, at day granularity", () => {
    expect(
      cardSpan({
        startDate: d("2026-12-01T15:00:00"),
        dueDate: d("2026-12-04T09:00:00"),
      }),
    ).toEqual({
      start: d("2026-12-01T00:00:00"),
      end: d("2026-12-04T00:00:00"),
    });
  });

  it("treats a single date as a one-day span", () => {
    const span = cardSpan({
      startDate: null,
      dueDate: d("2026-12-04T09:00:00"),
    });
    expect(span?.start).toEqual(span?.end);
  });

  it("returns null for undated cards", () => {
    expect(cardSpan({ startDate: null, dueDate: null })).toBeNull();
  });
});

describe("shiftCardDates", () => {
  const ranged = {
    startDate: d("2026-12-01T10:00:00"),
    dueDate: d("2026-12-04T17:30:00"),
  };

  it("moves both edges and keeps the time of day", () => {
    expect(shiftCardDates(ranged, 2, 2)).toEqual({
      startDate: d("2026-12-03T10:00:00"),
      dueDate: d("2026-12-06T17:30:00"),
    });
  });

  it("only returns the edge that changes when resizing", () => {
    expect(shiftCardDates(ranged, 0, -1)).toEqual({
      dueDate: d("2026-12-03T17:30:00"),
    });
  });

  it("moves the existing date of a single-date card", () => {
    expect(
      shiftCardDates(
        { startDate: null, dueDate: d("2026-12-04T09:00:00") },
        3,
        3,
      ),
    ).toEqual({ dueDate: d("2026-12-07T09:00:00") });
  });

  it("turns a single-date card into a range when an edge is stretched", () => {
    expect(
      shiftCardDates(
        { startDate: null, dueDate: d("2026-12-04T09:00:00") },
        0,
        2,
      ),
    ).toEqual({
      startDate: d("2026-12-04T09:00:00"),
      dueDate: d("2026-12-06T09:00:00"),
    });
  });
});

describe("daysToMoveOnto", () => {
  it("measures from the due date, else the start date", () => {
    expect(
      daysToMoveOnto(
        {
          startDate: d("2026-12-01T10:00:00"),
          dueDate: d("2026-12-04T17:00:00"),
        },
        d("2026-12-10T00:00:00"),
      ),
    ).toBe(6);
    expect(
      daysToMoveOnto(
        { startDate: d("2026-12-01T10:00:00"), dueDate: null },
        d("2026-11-30T00:00:00"),
      ),
    ).toBe(-1);
  });
});
