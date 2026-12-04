import type { NextPageWithLayout } from "~/pages/_app";
import { AccountLayout } from "~/components/AccountLayout";
import { getDashboardLayout } from "~/components/Dashboard";
import IntegrationsSettings from "~/views/settings/IntegrationsSettings";

const AccountIntegrationsPage: NextPageWithLayout = () => {
  return (
    <AccountLayout currentTab="integrations">
      <IntegrationsSettings />
    </AccountLayout>
  );
};

AccountIntegrationsPage.getLayout = (page) => getDashboardLayout(page);

export default AccountIntegrationsPage;
