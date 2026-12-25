import "@testing-library/jest-dom";

// Recharts ResponsiveContainer relies on ResizeObserver, which jsdom does not implement.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
