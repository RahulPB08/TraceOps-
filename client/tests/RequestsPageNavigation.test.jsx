import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { RequestsPage } from "../src/pages/RequestsPage.jsx";
import * as analyticsApi from "../src/api/analytics.api.js";

vi.mock("../src/api/analytics.api.js", () => ({
  fetchRequestsRequest: vi.fn(),
  fetchOverviewRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function DetailProbe() {
  const { requestId } = useParams();
  return <div data-testid="detail-id">{requestId}</div>;
}

// BUG-001: spans of one distributed trace share a requestId, so the row must be addressed by eventId.
describe("RequestsPage row navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analyticsApi.fetchOverviewRequest.mockResolvedValue({ services: ["gateway", "inventory"] });
    const startedAt = new Date().toISOString();
    analyticsApi.fetchRequestsRequest.mockResolvedValue({
      items: [
        {
          eventId: "evt-inventory",
          requestId: "shared-request-id",
          traceId: "a".repeat(32),
          serviceName: "inventory",
          method: "GET",
          route: "/stock",
          statusCode: 200,
          durationMs: 4,
          startedAt
        },
        {
          eventId: "evt-gateway",
          requestId: "shared-request-id",
          traceId: "a".repeat(32),
          serviceName: "gateway",
          method: "GET",
          route: "/checkout",
          statusCode: 200,
          durationMs: 20,
          startedAt
        }
      ],
      pagination: { page: 1, limit: 20, totalItems: 2, totalPages: 1 }
    });
  });

  it("opens the clicked event, not whichever event shares its requestId", async () => {
    render(
      <MemoryRouter
        initialEntries={["/projects/proj-1/requests"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path="/projects/:projectId/requests" element={<RequestsPage />} />
              <Route path="/projects/:projectId/requests/:requestId" element={<DetailProbe />} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByText("/checkout"));
    expect(await screen.findByTestId("detail-id")).toHaveTextContent("evt-gateway");
  });
});
