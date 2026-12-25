import { AlertTriangle } from "lucide-react";
import { Button } from "./Button.jsx";

export function ErrorState({ message = "Unable to load data.", onRetry }) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50/60 px-6 py-10 text-center"
      role="alert"
    >
      <AlertTriangle className="w-5 h-5 text-rose-600 mb-2" aria-hidden="true" />
      <p className="text-sm font-medium text-rose-800">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
