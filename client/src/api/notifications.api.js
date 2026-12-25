import { http } from "./http.js";

function cleanParams(params = {}) {
  const cleaned = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export async function fetchNotificationIntegrationsRequest(projectId) {
  const { data } = await http.get(`/projects/${projectId}/notifications/integrations`);
  return data.data.integrations;
}

export async function createNotificationIntegrationRequest(projectId, payload) {
  const { data } = await http.post(`/projects/${projectId}/notifications/integrations`, payload);
  return data.data.integration;
}

export async function updateNotificationIntegrationRequest(projectId, integrationId, payload) {
  const { data } = await http.patch(
    `/projects/${projectId}/notifications/integrations/${integrationId}`,
    payload
  );
  return data.data.integration;
}

export async function setNotificationIntegrationStatusRequest(projectId, integrationId, enabled) {
  const { data } = await http.patch(
    `/projects/${projectId}/notifications/integrations/${integrationId}/status`,
    { enabled }
  );
  return data.data.integration;
}

export async function deleteNotificationIntegrationRequest(projectId, integrationId) {
  const { data } = await http.delete(
    `/projects/${projectId}/notifications/integrations/${integrationId}`
  );
  return data.data;
}

export async function testNotificationIntegrationRequest(projectId, integrationId) {
  const { data } = await http.post(
    `/projects/${projectId}/notifications/integrations/${integrationId}/test`
  );
  return data.data;
}

export async function fetchNotificationOverviewRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/notifications/overview`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchNotificationDeliveriesRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/notifications/deliveries`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchNotificationDeliveryDetailRequest(projectId, deliveryId) {
  const { data } = await http.get(`/projects/${projectId}/notifications/deliveries/${deliveryId}`);
  return data.data.delivery;
}

export async function retryNotificationDeliveryRequest(projectId, deliveryId) {
  const { data } = await http.post(
    `/projects/${projectId}/notifications/deliveries/${deliveryId}/retry`
  );
  return data.data;
}

export async function fetchIncidentNotificationsRequest(projectId, incidentId) {
  const { data } = await http.get(`/projects/${projectId}/incidents/${incidentId}/notifications`);
  return data.data.deliveries;
}
