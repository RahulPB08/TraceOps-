import { http } from "./http.js";

export async function listProjectsRequest() {
  const { data } = await http.get("/projects");
  return data.data.projects;
}

export async function createProjectRequest(payload) {
  const { data } = await http.post("/projects", payload);
  return data.data;
}

export async function getProjectRequest(projectId) {
  const { data } = await http.get(`/projects/${projectId}`);
  return data.data.project;
}

export async function updateProjectRequest(projectId, payload) {
  const { data } = await http.patch(`/projects/${projectId}`, payload);
  return data.data.project;
}

export async function deleteProjectRequest(projectId) {
  const { data } = await http.delete(`/projects/${projectId}`);
  return data.data;
}

export async function rotateProjectKeyRequest(projectId) {
  const { data } = await http.post(`/projects/${projectId}/rotate-key`);
  return data.data;
}
