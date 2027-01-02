import {
  TALLY_API_BASE,
  TALLY_API_VERSION,
  TALLY_MCP_RESOURCE,
  TALLY_MCP_URL,
  TALLY_OAUTH_AUTHORIZE_URL,
  TALLY_OAUTH_REGISTER_URL,
  TALLY_OAUTH_SCOPES,
  TALLY_OAUTH_TOKEN_URL,
  type TallyApiErrorShape,
  type TallyForm,
  type TallyFormSummary,
  type TallyMcpTool,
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

async function fetchTally(url: string, init: RequestInit, action: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    const detail =
      error instanceof Error && error.message !== "Failed to fetch" ? ` (${error.message})` : "";
    throw new TallyApiError(
      `Couldn't reach Tally while ${action}. Check your internet connection and confirm Threadboard can connect to api.tally.so.${detail}`,
      0,
      { cause: error },
    );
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
  body.set("resource", TALLY_MCP_RESOURCE);

  const res = await fetchTally(
    TALLY_OAUTH_TOKEN_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
    },
    "refreshing your sign-in",
  );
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
      scope: typeof obj.scope === "string" ? obj.scope : (auth.tokens?.scope ?? TALLY_OAUTH_SCOPES),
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
  if (auth.tokens?.scope && !auth.tokens.scope.split(/\s+/).includes("mcp")) return null;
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

  const res = await fetchTally(
    `${TALLY_API_BASE}${path}`,
    { ...init, headers },
    "making a Tally API request",
  );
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

const MCP_PROTOCOL_VERSION = "2025-03-26";
let mcpRequestId = 0;

interface TallyMcpSession {
  accessToken: string;
  sessionId?: string;
}

async function parseMcpResponse(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text.trim()) return null;

  if (res.headers.get("content-type")?.includes("text/event-stream")) {
    let lastPayload: unknown = null;
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        lastPayload = JSON.parse(data);
      } catch {
        // Ignore SSE comments and non-JSON data frames.
      }
    }
    if (lastPayload !== null) return lastPayload;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function tallyMcpRequest(
  session: TallyMcpSession,
  method: string,
  params?: Record<string, unknown>,
  notification = false,
): Promise<{ result: unknown; session: TallyMcpSession }> {
  const headers = new Headers({
    Authorization: `Bearer ${session.accessToken}`,
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
  });
  if (method !== "initialize") headers.set("MCP-Protocol-Version", MCP_PROTOCOL_VERSION);
  if (session.sessionId) headers.set("Mcp-Session-Id", session.sessionId);

  const request = {
    jsonrpc: "2.0",
    ...(!notification ? { id: ++mcpRequestId } : {}),
    method,
    ...(params ? { params } : {}),
  };
  const res = await fetchTally(
    TALLY_MCP_URL,
    { method: "POST", headers, body: JSON.stringify(request) },
    `calling Tally MCP method ${method}`,
  );
  const body = await parseMcpResponse(res);
  const nextSession = {
    ...session,
    sessionId: res.headers.get("Mcp-Session-Id") ?? session.sessionId,
  };

  if (!res.ok) {
    const challenge = res.headers.get("WWW-Authenticate") ?? "";
    const mcpScopeRequired = /scope=["']?mcp/i.test(challenge);
    const fallback =
      res.status === 401 && mcpScopeRequired
        ? "Tally requires MCP access. Disconnect Tally, reconnect, and approve the requested access."
        : `Tally MCP request failed (${res.status}).`;
    const message = res.status === 401 ? fallback : errorMessageFromBody(body, fallback);
    throw new TallyApiError(message, res.status, body);
  }

  if (body && typeof body === "object" && !Array.isArray(body)) {
    const envelope = body as { error?: { message?: string; code?: number }; result?: unknown };
    if (envelope.error) {
      throw new TallyApiError(
        envelope.error.message || `Tally MCP method ${method} failed.`,
        envelope.error.code === -32001 ? 401 : 400,
        envelope.error,
      );
    }
    return { result: envelope.result, session: nextSession };
  }
  return { result: body, session: nextSession };
}

async function startTallyMcpSession(accessToken: string): Promise<TallyMcpSession> {
  const started = await tallyMcpRequest({ accessToken }, "initialize", {
    protocolVersion: MCP_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "Threadboard", version: "1.2.3" },
  });
  const initialized = await tallyMcpRequest(
    started.session,
    "notifications/initialized",
    undefined,
    true,
  );
  return initialized.session;
}

