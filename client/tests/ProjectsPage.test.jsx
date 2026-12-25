import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { ProjectsPage } from "../src/pages/ProjectsPage.jsx";
import * as projectsApi from "../src/api/projects.api.js";

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn(),
  createProjectRequest: vi.fn()
}));

function renderProjects() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <ToastProvider>
          <ProjectsPage />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("ProjectsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows empty state and creates a project revealing the one-time API key", async () => {
    projectsApi.listProjectsRequest.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        id: "p1",
        name: "Orders API",
        description: "Checkout backend",
        apiKeyPrefix: "to_live_abcd",
        createdAt: new Date().toISOString()
      }
    ]);
    projectsApi.createProjectRequest.mockResolvedValue({
      project: { id: "p1", name: "Orders API" },
      apiKey: "to_live_secret_once_12345"
    });

    renderProjects();

    expect(await screen.findByText("No monitoring projects yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New Project" }));
    const dialog = screen.getByRole("dialog", { name: "Create Monitoring Project" });
    fireEvent.change(within(dialog).getByLabelText("Project name"), {
      target: { value: "Orders API" }
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Project" }));

    await waitFor(() => {
      expect(projectsApi.createProjectRequest).toHaveBeenCalledWith({
        name: "Orders API",
        description: ""
      });
    });

    expect(await screen.findByText("Save Your Ingestion API Key")).toBeInTheDocument();
    expect(screen.getByText("to_live_secret_once_12345")).toBeInTheDocument();
  });
});
