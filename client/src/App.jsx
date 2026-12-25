import { Routes, Route, Navigate, Outlet, useParams } from "react-router-dom";
import { ProtectedRoute } from "./components/layout/ProtectedRoute.jsx";
import { RealtimeMonitoringProvider } from "./context/RealtimeMonitoringContext.jsx";
import { LoginPage } from "./pages/LoginPage.jsx";
import { RegisterPage } from "./pages/RegisterPage.jsx";
import { ProjectsPage } from "./pages/ProjectsPage.jsx";
import { DashboardPage } from "./pages/DashboardPage.jsx";
import { RequestsPage } from "./pages/RequestsPage.jsx";
import { RequestDetailPage } from "./pages/RequestDetailPage.jsx";
import { EndpointsPage } from "./pages/EndpointsPage.jsx";
import { ErrorsPage } from "./pages/ErrorsPage.jsx";
import { IntegrationPage } from "./pages/IntegrationPage.jsx";
import { SettingsPage } from "./pages/SettingsPage.jsx";
import { TracesPage } from "./pages/TracesPage.jsx";
import { TraceDetailPage } from "./pages/TraceDetailPage.jsx";
import { ServiceMapPage } from "./pages/ServiceMapPage.jsx";
import { AlertRulesPage } from "./pages/AlertRulesPage.jsx";
import { IncidentsPage } from "./pages/IncidentsPage.jsx";
import { IncidentDetailPage } from "./pages/IncidentDetailPage.jsx";
import { SdkHealthPage } from "./pages/SdkHealthPage.jsx";
import { SdkInstanceDetailPage } from "./pages/SdkInstanceDetailPage.jsx";
import { UptimePage } from "./pages/UptimePage.jsx";
import { UptimeDetailPage } from "./pages/UptimeDetailPage.jsx";
import { NotificationsPage } from "./pages/NotificationsPage.jsx";
import { NotificationDeliveryDetailPage } from "./pages/NotificationDeliveryDetailPage.jsx";

function ProjectRealtimeScope() {
  const { projectId } = useParams();
  return (
    <ProtectedRoute>
      <RealtimeMonitoringProvider projectId={projectId}>
        <Outlet />
      </RealtimeMonitoringProvider>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route
        path="/projects"
        element={
          <ProtectedRoute>
            <ProjectsPage />
          </ProtectedRoute>
        }
      />

      <Route path="/projects/:projectId" element={<ProjectRealtimeScope />}>
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="requests/:requestId" element={<RequestDetailPage />} />
        <Route path="endpoints" element={<EndpointsPage />} />
        <Route path="errors" element={<ErrorsPage />} />
        <Route path="integration" element={<IntegrationPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="alert-rules" element={<AlertRulesPage />} />
        <Route path="incidents" element={<IncidentsPage />} />
        <Route path="incidents/:incidentId" element={<IncidentDetailPage />} />
        <Route path="sdk-health" element={<SdkHealthPage />} />
        <Route path="sdk-health/:instanceId" element={<SdkInstanceDetailPage />} />
        <Route path="uptime" element={<UptimePage />} />
        <Route path="uptime/:monitorId" element={<UptimeDetailPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route
          path="notifications/deliveries/:deliveryId"
          element={<NotificationDeliveryDetailPage />}
        />
        <Route path="dependencies" element={<ServiceMapPage />} />
        <Route path="traces" element={<TracesPage />} />
        <Route path="traces/:traceId" element={<TraceDetailPage />} />
      </Route>

      <Route path="/" element={<Navigate to="/projects" replace />} />
      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}
