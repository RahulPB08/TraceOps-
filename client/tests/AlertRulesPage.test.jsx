import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { AlertRulesPage } from "../src/pages/AlertRulesPage.jsx";
import * as alertsApi from "../src/api/alerts.api.js";
import * as analyticsApi from "../src/api/analytics.api.js";

vi.mock("../src/api/alerts.api.js", () => ({
  listAlertRulesRequest: vi.fn(),
  createAlertRuleRequest: vi.fn(),
  updateAlertRuleRequest: vi.fn(),
  toggleAlertRuleStatusRequest: vi.fn(),
  deleteAlertRuleRequest: vi.fn(),
  previewAlertRuleRequest: vi.fn()
}));

vi.mock("../src/api/analytics.api.js", () => ({
  fetchOverviewRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderPage() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/alert-rules"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/alert-rules" element={<AlertRulesPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("AlertRulesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analyticsApi.fetchOverviewRequest.mockResolvedValue({ services: ["payment-service"] });
  });

  it("shows empty state, opens form, previews rule, and creates rule", async () => {
    alertsApi.listAlertRulesRequest
      .mockResolvedValueOnce({ items: [], pagination: { page: 1, totalPages: 0, totalItems: 0 } })
      .mockResolvedValueOnce({
        items: [
          {
            id: "r1",
            name: "High payment errors",
            scope: "service",
            serviceName: "payment-service",
            metric: "server_error_rate",
            operator: "gt",
            threshold: 5,
            recoveryThreshold: 3,
            windowSeconds: 300,
            evaluationIntervalSeconds: 30,
            severity: "critical",
            enabled: true,
            evaluationState: { evaluationStatus: "pending" }
          }
        ],
        pagination: { page: 1, totalPages: 1, totalItems: 1 }
      });

    alertsApi.previewAlertRuleRequest.mockResolvedValue({
      metric: "server_error_rate",
      calculatedValue: 8.5,
      sampleCount: 40,
      minimumSamples: 20,
      sufficientData: true,
      conditionMet: true
    });
    alertsApi.createAlertRuleRequest.mockResolvedValue({ id: "r1" });

    renderPage();
    expect(await screen.findByText("No alert rules configured")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New Rule" }));
    const dialog = screen.getByRole("dialog", { name: "Create Alert Rule" });

    fireEvent.change(within(dialog).getByLabelText("Rule Name"), {
      target: { value: "High payment errors" }
    });
    fireEvent.change(within(dialog).getByLabelText("Service Name"), {
      target: { value: "payment-service" }
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Preview Against Recent Data" }));
    expect(await within(dialog).findByText(/Condition Currently Breached/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Create Rule" }));
    await waitFor(() => {
      expect(alertsApi.createAlertRuleRequest).toHaveBeenCalledWith(
        "proj-1",
        expect.objectContaining({
          name: "High payment errors",
          serviceName: "payment-service",
          metric: "server_error_rate"
        })
      );
    });
  });
});
