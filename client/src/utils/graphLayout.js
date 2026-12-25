const HORIZONTAL_GAP = 300;
const VERTICAL_GAP = 175;
const ORIGIN_X = 60;
const ORIGIN_Y = 40;

/**
 * Deterministic layered graph layout (left-to-right or top-to-bottom).
 * Safely handles multiple roots, isolated services, bidirectional edges, and cycles
 * without requiring an external layout library.
 */
export function computeServiceLayout(nodes = [], edges = [], direction = "TB") {
  if (nodes.length === 0) {
    return new Map();
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const outgoing = new Map();
  const inDegree = new Map();

  for (const node of nodes) {
    outgoing.set(node.id, []);
    inDegree.set(node.id, 0);
  }

  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target) || edge.source === edge.target) {
      continue;
    }
    outgoing.get(edge.source).push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
  }

  for (const list of outgoing.values()) {
    list.sort();
  }

  // Prefer natural roots (inDegree === 0); fallback to sorted nodes for pure cycles.
  const roots = nodes
    .map((n) => n.id)
    .filter((id) => inDegree.get(id) === 0)
    .sort();
  const startQueue = roots.length > 0 ? roots : nodes.map((n) => n.id).sort();

  const layerByNode = new Map();
  const visited = new Set();
  const queue = [];

  for (const id of startQueue) {
    if (!visited.has(id)) {
      visited.add(id);
      layerByNode.set(id, 0);
      queue.push(id);
    }
    // Only seed a single node if all nodes are in a pure cycle.
    if (roots.length === 0) break;
  }

  while (queue.length > 0) {
    const current = queue.shift();
    const currentLayer = layerByNode.get(current) || 0;

    for (const neighbor of outgoing.get(current) || []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        layerByNode.set(neighbor, currentLayer + 1);
        queue.push(neighbor);
      }
    }
  }

  // Assign any remaining unvisited cyclic components deterministically.
  for (const node of [...nodes].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!layerByNode.has(node.id)) {
      layerByNode.set(node.id, 0);
    }
  }

  const layers = new Map();
  for (const [id, layer] of layerByNode.entries()) {
    if (!layers.has(layer)) {
      layers.set(layer, []);
    }
    layers.get(layer).push(id);
  }

  for (const ids of layers.values()) {
    ids.sort();
  }

  const maxLayerSize = Math.max(...Array.from(layers.values()).map((ids) => ids.length));
  const positions = new Map();

  for (const [layer, ids] of Array.from(layers.entries()).sort((a, b) => a[0] - b[0])) {
    const offset =
      ((maxLayerSize - ids.length) * (direction === "TB" ? HORIZONTAL_GAP : VERTICAL_GAP)) / 2;

    ids.forEach((id, index) => {
      if (direction === "LR") {
        positions.set(id, {
          x: ORIGIN_X + layer * HORIZONTAL_GAP,
          y: ORIGIN_Y + offset + index * VERTICAL_GAP
        });
      } else {
        positions.set(id, {
          x: ORIGIN_X + offset + index * HORIZONTAL_GAP,
          y: ORIGIN_Y + layer * VERTICAL_GAP
        });
      }
    });
  }

  return positions;
}

export function getHealthStyle(healthStatus) {
  switch (healthStatus) {
    case "healthy":
      return {
        label: "Healthy",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        borderClass: "border-emerald-300",
        dotClass: "bg-emerald-500",
        stroke: "#10b981"
      };
    case "warning":
      return {
        label: "Warning",
        badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
        borderClass: "border-amber-400",
        dotClass: "bg-amber-500",
        stroke: "#f59e0b"
      };
    case "critical":
      return {
        label: "Critical",
        badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
        borderClass: "border-rose-400",
        dotClass: "bg-rose-500",
        stroke: "#e11d48"
      };
    default:
      return {
        label: "Unknown",
        badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
        borderClass: "border-slate-300",
        dotClass: "bg-slate-400",
        stroke: "#64748b"
      };
  }
}

export function computeEdgeStrokeWidth(requestCount, maxRequestCount) {
  if (!maxRequestCount || maxRequestCount <= 1) return 2;
  const ratio = Math.min(1, Math.max(0, requestCount / maxRequestCount));
  return Number((1.5 + ratio * 3.5).toFixed(2));
}
