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

export async function fetchDependenciesRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/dependencies`, {
    params: cleanParams(params)
  });
  return data.data;
}

export async function fetchServiceDetailRequest(projectId, serviceName, params) {
  const { data } = await http.get(
    `/projects/${projectId}/services/${encodeURIComponent(serviceName)}`,
    { params: cleanParams(params) }
  );
  return data.data;
}

export async function fetchDependencyDetailRequest(projectId, params) {
  const { data } = await http.get(`/projects/${projectId}/dependencies/details`, {
    params: cleanParams(params)
  });
  return data.data;
}
