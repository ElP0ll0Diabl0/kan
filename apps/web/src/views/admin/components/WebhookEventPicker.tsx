import { t } from "@lingui/core/macro";

import type { WebhookEvent } from "@kan/db/schema";
import { webhookEvents } from "@kan/db/schema";

const SUBJECTS = [
  "label",
  "member",
  "comment",
  "checklist",
  "attachment",
  "link",
  "milestone",
] as const;
type Group = "lifecycle" | "fields" | (typeof SUBJECTS)[number];

/** card.created → lifecycle, card.updated.title → fields, card.updated.label.added → label. */
const groupOf = (event: string): Group => {
  const [, kind, subject] = event.split(".");
  if (kind !== "updated" || !subject) return "lifecycle";
  return (SUBJECTS as readonly string[]).includes(subject)
    ? (subject as Group)
    : "fields";
};

const groupLabels = (): Record<Group, string> => ({
  lifecycle: t`Card lifecycle`,
  fields: t`Card fields`,
  label: t`Labels`,
  member: t`Members`,
  comment: t`Comments`,
  checklist: t`Checklists`,
  attachment: t`Attachments`,
  link: t`Dependencies & links`,
  milestone: t`Milestones`,
});

const GROUPS = webhookEvents.reduce<[Group, WebhookEvent[]][]>(
  (groups, event) => {
    const key = groupOf(event);
    const group = groups.find(([k]) => k === key);
    if (group) group[1].push(event);
    else groups.push([key, [event]]);
    return groups;
  },
  [],
);

/** Event checklist grouped by what changed, with select-all per group. */
export function WebhookEventPicker({
  value,
  onChange,
}: {
  value: WebhookEvent[];
  onChange: (events: WebhookEvent[]) => void;
}) {
  const labels = groupLabels();
  const selected = new Set(value);
  const setMany = (events: WebhookEvent[], on: boolean) => {
    const next = new Set(selected);
    for (const event of events) {
      if (on) next.add(event);
      else next.delete(event);
    }
    // Keep the canonical order so saved lists are stable.
    onChange(webhookEvents.filter((event) => next.has(event)));
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="text-light-900 dark:text-dark-900">
          {t`${value.length} of ${webhookEvents.length} events`}
        </span>
        <span className="space-x-3">
          <button
            type="button"
            className="text-light-1000 hover:underline dark:text-dark-1000"
            onClick={() => setMany([...webhookEvents], true)}
          >
            {t`Select all`}
          </button>
          <button
            type="button"
            className="text-light-1000 hover:underline dark:text-dark-1000"
            onClick={() => setMany([...webhookEvents], false)}
          >
            {t`Clear`}
          </button>
        </span>
      </div>
      <div className="grid max-h-72 gap-3 overflow-y-auto rounded-md p-3 ring-1 ring-light-300 dark:ring-dark-300 sm:grid-cols-2">
        {GROUPS.map(([key, events]) => {
          const all = events.every((event) => selected.has(event));
          const some = events.some((event) => selected.has(event));
          return (
            <fieldset key={key}>
              <legend className="sr-only">{labels[key]}</legend>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-light-1000 dark:text-dark-1000">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = some && !all;
                  }}
                  onChange={() => setMany(events, !all)}
                  className="h-4 w-4 rounded border-light-400 dark:border-dark-400"
                />
                {labels[key]}
              </label>
              <div className="ml-6 mt-1 space-y-1">
                {events.map((event) => (
                  <label
                    key={event}
                    className="flex cursor-pointer items-center gap-2"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(event)}
                      onChange={(e) => setMany([event], e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-light-400 dark:border-dark-400"
                    />
                    <code className="text-[11px] text-light-900 dark:text-dark-900">
                      {event}
                    </code>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
