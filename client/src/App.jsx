import { Routes, Route, Navigate } from "react-router-dom";
import { ProtectedRoute } from "./components/layout/ProtectedRoute.jsx";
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
import { TraceDetailPage } from "./pages/TraceDetailPage.jsx";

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
      <Route
        path="/projects/:projectId/dashboard"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/requests"
        element={
          <ProtectedRoute>
            <RequestsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/requests/:requestId"
        element={
          <ProtectedRoute>
            <RequestDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/endpoints"
        element={
          <ProtectedRoute>
            <EndpointsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/errors"
        element={
          <ProtectedRoute>
            <ErrorsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/integration"
        element={
          <ProtectedRoute>
            <IntegrationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/settings"
        element={
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/projects/:projectId/traces/:traceId"
        element={
          <ProtectedRoute>
            <TraceDetailPage />
          </ProtectedRoute>
        }
      />

      <Route path="/" element={<Navigate to="/projects" replace />} />
      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}
