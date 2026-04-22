export const TOKEN_KEY = "rexcheker_teacher_token";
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
  return localStorage.getItem(API_BASE_KEY) ?? "http://localhost:5001";
}
