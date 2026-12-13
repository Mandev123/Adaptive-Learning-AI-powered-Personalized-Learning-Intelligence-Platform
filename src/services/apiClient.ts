import Constants from "expo-constants";
import { NativeModules, Platform } from "react-native";

function extractLanIp(candidate: unknown): string | null {
  if (!candidate || typeof candidate !== "string") return null;
  const cleaned = candidate.replace(/^[a-zA-Z]+:\/\//, "");
  const hostPort = cleaned.split("/")[0] ?? "";
  const host = hostPort.split(":")[0] ?? "";
  const isLanIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) && host !== "127.0.0.1";
  return isLanIpv4 ? host : null;
}

export function resolveDefaultBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, "");
  }
  if (Platform.OS === "web") {
    return "http://localhost:8000";
  }

  // Check multiple Expo/React Native runtime sources to reliably find the Metro host LAN IP
  const sourceCode = (
    NativeModules as {
      SourceCode?: { scriptURL?: string; getConstants?: () => { scriptURL?: string } };
    }
  )?.SourceCode;
  const scriptUrl = sourceCode?.getConstants?.()?.scriptURL ?? sourceCode?.scriptURL;

  const extraExpoGo = (
    Constants as unknown as {
      experienceUrl?: string;
      linkingUri?: string;
      manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } };
    }
  );

  const candidates = [
    Constants.expoConfig?.hostUri,
    extraExpoGo.manifest2?.extra?.expoGo?.debuggerHost,
    extraExpoGo.experienceUrl,
    extraExpoGo.linkingUri,
    scriptUrl,
  ];

  for (const c of candidates) {
    const ip = extractLanIp(c);
    if (ip) {
      return `http://${ip}:8000`;
    }
  }

  return Platform.OS === "android" ? "http://10.0.2.2:8000" : "http://localhost:8000";
}

export const DEFAULT_BASE_URL = resolveDefaultBaseUrl();

export class ApiClientError extends Error {
  status: number;
  code: string;
  requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

class ApiClient {
  private baseUrl: string = DEFAULT_BASE_URL;
  private token: string | null = null;

  setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/+$/, "");
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setToken(token: string | null) {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  async request<T>(
    path: string,
    options: {
      method?: "GET" | "POST" | "PATCH" | "DELETE";
      body?: unknown;
      formData?: FormData;
      skipAuth?: boolean;
      timeoutMs?: number;
    } = {}
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (!options.skipAuth && this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    let bodyInit: BodyInit | undefined;
    if (options.formData) {
      bodyInit = options.formData;
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyInit = JSON.stringify(options.body);
    }

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutMs = options.timeoutMs ?? 45000;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: options.method ?? "GET",
        headers,
        body: bodyInit,
        signal: controller?.signal,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      if ((err instanceof Error && err.name === "AbortError") || msg.includes("abort")) {
        throw new ApiClientError(
          408,
          "REQUEST_TIMEOUT",
          "Server took too long to respond (Render may be waking up). Please try again."
        );
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { message: text };
      }
    }

    if (!res.ok) {
      let detailMsg = "";
      if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
        detailMsg = String((parsed.detail[0] as { msg?: unknown })?.msg ?? "");
      } else if (typeof parsed.detail === "string") {
        detailMsg = parsed.detail;
      }
      throw new ApiClientError(
        res.status,
        String(parsed.code ?? `HTTP_${res.status}`),
        String(parsed.message ?? (detailMsg || `Error ${res.status}`)),
        parsed.requestId ? String(parsed.requestId) : undefined
      );
    }

    return parsed as T;
  }
}

export const apiClient = new ApiClient();
