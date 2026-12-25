import { asyncHandler } from "../utils/asyncHandler.js";
import {
  createIntegration,
  listIntegrations,
  getIntegrationById,
  updateIntegration,
  setIntegrationStatus,
  deleteIntegration,
  sendTestNotification
} from "../services/notificationIntegration.service.js";
import {
  getNotificationOverview,
  listDeliveries,
  getDeliveryById,
  listDeliveriesForIncident,
  retryDeliveryManually
} from "../services/notificationDelivery.service.js";

export const notificationsListIntegrations = asyncHandler(async (req, res) => {
  const integrations = await listIntegrations(req.project._id);
  return res.status(200).json({ success: true, data: { integrations } });
});

export const notificationsCreateIntegration = asyncHandler(async (req, res) => {
  const integration = await createIntegration(req.project._id, req.user.id, req.body);
  return res.status(201).json({ success: true, data: { integration } });
});

export const notificationsGetIntegration = asyncHandler(async (req, res) => {
  const integration = await getIntegrationById(req.project._id, req.params.integrationId);
  return res.status(200).json({ success: true, data: { integration } });
});

export const notificationsUpdateIntegration = asyncHandler(async (req, res) => {
  const integration = await updateIntegration(req.project._id, req.params.integrationId, req.body);
  return res.status(200).json({ success: true, data: { integration } });
});

export const notificationsSetIntegrationStatus = asyncHandler(async (req, res) => {
  const integration = await setIntegrationStatus(
    req.project._id,
    req.params.integrationId,
    req.body.enabled
  );
  return res.status(200).json({ success: true, data: { integration } });
});

export const notificationsDeleteIntegration = asyncHandler(async (req, res) => {
  await deleteIntegration(req.project._id, req.params.integrationId);
  return res.status(200).json({ success: true, data: { deleted: true } });
});

export const notificationsTestIntegration = asyncHandler(async (req, res) => {
  const result = await sendTestNotification(req.project._id, req.params.integrationId);
  return res.status(200).json({ success: true, data: result });
});

export const notificationsOverview = asyncHandler(async (req, res) => {
  const data = await getNotificationOverview(req.project._id, req.query.range);
  return res.status(200).json({ success: true, data });
});

export const notificationsListDeliveries = asyncHandler(async (req, res) => {
  const data = await listDeliveries(req.project._id, req.query);
  return res.status(200).json({ success: true, data });
});

export const notificationsGetDelivery = asyncHandler(async (req, res) => {
  const delivery = await getDeliveryById(req.project._id, req.params.deliveryId);
  return res.status(200).json({ success: true, data: { delivery } });
});

export const notificationsIncidentDeliveries = asyncHandler(async (req, res) => {
  const deliveries = await listDeliveriesForIncident(req.project._id, req.params.incidentId);
  return res.status(200).json({ success: true, data: { deliveries } });
});

export const notificationsRetryDelivery = asyncHandler(async (req, res) => {
  const data = await retryDeliveryManually(req.project._id, req.params.deliveryId);
  return res.status(200).json({ success: true, data });
});
