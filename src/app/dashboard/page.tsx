"use client";

import { DashboardView } from "@/components/dashboard/dashboard-view";
import { HomeFrame, HomeSkeleton } from "@/components/dashboard/home-frame";
import { useRequireAccount } from "@/components/dashboard/use-require-account";

export default function DashboardPage() {
  const ready = useRequireAccount("/dashboard");

  if (!ready) {
    return (
      <HomeFrame>
        <HomeSkeleton />
      </HomeFrame>
    );
  }

  return <DashboardView />;
}
