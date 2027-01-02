import {
  TALLY_API_BASE,
  TALLY_API_VERSION,
  TALLY_OAUTH_AUTHORIZE_URL,
  TALLY_OAUTH_REGISTER_URL,
  TALLY_OAUTH_SCOPES,
  TALLY_OAUTH_TOKEN_URL,
  type TallyApiErrorShape,
  type TallyForm,
  type TallyFormSummary,
  type TallyStoredAuth,
  type TallySubmissionsPage,
  type TallyUser,
  type TallyWorkspace,
} from "@/lib/integrations/tally/types";
import { safeJsonParseObject } from "@/lib/utils";

const AUTH_STORAGE_KEY = "modus:tally-auth:v1";
const OAUTH_STATE_KEY = "modus:tally-oauth-state:v1";

export class TallyApiError extends Error {
  status: number;
  body?: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "TallyApiError";
    this.status = status;
    this.body = body;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readTallyAuth(): TallyStoredAuth {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = safeJsonParseObject(raw);
    if (!parsed) return {};
    return parsed as unknown as TallyStoredAuth;
  } catch {
    return {};
  }
}

export function writeTallyAuth(next: TallyStoredAuth): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
}

export function clearTallyAuth(): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(AUTH_STORAGE_KEY);
  storage.removeItem(OAUTH_STATE_KEY);
}

function isExpired(expiresAt?: string): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  if (!Number.isFinite(t)) return false;
  return Date.now() > t - 30_000;
}

async function parseJsonOrText(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorMessageFromBody(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const b = body as TallyApiErrorShape & { error_description?: string };
    if (typeof b.message === "string" && b.message.trim()) return b.message;
    if (typeof b.error_description === "string" && b.error_description.trim())
      return b.error_description;
    if (typeof b.error === "string" && b.error.trim()) return b.error;
  }
  if (typeof body === "string" && body.trim()) return body.slice(0, 300);
  return fallback;
}

async function refreshAccessToken(auth: TallyStoredAuth): Promise<TallyStoredAuth> {
  const refreshToken = auth.tokens?.refreshToken;
  const clientId = auth.registration?.clientId;
  if (!refreshToken || !clientId) return auth;

  const body = new URLSearchParams();
  body.set("grant_type", "refresh_token");
  body.set("refresh_token", refreshToken);
  body.set("client_id", clientId);

  const res = await fetch(TALLY_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const payload = await parseJsonOrText(res);
  if (!res.ok) {
    const next = { ...auth };
    delete next.tokens;
    writeTallyAuth(next);
    throw new TallyApiError(
      errorMessageFromBody(payload, "Tally session expired. Please connect again."),
      res.status,
      payload,
    );
  }
  const obj = (
    payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}
  ) as Record<string, unknown>;
  const accessToken = typeof obj.access_token === "string" ? obj.access_token : "";
  if (!accessToken) throw new TallyApiError("Tally did not return an access token.", 500, payload);
  const expiresIn = typeof obj.expires_in === "number" ? obj.expires_in : undefined;
  const next: TallyStoredAuth = {
    ...auth,
    tokens: {
      accessToken,
      refreshToken: typeof obj.refresh_token === "string" ? obj.refresh_token : refreshToken,
      tokenType: typeof obj.token_type === "string" ? obj.token_type : auth.tokens?.tokenType,
      scope: typeof obj.scope === "string" ? obj.scope : auth.tokens?.scope,
      expiresAt: expiresIn
        ? new Date(Date.now() + expiresIn * 1000).toISOString()
        : auth.tokens?.expiresAt,
    },
  };
  writeTallyAuth(next);
  return next;
}

export async function getValidAccessToken(): Promise<string | null> {
  let auth = readTallyAuth();
  const token = auth.tokens?.accessToken;
  if (!token) return null;
  if (isExpired(auth.tokens?.expiresAt)) {
    try {
      auth = await refreshAccessToken(auth);
    } catch {
      return null;
    }
  }
  return auth.tokens?.accessToken ?? null;
}

