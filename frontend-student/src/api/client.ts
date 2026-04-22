import { getApiBase, getToken } from "../utils/storage";

export function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const url = getApiBase() + path;
  const defaultHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + (getToken() ?? ""),
  };

  const mergedHeaders = {
    ...defaultHeaders,
    ...(options.headers ?? {}),
  };

  return fetch(url, {
    ...options,
    headers: mergedHeaders,
  });
}
