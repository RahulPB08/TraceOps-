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

export async function fetchSdkHealthOverviewRequest(projectId) {
  const { data } = await http.get(`/projects/${projectId}/sdk-health/overview`);
  return data.data;
}

export async function fetchSdkInstancesRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/sdk-health/instances`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchSdkInstanceDetailRequest(projectId, instanceId) {
  const { data } = await http.get(
    `/projects/${projectId}/sdk-health/instances/${encodeURIComponent(instanceId)}`
  );
  return data.data;
}
