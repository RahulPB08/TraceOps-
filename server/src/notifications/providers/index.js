import { formatSlackPayload, formatSlackTestPayload } from "./slack.provider.js";
import { formatDiscordPayload, formatDiscordTestPayload } from "./discord.provider.js";
import {
  formatCustomWebhookPayload,
  formatCustomWebhookTestPayload
} from "./customWebhook.provider.js";

export function formatProviderPayload(provider, context) {
  switch (provider) {
    case "slack":
      return formatSlackPayload(context);
    case "discord":
      return formatDiscordPayload(context);
    case "custom_webhook":
      return formatCustomWebhookPayload(context);
    default:
      throw new Error(`Unsupported notification provider: ${provider}`);
  }
}

export function formatProviderTestPayload(provider, context) {
  switch (provider) {
    case "slack":
      return formatSlackTestPayload(context);
    case "discord":
      return formatDiscordTestPayload(context);
    case "custom_webhook":
      return formatCustomWebhookTestPayload(context);
    default:
      throw new Error(`Unsupported notification provider: ${provider}`);
  }
}