export async function tallyMcpListTools(): Promise<TallyMcpTool[]> {
  const accessToken = await getValidAccessToken();
  if (!accessToken) throw new TallyApiError("Connect your Tally account first.", 401);
  const session = await startTallyMcpSession(accessToken);
  const response = await tallyMcpRequest(session, "tools/list", {});
  const result = response.result as { tools?: unknown } | null;
  if (!result || !Array.isArray(result.tools)) {
    throw new TallyApiError("Tally connected, but its MCP server returned no tools.", 502, result);
  }
  return result.tools.filter(
    (tool): tool is TallyMcpTool =>
      Boolean(tool) && typeof tool === "object" && typeof (tool as TallyMcpTool).name === "string",
  );
}

function findFormTool(tools: TallyMcpTool[], operation: "create" | "update"): TallyMcpTool {
  const candidates = tools.filter((tool) => {
    const description = `${tool.name} ${tool.description ?? ""}`.toLowerCase();
    const normalizedName = tool.name.toLowerCase().replace(/[^a-z]/g, "");
    if (/block/.test(normalizedName)) return false;
    if (!/form/.test(description)) return false;
    if (operation === "create") return /create|build|new/.test(description);
    return /update|edit/.test(description);
  });
  const preferred = candidates.find((tool) => {
    const name = tool.name.toLowerCase().replace(/[^a-z]/g, "");
    if (operation === "create") {
      return (
        !toolRequiresFormId(tool) &&
        (name.includes("createform") || name.includes("formcreate") || name.includes("newform"))
      );
    }
    return name.includes("updateform") || name.includes("formupdate") || name.includes("editform");
  });
  const selected =
    preferred ??
    (operation === "create" ? candidates.find((tool) => !toolRequiresFormId(tool)) : undefined) ??
    candidates[0];
  if (!selected) {
    const names = tools
      .map((tool) => tool.name)
      .slice(0, 12)
      .join(", ");
    throw new TallyApiError(
      `Tally's MCP server did not expose a ${operation}-form tool${names ? `. Available tools: ${names}` : "."}`,
      501,
    );
  }
  return selected;
}

function findBlocksTool(tools: TallyMcpTool[], operation: "create" | "update"): TallyMcpTool {
  const candidates = tools.filter((tool) => {
    const description = `${tool.name} ${tool.description ?? ""}`.toLowerCase();
    return (
      /block/.test(description) &&
      (operation === "create"
        ? /create|add/.test(description)
        : /update|replace|edit/.test(description))
    );
  });
  const preferred = candidates.find((tool) => {
    const name = tool.name.toLowerCase().replace(/[^a-z]/g, "");
    return operation === "create"
      ? name.includes("createblocks") || name.includes("addblocks")
      : name.includes("updateblocks") || name.includes("replaceblocks");
  });
  const selected = preferred ?? candidates[0];
  if (!selected)
    throw new TallyApiError(
      "Tally MCP needs a separate block operation, but exposes no blocks tool.",
      501,
    );
  return selected;
}

function acceptsBlocks(tool: TallyMcpTool): boolean {
  return Object.keys(tool.inputSchema?.properties ?? {}).some((key) => /block/i.test(key));
}

function formInstruction(
  name: string,
  blocks: unknown[],
  status: string,
  settings?: Record<string, unknown>,
): string {
  return [
    `Create or update a Tally form named "${name}".`,
    `Publish it so respondents can open a public share link. Requested status: ${status}.`,
    "Use the supplied Tally block definitions and settings exactly; do not invent, omit, or rename fields.",
    `Blocks: ${JSON.stringify(blocks)}`,
    `Settings: ${JSON.stringify(settings ?? {})}`,
  ].join("\n");
}

