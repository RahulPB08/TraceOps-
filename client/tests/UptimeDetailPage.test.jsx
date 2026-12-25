import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { UptimeDetailPage } from "../src/pages/UptimeDetailPage.jsx";
import * as uptimeApi from "../src/api/uptime.api.js";

vi.mock("../src/api/uptime.api.js", () => ({
  fetchUptimeMonitorDetailRequest: vi.fn(),
  fetchUptimeTimeseriesRequest: vi.fn(),
  fetchUptimeChecksRequest: vi.fn(),
  fetchUptimeOutagesRequest: vi.fn(),
  runManualUptimeCheckRequest: vi.fn(),
  setUptimeMonitorStatusRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderDetail() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/uptime/mon-1"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/uptime/:monitorId" element={<UptimeDetailPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("UptimeDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders monitor availability, latency chart, recent checks, and outage incident links", async () => {
    const nowIso = new Date().toISOString();
    uptimeApi.fetchUptimeMonitorDetailRequest.mockResolvedValue({
      monitor: {
        id: "mon-1",
        name: "Order Service Health",
        url: "https://example.com/health",
        method: "GET",
        expectedStatusCodes: [200],
        intervalSeconds: 60,
        timeoutMs: 5000,
        responseTimeThresholdMs: 1000,
        serviceName: "order-service",
        enabled: true,
        effectiveStatus: "up"
      },
      summary: {
        observedAvailabilityPercent: 98.5,
        monitoringCoveragePercent: 92,
        eligibleChecks: 100,
        successfulChecks: 98,
        expectedChecks: 108,
        monitoringErrors: 0,
        avgResponseTimeMs: 120,
        p95ResponseTimeMs: 240,
        confirmedOutageCount: 1,
        confirmedOutageDurationMs: 180000
      }
    });
    uptimeApi.fetchUptimeTimeseriesRequest.mockResolvedValue({
      responseTimeThresholdMs: 1000,
      points: [{ timestamp: nowIso, avgResponseTimeMs: 120 }]
    });
    uptimeApi.fetchUptimeChecksRequest.mockResolvedValue({
      items: [
        {
          id: "c1",
          startedAt: nowIso,
          success: true,
          eligibleForAvailability: true,
          isManual: true,
          statusCode: 200,
          responseTimeMs: 115,
          outcome: "success"
        }
      ],
      pagination: { page: 1, limit: 15, totalItems: 1, totalPages: 1 }
    });
    uptimeApi.fetchUptimeOutagesRequest.mockResolvedValue({
      outages: [
        {
          incidentId: "inc-99",
          title: "Order Service Health is down",
          status: "resolved",
          reason: "HTTP 503",
          detectedAt: nowIso,
          durationMs: 180000
        }
      ]
    });

    renderDetail();

    expect(await screen.findByText("Order Service Health")).toBeInTheDocument();
    expect(screen.getByText("98.50%")).toBeInTheDocument();
    expect(screen.getByText("manual")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Order Service Health is down" })).toHaveAttribute(
      "href",
      "/projects/proj-1/incidents/inc-99"
    );
  });

  it("renders error state on API failure", async () => {
    uptimeApi.fetchUptimeMonitorDetailRequest.mockRejectedValueOnce(new Error("Monitor missing"));
    uptimeApi.fetchUptimeTimeseriesRequest.mockResolvedValueOnce({ points: [] });
    uptimeApi.fetchUptimeChecksRequest.mockResolvedValueOnce({
      items: [],
      pagination: { page: 1, totalPages: 1 }
    });
    uptimeApi.fetchUptimeOutagesRequest.mockResolvedValueOnce({ outages: [] });

    renderDetail();
    expect(await screen.findByRole("alert")).toHaveTextContent("Monitor missing");
  });
});
