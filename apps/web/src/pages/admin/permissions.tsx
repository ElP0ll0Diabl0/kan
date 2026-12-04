import type { NextPageWithLayout } from "~/pages/_app";
import { AdminLayout } from "~/components/AdminLayout";
import { getDashboardLayout } from "~/components/Dashboard";
import { AdminGuard } from "~/views/admin/components/AdminGuard";
import { Permissions } from "~/views/admin/Permissions";

const AdminPermissionsPage: NextPageWithLayout = () => {
  return (
    <AdminGuard>
      <AdminLayout currentTab="permissions">
        <Permissions />
      </AdminLayout>
    </AdminGuard>
  );
};

AdminPermissionsPage.getLayout = (page) => getDashboardLayout(page);

export default AdminPermissionsPage;
