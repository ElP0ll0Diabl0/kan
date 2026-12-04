import type { NextPageWithLayout } from "~/pages/_app";
import { AdminLayout } from "~/components/AdminLayout";
import { getDashboardLayout } from "~/components/Dashboard";
import { AdminGuard } from "~/views/admin/components/AdminGuard";
import { Webhooks } from "~/views/admin/Webhooks";

const AdminWebhooksPage: NextPageWithLayout = () => {
  return (
    <AdminGuard>
      <AdminLayout currentTab="webhooks">
        <Webhooks />
      </AdminLayout>
    </AdminGuard>
  );
};

AdminWebhooksPage.getLayout = (page) => getDashboardLayout(page);

export default AdminWebhooksPage;
