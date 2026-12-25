import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ProtectedRoute } from "../src/components/layout/ProtectedRoute.jsx";
import * as authApi from "../src/api/auth.api.js";

vi.mock("../src/api/auth.api.js", async () => {
  const actual = await vi.importActual("../src/api/auth.api.js");
  return {
    ...actual,
    fetchMeRequest: vi.fn()
  };
});

function renderProtected() {
  return render(
    <MemoryRouter initialEntries={["/projects"]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<div>Login Screen</div>} />
          <Route
            path="/projects"
            element={
              <ProtectedRoute>
                <div>Protected Content</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("AuthContext session resilience", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it("preserves stored token and shows retry screen on backend 503 outage", async () => {
    window.localStorage.setItem("traceops_auth_token", "valid-jwt-token");
    authApi.fetchMeRequest.mockRejectedValueOnce({
      response: { status: 503 }
    });

    renderProtected();

    expect(await screen.findByText(/server temporarily unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry connection/i })).toBeInTheDocument();
    expect(window.localStorage.getItem("traceops_auth_token")).toBe("valid-jwt-token");
    expect(screen.queryByText("Login Screen")).not.toBeInTheDocument();
  });

  it("preserves stored token on network error without logging user out", async () => {
    window.localStorage.setItem("traceops_auth_token", "valid-jwt-token");
    authApi.fetchMeRequest.mockRejectedValueOnce(new Error("Network Error"));

    renderProtected();

    expect(await screen.findByText(/cannot reach the traceops server/i)).toBeInTheDocument();
    expect(window.localStorage.getItem("traceops_auth_token")).toBe("valid-jwt-token");
  });

  it("clears stored token and redirects to login on 401", async () => {
    window.localStorage.setItem("traceops_auth_token", "expired-jwt-token");
    authApi.fetchMeRequest.mockRejectedValueOnce({
      response: { status: 401 }
    });

    renderProtected();

    await waitFor(() => {
      expect(screen.getByText("Login Screen")).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("traceops_auth_token")).toBeNull();
  });
});
