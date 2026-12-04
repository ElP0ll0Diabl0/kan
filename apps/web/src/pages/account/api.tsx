import type { NextPageWithLayout } from "~/pages/_app";
import { AccountLayout } from "~/components/AccountLayout";
import { getDashboardLayout } from "~/components/Dashboard";
import ApiSettings from "~/views/settings/ApiSettings";

const AccountApiPage: NextPageWithLayout = () => {
  return (
    <AccountLayout currentTab="api">
      <ApiSettings />
    </AccountLayout>
  );
};

AccountApiPage.getLayout = (page) => getDashboardLayout(page);

export default AccountApiPage;
