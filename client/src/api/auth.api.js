import { http } from "./http.js";

export async function registerRequest(payload) {
  const { data } = await http.post("/auth/register", payload);
  return data.data;
}

export async function loginRequest(payload) {
  const { data } = await http.post("/auth/login", payload);
  return data.data;
}

export async function fetchMeRequest() {
  const { data } = await http.get("/auth/me");
  return data.data.user;
}
