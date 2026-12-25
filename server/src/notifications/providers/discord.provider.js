function truncate(text, max) {
  const s = String(text || "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function getEmbedColor(eventType, severity) {
  if (eventType === "incident.resolved") return 0x10b981; // emerald
  if (eventType === "incident.acknowledged") return 0x3b82f6; // blue
  return severity === "critical" ? 0xe11d48 : 0xf59e0b; // rose / amber
}

function getHeading(eventType, incident) {
  if (eventType === "incident.acknowledged") return "Incident Acknowledged";
  if (eventType === "incident.resolved") {
    return incident.resolutionType === "automatic"
      ? "Incident Resolved (Auto-Recovered)"
      : incident.resolutionType === "manual"
        ? "Incident Resolved (Manual)"
        : "Incident Closed (Config Change)";
  }
  return `${String(incident.severity || "warning").toUpperCase()} Incident Detected`;
}

export function formatDiscordPayload({
  eventType,
  occurredAt,
  incident,
  projectName,
  incidentUrl
}) {
  const heading = getHeading(eventType, incident);
  const title = truncate(incident.title, 200);
  const fields = [
    { name: "Project", value: truncate(projectName || "TraceOps", 100), inline: true },
    { name: "Service", value: truncate(incident.serviceName || "project-wide", 100), inline: true },
    { name: "Severity", value: String(incident.severity || "warning"), inline: true }
  ];

  if (incident.currentValue !== undefined && incident.currentValue !== null) {
    fields.push({
      name: "Value / Threshold",
      value: `${incident.currentValue} / ${incident.threshold}`,
      inline: true
    });
  }

  const embed = {
    title: truncate(`${heading}: ${title}`, 256),
    color: getEmbedColor(eventType, incident.severity),
    fields,
    timestamp: occurredAt ? new Date(occurredAt).toISOString() : new Date().toISOString()
  };

  if (incidentUrl) {
    embed.url = incidentUrl;
  }

  return {
    content: truncate(`TraceOps — ${heading}`, 200),
    allowed_mentions: { parse: [] },
    embeds: [embed]
  };
}

export function formatDiscordTestPayload({ projectName }) {
  return {
    content: "TraceOps Test Notification",
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: "TraceOps Test Notification",
        description: `Your notification integration is configured correctly for ${truncate(projectName || "TraceOps", 100)}. This is a test message, not an actual incident.`,
        color: 0x0f172a,
        timestamp: new Date().toISOString()
      }
    ]
  };
}
