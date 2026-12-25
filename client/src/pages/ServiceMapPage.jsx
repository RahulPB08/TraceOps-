import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams } from "react-router-dom";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  useNodesState,
  useEdgesState
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { RefreshCw, RotateCcw, Network, Search, AlertTriangle, Info } from "lucide-react";
import { AppShell } from "../components/layout/AppShell.jsx";
import { fetchDependenciesRequest } from "../api/dependencies.api.js";
import { extractErrorMessage } from "../api/http.js";
import { MetricCard } from "../components/common/MetricCard.jsx";
import { TimeRangeSelector } from "../components/common/TimeRangeSelector.jsx";
import { LoadingSpinner } from "../components/common/LoadingSpinner.jsx";
import { ErrorState } from "../components/common/ErrorState.jsx";
import { EmptyState } from "../components/common/EmptyState.jsx";
import { Button } from "../components/common/Button.jsx";
import { ServiceNode } from "../components/graph/ServiceNode.jsx";
import { DependencyEdge } from "../components/graph/DependencyEdge.jsx";
import { ServiceDetailsPanel } from "../components/graph/ServiceDetailsPanel.jsx";
import { DependencyDetailsPanel } from "../components/graph/DependencyDetailsPanel.jsx";
import { computeServiceLayout, computeEdgeStrokeWidth } from "../utils/graphLayout.js";
import { formatDateTime } from "../utils/format.js";

const POLL_INTERVAL_MS = 30000;
const NODE_TYPES = { serviceNode: ServiceNode };
const EDGE_TYPES = { dependencyEdge: DependencyEdge };

