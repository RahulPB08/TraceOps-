import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { DashboardPage } from "../src/pages/DashboardPage.jsx";
import * as analyticsApi from "../src/api/analytics.api.js";
import * as projectsApi from "../src/api/projects.api.js";
import * as sdkHealthApi from "../src/api/sdkHealth.api.js";

vi.mock("../src/api/analytics.api.js", () => ({
  fetchOverviewRequest: vi.fn(),
  fetchTimeseriesRequest: vi.fn(),
  fetchEndpointsRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

vi.mock("../src/api/sdkHealth.api.js", () => ({
  fetchSdkHealthOverviewRequest: vi.fn().mockResolvedValue({ hasReliabilityRisk: false })
}));

function renderDashboard() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/dashboard"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/dashboard" element={<DashboardPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("DashboardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    projectsApi.listProjectsRequest.mockResolvedValue([]);
    sdkHealthApi.fetchSdkHealthOverviewRequest.mockResolvedValue({ hasReliabilityRisk: false });
  });

  it("renders metrics returned from the backend API", async () => {
    analyticsApi.fetchOverviewRequest.mockResolvedValue({
      metrics: {
        totalRequests: 120,
        avgLatencyMs: 84.5,
        p95LatencyMs: 320,
        successfulRequests: 100,
        clientErrors: 14,
        serverErrors: 6,
        abortedRequests: 2,
        serverErrorRate: 5,
        activeEndpoints: 4
      },
      statusDistribution: [
        { bucket: "2xx", count: 100 },
        { bucket: "3xx", count: 0 },
        { bucket: "4xx", count: 14 },
        { bucket: "5xx", count: 6 }
      ],
      services: ["order-service"]
    });
    analyticsApi.fetchTimeseriesRequest.mockResolvedValue({ points: [] });
    analyticsApi.fetchEndpointsRequest.mockResolvedValue({ endpoints: [] });

    renderDashboard();

    expect(await screen.findByText("120")).toBeInTheDocument();
    expect(screen.getByText("84.5 ms")).toBeInTheDocument();
    expect(screen.getByText("320 ms")).toBeInTheDocument();
    expect(screen.getByText("5.00%")).toBeInTheDocument();
    expect(screen.getByText("Requests Over Time")).toBeInTheDocument();
  });

  it("shows an empty state when no requests exist", async () => {
    analyticsApi.fetchOverviewRequest.mockResolvedValue({
      metrics: {
        totalRequests: 0,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        successfulRequests: 0,
        clientErrors: 0,
        serverErrors: 0,
        abortedRequests: 0,
        serverErrorRate: 0,
        activeEndpoints: 0
      },
      statusDistribution: [],
      services: []
    });
    analyticsApi.fetchTimeseriesRequest.mockResolvedValue({ points: [] });
    analyticsApi.fetchEndpointsRequest.mockResolvedValue({ endpoints: [] });

    renderDashboard();

    expect(await screen.findByText("No request telemetry in this time range")).toBeInTheDocument();
  });

  it("renders error state with retry when API fails", async () => {
    analyticsApi.fetchOverviewRequest.mockRejectedValueOnce(new Error("Network down"));
    analyticsApi.fetchTimeseriesRequest.mockResolvedValue({ points: [] });
    analyticsApi.fetchEndpointsRequest.mockResolvedValue({ endpoints: [] });

    renderDashboard();

    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");

    analyticsApi.fetchOverviewRequest.mockResolvedValueOnce({
      metrics: {
        totalRequests: 1,
        avgLatencyMs: 10,
        p95LatencyMs: 10,
        successfulRequests: 1,
        clientErrors: 0,
        serverErrors: 0,
        abortedRequests: 0,
        serverErrorRate: 0,
        activeEndpoints: 1
      },
      statusDistribution: [],
      services: []
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findAllByText("10 ms")).length).toBeGreaterThanOrEqual(1);
  });
});
