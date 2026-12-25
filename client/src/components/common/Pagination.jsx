import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./Button.jsx";

export function Pagination({ page, totalPages, totalItems, onPageChange }) {
  if (!totalPages || totalPages <= 1) {
    return (
      <div className="text-xs text-slate-500">
        {totalItems} {totalItems === 1 ? "record" : "records"}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-xs text-slate-500">
        Page {page} of {totalPages} ({totalItems} total)
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}
