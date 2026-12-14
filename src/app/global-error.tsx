"use client";

import CrashScreen from "@/components/crash-screen";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body>
        <CrashScreen error={error} />
      </body>
    </html>
  );
}
