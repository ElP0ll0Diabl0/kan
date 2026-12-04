import type { NextPageWithLayout } from "~/pages/_app";
import { AdminLayout } from "~/components/AdminLayout";
import { getDashboardLayout } from "~/components/Dashboard";
import { ApiKeys } from "~/views/admin/ApiKeys";
import { AdminGuard } from "~/views/admin/components/AdminGuard";

const AdminApiKeysPage: NextPageWithLayout = () => {
  return (
    <AdminGuard>
      <AdminLayout currentTab="apiKeys">
        <ApiKeys />
      </AdminLayout>
    </AdminGuard>
  );
};

AdminApiKeysPage.getLayout = (page) => getDashboardLayout(page);

export default AdminApiKeysPage;
