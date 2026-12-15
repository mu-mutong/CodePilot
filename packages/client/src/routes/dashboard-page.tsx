import React from "react";

import { AdminDashboard } from "../components/admin-dashboard";
import { Layout } from "../components/layout";

export const DashboardPage = () => {
    return (
        <Layout>
            <AdminDashboard />
        </Layout>
    );
};
