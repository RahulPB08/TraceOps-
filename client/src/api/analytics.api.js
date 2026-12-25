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

export async function fetchOverviewRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/overview`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchTimeseriesRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/timeseries`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchEndpointsRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/endpoints`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchErrorsRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/errors`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchRequestsRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/requests`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchRequestDetailRequest(projectId, requestId) {
  const { data } = await http.get(
    `/projects/${projectId}/requests/${encodeURIComponent(requestId)}`
  );
  return data.data;
}

export async function fetchTracesRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/traces`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchTraceDetailRequest(projectId, traceId) {
  const { data } = await http.get(`/projects/${projectId}/traces/${encodeURIComponent(traceId)}`);
  return data.data;
}
