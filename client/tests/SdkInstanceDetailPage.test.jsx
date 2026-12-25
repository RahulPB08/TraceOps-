import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { SdkInstanceDetailPage } from "../src/pages/SdkInstanceDetailPage.jsx";
import * as sdkHealthApi from "../src/api/sdkHealth.api.js";

vi.mock("../src/api/sdkHealth.api.js", () => ({
  fetchSdkHealthOverviewRequest: vi.fn(),
  fetchSdkInstancesRequest: vi.fn(),
  fetchSdkInstanceDetailRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderDetail() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/sdk-health/inst-123"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route
              path="/projects/:projectId/sdk-health/:instanceId"
              element={<SdkInstanceDetailPage />}
            />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("SdkInstanceDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders instance identity, reasons, drop reasons, and transport stats", async () => {
    const nowIso = new Date().toISOString();
    sdkHealthApi.fetchSdkInstanceDetailRequest.mockResolvedValue({
      instanceId: "inst-123",
      serviceName: "inventory-service",
      sdkVersion: "0.1.0",
      startedAt: nowIso,
      lastSeenAt: nowIso,
      reportIntervalMs: 60000,
      lastSequence: 7,
      healthStatus: "critical",
      healthReasons: ["5 consecutive batch failures"],
      shutdownReportedAt: null,
      counters: {
        eventsCollected: 120,
        eventsDelivered: 100,
        eventsDropped: 15,
        queuedEvents: 5,
        inFlightEvents: 0,
        batchAttempts: 12,
        successfulBatches: 7,
        failedBatches: 5,
        retryAttempts: 8,
        timeouts: 2,
        networkFailures: 3,
        httpRejections: 0,
        consecutiveFailures: 5
      },
      droppedByReason: {
        queueOverflow: 5,
        retryExhausted: 10,
        permanentRejection: 0,
        shutdownTimeout: 0
      },
      queue: { capacity: 1000, maxObservedSize: 25 },
      timestamps: {
        lastCollectedAt: nowIso,
        lastSuccessfulDeliveryAt: nowIso,
        lastFailedDeliveryAt: nowIso,
        lastFlushAt: nowIso
      },
      metrics: {
        deliveryCoveragePercent: 83.33,
        finalizedSuccessRatePercent: 86.96,
        queueUtilizationPercent: 0.5,
        batchSuccessRatePercent: 58.33,
        accountingGap: 0
      }
    });

    renderDetail();

    expect(await screen.findByText("inventory-service")).toBeInTheDocument();
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("5 consecutive batch failures")).toBeInTheDocument();
    expect(screen.getByText("Queue Overflow")).toBeInTheDocument();
    expect(screen.getByText("Retry Exhausted")).toBeInTheDocument();
    expect(screen.getByText("Transport Diagnostics")).toBeInTheDocument();
    expect(screen.getByText("SDK v0.1.0 · Sequence #7")).toBeInTheDocument();
  });

  it("shows error state when instance lookup fails", async () => {
    sdkHealthApi.fetchSdkInstanceDetailRequest.mockRejectedValueOnce(new Error("Not found"));
    renderDetail();
    expect(await screen.findByRole("alert")).toHaveTextContent("Not found");
  });
});
