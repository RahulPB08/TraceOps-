import { Project } from "../models/Project.js";
import { RequestEvent } from "../models/RequestEvent.js";
import { AlertRule } from "../models/AlertRule.js";
import { Incident } from "../models/Incident.js";
import { SDKInstance } from "../models/SDKInstance.js";
import { UptimeMonitor } from "../models/UptimeMonitor.js";
import { UptimeCheck } from "../models/UptimeCheck.js";
import { NotificationIntegration } from "../models/NotificationIntegration.js";
import { NotificationEvent } from "../models/NotificationEvent.js";
import { NotificationDelivery } from "../models/NotificationDelivery.js";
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
  // Remove the project first so its API key stops authenticating before child data is cleared.
  await project.deleteOne();
  await Promise.all([
    RequestEvent.deleteMany({ projectId: project._id }),
    AlertRule.deleteMany({ projectId: project._id }),
    Incident.deleteMany({ projectId: project._id }),
    SDKInstance.deleteMany({ projectId: project._id }),
    UptimeMonitor.deleteMany({ projectId: project._id }),
    UptimeCheck.deleteMany({ projectId: project._id }),
    NotificationIntegration.deleteMany({ projectId: project._id }),
    NotificationEvent.deleteMany({ projectId: project._id }),
    NotificationDelivery.deleteMany({ projectId: project._id })
  ]);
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