function summarizeTallyFields(blocks: unknown[]): Array<Record<string, unknown>> {
  const fields: Array<Record<string, unknown>> = [];
  let current: Record<string, unknown> | null = null;
  for (const value of blocks) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const block = value as Record<string, unknown>;
    const payload =
      block.payload && typeof block.payload === "object" && !Array.isArray(block.payload)
        ? (block.payload as Record<string, unknown>)
        : {};
    if (block.type === "TITLE") {
      current = {
        label: typeof payload.html === "string" ? payload.html : "Question",
        type: "text",
        required: false,
        options: [] as string[],
      };
      fields.push(current);
      continue;
    }
    if (!current || block.type === "TEXT" || block.type === "FORM_TITLE") continue;
    if (typeof payload.isRequired === "boolean") current.required = payload.isRequired;
    if (
      typeof block.type === "string" &&
      !["CHECKBOX", "DROPDOWN_OPTION", "MULTI_SELECT_OPTION", "MULTIPLE_CHOICE_OPTION"].includes(
        block.type,
      )
    ) {
      current.type = block.type;
    }
    if (
      ["CHECKBOX", "DROPDOWN_OPTION", "MULTI_SELECT_OPTION", "MULTIPLE_CHOICE_OPTION"].includes(
        String(block.type),
      )
    ) {
      const options = current.options as string[];
      if (typeof payload.text === "string") options.push(payload.text);
      current.type = block.type;
    }
  }
  return fields;
}

function groupTallyBlocks(
  blocks: unknown[],
  groupsSchema?: unknown,
): Array<Record<string, unknown>> {
  const groups = new Map<string, { groupUuid: string; groupType: string; blocks: unknown[] }>();
  for (const block of blocks) {
    if (!block || typeof block !== "object" || Array.isArray(block)) continue;
    const record = block as Record<string, unknown>;
    if (typeof record.groupUuid !== "string" || typeof record.groupType !== "string") continue;
    const key = `${record.groupUuid}:${record.groupType}`;
    const group = groups.get(key) ?? {
      groupUuid: record.groupUuid,
      groupType: record.groupType,
      blocks: [],
    };
    group.blocks.push(block);
    groups.set(key, group);
  }

  const items =
    groupsSchema && typeof groupsSchema === "object" && !Array.isArray(groupsSchema)
      ? (groupsSchema as { items?: unknown }).items
      : undefined;
  const itemProperties =
    items &&
    typeof items === "object" &&
    !Array.isArray(items) &&
    (items as { properties?: unknown }).properties &&
    typeof (items as { properties?: unknown }).properties === "object"
      ? Object.keys((items as { properties: Record<string, unknown> }).properties)
      : [];

  return Array.from(groups.values(), (group) => {
    if (itemProperties.length === 0) return group;
    const shaped: Record<string, unknown> = {};
    for (const key of itemProperties) {
      const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
      if (normalized.includes("block") || normalized === "items") shaped[key] = group.blocks;
      else if (normalized.includes("groupuuid") || normalized === "uuid" || normalized === "id") {
        shaped[key] = group.groupUuid;
      } else if (normalized.includes("grouptype") || normalized === "type") {
        shaped[key] = group.groupType;
      } else if (normalized === "name" || normalized === "title") {
        shaped[key] = group.groupType;
      }
    }
    return shaped;
  });
}

