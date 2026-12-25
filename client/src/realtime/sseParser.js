const MAX_BUFFER_BYTES = 128 * 1024;

/**
 * Incremental Server-Sent Events parser handling:
 * - Events split across chunks & multiple events in a single chunk
 * - Multiline data fields, CRLF and LF endings
 * - Heartbeat comments (": heartbeat")
 * - Invalid JSON & oversized buffer protection
 */
export function createSseParser({ onEvent, onComment, onRetry } = {}) {
  let buffer = "";

  function processBlock(rawBlock) {
    if (!rawBlock) return;
    const lines = rawBlock.split("\n");
    let id = null;
    let event = "message";
    const dataLines = [];
    let isCommentOnly = true;

    for (const line of lines) {
      if (line.startsWith(":")) {
        onComment?.(line.slice(1).trim());
        continue;
      }
      isCommentOnly = false;
      const colonIdx = line.indexOf(":");
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
      if (value.startsWith(" ")) value = value.slice(1);

      if (field === "id") id = value;
      else if (field === "event") event = value;
      else if (field === "data") dataLines.push(value);
      else if (field === "retry") {
        const parsedRetry = Number(value);
        if (Number.isInteger(parsedRetry) && parsedRetry >= 500) {
          onRetry?.(parsedRetry);
        }
      }
    }

    if (isCommentOnly || dataLines.length === 0) return;

    const rawData = dataLines.join("\n");
    let parsed = rawData;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      // Ignore malformed JSON payloads safely instead of breaking the stream.
      return;
    }

    onEvent?.({
      id: id ?? parsed?.id ?? null,
      event: event || parsed?.type || "message",
      data: parsed
    });
  }

  function feed(chunkText) {
    if (!chunkText) return;
    buffer += chunkText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

    if (buffer.length > MAX_BUFFER_BYTES) {
      // Guard against unbounded memory growth from malformed streams without delimiters.
      buffer = "";
      return;
    }

    let separatorIdx;
    while ((separatorIdx = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, separatorIdx);
      buffer = buffer.slice(separatorIdx + 2);
      processBlock(block);
    }
  }

  function reset() {
    buffer = "";
  }

  return { feed, reset };
}
