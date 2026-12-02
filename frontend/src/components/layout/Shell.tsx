import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  BookOpen,
  ChevronDown,
  Code2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Users,
  X,
} from "lucide-react";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { useState } from "react";
import { useSession } from "../../features/auth/session";
import { usePreferences } from "../../lib/preferences";
import { Button } from "../ui/button";
const nav = [
  { to: "/app", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/app/assessments", label: "Assessments", icon: BookOpen },
  { to: "/app/workspace", label: "Evaluation workspace", icon: Code2 },
  { to: "/app/history", label: "Evaluation history", icon: History },
  { to: "/app/ai-reviews", label: "AI reviews", icon: Sparkles },
];
export function Shell() {
  const { user, logout, restoring } = useSession();
  const { theme, toggle } = usePreferences();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const location = useLocation();
  if (restoring)
    return (
      <div role="status" className="standalone">
        Restoring your session…
      </div>
    );
  if (!user) return <Navigate to="/login" replace />;
  const title =
    [
      ...nav,
      { to: "/app/users", label: "User management" },
      { to: "/app/settings", label: "Settings" },
    ]
      .filter((n) =>
        n.to === "/app"
          ? location.pathname === n.to
          : location.pathname.startsWith(n.to),
      )
      .at(-1)?.label || "Evaluation details";
  return (
    <div className={`app-shell ${compact ? "compact" : ""}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {open && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <Link className="brand" to="/app">
          <Terminal /> APIForge<span>LAB</span>
        </Link>
        <button
          className="mobile-close"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        >
          <X />
        </button>
        <div className="workspace-label">
          <span className="workspace-icon">AF</span>
          <div>
            Evaluation lab<small>Personal workspace</small>
          </div>
        </div>
        <small className="nav-label">WORKSPACE</small>
        <nav aria-label="Main navigation">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              title={n.label}
              end={n.end}
              onClick={() => setOpen(false)}
            >
              <n.icon size={18} />
              {n.label}
            </NavLink>
          ))}
          {user.role === "admin" && (
            <NavLink to="/app/users" onClick={() => setOpen(false)}>
              <Users size={18} />
              User management
            </NavLink>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="lab-note">
            <ShieldCheck size={18} />
            <strong>Safe by design</strong>
            <p>
              Submissions are analyzed,
              <br />
              never executed by the API.
            </p>
          </div>
          <NavLink to="/app/settings" onClick={() => setOpen(false)}>
            <Settings size={17} />
            Settings
          </NavLink>
          <a href="/docs" target="_blank" rel="noreferrer">
            <Code2 size={17} />
            API documentation ↗
          </a>
          <span className="version">
            <span className="status-dot" />
            APIForge · v0.3
          </span>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <div className="row">
            <Button
              variant="ghost"
              className="mobile-menu"
              aria-label="Open navigation"
              onClick={() => setOpen(true)}
            >
              <Menu size={20} />
            </Button>
            <Button
              variant="ghost"
              className="desktop-collapse"
              aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setCompact(!compact)}
            >
              {compact ? (
                <PanelLeftOpen size={18} />
              ) : (
                <PanelLeftClose size={18} />
              )}
            </Button>
            <span className="muted">Workspace</span>
            <span className="muted">/</span>
            <strong>{title}</strong>
          </div>
          <div className="row">
            <Button
              variant="ghost"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              onClick={toggle}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </Button>
            <Dropdown.Root>
              <Dropdown.Trigger asChild>
                <button className="profile-trigger">
                  <span className="avatar">
                    {user.email.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="profile-text">
                    {user.email.split("@")[0]}
                    <small>{user.role}</small>
                  </span>
                  <ChevronDown size={14} />
                </button>
              </Dropdown.Trigger>
              <Dropdown.Portal>
                <Dropdown.Content
                  className="dropdown"
                  align="end"
                  sideOffset={10}
                >
                  <Dropdown.Label>{user.email}</Dropdown.Label>
                  <Dropdown.Item asChild>
                    <Link to="/app/settings">Profile and preferences</Link>
                  </Dropdown.Item>
                  <Dropdown.Item onSelect={logout}>
                    <LogOut size={15} /> Sign out
                  </Dropdown.Item>
                </Dropdown.Content>
              </Dropdown.Portal>
            </Dropdown.Root>
          </div>
        </header>
        <main id="main" className="page-content">
          <Outlet />
        </main>
        <footer className="app-footer">
          <span>APIForge · Build. Assess. Evaluate. Improve.</span>
          <Link to="/app/settings">
            <Activity size={13} /> Connection & preferences
          </Link>
        </footer>
      </div>
    </div>
  );
}
export function AdminOnly() {
  const { user } = useSession();
  return user?.role === "admin" ? (
    <Outlet />
  ) : (
    <Navigate to="/unauthorized" replace />
  );
}