export async function tallyFetch<T>(
  path: string,
  init: RequestInit = {},
  retry = true,
): Promise<T> {
  let auth = readTallyAuth();
  if (auth.tokens?.accessToken && isExpired(auth.tokens.expiresAt)) {
    try {
      auth = await refreshAccessToken(auth);
    } catch {
      // handled below
    }
  }
  const token = auth.tokens?.accessToken;
  if (!token) throw new TallyApiError("Connect your Tally account first.", 401);

  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  if (!headers.has("tally-version")) headers.set("tally-version", TALLY_API_VERSION);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const res = await fetch(`${TALLY_API_BASE}${path}`, { ...init, headers });
  if (res.status === 401 && retry && auth.tokens?.refreshToken) {
    await refreshAccessToken(auth);
    return tallyFetch<T>(path, init, false);
  }
  const body = await parseJsonOrText(res);
  if (!res.ok) {
    throw new TallyApiError(
      errorMessageFromBody(body, `Tally request failed (${res.status}).`),
      res.status,
      body,
    );
  }
  return body as T;
}

export async function tallyGetCurrentUser(): Promise<TallyUser> {
  return tallyFetch<TallyUser>("/users/me");
}

export async function tallyListWorkspaces(): Promise<TallyWorkspace[]> {
  const res = await tallyFetch<{ items?: TallyWorkspace[] } | TallyWorkspace[]>(
    "/workspaces?limit=50",
  );
  if (Array.isArray(res)) return res;
  return Array.isArray(res.items) ? res.items : [];
}

export async function tallyListForms(): Promise<TallyFormSummary[]> {
  const res = await tallyFetch<{ items?: TallyFormSummary[] } | TallyFormSummary[]>(
    "/forms?limit=100",
  );
  if (Array.isArray(res)) return res;
  return Array.isArray(res.items) ? res.items : [];
}

export async function tallyGetForm(formId: string): Promise<TallyForm> {
  return tallyFetch<TallyForm>(`/forms/${encodeURIComponent(formId)}`);
}

export async function tallyCreateForm(input: {
  blocks: unknown[];
  status: "DRAFT" | "PUBLISHED" | "BLANK";
  settings?: Record<string, unknown>;
  workspaceId?: string;
}): Promise<TallyForm> {
  return tallyFetch<TallyForm>("/forms", { method: "POST", body: JSON.stringify(input) });
}

