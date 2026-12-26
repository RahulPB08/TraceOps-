import { useState, useEffect } from "react";
import { NavLink, useNavigate, useParams, Link } from "react-router-dom";
import {
  Activity,
  LayoutDashboard,
  ListFilter,
  Gauge,
  AlertOctagon,
  Code2,
  Settings,
  FolderKanban,
  GitBranch,
  Network,
  ShieldAlert,
  BellRing,
  HeartPulse,
  Radio,
  Webhook,
  LogOut,
  Menu,
  X
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { listProjectsRequest } from "../../api/projects.api.js";
import { LiveStatusIndicator } from "../realtime/LiveStatusIndicator.jsx";

export function AppShell({ children, title, subtitle, actions }) {
  const { projectId } = useParams();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!projectId) {
      return undefined;
    }

    let active = true;
    listProjectsRequest()
      .then((list) => {
        if (active) setProjects(list);
      })
      .catch(() => {
        // Project switcher is supplementary; pages handle their own fetch errors.
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => {
    const onProjectUpdated = (event) => {
      const updated = event?.detail;
      if (!updated?.id) return;
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
    };
    window.addEventListener("traceops:project-updated", onProjectUpdated);
    return () => window.removeEventListener("traceops:project-updated", onProjectUpdated);
  }, []);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      isActive
        ? "bg-slate-900 text-white"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    }`;

  const projectNav = projectId
    ? [
        { to: `/projects/${projectId}/dashboard`, label: "Dashboard", icon: LayoutDashboard },
        { to: `/projects/${projectId}/requests`, label: "Requests", icon: ListFilter },
        { to: `/projects/${projectId}/traces`, label: "Traces", icon: GitBranch },
        { to: `/projects/${projectId}/dependencies`, label: "Service Map", icon: Network },
        { to: `/projects/${projectId}/endpoints`, label: "Endpoints", icon: Gauge },
        { to: `/projects/${projectId}/errors`, label: "Errors", icon: AlertOctagon },
        { to: `/projects/${projectId}/incidents`, label: "Incidents", icon: ShieldAlert },
        { to: `/projects/${projectId}/alert-rules`, label: "Alert Rules", icon: BellRing },
        { to: `/projects/${projectId}/sdk-health`, label: "SDK Health", icon: HeartPulse },
        { to: `/projects/${projectId}/uptime`, label: "Uptime", icon: Radio },
        { to: `/projects/${projectId}/notifications`, label: "Notifications", icon: Webhook },
        { to: `/projects/${projectId}/integration`, label: "Integration", icon: Code2 },
        { to: `/projects/${projectId}/settings`, label: "Settings", icon: Settings }
      ]
    : [];

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 h-16 border-b border-slate-200">
        <Link to="/projects" className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-slate-900 text-white">
            <Activity className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-semibold text-slate-900 tracking-tight">TraceOps</span>
        </Link>
        <button
          type="button"
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div>
          <NavLink to="/projects" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
            <FolderKanban className="w-4 h-4" aria-hidden="true" />
            <span>Projects</span>
          </NavLink>
        </div>

        {projects.length > 0 && projectId && (
          <div>
            <label
              htmlFor="project-switcher"
              className="block px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400"
            >
              Active Project
            </label>
            <select
              id="project-switcher"
              value={projectId}
              onChange={(e) => {
                setMobileOpen(false);
                navigate(`/projects/${e.target.value}/dashboard`);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {projectNav.length > 0 && (
          <nav aria-label="Project navigation" className="space-y-1">
            <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Monitoring
            </p>
            {projectNav.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={navLinkClass}
                onClick={() => setMobileOpen(false)}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900 truncate">{user?.name || "User"}</p>
            <p className="text-xs text-slate-500 truncate">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            title="Log out"
            aria-label="Log out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-64 bg-white h-full border-r border-slate-200 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="lg:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                {title}
              </h1>
              {subtitle && <p className="text-xs text-slate-500 truncate">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {projectId && <LiveStatusIndicator />}
            {actions}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
