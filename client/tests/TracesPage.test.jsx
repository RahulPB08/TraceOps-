import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { TracesPage } from "../src/pages/TracesPage.jsx";
import * as analyticsApi from "../src/api/analytics.api.js";

vi.mock("../src/api/analytics.api.js", () => ({
  fetchTracesRequest: vi.fn(),
  fetchOverviewRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderTraces() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/traces"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/traces" element={<TracesPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("TracesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analyticsApi.fetchOverviewRequest.mockResolvedValue({
      services: ["api-gateway", "order-service"]
    });
  });

  it("renders trace rows and forwards failed filter to backend API", async () => {
    analyticsApi.fetchTracesRequest.mockResolvedValue({
      items: [
        {
          traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
          rootService: "api-gateway",
          rootMethod: "POST",
          rootRoute: "/api/checkout",
          rootStatusCode: 502,
          totalDurationMs: 640,
          serviceCount: 4,
          spanCount: 4,
          failedSpanCount: 2,
          hasError: true,
          startedAt: new Date().toISOString()
        }
      ],
      pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }
    });

    renderTraces();

    const table = await screen.findByRole("table");
    expect(within(table).getByText("api-gateway")).toBeInTheDocument();
    expect(within(table).getByText("640 ms")).toBeInTheDocument();
    expect(within(table).getByText("2 failed")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by trace outcome"), {
      target: { value: "true" }
    });

    await waitFor(() => {
      expect(analyticsApi.fetchTracesRequest).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({ failed: "true", page: 1 })
      );
    });
  });

  it("renders empty state when no traces match", async () => {
    analyticsApi.fetchTracesRequest.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 }
    });

    renderTraces();
    expect(await screen.findByText("No traces match your filters")).toBeInTheDocument();
  });
});