export async function tallyPatchForm(
  formId: string,
  input: Record<string, unknown>,
): Promise<TallyForm> {
  return tallyFetch<TallyForm>(`/forms/${encodeURIComponent(formId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function tallyListSubmissions(
  formId: string,
  params?: {
    page?: number;
    limit?: number;
    afterId?: string;
    filter?: "all" | "completed" | "partial";
  },
): Promise<TallySubmissionsPage> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set("page", String(params.page));
  qs.set("limit", String(Math.min(100, Math.max(1, params?.limit ?? 50))));
  if (params?.afterId) qs.set("afterId", params.afterId);
  if (params?.filter) qs.set("filter", params.filter);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await tallyFetch<TallySubmissionsPage>(
    `/forms/${encodeURIComponent(formId)}/submissions${suffix}`,
  );
  return {
    ...res,
    submissions: Array.isArray(res?.submissions) ? res.submissions : [],
    questions: Array.isArray(res?.questions) ? res.questions : [],
  };
}

function randomString(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function getTallyRedirectUri(): string {
  if (typeof window === "undefined") return "http://127.0.0.1/callback";
  const { protocol, origin } = window.location;
  if (protocol === "http:" || protocol === "https:") {
    return `${origin}/oauth/tally/callback`;
  }
  return "threadboard://oauth/callback";
}

export async function ensureTallyClientRegistration(redirectUri: string): Promise<TallyStoredAuth> {
  const auth = readTallyAuth();
  if (auth.registration?.clientId && auth.registration.redirectUris?.includes(redirectUri)) {
    return auth;
  }
  const payload = {
    client_name: "Threadboard",
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: TALLY_OAUTH_SCOPES,
  };
  const res = await fetch(TALLY_OAUTH_REGISTER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await parseJsonOrText(res);
  if (!res.ok) {
    throw new TallyApiError(
      errorMessageFromBody(body, "Could not connect to Tally."),
      res.status,
      body,
    );
  }
  const obj = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<
    string,
    unknown
  >;
  const clientId = typeof obj.client_id === "string" ? obj.client_id : "";
  if (!clientId) throw new TallyApiError("Tally did not return a client registration.", 500, body);
  const next: TallyStoredAuth = {
    ...auth,
    registration: { clientId, redirectUris: [redirectUri], createdAt: nowIso() },
  };
  writeTallyAuth(next);
  return next;
}

export interface TallyOAuthPendingState {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: string;
}

export async function beginTallyOAuth(): Promise<string> {
  const redirectUri = getTallyRedirectUri();
  const auth = await ensureTallyClientRegistration(redirectUri);
  const clientId = auth.registration?.clientId;
  if (!clientId) throw new Error("Missing Tally client registration.");

  const state = randomString(16);
  const codeVerifier = randomString(48);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const pending: TallyOAuthPendingState = { state, codeVerifier, redirectUri, createdAt: nowIso() };
  sessionStorage.setItem(OAUTH_STATE_KEY, JSON.stringify(pending));

  const url = new URL(TALLY_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", TALLY_OAUTH_SCOPES);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export async function completeTallyOAuth(code: string, state: string): Promise<TallyStoredAuth> {
  const raw = sessionStorage.getItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  const pending = raw
    ? (safeJsonParseObject(raw) as unknown as TallyOAuthPendingState | null)
    : null;
  if (!pending || pending.state !== state) {
    throw new Error("Tally sign-in could not be verified. Please try again.");
  }
  const auth = readTallyAuth();
  const clientId = auth.registration?.clientId;
  if (!clientId) throw new Error("Missing Tally client registration.");

  const body = new URLSearchParams();
  body.set("grant_type", "authorization_code");
  body.set("code", code);
  body.set("client_id", clientId);
  body.set("redirect_uri", pending.redirectUri);
  body.set("code_verifier", pending.codeVerifier);

  const res = await fetch(TALLY_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const payload = await parseJsonOrText(res);
  if (!res.ok) {
    throw new TallyApiError(
      errorMessageFromBody(payload, "Could not finish Tally sign-in."),
      res.status,
      payload,
    );
  }
  const obj = (
    payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}
  ) as Record<string, unknown>;
  const accessToken = typeof obj.access_token === "string" ? obj.access_token : "";
  if (!accessToken) throw new TallyApiError("Tally did not return an access token.", 500, payload);
  const expiresIn = typeof obj.expires_in === "number" ? obj.expires_in : undefined;
  let next: TallyStoredAuth = {
    ...auth,
    tokens: {
      accessToken,
      refreshToken: typeof obj.refresh_token === "string" ? obj.refresh_token : undefined,
      tokenType: typeof obj.token_type === "string" ? obj.token_type : undefined,
      scope: typeof obj.scope === "string" ? obj.scope : undefined,
      expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined,
    },
  };
  writeTallyAuth(next);
  try {
    const user = await tallyGetCurrentUser();
    next = { ...next, user };
    writeTallyAuth(next);
  } catch {
    // token is still valid even if profile fetch fails
  }
  return next;
}

export async function connectTallyWithStoredAuth(): Promise<TallyStoredAuth> {
  const auth = readTallyAuth();
  const token = await getValidAccessToken();
  if (!token) return auth;
  try {
    const user = await tallyGetCurrentUser();
    const next = { ...readTallyAuth(), user };
    writeTallyAuth(next);
    return next;
  } catch {
    return readTallyAuth();
  }
}
