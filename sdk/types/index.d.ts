import type { IncomingMessage, ServerResponse } from "node:http";

export type ExpressNextFunction = (err?: unknown) => void;
export type ExpressMiddleware = (
  req: IncomingMessage & { route?: { path?: string }; originalUrl?: string; baseUrl?: string },
  res: ServerResponse,
  next: ExpressNextFunction
) => void;

export interface TraceOpsDiagnosticsOptions {
  enabled?: boolean;
  reportIntervalMs?: number;
  requestTimeoutMs?: number;
  endpoint?: string;
}

export interface TraceOpsOptions {
  apiKey?: string;
  serviceName?: string;
  endpoint?: string;
  enabled?: boolean;
  batchSize?: number;
  flushInterval?: number;
  flushIntervalMs?: number;
  maxQueueSize?: number;
  requestTimeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  ignorePaths?: Array<string | RegExp>;
  allowedTraceOrigins?: string[];
  diagnostics?: TraceOpsDiagnosticsOptions;
  fetchImpl?: typeof globalThis.fetch;
  onError?: ((error: Error) => void) | null;
}

export interface TraceOpsDroppedByReason {
  queueOverflow: number;
  retryExhausted: number;
  permanentRejection: number;
  shutdownTimeout: number;
}

export interface TraceOpsStats {
  instanceId: string;
  serviceName: string;
  sdkVersion: string;
  startedAt: string;
  queued: number;
  sent: number;
  dropped: number;
  isFlushing: boolean;
  eventsCollected: number;
  eventsDelivered: number;
  eventsDropped: number;
  queuedEvents: number;
  inFlightEvents: number;
  queueCapacity: number;
  maxObservedQueueSize: number;
  batchAttempts: number;
  successfulBatches: number;
  failedBatches: number;
  retryAttempts: number;
  timeouts: number;
  networkFailures: number;
  httpRejections: number;
  consecutiveFailures: number;
  droppedByReason: TraceOpsDroppedByReason;
  lastCollectedAt: string | null;
  lastSuccessfulDeliveryAt: string | null;
  lastFailedDeliveryAt: string | null;
  lastFlushAt: string | null;
  lastHealthReportAt: string | null;
}

export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  traceFlags: string;
}

export interface FlushResult {
  sent: number;
  dropped: number;
}

export interface HealthReportResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  sequence?: number;
  attempts?: number;
}

export interface ShutdownOptions {
  maxDrainRounds?: number;
}

export interface HealthReportOptions {
  isShutdown?: boolean;
  maxAttempts?: number;
}

export interface TraceOpsClient {
  middleware: ExpressMiddleware;
  instanceId: string;
  sdkVersion: string;
  enabled: boolean;
  flush(): Promise<FlushResult>;
  reportHealth(options?: HealthReportOptions): Promise<HealthReportResult>;
  shutdown(options?: ShutdownOptions): Promise<TraceOpsStats>;
  getStats(): TraceOpsStats;
  getTraceContext(): TraceContext | undefined;
  createTraceHeaders(baseHeaders?: HeadersInit): Headers;
  tracedFetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export declare const SDK_VERSION: string;
export declare function createTraceOps(options?: TraceOpsOptions): TraceOpsClient;
export declare function normalizeRoute(req: {
  route?: { path?: string };
  baseUrl?: string;
  originalUrl?: string;
  url?: string;
}, statusCode?: number): string;
export declare function sanitizeFallbackPath(path: string): string;
export declare function parseTraceparent(header: string | undefined): {
  traceId: string;
  parentSpanId: string;
  traceFlags: string;
} | null;
export declare function formatTraceparent(context: {
  traceId: string;
  spanId: string;
  traceFlags?: string;
}): string;
export declare function isValidTraceId(value: string): boolean;
export declare function isValidSpanId(value: string): boolean;
export declare function getTraceContext(): TraceContext | undefined;
export declare function createTraceHeaders(baseHeaders?: HeadersInit): Headers;
export declare function createTracedFetch(options?: {
  fetchImpl?: typeof globalThis.fetch;
  allowedOrigins?: string[];
}): (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
