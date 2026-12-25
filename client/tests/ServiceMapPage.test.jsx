import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { ServiceMapPage } from "../src/pages/ServiceMapPage.jsx";
import * as depApi from "../src/api/dependencies.api.js";

vi.mock("../src/api/dependencies.api.js", () => ({
  fetchDependenciesRequest: vi.fn(),
  fetchServiceDetailRequest: vi.fn(),
  fetchDependencyDetailRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderServiceMap() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/dependencies"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/dependencies" element={<ServiceMapPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

const SAMPLE_GRAPH = {
  nodes: [
    {
      id: "api-gateway",
      serviceName: "api-gateway",
      requestCount: 100,
      successfulRequests: 95,
      failedRequests: 5,
      errorRate: 5,
      averageLatencyMs: 220,
      p95LatencyMs: 480,
      healthStatus: "warning",
      incomingDependencies: 0,
      outgoingDependencies: 1
    },
    {
      id: "order-service",
      serviceName: "order-service",
      requestCount: 100,
      successfulRequests: 100,
      failedRequests: 0,
      errorRate: 0,
      averageLatencyMs: 120,
      p95LatencyMs: 260,
      healthStatus: "healthy",
      incomingDependencies: 1,
      outgoingDependencies: 0
    }
  ],
  edges: [
    {
      id: "api-gateway->order-service",
      source: "api-gateway",
      target: "order-service",
      requestCount: 100,
      successfulRequests: 100,
      failedRequests: 0,
      errorRate: 0,
      averageLatencyMs: 120,
      p95LatencyMs: 260,
      healthStatus: "healthy"
    }
  ],
  summary: {
    totalServices: 2,
    totalDependencies: 1,
    healthyServices: 1,
    warningServices: 1,
    criticalServices: 0,
    unknownServices: 0,
    unresolvedRelationships: 0
  },
  metadata: {
    from: new Date().toISOString(),
    to: new Date().toISOString(),
    generatedAt: new Date().toISOString(),
    truncated: false,
    isFiltered: false,
    completeSummary: { totalServices: 2, totalDependencies: 1 }
  }
};

describe("ServiceMapPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders discovered nodes, opens service details panel, and forwards health filter", async () => {
    depApi.fetchDependenciesRequest.mockResolvedValue(SAMPLE_GRAPH);
    depApi.fetchServiceDetailRequest.mockResolvedValue({
      service: SAMPLE_GRAPH.nodes[1],
      incomingDependencies: [
        { source: "api-gateway", requestCount: 100, errorRate: 0, averageLatencyMs: 120 }
      ],
      outgoingDependencies: [],
      topEndpoints: [
        { method: "POST", route: "/api/orders", avgLatencyMs: 120, totalRequests: 100 }
      ],
      recentFailedRequests: []
    });

    renderServiceMap();

    expect(await screen.findByText("api-gateway")).toBeInTheDocument();
    expect(screen.getByText("order-service")).toBeInTheDocument();
    expect(screen.getByLabelText("api-gateway (Warning)")).toBeInTheDocument();
    expect(screen.getByLabelText("order-service (Healthy)")).toBeInTheDocument();

    // Clicking a service node opens its details panel.
    fireEvent.click(screen.getByText("order-service"));
    const panel = await screen.findByRole("complementary", { name: "Service details" });
    expect(within(panel).getByText("POST")).toBeInTheDocument();
    expect(within(panel).getByText("/api/orders")).toBeInTheDocument();

    // Filtering by health status triggers a backend query.
    fireEvent.change(screen.getByLabelText("Filter by health status"), {
      target: { value: "critical" }
    });
    await waitFor(() => {
      expect(depApi.fetchDependenciesRequest).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({ healthStatus: "critical" })
      );
    });
  });

  it("shows empty state when no services are discovered", async () => {
    depApi.fetchDependenciesRequest.mockResolvedValue({
      nodes: [],
      edges: [],
      summary: {
        totalServices: 0,
        totalDependencies: 0,
        healthyServices: 0,
        warningServices: 0,
        criticalServices: 0,
        unknownServices: 0,
        unresolvedRelationships: 0
      },
      metadata: {
        from: new Date().toISOString(),
        to: new Date().toISOString(),
        generatedAt: new Date().toISOString(),
        truncated: false,
        isFiltered: false
      }
    });

    renderServiceMap();
    expect(
      await screen.findByText("No services discovered in this time range")
    ).toBeInTheDocument();
  });

  it("shows error state with working retry on initial failure", async () => {
    depApi.fetchDependenciesRequest.mockRejectedValueOnce(new Error("Graph API unreachable"));
    renderServiceMap();

    expect(await screen.findByRole("alert")).toHaveTextContent("Graph API unreachable");

    depApi.fetchDependenciesRequest.mockResolvedValueOnce(SAMPLE_GRAPH);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("api-gateway")).toBeInTheDocument();
  });
});
