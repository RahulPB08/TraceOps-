import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { loginRequest, registerRequest, fetchMeRequest } from "../api/auth.api.js";
import { getStoredToken, setStoredToken, setUnauthorizedHandler } from "../api/http.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));
  const [sessionError, setSessionError] = useState(null);

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setSessionError(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const hydrate = useCallback(
    async (isActive = () => true) => {
      const existingToken = getStoredToken();
      if (!existingToken) {
        if (isActive()) {
          setSessionError(null);
          setLoading(false);
        }
        return;
      }

      if (isActive()) {
        setLoading(true);
      }

      try {
        const currentUser = await fetchMeRequest();
        if (isActive()) {
          setUser(currentUser);
          setToken(existingToken);
          setSessionError(null);
        }
      } catch (err) {
        if (isActive()) {
          const status = err?.response?.status;
          // Only clear stored credentials on explicit authentication rejection.
          // Transient network errors or 5xx responses keep the token intact.
          if (status === 401 || status === 403) {
            logout();
          } else {
            setSessionError(
              status >= 500
                ? "The TraceOps server is temporarily unavailable. Your session is preserved."
                : "Cannot reach the TraceOps server. Your session is preserved — please retry when the backend is available."
            );
          }
        }
      } finally {
        if (isActive()) {
          setLoading(false);
        }
      }
    },
    [logout]
  );

  useEffect(() => {
    let active = true;
    void hydrate(() => active);
    return () => {
      active = false;
    };
  }, [hydrate]);

  const retrySession = useCallback(() => hydrate(), [hydrate]);

  const login = useCallback(async (credentials) => {
    const result = await loginRequest(credentials);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    setSessionError(null);
    return result.user;
  }, []);

  const register = useCallback(async (payload) => {
    const result = await registerRequest(payload);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    setSessionError(null);
    return result.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        sessionError,
        isAuthenticated: Boolean(user && token),
        login,
        register,
        logout,
        retrySession
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
