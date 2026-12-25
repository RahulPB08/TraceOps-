import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { SdkHealthPage } from "../src/pages/SdkHealthPage.jsx";
import * as sdkHealthApi from "../src/api/sdkHealth.api.js";

vi.mock("../src/api/sdkHealth.api.js", () => ({
  fetchSdkHealthOverviewRequest: vi.fn(),
  fetchSdkInstancesRequest: vi.fn(),
  fetchSdkInstanceDetailRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderPage() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/sdk-health"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/sdk-health" element={<SdkHealthPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

const SAMPLE_OVERVIEW = {
  scopeLabel: "lifetime_cumulative",
  totalInstances: 2,
  reportingInstances: 2,
  healthyInstances: 1,
  degradedInstances: 1,
  criticalInstances: 0,
  staleInstances: 0,
  stoppedInstances: 0,
  unknownInstances: 0,
  hasReliabilityRisk: true,
  counters: {
    eventsCollected: 500,
    eventsDelivered: 470,
    eventsDropped: 20,
    queuedEvents: 10,
    inFlightEvents: 0,
    batchAttempts: 25,
    successfulBatches: 23,
    failedBatches: 2
  },
  metrics: {
    deliveryCoveragePercent: 94,
    batchSuccessRatePercent: 92,
    eventDropRatePercent: 4,
    queueUtilizationPercent: 1
  },
  availableServices: ["order-service", "payment-service"],
  availableSdkVersions: ["0.1.0"]
};

const SAMPLE_LIST = {
  items: [
    {
      instanceId: "550e8400-e29b-41d4-a716-446655440001",
      serviceName: "order-service",
      sdkVersion: "0.1.0",
      healthStatus: "degraded",
      lastSeenAt: new Date().toISOString(),
      counters: {
        eventsCollected: 300,
        eventsDelivered: 270,
        eventsDropped: 20,
        consecutiveFailures: 3
      },
      metrics: {
        queueUtilizationPercent: 12.5
      }
    }
  ],
  pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }
};

describe("SdkHealthPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders lifetime KPIs, reliability warning banner, and instance rows", async () => {
    sdkHealthApi.fetchSdkHealthOverviewRequest.mockResolvedValue(SAMPLE_OVERVIEW);
    sdkHealthApi.fetchSdkInstancesRequest.mockResolvedValue(SAMPLE_LIST);

    renderPage();

    expect(await screen.findByText("Monitoring telemetry may be incomplete")).toBeInTheDocument();
    expect(screen.getByText("Lifetime cumulative counters")).toBeInTheDocument();
    expect(screen.getByText("94%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "order-service" })).toHaveAttribute(
      "href",
      "/projects/proj-1/sdk-health/550e8400-e29b-41d4-a716-446655440001"
    );

    fireEvent.change(screen.getByLabelText("Filter by health status"), {
      target: { value: "degraded" }
    });
    await waitFor(() => {
      expect(sdkHealthApi.fetchSdkInstancesRequest).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({ healthStatus: "degraded" })
      );
    });
  });

  it("shows empty state when no SDK instances have reported", async () => {
    sdkHealthApi.fetchSdkHealthOverviewRequest.mockResolvedValue({
      ...SAMPLE_OVERVIEW,
      totalInstances: 0,
      hasReliabilityRisk: false
    });
    sdkHealthApi.fetchSdkInstancesRequest.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 1 }
    });

    renderPage();

    expect(await screen.findByText("No SDK health reports received yet")).toBeInTheDocument();
  });

  it("shows error state and retries cleanly", async () => {
    sdkHealthApi.fetchSdkHealthOverviewRequest.mockRejectedValueOnce(
      new Error("Diagnostics unavailable")
    );
    sdkHealthApi.fetchSdkInstancesRequest.mockResolvedValueOnce(SAMPLE_LIST);

    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Diagnostics unavailable");

    sdkHealthApi.fetchSdkHealthOverviewRequest.mockResolvedValueOnce(SAMPLE_OVERVIEW);
    sdkHealthApi.fetchSdkInstancesRequest.mockResolvedValueOnce(SAMPLE_LIST);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Monitoring telemetry may be incomplete")).toBeInTheDocument();
  });
});
