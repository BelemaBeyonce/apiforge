import { useQuery } from "@tanstack/react-query";
import { useSession } from "../features/auth/session";
import { usePreferences } from "../lib/preferences";
import { api } from "../services/api";
import { Badge, ErrorState, PageTitle } from "../components/shared";
import { Button } from "../components/ui/button";
export function SettingsPage() {
  const { user, logout } = useSession();
  const { theme, toggle, fontSize, setFontSize } = usePreferences();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => api<{ status: string }>("/ready", { signal }),
  });
  return (
    <>
      <PageTitle
        eyebrow="YOUR WORKSPACE"
        title="Settings & profile"
        description="A few useful preferences. No hidden account changes."
      />
      <div className="settings-grid">
        <section className="panel padded">
          <h2>Account</h2>
          <dl>
            <dt>Email</dt>
            <dd>{user?.email}</dd>
            <dt>User ID</dt>
            <dd>#{user?.id}</dd>
            <dt>Role</dt>
            <dd>
              <Badge>{user?.role}</Badge>
            </dd>
            <dt>Status</dt>
            <dd>{user?.is_active ? "Active" : "Inactive"}</dd>
          </dl>
          <p className="muted">
            Profile edits and password reset are not supported by the current
            API. Contact your administrator for role or activation changes.
          </p>
        </section>
        <section className="panel padded stack">
          <h2>Appearance & editor</h2>
          <div className="row between">
            <div>
              <strong>Theme</strong>
              <p className="muted">Currently {theme}</p>
            </div>
            <Button variant="outline" onClick={toggle}>
              Use {theme === "dark" ? "light" : "dark"} theme
            </Button>
          </div>
          <label>
            Editor font size
            <select
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
            >
              {[12, 14, 16, 18, 20, 24].map((n) => (
                <option key={n} value={n}>
                  {n}px
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            Only non-sensitive display preferences are saved locally.
            Submissions and credentials are not stored in browser storage.
          </p>
        </section>
        <section className="panel padded">
          <h2>API connectivity</h2>
          <p className="mono">{import.meta.env.VITE_API_BASE || "/api/v1"}</p>
          <Badge>
            {health.isPending
              ? "Checking…"
              : health.error
                ? "Not ready"
                : "Ready"}
          </Badge>
          {health.error && <ErrorState error={health.error} />}
          <div className="row">
            <Button
              variant="outline"
              disabled={health.isFetching}
              onClick={() => void health.refetch()}
            >
              Check again
            </Button>
            <a href="/docs" target="_blank" rel="noreferrer">
              Open API documentation ↗
            </a>
          </div>
        </section>
        <section className="panel padded">
          <h2>Session management</h2>
          <p className="muted">
            The access token lives only in memory. Reloading or signing out
            clears the local session. Tokens already issued by the backend
            remain valid until expiry or administrative revocation.
          </p>
          <Button variant="outline" onClick={logout}>
            Sign out of this workspace
          </Button>
        </section>
      </div>
    </>
  );
}
