import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { KeyRound, Trash2 } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import {
  getProjectRequest,
  updateProjectRequest,
  rotateProjectKeyRequest,
  deleteProjectRequest
} from "../api/projects.api.js";
import { extractErrorMessage } from "../api/http.js";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { useToast } from "../context/ToastContext.jsx";
import { Input } from "../components/common/Input.jsx";
import { Button } from "../components/common/Button.jsx";
import { Modal } from "../components/common/Modal.jsx";
import { CopyButton } from "../components/common/CopyButton.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";

export function SettingsPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const {
    data: project,
    loading,
    error,
    reload,
    setData
  } = useAsyncData(() => getProjectRequest(projectId), [projectId]);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const [rotateConfirmOpen, setRotateConfirmOpen] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [newApiKey, setNewApiKey] = useState("");

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (project) {
      setName(project.name);
      setDescription(project.description || "");
    }
  }, [project]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateProjectRequest(projectId, { name, description });
      setData(updated);
      window.dispatchEvent(new CustomEvent("traceops:project-updated", { detail: updated }));
      notify("Project settings updated");
    } catch (err) {
      notify(extractErrorMessage(err, "Failed to update project."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      const result = await rotateProjectKeyRequest(projectId);
      setData(result.project);
      setRotateConfirmOpen(false);
      setNewApiKey(result.apiKey);
      notify("API key rotated successfully");
    } catch (err) {
      notify(extractErrorMessage(err, "Failed to rotate API key."), "error");
    } finally {
      setRotating(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteProjectRequest(projectId);
      notify("Project deleted");
      navigate("/projects", { replace: true });
    } catch (err) {
      notify(extractErrorMessage(err, "Failed to delete project."), "error");
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Project Settings"
      subtitle="Update project details, rotate API keys, or remove this project"
    >
      {loading && <LoadingSpinner label="Loading settings..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => reload()} />}
      {!loading && !error && project && (
        <div className="space-y-6 max-w-2xl">
          <form
            onSubmit={handleSave}
            className="rounded-xl bg-white border border-slate-200 p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-slate-900">General Information</h2>
            <Input
              label="Project name"
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="settings-desc" className="text-sm font-medium text-slate-700">
                Description
              </label>
              <textarea
                id="settings-desc"
                rows={3}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>

          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">Ingestion API Key</h2>
            </div>
            <p className="text-sm text-slate-600">
              Current key prefix:{" "}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                {project.apiKeyPrefix}…
              </code>
              . Rotating immediately invalidates the old key.
            </p>
            <Button variant="secondary" onClick={() => setRotateConfirmOpen(true)}>
              Rotate API Key
            </Button>
          </div>

          <div className="rounded-xl bg-white border border-rose-200 p-5 space-y-3">
            <div className="flex items-center gap-2 text-rose-700">
              <Trash2 className="w-4 h-4" />
              <h2 className="text-sm font-semibold">Danger Zone</h2>
            </div>
            <p className="text-sm text-slate-600">
              Deleting this project permanently removes it and all associated monitoring events.
            </p>
            <Button variant="danger" onClick={() => setDeleteConfirmOpen(true)}>
              Delete Project
            </Button>
          </div>
        </div>
      )}

      {/* Confirm rotate */}
      <Modal
        open={rotateConfirmOpen}
        title="Rotate API Key?"
        onClose={() => setRotateConfirmOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRotateConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleRotate} disabled={rotating}>
              {rotating ? "Rotating..." : "Confirm Rotation"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Your existing API key will stop working immediately. Applications using it must be updated
          with the new key.
        </p>
      </Modal>

      {/* Display rotated key */}
      <Modal
        open={Boolean(newApiKey)}
        title="New API Key Generated"
        onClose={() => setNewApiKey("")}
        footer={<Button onClick={() => setNewApiKey("")}>Done</Button>}
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Copy this new key now. It will <strong>not</strong> be shown again.
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <code className="text-xs font-mono text-slate-900 break-all flex-1">{newApiKey}</code>
            <CopyButton text={newApiKey} />
          </div>
        </div>
      </Modal>

      {/* Confirm delete */}
      <Modal
        open={deleteConfirmOpen}
        title="Delete Project?"
        onClose={() => setDeleteConfirmOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete} disabled={deleting}>
              {deleting ? "Deleting..." : "Delete Permanently"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Are you sure you want to delete <strong>{project?.name}</strong>? All collected request
          events for this project will be permanently deleted.
        </p>
      </Modal>
    </AppShell>
  );
}
