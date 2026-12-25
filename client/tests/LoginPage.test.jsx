import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { ToastProvider } from "../src/context/ToastContext.jsx";
import { LoginPage } from "../src/pages/LoginPage.jsx";
import * as authApi from "../src/api/auth.api.js";

vi.mock("../src/api/auth.api.js", () => ({
  loginRequest: vi.fn(),
  registerRequest: vi.fn(),
  fetchMeRequest: vi.fn()
}));

function renderLogin() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <ToastProvider>
          <LoginPage />
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it("submits credentials to login API and stores JWT", async () => {
    authApi.loginRequest.mockResolvedValue({
      token: "jwt-token-123",
      user: { id: "u1", name: "Alice", email: "alice@example.com" }
    });

    renderLogin();

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "alice@example.com" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password123!" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(authApi.loginRequest).toHaveBeenCalledWith({
        email: "alice@example.com",
        password: "Password123!"
      });
    });
    expect(window.localStorage.getItem("traceops_auth_token")).toBe("jwt-token-123");
  });

  it("displays safe error message on failed login", async () => {
    authApi.loginRequest.mockRejectedValue({
      response: { data: { error: { message: "Invalid email or password" } } }
    });

    renderLogin();

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "alice@example.com" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "wrong" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });
});
