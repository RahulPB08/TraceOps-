import { Project } from "../models/Project.js";
import { RequestEvent } from "../models/RequestEvent.js";
import { generateApiKey, hashApiKey, getApiKeyPrefix } from "../utils/apiKey.js";

export function serializeProject(project) {
  return {
    id: project._id.toString(),
    ownerId: project.ownerId.toString(),
    name: project.name,
    description: project.description,
    apiKeyPrefix: project.apiKeyPrefix,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt
  };
}

export async function createProject(ownerId, { name, description = "" }) {
  const rawApiKey = generateApiKey();
  const apiKeyHash = hashApiKey(rawApiKey);
  const apiKeyPrefix = getApiKeyPrefix(rawApiKey);

  const project = await Project.create({
    ownerId,
    name,
    description,
    apiKeyHash,
    apiKeyPrefix
  });

  // Raw API key is returned only once here and never stored in plaintext.
  return {
    project: serializeProject(project),
    apiKey: rawApiKey
  };
}

export async function listProjectsByOwner(ownerId) {
  const projects = await Project.find({ ownerId }).sort({ createdAt: -1 });
  return projects.map(serializeProject);
}

export async function updateProject(project, updates) {
  if (updates.name !== undefined) {
    project.name = updates.name;
  }
  if (updates.description !== undefined) {
    project.description = updates.description;
  }

  await project.save();
  return serializeProject(project);
}

export async function deleteProject(project) {
  await RequestEvent.deleteMany({ projectId: project._id });
  await project.deleteOne();
}

export async function rotateProjectApiKey(project) {
  const rawApiKey = generateApiKey();
  project.apiKeyHash = hashApiKey(rawApiKey);
  project.apiKeyPrefix = getApiKeyPrefix(rawApiKey);

  await project.save();

  return {
    project: serializeProject(project),
    apiKey: rawApiKey
  };
}
