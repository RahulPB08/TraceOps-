import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { IncidentsPage } from "../src/pages/IncidentsPage.jsx";
import * as alertsApi from "../src/api/alerts.api.js";

vi.mock("../src/api/alerts.api.js", () => ({
  fetchIncidentOverviewRequest: vi.fn(),
  listIncidentsRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderPage() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/incidents"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/incidents" element={<IncidentsPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("IncidentsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    alertsApi.fetchIncidentOverviewRequest.mockResolvedValue({
      openIncidents: 1,
      acknowledgedIncidents: 0,
      resolvedIncidents: 2,
      activeCriticalIncidents: 1,
      avgResolutionMs: 120000,
      services: ["payment-service"]
    });
  });

  it("renders summary cards, incident rows, and forwards status filter", async () => {
    alertsApi.listIncidentsRequest.mockResolvedValue({
      items: [
        {
          id: "inc-1",
          title: "High payment errors (payment-service)",
          serviceName: "payment-service",
          severity: "critical",
          status: "open",
          metric: "server_error_rate",
          currentValue: 18.5,
          threshold: 5,
          detectedAt: new Date().toISOString(),
          durationMs: 45000
        }
      ],
      pagination: { page: 1, totalPages: 1, totalItems: 1 }
    });

    renderPage();

    const table = await screen.findByRole("table");
    expect(within(table).getByText("High payment errors (payment-service)")).toBeInTheDocument();
    expect(within(table).getByText("18.50%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh incidents" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by incident status"), {
      target: { value: "open" }
    });

    await waitFor(() => {
      expect(alertsApi.listIncidentsRequest).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({ status: "open", page: 1 })
      );
    });
  });
});
