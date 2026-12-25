import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, ArrowRight, KeyRound, FolderKanban } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { listProjectsRequest, createProjectRequest } from "../api/projects.api.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { Button } from "../components/common/Button.jsx";
import { Input } from "../components/common/Input.jsx";
import { Modal } from "../components/common/Modal.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { CopyButton } from "../components/common/CopyButton.jsx";
import { formatDateTime } from "../utils/format.js";

export function ProjectsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { data: projects, loading, error, reload } = useAsyncData(listProjectsRequest, []);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");
  const [creating, setCreating] = useState(false);

  const [createdKeyInfo, setCreatedKeyInfo] = useState(null);

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError("");
    setCreating(true);

    try {
      const result = await createProjectRequest({ name, description });
      setCreateOpen(false);
      setName("");
      setDescription("");
      setCreatedKeyInfo(result);
      notify("Project created successfully");
      void reload();
    } catch (err) {
      setFormError(extractErrorMessage(err, "Could not create project."));
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell
      title="Projects"
      subtitle="Register applications and manage ingestion API keys"
      actions={
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" />
          New Project
        </Button>
      }
    >
      {loading && <LoadingSpinner label="Loading projects..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && projects && projects.length === 0 && (
        <EmptyState
          icon={FolderKanban}
          title="No monitoring projects yet"
          description="Create your first project to generate an ingestion API key and start monitoring an Express application."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" />
              Create Project
            </Button>
          }
        />
      )}

      {!loading && !error && projects && projects.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => (
            <div
              key={project.id}
              className="rounded-xl bg-white border border-slate-200 p-5 flex flex-col justify-between hover:border-slate-300 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900 truncate">
                    {project.name}
                  </h2>
                </div>
                <p className="mt-1 text-sm text-slate-500 line-clamp-2 min-h-[2.5rem]">
                  {project.description || "No description provided."}
                </p>
                <div className="mt-4 flex items-center gap-1.5 text-xs text-slate-500 font-mono bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 w-fit">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>{project.apiKeyPrefix}…</span>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">
                  Created {formatDateTime(project.createdAt)}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate(`/projects/${project.id}/dashboard`)}
                >
                  Open
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create project modal */}
      <Modal
        open={createOpen}
        title="Create Monitoring Project"
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {formError}
            </div>
          )}

          <Input
            label="Project name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Orders API"
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="project-desc" className="text-sm font-medium text-slate-700">
              Description <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <textarea
              id="project-desc"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description of the monitored service or app"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? "Creating..." : "Create Project"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* One-time raw API key modal */}
      <Modal
        open={Boolean(createdKeyInfo)}
        title="Save Your Ingestion API Key"
        onClose={() => setCreatedKeyInfo(null)}
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                const id = createdKeyInfo.project.id;
                setCreatedKeyInfo(null);
                navigate(`/projects/${id}/integration`);
              }}
            >
              View SDK Setup
            </Button>
            <Button onClick={() => setCreatedKeyInfo(null)}>Done</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            This API key is shown <strong>only once</strong>. TraceOps stores only a SHA-256 hash.
            Save it securely as{" "}
            <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">TRACEOPS_API_KEY</code>.
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <code className="text-xs font-mono text-slate-900 break-all flex-1">
              {createdKeyInfo?.apiKey}
            </code>
            <CopyButton text={createdKeyInfo?.apiKey || ""} />
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
