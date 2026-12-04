import Link from "next/link";
import { t } from "@lingui/core/macro";
import { useState } from "react";
import { HiOutlinePlusSmall, HiOutlineXMark } from "react-icons/hi2";

import type { WebhookEvent } from "@kan/db/schema";
import { webhookEvents } from "@kan/db/schema";

import type { RouterOutputs } from "~/utils/api";
import Button from "~/components/Button";
import Input from "~/components/Input";
import LoadingSpinner from "~/components/LoadingSpinner";
import Modal from "~/components/modal";
import { PageHead } from "~/components/PageHead";
import Toggle from "~/components/Toggle";
import { usePopup } from "~/providers/popup";
import { api } from "~/utils/api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { WebhookEventPicker } from "./components/WebhookEventPicker";

type AdminWebhook = RouterOutputs["admin"]["webhooks"]["list"][number];

const th =
  "px-3 py-3 text-left text-sm font-semibold text-light-900 dark:text-dark-900";
const td = "px-3 py-3 text-sm text-light-1000 dark:text-dark-1000";

export function Webhooks() {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const { data, isLoading } = api.admin.webhooks.list.useQuery();
  const [editing, setEditing] = useState<AdminWebhook | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminWebhook | null>(null);

  const onError = (header: string) => (error: { message: string }) =>
    showPopup({ header, message: error.message, icon: "error" });

  const setActive = api.admin.webhooks.update.useMutation({
    onMutate: async ({ webhookPublicId, active }) => {
      await utils.admin.webhooks.list.cancel();
      const previous = utils.admin.webhooks.list.getData();
      utils.admin.webhooks.list.setData(undefined, (old) =>
        old?.map((webhook) =>
          webhook.publicId === webhookPublicId
            ? { ...webhook, active: active ?? webhook.active }
            : webhook,
        ),
      );
      return { previous };
    },
    onError: (error, _input, context) => {
      utils.admin.webhooks.list.setData(undefined, context?.previous);
      onError(t`Unable to update webhook`)(error);
    },
    onSettled: () => utils.admin.webhooks.list.invalidate(),
  });
  const remove = api.admin.webhooks.delete.useMutation({
    onSuccess: async () => {
      await utils.admin.webhooks.list.invalidate();
      setDeleting(null);
    },
    onError: onError(t`Unable to delete webhook`),
  });

  const global = data?.filter((webhook) => webhook.isGlobal) ?? [];
  const perWorkspace = data?.filter((webhook) => !webhook.isGlobal) ?? [];

  const activeToggle = (webhook: AdminWebhook) => (
    <Toggle
      label={t`Active`}
      showLabel={false}
      isChecked={webhook.active}
      onChange={() =>
        setActive.mutate({
          webhookPublicId: webhook.publicId,
          active: !webhook.active,
        })
      }
    />
  );
  const eventSummary = (webhook: AdminWebhook) =>
    webhook.events.length === webhookEvents.length
      ? t`All events`
      : t`${webhook.events.length} events`;

  if (isLoading)
    return (
      <div className="flex h-40 items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );

  return (
    <>
      <PageHead title={t`Admin | Webhooks`} />

      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-dark-1000">
            {t`Global webhooks`}
          </h2>
          <p className="mt-1 text-xs text-light-900 dark:text-dark-900">
            {t`Receive events from every workspace, for example to feed an audit log or SIEM. Payloads include the workspace each event came from. Workspace admins can't see or change these.`}
          </p>
        </div>
        <Button
          iconLeft={<HiOutlinePlusSmall className="h-4 w-4" />}
          onClick={() => setEditing("new")}
        >
          {t`New global webhook`}
        </Button>
      </div>

      <div className="mb-10 overflow-x-auto shadow ring-1 ring-black ring-opacity-5 sm:rounded-lg">
        <table className="min-w-full divide-y divide-light-600 dark:divide-dark-600">
          <thead className="bg-light-300 dark:bg-dark-200">
            <tr>
              <th className={`${th} pl-4`}>{t`Name`}</th>
              <th className={th}>{t`URL`}</th>
              <th className={th}>{t`Events`}</th>
              <th className={th}>{t`Active`}</th>
              <th className={`${th} text-right`}>{t`Actions`}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-600 bg-light-50 dark:divide-dark-600 dark:bg-dark-100">
            {global.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-sm text-light-900 dark:text-dark-900"
                >
                  {t`No global webhooks`}
                </td>
              </tr>
            )}
            {global.map((webhook) => (
              <tr key={webhook.publicId}>
                <td className={`${td} pl-4 font-medium`}>{webhook.name}</td>
                <td className={`${td} max-w-[240px] truncate`}>
                  <span title={webhook.url}>{webhook.url}</span>
                </td>
                <td className={td}>{eventSummary(webhook)}</td>
                <td className={td}>{activeToggle(webhook)}</td>
                <td className={`${td} space-x-3 whitespace-nowrap text-right`}>
                  <button
                    type="button"
                    onClick={() => setEditing(webhook)}
                    className="text-light-900 hover:text-neutral-900 dark:text-dark-900 dark:hover:text-dark-1000"
                  >
                    {t`Edit`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(webhook)}
                    className="text-light-900 hover:text-neutral-900 dark:text-dark-900 dark:hover:text-dark-1000"
                  >
                    {t`Delete`}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="text-sm font-semibold text-neutral-900 dark:text-dark-1000">
        {t`Workspace webhooks`}
      </h2>
      <p className="mb-4 mt-1 text-xs text-light-900 dark:text-dark-900">
        {t`Webhooks set up by workspace admins. You can pause or remove any of them here.`}
      </p>
      <div className="overflow-x-auto shadow ring-1 ring-black ring-opacity-5 sm:rounded-lg">
        <table className="min-w-full divide-y divide-light-600 dark:divide-dark-600">
          <thead className="bg-light-300 dark:bg-dark-200">
            <tr>
              <th className={`${th} pl-4`}>{t`Name`}</th>
              <th className={th}>{t`Workspace`}</th>
              <th className={th}>{t`URL`}</th>
              <th className={th}>{t`Events`}</th>
              <th className={th}>{t`Created by`}</th>
              <th className={th}>{t`Active`}</th>
              <th className={`${th} text-right`}>{t`Actions`}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-600 bg-light-50 dark:divide-dark-600 dark:bg-dark-100">
            {perWorkspace.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-sm text-light-900 dark:text-dark-900"
                >
                  {t`No workspace webhooks`}
                </td>
              </tr>
            )}
            {perWorkspace.map((webhook) => (
              <tr key={webhook.publicId}>
                <td className={`${td} pl-4 font-medium`}>{webhook.name}</td>
                <td className={td}>
                  {webhook.workspace && (
                    <Link
                      href={`/admin/workspaces/${webhook.workspace.publicId}`}
                      className="hover:underline"
                    >
                      {webhook.workspace.name}
                    </Link>
                  )}
                </td>
                <td className={`${td} max-w-[200px] truncate`}>
                  <span title={webhook.url}>{webhook.url}</span>
                </td>
                <td className={td}>{eventSummary(webhook)}</td>
                <td className={`${td} text-light-900 dark:text-dark-900`}>
                  {webhook.createdBy?.name ?? webhook.createdBy?.email ?? "—"}
                </td>
                <td className={td}>{activeToggle(webhook)}</td>
                <td className={`${td} text-right`}>
                  <button
                    type="button"
                    onClick={() => setDeleting(webhook)}
                    className="text-light-900 hover:text-neutral-900 dark:text-dark-900 dark:hover:text-dark-1000"
                  >
                    {t`Delete`}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <GlobalWebhookModal
          webhook={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          isOpen
          title={t`Delete ${deleting.name}?`}
          message={
            deleting.workspace
              ? t`${deleting.workspace.name} will stop receiving these events. Its admins will see the webhook disappear from their settings.`
              : t`This endpoint will stop receiving events from all workspaces.`
          }
          confirmLabel={t`Delete`}
          isLoading={remove.isPending}
          onConfirm={() =>
            remove.mutate({ webhookPublicId: deleting.publicId })
          }
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function GlobalWebhookModal({
  webhook,
  onClose,
}: {
  webhook: AdminWebhook | null;
  onClose: () => void;
}) {
  const { showPopup } = usePopup();
  const utils = api.useUtils();
  const [name, setName] = useState(webhook?.name ?? "");
  const [url, setUrl] = useState(webhook?.url ?? "");
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(
    (webhook?.events as WebhookEvent[] | undefined) ?? [...webhookEvents],
  );

  const onSuccess = async () => {
    await utils.admin.webhooks.list.invalidate();
    showPopup({
      header: webhook ? t`Webhook updated` : t`Webhook created`,
      message: webhook
        ? t`Your changes have been saved.`
        : t`Events from every workspace will be sent to this URL.`,
      icon: "success",
    });
    onClose();
  };
  const onError = (error: { message: string }) =>
    showPopup({
      header: t`Unable to save webhook`,
      message: error.message,
      icon: "error",
    });
  const create = api.admin.webhooks.createGlobal.useMutation({
    onSuccess,
    onError,
  });
  const update = api.admin.webhooks.update.useMutation({ onSuccess, onError });

  const save = () => {
    const input = {
      name: name.trim(),
      url: url.trim(),
      secret: secret || undefined,
      events,
    };
    if (webhook) update.mutate({ webhookPublicId: webhook.publicId, ...input });
    else create.mutate(input);
  };

  return (
    <Modal modalSize="md" isVisible closeOnClickOutside={false}>
      <div className="max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between pb-4">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-dark-1000">
            {webhook ? t`Edit global webhook` : t`New global webhook`}
          </h2>
          <button
            type="button"
            aria-label={t`Close`}
            onClick={onClose}
            className="rounded p-1 hover:bg-light-300 dark:hover:bg-dark-300"
          >
            <HiOutlineXMark className="h-[18px] w-[18px] text-light-900 dark:text-dark-900" />
          </button>
        </div>
        <div className="space-y-4">
          <div>
            <label
              htmlFor="webhook-name"
              className="mb-1 block text-sm font-medium text-light-900 dark:text-dark-900"
            >
              {t`Name`}
            </label>
            <Input
              id="webhook-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t`Audit log`}
            />
          </div>
          <div>
            <label
              htmlFor="webhook-url"
              className="mb-1 block text-sm font-medium text-light-900 dark:text-dark-900"
            >
              {t`URL`}
            </label>
            <Input
              id="webhook-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/webhook"
            />
          </div>
          <div>
            <label
              htmlFor="webhook-secret"
              className="mb-1 block text-sm font-medium text-light-900 dark:text-dark-900"
            >
              {t`Secret (optional)`}
            </label>
            <Input
              id="webhook-secret"
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={
                webhook
                  ? t`Enter new secret to update`
                  : t`HMAC secret for signature verification`
              }
            />
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-light-900 dark:text-dark-900">
              {t`Events`}
            </p>
            <WebhookEventPicker value={events} onChange={setEvents} />
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button
            onClick={save}
            disabled={!name.trim() || !url.trim() || events.length === 0}
            isLoading={create.isPending || update.isPending}
          >
            {webhook ? t`Save changes` : t`Create webhook`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
