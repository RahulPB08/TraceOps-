import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { NotificationDeliveryDetailPage } from "../src/pages/NotificationDeliveryDetailPage.jsx";
import * as notifApi from "../src/api/notifications.api.js";

vi.mock("../src/api/notifications.api.js", () => ({
  fetchNotificationDeliveryDetailRequest: vi.fn(),
  retryNotificationDeliveryRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

describe("NotificationDeliveryDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders delivery metadata, attempt timeline, incident link, and safe payload preview", async () => {
    const nowIso = new Date().toISOString();
    notifApi.fetchNotificationDeliveryDetailRequest.mockResolvedValue({
      id: "del-9",
      eventId: "inc:i1:incident.created",
      eventType: "incident.created",
      incidentId: "i1",
      incidentTitle: "Payment Service Down",
      integrationName: "Ops Webhook",
      provider: "custom_webhook",
      status: "delivered",
      attemptCount: 2,
      maxAttempts: 5,
      deliveredAt: nowIso,
      attempts: [
        {
          attemptNumber: 1,
          startedAt: nowIso,
          durationMs: 120,
          httpStatus: 503,
          outcome: "http_error",
          errorMessage: "Webhook returned HTTP 503"
        },
        {
          attemptNumber: 2,
          startedAt: nowIso,
          durationMs: 45,
          httpStatus: 200,
          outcome: "success",
          errorMessage: null
        }
      ],
      payloadPreview: { schemaVersion: "1.0", eventType: "incident.created" }
    });

    render(
      <MemoryRouter
        initialEntries={["/projects/proj-1/notifications/deliveries/del-9"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route
                path="/projects/:projectId/notifications/deliveries/:deliveryId"
                element={<NotificationDeliveryDetailPage />}
              />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText("Incident Created")).toBeInTheDocument();
    expect(screen.getByText("Delivered")).toBeInTheDocument();
    expect(screen.getByText("Webhook returned HTTP 503")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Payment Service Down/ })).toHaveAttribute(
      "href",
      "/projects/proj-1/incidents/i1"
    );
  });
});
