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

export async function fetchUptimeOverviewRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/uptime/overview`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchUptimeMonitorsRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/uptime/monitors`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function createUptimeMonitorRequest(projectId, payload) {
  const { data } = await http.post(`/projects/${projectId}/uptime/monitors`, payload);
  return data.data.monitor;
}

export async function fetchUptimeMonitorDetailRequest(projectId, monitorId, params) {
  const { data } = await http.get(`/projects/${projectId}/uptime/monitors/${monitorId}`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function updateUptimeMonitorRequest(projectId, monitorId, payload) {
  const { data } = await http.patch(`/projects/${projectId}/uptime/monitors/${monitorId}`, payload);
  return data.data.monitor;
}

export async function setUptimeMonitorStatusRequest(projectId, monitorId, enabled) {
  const { data } = await http.patch(`/projects/${projectId}/uptime/monitors/${monitorId}/status`, {
    enabled
  });
  return data.data.monitor;
}

export async function deleteUptimeMonitorRequest(projectId, monitorId) {
  const { data } = await http.delete(`/projects/${projectId}/uptime/monitors/${monitorId}`);
  return data.data;
}

export async function runManualUptimeCheckRequest(projectId, monitorId) {
  const { data } = await http.post(`/projects/${projectId}/uptime/monitors/${monitorId}/check`);
  return data.data;
}

export async function fetchUptimeChecksRequest(projectId, monitorId, params) {
  const { data } = await http.get(`/projects/${projectId}/uptime/monitors/${monitorId}/checks`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchUptimeTimeseriesRequest(projectId, monitorId, params) {
  const { data } = await http.get(
    `/projects/${projectId}/uptime/monitors/${monitorId}/timeseries`,
    { params: cleanParams(params) }
  );
  return data.data;
}

export async function fetchUptimeOutagesRequest(projectId, monitorId, params) {
  const { data } = await http.get(`/projects/${projectId}/uptime/monitors/${monitorId}/outages`, {
    params: cleanParams(params)
  });
  return data.data;
}
