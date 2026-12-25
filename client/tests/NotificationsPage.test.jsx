import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { NotificationsPage } from "../src/pages/NotificationsPage.jsx";
import * as notifApi from "../src/api/notifications.api.js";

vi.mock("../src/api/notifications.api.js", () => ({
  fetchNotificationOverviewRequest: vi.fn(),
  fetchNotificationIntegrationsRequest: vi.fn(),
  fetchNotificationDeliveriesRequest: vi.fn(),
  createNotificationIntegrationRequest: vi.fn(),
  updateNotificationIntegrationRequest: vi.fn(),
  setNotificationIntegrationStatusRequest: vi.fn(),
  deleteNotificationIntegrationRequest: vi.fn(),
  testNotificationIntegrationRequest: vi.fn(),
  retryNotificationDeliveryRequest: vi.fn()
}));

vi.mock("../src/api/projects.api.js", () => ({
  listProjectsRequest: vi.fn().mockResolvedValue([])
}));

function renderPage() {
  return render(
    <MemoryRouter
      initialEntries={["/projects/proj-1/notifications"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/notifications" element={<NotificationsPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

const SAMPLE_OVERVIEW = {
  totalIntegrations: 1,
  enabledIntegrations: 1,
  pendingDeliveries: 0,
  scheduledRetries: 1,
  deliveredNotifications: 5,
  failedNotifications: 1,
  cancelledDeliveries: 0,
  deliverySuccessRatePercent: 83.33
};

const SAMPLE_INTEGRATION = {
  id: "intg-1",
  name: "Prod Slack",
  provider: "slack",
  destinationPreview: "https://hooks.slack.com/…XYZ1",
  hasSigningSecret: false,
  eventTypes: ["incident.created", "incident.resolved"],
  minimumSeverity: "warning",
  serviceNames: ["payment-service"],
  sourceTypes: ["alert_rule", "uptime_monitor"],
  enabled: true,
  healthStatus: "healthy",
  lastSuccessfulDeliveryAt: new Date().toISOString()
};

const SAMPLE_DELIVERIES = {
  items: [
    {
      id: "del-1",
      eventType: "incident.created",
      incidentTitle: "Payment error spike",
      integrationName: "Prod Slack",
      provider: "slack",
      status: "failed",
      attemptCount: 5,
      maxAttempts: 5,
      lastAttemptAt: new Date().toISOString()
    }
  ],
  pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 }
};

describe("NotificationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders overview KPIs, integration list, test action, and delivery history retry", async () => {
    notifApi.fetchNotificationOverviewRequest.mockResolvedValue(SAMPLE_OVERVIEW);
    notifApi.fetchNotificationIntegrationsRequest.mockResolvedValue([SAMPLE_INTEGRATION]);
    notifApi.fetchNotificationDeliveriesRequest.mockResolvedValue(SAMPLE_DELIVERIES);
    notifApi.testNotificationIntegrationRequest.mockResolvedValue({
      success: true,
      httpStatus: 200,
      durationMs: 42
    });
    notifApi.retryNotificationDeliveryRequest.mockResolvedValue({});

    renderPage();

    expect(await screen.findByText("Prod Slack")).toBeInTheDocument();
    expect(screen.getByText("83.33%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Test Prod Slack" }));
    await waitFor(() => {
      expect(notifApi.testNotificationIntegrationRequest).toHaveBeenCalledWith("proj-1", "intg-1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Delivery History (1)" }));
    expect(await screen.findByText("Payment error spike")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(notifApi.retryNotificationDeliveryRequest).toHaveBeenCalledWith("proj-1", "del-1");
    });
  });

  it("shows dynamic signing secret field for custom webhook creation", async () => {
    notifApi.fetchNotificationOverviewRequest.mockResolvedValue({
      ...SAMPLE_OVERVIEW,
      totalIntegrations: 0,
      enabledIntegrations: 0
    });
    notifApi.fetchNotificationIntegrationsRequest.mockResolvedValue([]);
    notifApi.fetchNotificationDeliveriesRequest.mockResolvedValue({
      items: [],
      pagination: { page: 1, totalPages: 1, totalItems: 0 }
    });
    notifApi.createNotificationIntegrationRequest.mockResolvedValue(SAMPLE_INTEGRATION);

    renderPage();
    expect(await screen.findByText("No notification integrations configured")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add Integration" }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText("Provider"), {
      target: { value: "custom_webhook" }
    });
    expect(
      within(dialog).getByLabelText("Signing Secret (HMAC-SHA256, optional)")
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Integration Name"), {
      target: { value: "Ops Webhook" }
    });
    fireEvent.change(within(dialog).getByLabelText(/Webhook URL/), {
      target: { value: "https://hooks.example.com/traceops" }
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Integration" }));

    await waitFor(() => {
      expect(notifApi.createNotificationIntegrationRequest).toHaveBeenCalledWith(
        "proj-1",
        expect.objectContaining({
          name: "Ops Webhook",
          provider: "custom_webhook",
          webhookUrl: "https://hooks.example.com/traceops"
        })
      );
    });
  });
});
