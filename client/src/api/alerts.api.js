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

export async function listAlertRulesRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/alert-rules`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function createAlertRuleRequest(projectId, payload) {
  const { data } = await http.post(`/projects/${projectId}/alert-rules`, payload);
  return data.data.rule;
}

export async function updateAlertRuleRequest(projectId, ruleId, payload) {
  const { data } = await http.patch(`/projects/${projectId}/alert-rules/${ruleId}`, payload);
  return data.data.rule;
}

export async function toggleAlertRuleStatusRequest(projectId, ruleId, enabled) {
  const { data } = await http.patch(`/projects/${projectId}/alert-rules/${ruleId}/status`, {
    enabled
  });
  return data.data.rule;
}

export async function deleteAlertRuleRequest(projectId, ruleId) {
  const { data } = await http.delete(`/projects/${projectId}/alert-rules/${ruleId}`);
  return data.data;
}

export async function previewAlertRuleRequest(projectId, payload) {
  const { data } = await http.post(`/projects/${projectId}/alert-rules/preview`, payload);
  return data.data;
}

export async function fetchIncidentOverviewRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/incidents/overview`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function listIncidentsRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/incidents`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchIncidentDetailRequest(projectId, incidentId) {
  const { data } = await http.get(`/projects/${projectId}/incidents/${incidentId}`);
  return data.data;
}

export async function acknowledgeIncidentRequest(projectId, incidentId) {
  const { data } = await http.post(`/projects/${projectId}/incidents/${incidentId}/acknowledge`);
  return data.data.incident;
}

export async function resolveIncidentRequest(projectId, incidentId, reason) {
  const { data } = await http.post(`/projects/${projectId}/incidents/${incidentId}/resolve`, {
    reason
  });
  return data.data.incident;
}