function buildMcpToolArguments(
  tool: TallyMcpTool,
  input: {
    name: string;
    formId?: string;
    blocks: unknown[];
    groups?: Array<Record<string, unknown>>;
    status: string;
    settings?: Record<string, unknown>;
  },
): Record<string, unknown> {
  const properties = tool.inputSchema?.properties ?? {};
  const required = tool.inputSchema?.required ?? [];
  const args: Record<string, unknown> = {};
  const fullForm = {
    name: input.name,
    status: input.status,
    blocks: input.blocks,
    settings: input.settings,
  };
  const instructions = formInstruction(input.name, input.blocks, input.status, input.settings);
  const fieldSummary = summarizeTallyFields(input.blocks);

  for (const [key, schema] of Object.entries(properties)) {
    const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
    if (normalized.includes("block")) args[key] = input.blocks;
    else if (
      normalized.includes("group") &&
      !normalized.includes("uuid") &&
      !normalized.includes("type")
    ) {
      args[key] = input.groups ?? groupTallyBlocks(input.blocks, schema);
    } else if (normalized.includes("setting")) args[key] = input.settings ?? {};
    else if (normalized === "status" || normalized.includes("publishstatus"))
      args[key] = input.status;
    else if (normalized.includes("formid") || normalized === "id") {
      if (input.formId) args[key] = input.formId;
    } else if (normalized.includes("url") || normalized.includes("link")) {
      if (input.formId) args[key] = `https://tally.so/r/${encodeURIComponent(input.formId)}`;
    } else if (normalized.includes("instruction") || normalized.includes("prompt")) {
      args[key] = instructions;
    } else if (normalized.includes("field") || normalized.includes("question")) {
      args[key] = schema.type === "array" ? fieldSummary : instructions;
    } else if (
      normalized.includes("formname") ||
      normalized === "name" ||
      normalized === "title" ||
      normalized.includes("formtitle")
    ) {
      args[key] = input.name;
    } else if (normalized === "form" || normalized === "formdata" || normalized === "payload") {
      args[key] = fullForm;
    } else if (normalized.includes("description") || normalized === "request") {
      args[key] = instructions;
    } else if (
      schema.type === "boolean" &&
      (normalized.includes("publish") || normalized.includes("published"))
    ) {
      args[key] = true;
    }
  }

  const missing = required.filter((key) => !Object.hasOwn(args, key));
  if (missing.length > 0) {
    throw new TallyApiError(
      `Tally MCP tool ${tool.name} requires unsupported input${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.`,
      501,
    );
  }
  return args;
}

