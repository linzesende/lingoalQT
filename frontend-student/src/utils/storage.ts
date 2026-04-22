export const TOKEN_KEY = "rexcheker_token";
export const API_BASE_KEY = "rexcheker_api_base";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export function getApiBase(): string {
  return localStorage.getItem(API_BASE_KEY) ?? "http://localhost:5000";
}

export function setApiBase(base: string): void {
  localStorage.setItem(API_BASE_KEY, base);
}

export function getSession(sessionId: string): unknown | null {
  return JSON.parse(localStorage.getItem("rexcheker_session_" + sessionId) ?? "null");
}

export function setSession(sessionId: string, data: unknown): void {
  localStorage.setItem("rexcheker_session_" + sessionId, JSON.stringify(data));
}
