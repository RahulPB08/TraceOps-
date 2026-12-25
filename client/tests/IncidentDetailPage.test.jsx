import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { IncidentDetailPage } from "../src/pages/IncidentDetailPage.jsx";
import * as alertsApi from "../src/api/alerts.api.js";

vi.mock("../src/api/alerts.api.js", () => ({
  fetchIncidentDetailRequest: vi.fn(),
  acknowledgeIncidentRequest: vi.fn(),
  resolveIncidentRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderPage() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/incidents/inc-1"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route
              path="/projects/:projectId/incidents/:incidentId"
              element={<IncidentDetailPage />}
            />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("IncidentDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    alertsApi.fetchIncidentDetailRequest.mockResolvedValue({
      incident: {
        id: "inc-1",
        title: "High payment errors",
        serviceName: "payment-service",
        severity: "critical",
        status: "open",
        metric: "server_error_rate",
        triggerValue: 12,
        currentValue: 18,
        peakValue: 20,
        threshold: 5,
        recoveryThreshold: 3,
        sampleCount: 40,
        detectedAt: new Date().toISOString(),
        durationMs: 60000,
        ruleConfigurationSnapshot: { name: "High payment errors" },
        relatedTraceIds: ["a".repeat(32)],
        timeline: [
          {
            type: "detected",
            timestamp: new Date().toISOString(),
            message: "Incident detected"
          }
        ]
      },
      metricHistory: [
        { timestamp: new Date().toISOString(), value: 12, sampleCount: 20 },
        { timestamp: new Date().toISOString(), value: 18, sampleCount: 20 }
      ],
      metricHistorySource: "Reconstructed from retained RequestEvent records"
    });
  });

  it("renders incident details, timeline, and handles acknowledge + resolve actions", async () => {
    alertsApi.acknowledgeIncidentRequest.mockResolvedValue({ id: "inc-1", status: "acknowledged" });
    alertsApi.resolveIncidentRequest.mockResolvedValue({ id: "inc-1", status: "resolved" });

    renderPage();

    expect(await screen.findByText("Incident detected")).toBeInTheDocument();
    expect(screen.getByText("12.00%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    await waitFor(() => {
      expect(alertsApi.acknowledgeIncidentRequest).toHaveBeenCalledWith("proj-1", "inc-1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Resolution" }));
    await waitFor(() => {
      expect(alertsApi.resolveIncidentRequest).toHaveBeenCalledWith("proj-1", "inc-1", undefined);
    });
  });
});
