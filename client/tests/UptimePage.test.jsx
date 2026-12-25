import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { UptimePage } from "../src/pages/UptimePage.jsx";
import * as uptimeApi from "../src/api/uptime.api.js";

vi.mock("../src/api/uptime.api.js", () => ({
  fetchUptimeOverviewRequest: vi.fn(),
  fetchUptimeMonitorsRequest: vi.fn(),
  createUptimeMonitorRequest: vi.fn(),
  updateUptimeMonitorRequest: vi.fn(),
  setUptimeMonitorStatusRequest: vi.fn(),
  deleteUptimeMonitorRequest: vi.fn(),
  runManualUptimeCheckRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderPage() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/uptime"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/uptime" element={<UptimePage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

const SAMPLE_OVERVIEW = {
  totalMonitors: 1,
  enabledMonitors: 1,
  upMonitors: 1,
  downMonitors: 0,
  degradedMonitors: 0,
  pendingMonitors: 0,
  unknownMonitors: 0,
  pausedMonitors: 0,
  observedAvailabilityPercent: 99.5,
  monitoringCoveragePercent: 50,
  activeAvailabilityIncidents: 0
};

const SAMPLE_LIST = {
  items: [
    {
      id: "mon-1",
      name: "Payment Health",
      url: "https://example.com/health",
      method: "GET",
      expectedStatusCodes: [200],
      intervalSeconds: 60,
      timeoutMs: 5000,
      failureThreshold: 3,
      recoveryThreshold: 2,
      responseTimeThresholdMs: 1000,
      serviceName: "payment-service",
      enabled: true,
      effectiveStatus: "up",
      lastResponseTimeMs: 120,
      lastCheckAt: new Date().toISOString(),
      recentChecks: [
        {
          success: true,
          eligibleForAvailability: true,
          statusCode: 200,
          responseTimeMs: 120,
          outcome: "success"
        },
        {
          success: false,
          eligibleForAvailability: true,
          statusCode: 503,
          responseTimeMs: 250,
          outcome: "unexpected_status"
        }
      ]
    }
  ],
  pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }
};

describe("UptimePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders KPIs, low coverage warning, monitor timeline strip, and pause/manual check actions", async () => {
    uptimeApi.fetchUptimeOverviewRequest.mockResolvedValue(SAMPLE_OVERVIEW);
    uptimeApi.fetchUptimeMonitorsRequest.mockResolvedValue(SAMPLE_LIST);
    uptimeApi.setUptimeMonitorStatusRequest.mockResolvedValue({
      ...SAMPLE_LIST.items[0],
      enabled: false
    });
    uptimeApi.runManualUptimeCheckRequest.mockResolvedValue({
      check: { success: true, statusCode: 200, responseTimeMs: 95, outcome: "success" }
    });

    renderPage();

    expect(await screen.findByText(/Low monitoring coverage/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Payment Health" })).toHaveAttribute(
      "href",
      "/projects/proj-1/uptime/mon-1"
    );
    expect(screen.getByLabelText("Success HTTP 200 (120ms)")).toBeInTheDocument();
    expect(screen.getByLabelText("Failed (unexpected_status 503)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Run probe for Payment Health" }));
    await waitFor(() => {
      expect(uptimeApi.runManualUptimeCheckRequest).toHaveBeenCalledWith("proj-1", "mon-1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Pause Payment Health" }));
    await waitFor(() => {
      expect(uptimeApi.setUptimeMonitorStatusRequest).toHaveBeenCalledWith(
        "proj-1",
        "mon-1",
        false
      );
    });
  });

  it("opens create monitor modal, validates input, and submits a valid monitor", async () => {
    uptimeApi.fetchUptimeOverviewRequest.mockResolvedValue({
      ...SAMPLE_OVERVIEW,
      totalMonitors: 0,
      enabledMonitors: 0,
      upMonitors: 0,
      observedAvailabilityPercent: null,
      monitoringCoveragePercent: null
    });
    uptimeApi.fetchUptimeMonitorsRequest.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 1 }
    });
    uptimeApi.createUptimeMonitorRequest.mockResolvedValue(SAMPLE_LIST.items[0]);

    renderPage();
    expect(await screen.findByText("No uptime monitors configured")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add Monitor" }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText("Monitor Name"), {
      target: { value: "API Gateway Health" }
    });
    fireEvent.change(within(dialog).getByLabelText("Target URL (HTTP/HTTPS)"), {
      target: { value: "ftp://invalid.example.com" }
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Monitor" }));
    expect(
      await within(dialog).findByText("Target URL must start with http:// or https://")
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Target URL (HTTP/HTTPS)"), {
      target: { value: "https://example.com/health" }
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Monitor" }));

    await waitFor(() => {
      expect(uptimeApi.createUptimeMonitorRequest).toHaveBeenCalledWith(
        "proj-1",
        expect.objectContaining({
          name: "API Gateway Health",
          url: "https://example.com/health",
          method: "GET"
        })
      );
    });
  });
});
