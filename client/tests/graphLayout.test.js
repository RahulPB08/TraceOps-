import { describe, it, expect } from "vitest";
import {
  computeServiceLayout,
  getHealthStyle,
  computeEdgeStrokeWidth
} from "../src/utils/graphLayout.js";

describe("graphLayout utilities", () => {
  it("lays out hierarchical layers top-to-bottom deterministically", () => {
    const nodes = [
      { id: "api-gateway" },
      { id: "order-service" },
      { id: "inventory-service" },
      { id: "payment-service" }
    ];
    const edges = [
      { source: "api-gateway", target: "order-service" },
      { source: "order-service", target: "inventory-service" },
      { source: "order-service", target: "payment-service" }
    ];

    const positions = computeServiceLayout(nodes, edges, "TB");

    expect(positions.get("api-gateway").y).toBeLessThan(positions.get("order-service").y);
    expect(positions.get("order-service").y).toBeLessThan(positions.get("inventory-service").y);
    expect(positions.get("inventory-service").y).toBe(positions.get("payment-service").y);
    expect(positions.get("inventory-service").x).toBeLessThan(positions.get("payment-service").x);
  });

  it("handles isolated services and pure cycles without crashing", () => {
    const nodes = [{ id: "alpha" }, { id: "beta" }, { id: "isolated" }];
    const edges = [
      { source: "alpha", target: "beta" },
      { source: "beta", target: "alpha" }
    ];

    const positions = computeServiceLayout(nodes, edges, "TB");
    expect(positions.size).toBe(3);
    expect(Number.isFinite(positions.get("alpha").x)).toBe(true);
    expect(Number.isFinite(positions.get("isolated").y)).toBe(true);
  });

  it("maps health labels and scales edge stroke width cleanly", () => {
    expect(getHealthStyle("healthy").label).toBe("Healthy");
    expect(getHealthStyle("warning").label).toBe("Warning");
    expect(getHealthStyle("critical").label).toBe("Critical");
    expect(getHealthStyle("unknown").label).toBe("Unknown");

    expect(computeEdgeStrokeWidth(1, 100)).toBeLessThan(computeEdgeStrokeWidth(100, 100));
    expect(computeEdgeStrokeWidth(100, 100)).toBeLessThanOrEqual(5);
  });
});
