import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "../src/App.jsx";

describe("App", () => {
  it("renders the TraceOps foundation screen", () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "TraceOps" })).toBeInTheDocument();
    expect(screen.getByText(/API Monitoring & Request Tracing Platform/i)).toBeInTheDocument();
  });
});
