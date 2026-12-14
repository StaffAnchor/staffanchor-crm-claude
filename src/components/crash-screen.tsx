"use client";

import { useEffect } from "react";

// Shown instead of the browser's blank "This page couldn't load". It records why, and reloads once by itself when the
// cause is a tab left open across a new release.
export default function CrashScreen({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    void fetch("/api/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: window.location.pathname, message: `${error.name}: ${error.message}`, digest: error.digest, stack: error.stack }),
      keepalive: true,
    }).catch(() => {});
    const stale = /ChunkLoadError|Loading chunk|dynamically imported module|Failed to find Server Action/i.test(`${error.name} ${error.message}`);
    try {
      const last = Number(sessionStorage.getItem("crash-reload") ?? 0);
      if (stale && Date.now() - last > 60_000) {
        sessionStorage.setItem("crash-reload", String(Date.now()));
        window.location.reload();
      }
    } catch {}
  }, [error]);

  return (
    <div style={{ maxWidth: 420, margin: "15vh auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>This page hit a problem</h2>
      <p style={{ fontSize: 14, color: "#64748b", marginBottom: 16 }}>What you saved is usually kept. Reload to carry on. We have recorded what went wrong.</p>
      <button type="button" onClick={() => window.location.reload()} style={{ background: "#0d9488", color: "#fff", border: 0, borderRadius: 8, padding: "8px 16px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Reload</button>
    </div>
  );
}
