import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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

function renderRequests() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/requests"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/requests" element={<RequestsPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("RequestsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analyticsApi.fetchOverviewRequest.mockResolvedValue({ services: ["demo-api"] });
    analyticsApi.fetchRequestsRequest.mockResolvedValue({
      items: [
        {
          eventId: "e1",
          requestId: "req-1",
          traceId: "a".repeat(32),
          serviceName: "demo-api",
          method: "GET",
          route: "/api/products/:id",
          statusCode: 200,
          durationMs: 35,
          startedAt: new Date().toISOString()
        }
      ],
      pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }
    });
  });

  it("renders request rows and triggers filtered backend requests", async () => {
    renderRequests();

    expect(await screen.findByText("/api/products/:id")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by HTTP method"), {
      target: { value: "POST" }
    });
    fireEvent.change(screen.getByLabelText("Filter by status code"), {
      target: { value: "5xx" }
    });

    await waitFor(() => {
      expect(analyticsApi.fetchRequestsRequest).toHaveBeenLastCalledWith(
        "proj-1",
        expect.objectContaining({
          method: "POST",
          status: "5xx",
          page: 1
        })
      );
    });
  });
});
