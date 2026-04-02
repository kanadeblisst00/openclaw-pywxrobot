import { DEFAULT_ACCOUNT_ID, type OpenClawConfig, type OpenClawPluginConfigSchema } from "openclaw/plugin-sdk/core";

export const PYWXROBOT_CHANNEL_ID = "pywxrobot" as const;
export const DEFAULT_WEBHOOK_PATH = "/pywxrobot/inbound";
export const DEFAULT_SEND_API_BASE_URL = "http://127.0.0.1:23235";
export const DEFAULT_SEND_TEXT_PATH = "/sendtext";

export type PyWxRobotWebhookConfig = {
  bind?: string;
  port?: number;
  path?: string;
};

export type PyWxRobotChannelSection = {
  name?: string;
  enabled?: boolean;
  sendApiBaseUrl?: string;
  sendTextPath?: string;
  requireMention?: boolean;
  mentionPrefixes?: string[];
  groups?: string[];
  webhook?: PyWxRobotWebhookConfig;
};

export type ResolvedPyWxRobotAccount = {
  accountId: string;
  name?: string;
  enabled: boolean;
  configured: boolean;
  webhookPath: string;
  sendApiBaseUrl: string;
  sendTextPath: string;
  requireMention: boolean;
  mentionPrefixes: string[];
  groups: string[];
};

export type PyWxRobotWebhookMessage = {
  wxpid?: number;
  local_type?: string | number;
  msg_type?: number;
  sender?: string;
  recipient?: string;
  room_sender?: string;
  voice?: string;
  msgid?: string | number;
  timestamp?: number;
  msgsource?: string;
  content?: string;
};

export type NormalizedPyWxRobotInboundText = {
  messageId: string;
  roomId: string;
  senderId: string;
  body: string;
  timestamp: number;
  raw: PyWxRobotWebhookMessage;
};

function normalizeStringList(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  return values
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value): value is string => Boolean(value));
}

function normalizePath(path: string | undefined, fallback: string): string {
  const trimmed = path?.trim() ?? "";
  if (!trimmed) {
    return fallback;
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function normalizeBaseUrl(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  const base = trimmed || fallback;
  return base.endsWith("/") ? base.slice(0, -1) : base;
}

function normalizeTimestamp(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return Date.now();
  }
  return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
}

export function normalizePyWxRobotRoomId(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  return trimmed.endsWith("@chatroom") ? trimmed : null;
}

export function resolvePyWxRobotChannelSection(cfg: OpenClawConfig): PyWxRobotChannelSection {
  const channels = cfg.channels as Record<string, unknown> | undefined;
  const section = channels?.[PYWXROBOT_CHANNEL_ID];
  return section && typeof section === "object" ? (section as PyWxRobotChannelSection) : {};
}

export function listPyWxRobotAccountIds(): string[] {
  return [DEFAULT_ACCOUNT_ID];
}

export function resolvePyWxRobotAccount(params: {
  cfg: OpenClawConfig;
  accountId?: string | null;
}): ResolvedPyWxRobotAccount {
  const section = resolvePyWxRobotChannelSection(params.cfg);
  const webhook = section.webhook ?? {};
  const sendApiBaseUrl = normalizeBaseUrl(section.sendApiBaseUrl, DEFAULT_SEND_API_BASE_URL);
  const sendTextPath = normalizePath(section.sendTextPath, DEFAULT_SEND_TEXT_PATH);

  return {
    accountId: params.accountId?.trim() || DEFAULT_ACCOUNT_ID,
    name: section.name?.trim() || "PyWxRobot",
    enabled: section.enabled !== false,
    configured: Boolean(sendApiBaseUrl && sendTextPath),
    webhookPath: normalizePath(webhook.path, DEFAULT_WEBHOOK_PATH),
    sendApiBaseUrl,
    sendTextPath,
    requireMention: section.requireMention === true,
    mentionPrefixes: normalizeStringList(section.mentionPrefixes).length > 0
      ? normalizeStringList(section.mentionPrefixes)
      : ["@bot"],
    groups: normalizeStringList(section.groups).map((group) => normalizePyWxRobotRoomId(group) ?? "").filter(Boolean),
  };
}

export function normalizePyWxRobotInboundTextMessage(raw: unknown): NormalizedPyWxRobotInboundText | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const message = raw as PyWxRobotWebhookMessage;
  const localType = String(message.local_type ?? "").trim();
  if (localType !== "1") {
    return null;
  }

  const roomId = normalizePyWxRobotRoomId(message.sender) ?? normalizePyWxRobotRoomId(message.recipient);
  if (!roomId) {
    return null;
  }

  const body = message.content?.trim() ?? "";
  if (!body) {
    return null;
  }

  const senderId = message.room_sender?.trim() || message.sender?.trim() || message.recipient?.trim() || "unknown";
  const rawMessageId = message.msgid;
  const messageId =
    rawMessageId === undefined || rawMessageId === null || String(rawMessageId).trim() === ""
      ? `${roomId}:${senderId}:${normalizeTimestamp(message.timestamp)}`
      : String(rawMessageId);

  return {
    messageId,
    roomId,
    senderId,
    body,
    timestamp: normalizeTimestamp(message.timestamp),
    raw: message,
  };
}

export function buildPyWxRobotSendUrl(account: ResolvedPyWxRobotAccount): string {
  return `${account.sendApiBaseUrl}${account.sendTextPath}`;
}

export const pywxrobotChannelConfigSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    enabled: { type: "boolean" },
    name: { type: "string" },
    sendApiBaseUrl: { type: "string" },
    sendTextPath: { type: "string" },
    requireMention: { type: "boolean" },
    mentionPrefixes: {
      type: "array",
      items: { type: "string" },
    },
    groups: {
      type: "array",
      items: { type: "string" },
    },
    webhook: {
      type: "object",
      additionalProperties: false,
      properties: {
        bind: { type: "string" },
        port: { type: "number" },
        path: { type: "string" },
      },
    },
  },
} satisfies OpenClawPluginConfigSchema;

export const pywxrobotSetupAdapter = {
  resolveAccountId: () => DEFAULT_ACCOUNT_ID,
  applyAccountConfig: ({ cfg, input }: { cfg: OpenClawConfig; accountId: string; input: Record<string, unknown> }) => {
    const previous = resolvePyWxRobotChannelSection(cfg);
    const webhook = previous.webhook ?? {};
    const webhookPath = typeof input.webhookPath === "string" ? input.webhookPath.trim() : "";
    const httpUrl = typeof input.httpUrl === "string" ? input.httpUrl.trim() : "";
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const groupChannels = Array.isArray(input.groupChannels) ? input.groupChannels : undefined;

    const nextSection: PyWxRobotChannelSection = {
      ...previous,
      ...(name ? { name } : {}),
      ...(httpUrl ? { sendApiBaseUrl: httpUrl } : {}),
      ...(groupChannels ? { groups: normalizeStringList(groupChannels) } : {}),
      webhook: {
        ...webhook,
        ...(webhookPath ? { path: webhookPath } : {}),
      },
    };

    return {
      ...cfg,
      channels: {
        ...(cfg.channels ?? {}),
        [PYWXROBOT_CHANNEL_ID]: nextSection,
      },
    };
  },
  validateInput: () => null,
};
