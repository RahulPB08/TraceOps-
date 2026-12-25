import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { TraceDetailPage } from "../src/pages/TraceDetailPage.jsx";
import * as analyticsApi from "../src/api/analytics.api.js";

vi.mock("../src/api/analytics.api.js", () => ({
  fetchTraceDetailRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderTraceDetail(traceId = "4bf92f3577b34da6a3ce929d0e0e4736") {
  return render(
    <MemoryRouter
      initialEntries={[`/projects/proj-1/traces/${traceId}`]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/traces/:traceId" element={<TraceDetailPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("TraceDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders waterfall, supports collapse/expand, and displays selected span details", async () => {
    const t0 = 1700000000000;
    analyticsApi.fetchTraceDetailRequest.mockResolvedValue({
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanCount: 2,
      serviceCount: 2,
      services: ["api-gateway", "payment-service"],
      failedSpanCount: 1,
      totalDurationMs: 500,
      outcome: "error",
      missingParents: [
        { spanId: "2222222222222222", missingParentSpanId: "9999999999999999", serviceName: "x" }
      ],
      hasCycles: false,
      spans: [
        {
          eventId: "e1",
          requestId: "req-gw",
          traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
          spanId: "1111111111111111",
          parentSpanId: null,
          traceFlags: "01",
          serviceName: "api-gateway",
          method: "POST",
          route: "/api/checkout",
          statusCode: 502,
          durationMs: 500,
          offsetMs: 0,
          depth: 0,
          childrenCount: 1,
          outcome: "completed",
          startedAt: new Date(t0).toISOString(),
          completedAt: new Date(t0 + 500).toISOString()
        },
        {
          eventId: "e2",
          requestId: "req-pay",
          traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
          spanId: "2222222222222222",
          parentSpanId: "1111111111111111",
          traceFlags: "01",
          serviceName: "payment-service",
          method: "POST",
          route: "/api/payments/charge",
          statusCode: 500,
          durationMs: 250,
          offsetMs: 100,
          depth: 1,
          childrenCount: 0,
          unresolvedParent: true,
          outcome: "completed",
          startedAt: new Date(t0 + 100).toISOString(),
          completedAt: new Date(t0 + 350).toISOString()
        }
      ]
    });

    renderTraceDetail();

    expect(await screen.findByText("Incomplete trace:")).toBeInTheDocument();
    expect(screen.getByTestId("span-bar-2222222222222222")).toHaveStyle({
      left: "20%",
      width: "50%"
    });

    // Click span row to inspect details.
    fireEvent.click(screen.getByText("payment-service"));
    const inspector = screen.getByRole("region", { name: "Selected span details" });
    expect(within(inspector).getByText("req-pay")).toBeInTheDocument();
    expect(within(inspector).getByText("2222222222222222")).toBeInTheDocument();

    // Collapse gateway children.
    fireEvent.click(screen.getByRole("button", { name: "Collapse api-gateway" }));
    expect(screen.queryByTestId("span-bar-2222222222222222")).not.toBeInTheDocument();
  });
});
