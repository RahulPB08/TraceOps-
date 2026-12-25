import { Routes, Route } from "react-router-dom";
import { Activity } from "lucide-react";

function HomePage() {
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl shadow-sm p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 rounded-lg bg-slate-900 text-white">
            <Activity className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">TraceOps</h1>
            <p className="text-sm text-slate-500">API Monitoring &amp; Request Tracing Platform</p>
          </div>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Phase 1 foundation is ready. Authentication, project management, the monitoring SDK, and
          the analytics dashboard will be added incrementally in upcoming phases.
        </p>
      </div>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="*" element={<HomePage />} />
    </Routes>
  );
}
