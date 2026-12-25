function truncate(text, max) {
  const s = String(text || "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function getEventHeading(eventType, incident) {
  if (eventType === "incident.acknowledged") return "Incident Acknowledged";
  if (eventType === "incident.resolved") {
    return incident.resolutionType === "automatic"
      ? "Incident Resolved (Auto-Recovered)"
      : incident.resolutionType === "manual"
        ? "Incident Resolved (Manual)"
        : "Incident Closed (Configuration Change)";
  }
  return `${String(incident.severity || "warning").toUpperCase()} Incident Detected`;
}

// Neutralize Slack special mention sequences inside untrusted strings.
function neutralizeMentions(text) {
  return String(text || "")
    .replace(/<!here>/gi, "here")
    .replace(/<!channel>/gi, "channel")
    .replace(/<!everyone>/gi, "everyone")
    .replace(/<@[^>]+>/g, "[user]");
}

export function formatSlackPayload({ eventType, incident, projectName, incidentUrl }) {
  const heading = getEventHeading(eventType, incident);
  const title = neutralizeMentions(truncate(incident.title, 150));
  const service = neutralizeMentions(incident.serviceName || "project-wide");
  const details = [
    `Project: ${neutralizeMentions(projectName || incident.projectId || "TraceOps")}`,
    `Service: ${service}`,
    `Severity: ${incident.severity}`,
    `Status: ${incident.status}`,
    incident.currentValue !== undefined && incident.currentValue !== null
      ? `Observed value: ${incident.currentValue} (threshold: ${incident.threshold})`
      : null
  ]
    .filter(Boolean)
    .join("\n");

  const blocks = [
    {
      type: "header",
      text: { type: "plain_text", text: truncate(heading, 150), emoji: false }
    },
    {
      type: "section",
      text: { type: "plain_text", text: `${title}\n${details}`, emoji: false }
    }
  ];

  if (incidentUrl) {
    blocks.push({
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "View Incident", emoji: false },
          url: incidentUrl
        }
      ]
    });
  }

  return {
    text: truncate(`TraceOps: ${heading} — ${title}`, 300),
    blocks
  };
}

export function formatSlackTestPayload({ projectName }) {
  const safeProject = neutralizeMentions(projectName || "TraceOps");
  return {
    text: `TraceOps Test Notification (${safeProject})`,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: "TraceOps Test Notification", emoji: false }
      },
      {
        type: "section",
        text: {
          type: "plain_text",
          text: `Your notification integration is configured correctly for ${safeProject}. This is a test message, not an actual incident.`,
          emoji: false
        }
      }
    ]
  };
}
