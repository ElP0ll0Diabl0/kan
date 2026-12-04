import type { NextPageWithLayout } from "~/pages/_app";
import { AccountLayout } from "~/components/AccountLayout";
import { getDashboardLayout } from "~/components/Dashboard";
import AccountSettings from "~/views/settings/AccountSettings";

const AccountPage: NextPageWithLayout = () => {
  return (
    <AccountLayout currentTab="profile">
      <AccountSettings />
    </AccountLayout>
  );
};

AccountPage.getLayout = (page) => getDashboardLayout(page);

export default AccountPage;