export function ServiceMapPage() {
  const { projectId } = useParams();

  const [range, setRange] = useState("24h");
  const [searchInput, setSearchInput] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [healthFilter, setHealthFilter] = useState("");
  const [minRequests, setMinRequests] = useState("");
  const [highlightNeighbors, setHighlightNeighbors] = useState(true);

  const [graphData, setGraphData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [refreshError, setRefreshError] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

  const [selectedService, setSelectedService] = useState(null);
  const [selectedEdge, setSelectedEdge] = useState(null);

  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  // Preserve user-dragged node coordinates across routine metric refreshes.
  const userPositionsRef = useRef(new Map());
  const inFlightRef = useRef(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setServiceFilter(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadGraph = useCallback(
    async ({ silent = false } = {}) => {
      if (silent && inFlightRef.current) {
        return;
      }

      const seq = ++requestSeqRef.current;
      inFlightRef.current = true;
      if (silent) setRefreshing(true);
      else setLoading(true);

      try {
        const result = await fetchDependenciesRequest(projectId, {
          range,
          service: serviceFilter,
          healthStatus: healthFilter,
          minRequests: minRequests !== "" ? Number(minRequests) : undefined
        });

        if (seq !== requestSeqRef.current) return;

        setGraphData(result);
        setError(null);
        setRefreshError(null);
        setLastUpdatedAt(result.metadata?.generatedAt || new Date().toISOString());
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        const message = extractErrorMessage(err, "Unable to load service dependency map.");
        // Preserve the last successful graph when a background refresh fails transiently.
        if (silent) {
          setRefreshError(message);
        } else {
          setError(message);
        }
      } finally {
        if (seq === requestSeqRef.current) {
          inFlightRef.current = false;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [projectId, range, serviceFilter, healthFilter, minRequests]
  );

  useEffect(() => {
    void loadGraph({ silent: false });
  }, [loadGraph]);

  // Pause background polling when the browser tab is hidden.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadGraph({ silent: true });
      }
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [loadGraph]);

  const handleSelectEdge = useCallback(
    (edgeId) => {
      const match = graphData?.edges?.find((e) => e.id === edgeId);
      if (match) {
        setSelectedService(null);
        setSelectedEdge({ source: match.source, target: match.target, id: match.id });
      }
    },
    [graphData?.edges]
  );

  const neighborSet = useMemo(() => {
    if (!selectedService || !highlightNeighbors || !graphData?.edges) {
      return null;
    }
    const set = new Set([selectedService]);
    for (const edge of graphData.edges) {
      if (edge.source === selectedService || edge.target === selectedService) {
        set.add(edge.source);
        set.add(edge.target);
      }
    }
    return set;
  }, [selectedService, highlightNeighbors, graphData?.edges]);

  // Sync React Flow nodes & edges whenever graph data or selection changes.
  useEffect(() => {
    const rawNodes = graphData?.nodes || [];
    const rawEdges = graphData?.edges || [];

    const layoutPositions = computeServiceLayout(rawNodes, rawEdges, "TB");
    const edgeIdSet = new Set(rawEdges.map((e) => e.id));
    const maxCount = rawEdges.reduce((max, e) => Math.max(max, e.requestCount || 0), 1);

    setNodes(
      rawNodes.map((node) => {
        const position = userPositionsRef.current.get(node.id) ||
          layoutPositions.get(node.id) || { x: 0, y: 0 };
        const dimmed = neighborSet ? !neighborSet.has(node.id) : false;

        return {
          id: node.id,
          type: "serviceNode",
          position,
          selected: selectedService === node.id,
          data: {
            ...node,
            dimmed
          }
        };
      })
    );

    setEdges(
      rawEdges.map((edge) => {
        const isBidirectional = edgeIdSet.has(`${edge.target}->${edge.source}`);
        const dimmed =
          selectedService && highlightNeighbors
            ? edge.source !== selectedService && edge.target !== selectedService
            : false;

        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          type: "dependencyEdge",
          selected: selectedEdge?.id === edge.id,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 16,
            height: 16,
            color:
              edge.healthStatus === "critical"
                ? "#e11d48"
                : edge.healthStatus === "warning"
                  ? "#f59e0b"
                  : "#64748b"
          },
          data: {
            ...edge,
            isBidirectional,
            dimmed,
            strokeWidth: computeEdgeStrokeWidth(edge.requestCount, maxCount),
            onSelect: handleSelectEdge
          }
        };
      })
    );
  }, [
    graphData,
    selectedService,
    selectedEdge,
    neighborSet,
    highlightNeighbors,
    handleSelectEdge,
    setNodes,
    setEdges
  ]);

  const handleNodeDragStop = useCallback((_event, node) => {
    userPositionsRef.current.set(node.id, node.position);
  }, []);

  const handleResetLayout = useCallback(() => {
    userPositionsRef.current.clear();
    const rawNodes = graphData?.nodes || [];
    const rawEdges = graphData?.edges || [];
    const freshPositions = computeServiceLayout(rawNodes, rawEdges, "TB");

    setNodes((prev) =>
      prev.map((node) => ({
        ...node,
        position: freshPositions.get(node.id) || node.position
      }))
    );
  }, [graphData, setNodes]);

  const summary = graphData?.summary;
  const metadata = graphData?.metadata;
  const completeSummary = metadata?.completeSummary;

  return (
    <AppShell
      title="Service Map"
      subtitle="Runtime service dependencies discovered automatically from distributed traces"
      actions={
        <div className="flex items-center gap-2">
          <TimeRangeSelector value={range} onChange={setRange} />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => loadGraph({ silent: Boolean(graphData) })}
            disabled={refreshing}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={handleResetLayout} title="Reset layout">
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </Button>
        </div>
      }
    >
      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search services"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Filter by service name..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <select
          aria-label="Filter by health status"
          value={healthFilter}
          onChange={(e) => setHealthFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All health states</option>
          <option value="healthy">Healthy</option>
          <option value="warning">Warning</option>
          <option value="critical">Critical</option>
          <option value="unknown">Unknown</option>
        </select>

        <input
          type="number"
          min="1"
          aria-label="Minimum interaction count"
          value={minRequests}
          onChange={(e) => setMinRequests(e.target.value)}
          placeholder="Min calls"
          className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400"
        />

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={highlightNeighbors}
            onChange={(e) => setHighlightNeighbors(e.target.checked)}
            className="rounded border-slate-300"
          />
          Highlight connected neighbors
        </label>

        {lastUpdatedAt && (
          <span className="ml-auto text-xs text-slate-400">
            Updated {formatDateTime(lastUpdatedAt)}
          </span>
        )}
      </div>

      {/* Transient refresh failure banner (keeps previous graph visible) */}
      {refreshError && (
        <div
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 flex items-center gap-2"
          role="status"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>Refresh failed ({refreshError}). Showing the last successfully loaded graph.</span>
        </div>
      )}

      {loading && <LoadingSpinner label="Discovering service dependencies..." />}
      {!loading && error && <ErrorState message={error} onRetry={() => loadGraph()} />}

      {!loading && !error && graphData && (
        <div className="space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricCard
              label="Services"
              value={String(summary.totalServices)}
              subtitle={
                metadata?.isFiltered && completeSummary
                  ? `of ${completeSummary.totalServices} observed`
                  : "Discovered"
              }
            />
            <MetricCard
              label="Dependencies"
              value={String(summary.totalDependencies)}
              subtitle={
                metadata?.isFiltered && completeSummary
                  ? `of ${completeSummary.totalDependencies} edges`
                  : "Directed edges"
              }
            />
            <MetricCard label="Healthy" value={String(summary.healthyServices)} tone="success" />
            <MetricCard label="Warning" value={String(summary.warningServices)} tone="warning" />
            <MetricCard label="Critical" value={String(summary.criticalServices)} tone="danger" />
            <MetricCard label="Unknown" value={String(summary.unknownServices)} />
          </div>

          {(metadata?.truncated || summary.unresolvedRelationships > 0) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div className="space-y-0.5">
                {metadata?.truncated && (
                  <p>
                    <strong>Partial graph:</strong> Query limits were reached for this time window.
                    Narrow the time range for complete coverage.
                  </p>
                )}
                {summary.unresolvedRelationships > 0 && (
                  <p>
                    <strong>{summary.unresolvedRelationships} unresolved parent link(s):</strong>{" "}
                    Child spans whose parent span was not found were excluded from dependency edges
                    rather than guessed.
                  </p>
                )}
              </div>
            </div>
          )}

          {graphData.nodes.length === 0 ? (
            <EmptyState
              icon={Network}
              title={
                metadata?.isFiltered
                  ? "No services match your current filters"
                  : "No services discovered in this time range"
              }
              description={
                metadata?.isFiltered
                  ? "Clear filters or widen the time range to view the complete observed service graph."
                  : "Run the 4-service demo (`npm run dev:microservices` + `npm run demo:traces`) to automatically discover service dependencies."
              }
            />
          ) : (
            <div className="flex flex-col xl:flex-row gap-4 items-stretch">
              <div className="flex-1 h-[620px] rounded-xl border border-slate-200 bg-white overflow-hidden">
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={NODE_TYPES}
                  edgeTypes={EDGE_TYPES}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeDragStop={handleNodeDragStop}
                  onNodeClick={(_event, node) => {
                    setSelectedEdge(null);
                    setSelectedService(node.id);
                  }}
                  onEdgeClick={(_event, edge) => handleSelectEdge(edge.id)}
                  onPaneClick={() => {
                    setSelectedService(null);
                    setSelectedEdge(null);
                  }}
                  fitView
                  fitViewOptions={{ padding: 0.25 }}
                  minZoom={0.3}
                  maxZoom={2}
                >
                  <Background color="#cbd5e1" gap={20} />
                  <Controls showInteractive={false} />
                  <MiniMap
                    pannable
                    zoomable
                    nodeColor={(n) => {
                      const status = n.data?.healthStatus;
                      if (status === "critical") return "#e11d48";
                      if (status === "warning") return "#f59e0b";
                      if (status === "healthy") return "#10b981";
                      return "#94a3b8";
                    }}
                  />
                </ReactFlow>
              </div>

              {selectedService && (
                <ServiceDetailsPanel
                  projectId={projectId}
                  serviceName={selectedService}
                  range={range}
                  onClose={() => setSelectedService(null)}
                />
              )}

              {selectedEdge && (
                <DependencyDetailsPanel
                  projectId={projectId}
                  source={selectedEdge.source}
                  target={selectedEdge.target}
                  range={range}
                  onClose={() => setSelectedEdge(null)}
                />
              )}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-start gap-2 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <p>
              Edges reflect observed parent-child spans between different instrumented services
              (edge latency is downstream server processing time). Health badges are threshold-based
              indicators (minimum 20 requests; Warning: ≥5% 5xx or ≥1000ms P95; Critical: ≥10% 5xx
              or ≥2000ms P95) and do not detect whether an idle service is offline.
            </p>
          </div>
        </div>
      )}
    </AppShell>
  );
}
