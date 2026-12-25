import { getStatusTone, getMethodTone } from "../../utils/format.js";

export function StatusBadge({ statusCode }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold tabular-nums ${getStatusTone(statusCode)}`}
    >
      {statusCode}
    </span>
  );
}

export function MethodBadge({ method }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold font-mono ${getMethodTone(method)}`}
    >
      {method}
    </span>
  );
}
