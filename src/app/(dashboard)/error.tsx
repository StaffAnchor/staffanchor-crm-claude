"use client";

import CrashScreen from "@/components/crash-screen";

export default function DashboardError({ error }: { error: Error & { digest?: string } }) {
  return <CrashScreen error={error} />;
}
