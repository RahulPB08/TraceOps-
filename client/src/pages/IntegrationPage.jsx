import { useParams } from "react-router-dom";
import { ShieldCheck, Terminal, CheckCircle2, Clock } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { getProjectRequest } from "../api/projects.api.js";
import { fetchOverviewRequest } from "../api/analytics.api.js";
import { fetchSdkHealthOverviewRequest } from "../api/sdkHealth.api.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { CopyButton } from "../components/common/CopyButton.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { buildSdkSnippet, formatNumber } from "../utils/format.js";

export function IntegrationPage() {
  const { projectId } = useParams();
  const { data, loading, error, reload } = useAsyncData(async () => {
    const [project, overview, sdkHealth] = await Promise.all([
      getProjectRequest(projectId),
      fetchOverviewRequest(projectId, { range: "7d" }).catch(() => null),
      fetchSdkHealthOverviewRequest(projectId).catch(() => null)
    ]);
    return { project, overview, sdkHealth };
  }, [projectId]);

  const project = data?.project;
  const totalRequests = data?.overview?.metrics?.totalRequests || 0;
  const reportingInstances = data?.sdkHealth?.totalInstances || 0;

  const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
  const apiBaseUrl = /^https?:\/\//i.test(rawBaseUrl)
    ? rawBaseUrl
    : `${origin}${rawBaseUrl.startsWith("/") ? "" : "/"}${rawBaseUrl}`;
  const snippet = buildSdkSnippet(
    apiBaseUrl,
    project ? project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "my-express-service"
  );
  const installSnippet = `# Build tarball from TraceOps/sdk (not yet published to public npm)
cd sdk && npm pack

# Install into your Express application
npm install /path/to/traceops-sdk-0.1.0.tgz`;
  const envSnippet = `TRACEOPS_API_KEY=<paste-your-project-api-key>\nTRACEOPS_ENDPOINT=${apiBaseUrl.replace(/\/$/, "")}/ingest`;

  return (
    <AppShell
      title="SDK Integration"
      subtitle="Install @traceops/sdk and verify live telemetry from any Express backend"
    >
      {loading && <LoadingSpinner label="Loading integration guide..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && project && (
        <div className="space-y-5 max-w-4xl">
          {/* Live onboarding evidence */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-center gap-3">
              {totalRequests > 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <Clock className="w-5 h-5 text-slate-400 shrink-0" />
              )}
              <div className="text-sm">
                <p className="font-semibold text-slate-900">
                  {totalRequests > 0 ? "Telemetry received" : "Waiting for first telemetry"}
                </p>
                <p className="text-xs text-slate-500">
                  {totalRequests > 0
                    ? `${formatNumber(totalRequests)} requests observed in the last 7 days`
                    : "Send requests through a monitored service to verify ingestion"}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-center gap-3">
              {reportingInstances > 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <Clock className="w-5 h-5 text-slate-400 shrink-0" />
              )}
              <div className="text-sm">
                <p className="font-semibold text-slate-900">
                  {reportingInstances > 0
                    ? "SDK health reporting received"
                    : "Waiting for SDK health snapshot"}
                </p>
                <p className="text-xs text-slate-500">
                  {reportingInstances > 0
                    ? `${reportingInstances} tracked SDK ${reportingInstances === 1 ? "instance" : "instances"}`
                    : "Diagnostics report periodically once initialized"}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Install @traceops/sdk (Local Tarball)
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              ESM-only Node.js package (<code className="text-xs">{">=20.0.0"}</code>) with zero
              runtime dependencies and included TypeScript declarations.
            </p>
            <div className="mt-3 relative rounded-lg bg-slate-900 text-slate-100 p-4 font-mono text-xs overflow-x-auto">
              <div className="absolute top-2.5 right-2.5">
                <CopyButton text={installSnippet} label="Copy" variant="secondary" size="sm" />
              </div>
              <pre className="pr-20">{installSnippet}</pre>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              2. Configure Environment Variables
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Active key prefix for <strong>{project.name}</strong>:{" "}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                {project.apiKeyPrefix}…
              </code>
              . Raw API keys are only displayed once when created or rotated in Settings.
            </p>
            <div className="mt-3 relative rounded-lg bg-slate-900 text-slate-100 p-4 font-mono text-xs overflow-x-auto">
              <div className="absolute top-2.5 right-2.5">
                <CopyButton text={envSnippet} label="Copy" variant="secondary" size="sm" />
              </div>
              <pre className="pr-20">{envSnippet}</pre>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              3. Add the Express Monitoring Middleware
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Register{" "}
              <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">monitor.middleware</code>{" "}
              before your routes. Business requests never wait on or fail due to TraceOps backend
              availability.
            </p>
            <div className="mt-3 relative rounded-lg bg-slate-900 text-slate-100 p-4 font-mono text-xs overflow-x-auto">
              <div className="absolute top-2.5 right-2.5">
                <CopyButton text={snippet} label="Copy Code" variant="secondary" size="sm" />
              </div>
              <pre className="pr-24 leading-relaxed">{snippet}</pre>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 p-5">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Data Privacy Guarantees</span>
              </div>
              <ul className="text-sm text-slate-600 space-y-1.5 list-disc list-inside">
                <li>Never collects request or response bodies</li>
                <li>Never collects passwords, cookies, or Authorization headers</li>
                <li>Strips query parameters and normalizes route templates</li>
                <li>Drops oldest buffered events when the in-memory queue is full</li>
              </ul>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-5">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-2">
                <Terminal className="w-4 h-4 text-slate-700" />
                <span>Demo Traffic Generator</span>
              </div>
              <p className="text-sm text-slate-600 mb-2">
                Use the included demo app to generate clearly labeled synthetic demonstration
                traffic:
              </p>
              <pre className="rounded-lg bg-slate-100 text-slate-800 p-3 font-mono text-xs overflow-x-auto">
                {`npm run dev:microservices
npm run demo:traces`}
              </pre>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