function extractFormFromMcpResult(result: unknown, fallbackFormId?: string): TallyForm {
  const texts: string[] = [];
  const visited = new Set<object>();
  let foundId: string | null = null;
  let foundName: string | undefined;
  let foundStatus: TallyForm["status"];
  let foundPublicUrl: string | undefined;

  const visit = (value: unknown) => {
    if (typeof value === "string") {
      texts.push(value);
      try {
        visit(JSON.parse(value));
      } catch {
        // Plain text tool output is parsed below for a Tally share URL.
      }
      return;
    }
    if (!value || typeof value !== "object" || Array.isArray(value) || visited.has(value)) return;
    visited.add(value);
    const record = value as Record<string, unknown>;
    if (typeof record.name === "string") foundName = record.name;
    if (record.status === "BLANK" || record.status === "DRAFT" || record.status === "PUBLISHED") {
      foundStatus = record.status;
    }
    for (const key of ["publicUrl", "shareUrl", "url"]) {
      if (
        typeof record[key] === "string" &&
        /https?:\/\/tally\.so\/r\//i.test(record[key] as string)
      ) {
        foundPublicUrl = record[key] as string;
        break;
      }
    }
    if (typeof record.formId === "string" && record.formId) foundId = record.formId;
    if (!foundId && typeof record.id === "string" && record.id && (record.name || record.status)) {
      foundId = record.id;
    }
    if (Array.isArray(record.content)) {
      for (const item of record.content) {
        if (
          item &&
          typeof item === "object" &&
          typeof (item as Record<string, unknown>).text === "string"
        ) {
          texts.push((item as Record<string, string>).text);
        }
        visit(item);
      }
    }
    for (const nested of Object.values(record)) visit(nested);
  };
  visit(result);

  if (!foundId) {
    for (const text of texts) {
      const shareUrlMatch = text.match(/https?:\/\/tally\.so\/r\/([A-Za-z0-9]+)/i);
      const labelId = text.match(/(?:form\s*id|id)\s*[:=]\s*["'`]?([A-Za-z0-9]{4,})/i)?.[1];
      if (shareUrlMatch || labelId) {
        foundId = shareUrlMatch?.[1] ?? labelId ?? null;
        if (shareUrlMatch) foundPublicUrl = shareUrlMatch[0];
        break;
      }
    }
  }
  if (!foundId) foundId = fallbackFormId ?? null;
  if (!foundId) {
    throw new TallyApiError(
      "Tally completed the MCP request but returned no shareable form ID.",
      502,
      result,
    );
  }
  return {
    id: foundId,
    name: foundName ?? "",
    ...(foundStatus ? { status: foundStatus } : {}),
    ...(foundPublicUrl ? { publicUrl: foundPublicUrl, shareUrl: foundPublicUrl } : {}),
  };
}

function toolHasStatus(tool: TallyMcpTool): boolean {
  return Object.keys(tool.inputSchema?.properties ?? {}).some((key) => /status|publish/i.test(key));
}

function toolRequiresFormId(tool: TallyMcpTool): boolean {
  return (tool.inputSchema?.required ?? []).some((key) => {
    const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
    return normalized === "id" || normalized.includes("formid");
  });
}

function findPublishTool(tools: TallyMcpTool[]): TallyMcpTool | undefined {
  return (
    tools.find((tool) => {
      const name = tool.name.toLowerCase().replace(/[^a-z]/g, "");
      return name.includes("publishform");
    }) ??
    tools.find((tool) => {
      const description = `${tool.name} ${tool.description ?? ""}`.toLowerCase();
      return /publish/.test(description) && /form/.test(description);
    })
  );
}

async function callMcpTool(
  session: TallyMcpSession,
  tool: TallyMcpTool,
  args: Record<string, unknown>,
): Promise<{ result: unknown; session: TallyMcpSession }> {
  const response = await tallyMcpRequest(session, "tools/call", {
    name: tool.name,
    arguments: args,
  });
  const result = response.result as {
    isError?: boolean;
    content?: Array<{ text?: string }>;
  } | null;
  if (result?.isError) {
    const message = (result.content ?? [])
      .map((item) => item.text ?? "")
      .filter(Boolean)
      .join(" ");
    throw new TallyApiError(message || `Tally's ${tool.name} tool failed.`, 400, result);
  }
  return response;
}

async function callTallyMcpFormTool(
  operation: "create" | "update",
  input: {
    name: string;
    formId?: string;
    blocks: unknown[];
    groups?: Array<Record<string, unknown>>;
    status: "PUBLISHED";
    settings?: Record<string, unknown>;
  },
): Promise<TallyForm> {
  const token = await getValidAccessToken();
  if (!token) throw new TallyApiError("Connect your Tally account first.", 401);
  let session = await startTallyMcpSession(token);
  const toolsResponse = await tallyMcpRequest(session, "tools/list", {});
  session = toolsResponse.session;
  const tools = (toolsResponse.result as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) throw new TallyApiError("Tally returned no MCP tools.", 502);
  const validTools = tools.filter(
    (tool): tool is TallyMcpTool =>
      Boolean(tool) && typeof tool === "object" && typeof (tool as TallyMcpTool).name === "string",
  );

  const formTool = findFormTool(validTools, operation);
  const formToolHasBlocks = acceptsBlocks(formTool);
  const formToolNeedsSeparateBlocks =
    !formToolHasBlocks || (operation === "create" && toolRequiresFormId(formTool));
  const formToolInput =
    operation === "create" && formToolNeedsSeparateBlocks
      ? { ...input, blocks: [], status: "DRAFT" as const }
      : input;
  const formCall = await callMcpTool(
    session,
    formTool,
    buildMcpToolArguments(formTool, formToolInput),
  );
  session = formCall.session;
  let form = extractFormFromMcpResult(formCall.result, input.formId);
  const formId = form.id;

  if (formToolNeedsSeparateBlocks) {
    const blocksTool = findBlocksTool(validTools, operation);
    const blocksCall = await callMcpTool(
      session,
      blocksTool,
      buildMcpToolArguments(blocksTool, { ...input, formId }),
    );
    session = blocksCall.session;
    form = extractFormFromMcpResult(blocksCall.result, formId);
  }

  const explicitPublishTool = findPublishTool(validTools);
  if (explicitPublishTool) {
    const publishCall = await callMcpTool(
      session,
      explicitPublishTool,
      buildMcpToolArguments(explicitPublishTool, { ...input, formId }),
    );
    form = extractFormFromMcpResult(publishCall.result, formId);
    if (form.status && form.status !== "PUBLISHED") {
      throw new TallyApiError(
        "Tally kept the form private. It must be published before it can be shared.",
        409,
        publishCall.result,
      );
    }
  } else {
    const updateTool = validTools.find((tool) => {
      const name = tool.name.toLowerCase().replace(/[^a-z]/g, "");
      return (
        name.includes("updateform") || name.includes("formupdate") || name.includes("editform")
      );
    });
    if (form.status !== "PUBLISHED" && updateTool && toolHasStatus(updateTool)) {
      const publishCall = await callMcpTool(
        session,
        updateTool,
        buildMcpToolArguments(updateTool, { ...input, formId }),
      );
      form = extractFormFromMcpResult(publishCall.result, formId);
      if (form.status && form.status !== "PUBLISHED") {
        throw new TallyApiError(
          "Tally kept the form private. It must be published before it can be shared.",
          409,
          publishCall.result,
        );
      }
    } else if (
      form.status !== "PUBLISHED" &&
      (!toolHasStatus(formTool) || formToolNeedsSeparateBlocks)
    ) {
      throw new TallyApiError(
        "Tally created the form but did not expose a publish action, so no public link is ready yet.",
        501,
      );
    }
  }

  return { ...form, id: formId, status: "PUBLISHED" };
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
  name?: string;
}): Promise<TallyForm> {
  return callTallyMcpFormTool("create", {
    name: input.name ?? "Untitled form",
    blocks: input.blocks,
    status: "PUBLISHED",
    settings: input.settings,
  });
}

export async function tallyPatchForm(
  formId: string,
  input: Record<string, unknown>,
): Promise<TallyForm> {
  return callTallyMcpFormTool("update", {
    formId,
    name: typeof input.name === "string" ? input.name : "Untitled form",
    blocks: Array.isArray(input.blocks) ? input.blocks : [],
    status: "PUBLISHED",
    settings:
      input.settings && typeof input.settings === "object" && !Array.isArray(input.settings)
        ? (input.settings as Record<string, unknown>)
        : undefined,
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
  if (protocol === "http:" || protocol === "https:" || protocol === "tauri:") {
    return `${origin}/oauth/tally/callback`;
  }
  return "threadboard://oauth/callback";
}

export async function ensureTallyClientRegistration(redirectUri: string): Promise<TallyStoredAuth> {
  const auth = readTallyAuth();
  if (
    auth.registration?.clientId &&
    auth.registration.redirectUris?.includes(redirectUri) &&
    auth.registration.scope === TALLY_OAUTH_SCOPES
  ) {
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
  const res = await fetchTally(
    TALLY_OAUTH_REGISTER_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    },
    "registering this app for sign-in",
  );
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
    registration: {
      clientId,
      redirectUris: [redirectUri],
      scope: TALLY_OAUTH_SCOPES,
      createdAt: nowIso(),
    },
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
  url.searchParams.set("resource", TALLY_MCP_RESOURCE);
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
  body.set("resource", TALLY_MCP_RESOURCE);

  const res = await fetchTally(
    TALLY_OAUTH_TOKEN_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
    },
    "completing sign-in",
  );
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
  const next: TallyStoredAuth = {
    ...auth,
    tokens: {
      accessToken,
      refreshToken: typeof obj.refresh_token === "string" ? obj.refresh_token : undefined,
      tokenType: typeof obj.token_type === "string" ? obj.token_type : undefined,
      scope: typeof obj.scope === "string" ? obj.scope : TALLY_OAUTH_SCOPES,
      expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined,
    },
  };
  writeTallyAuth(next);
  try {
    await tallyMcpListTools();
  } catch (error) {
    if (error instanceof TallyApiError && (error.status === 401 || error.status === 403)) {
      delete next.tokens;
      writeTallyAuth(next);
    }
    throw error;
  }
  return next;
}

export async function connectTallyWithStoredAuth(): Promise<TallyStoredAuth> {
  const auth = readTallyAuth();
  if (!auth.tokens?.accessToken) return auth;
  if (auth.tokens.scope && !auth.tokens.scope.split(/\s+/).includes("mcp")) {
    const next = { ...auth };
    delete next.tokens;
    delete next.user;
    writeTallyAuth(next);
    return next;
  }

  const token = await getValidAccessToken();
  if (!token) return readTallyAuth();
  try {
    await tallyMcpListTools();
    return readTallyAuth();
  } catch (error) {
    if (error instanceof TallyApiError && (error.status === 401 || error.status === 403)) {
      const next = { ...readTallyAuth() };
      delete next.tokens;
      delete next.user;
      writeTallyAuth(next);
      return next;
    }
    throw error;
  }
}
