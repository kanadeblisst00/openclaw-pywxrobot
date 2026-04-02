import type { IncomingMessage, ServerResponse } from "node:http";
import { resolveLoggerBackedRuntime } from "openclaw/plugin-sdk/extension-shared";
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import type { RuntimeEnv } from "openclaw/plugin-sdk/runtime";
import { registerPluginHttpRoute } from "openclaw/plugin-sdk/webhook-ingress";
import { handlePyWxRobotInbound } from "./inbound.js";
import { getPyWxRobotRuntime } from "./runtime.js";
import {
  normalizePyWxRobotInboundTextMessage,
  resolvePyWxRobotAccount,
  type NormalizedPyWxRobotInboundText,
  type ResolvedPyWxRobotAccount,
} from "./types.js";

export type PyWxRobotMonitorOptions = {
  accountId?: string | null;
  cfg?: OpenClawConfig;
  runtime?: RuntimeEnv;
  abortSignal?: AbortSignal;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
  onMessage?: (message: NormalizedPyWxRobotInboundText) => Promise<void> | void;
};

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > 1024 * 1024) {
      throw new Error("PyWxRobot request body exceeds 1 MiB");
    }
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function respondJson(res: ServerResponse, statusCode: number, payload: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function handleWebhookRequest(params: {
  req: IncomingMessage;
  res: ServerResponse;
  account: ResolvedPyWxRobotAccount;
  cfg: OpenClawConfig;
  runtime: RuntimeEnv;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
  onMessage?: (message: NormalizedPyWxRobotInboundText) => Promise<void> | void;
}): Promise<void> {
  const { req, res, account, cfg, runtime, statusSink, onMessage } = params;
  if (req.method !== "POST") {
    respondJson(res, 405, { ok: false, error: "method not allowed" });
    return;
  }

  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== account.webhookPath) {
    respondJson(res, 404, { ok: false, error: "not found" });
    return;
  }

  const parsedBody = await readJsonBody(req);
  const message = normalizePyWxRobotInboundTextMessage(parsedBody);
  if (!message) {
    respondJson(res, 202, { ok: true, accepted: false });
    return;
  }

  if (onMessage) {
    await onMessage(message);
  } else {
    await handlePyWxRobotInbound({
      message,
      account,
      cfg,
      runtime,
      statusSink,
    });
  }
  respondJson(res, 200, { ok: true, accepted: true, messageId: message.messageId });
}

export function createPyWxRobotWebhookHandler(params: {
  account: ResolvedPyWxRobotAccount;
  cfg: OpenClawConfig;
  runtime: RuntimeEnv;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
  onMessage?: (message: NormalizedPyWxRobotInboundText) => Promise<void> | void;
}): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    try {
      await handleWebhookRequest({
        req,
        res,
        account: params.account,
        cfg: params.cfg,
        runtime: params.runtime,
        statusSink: params.statusSink,
        onMessage: params.onMessage,
      });
    } catch (error) {
      params.runtime.error?.(`pywxrobot: webhook processing failed: ${String(error)}`);
      if (!res.headersSent) {
        respondJson(res, 500, { ok: false, error: String(error) });
      } else {
        res.end();
      }
    }
  };
}

export async function monitorPyWxRobotProvider(
  opts: PyWxRobotMonitorOptions,
): Promise<{ stop: () => void }> {
  const core = getPyWxRobotRuntime();
  const cfg = (opts.cfg ?? core.config.loadConfig()) as OpenClawConfig;
  const account = resolvePyWxRobotAccount({
    cfg,
    accountId: opts.accountId,
  });

  const runtime = resolveLoggerBackedRuntime(
    opts.runtime,
    core.logging.getChildLogger({
      channel: "pywxrobot",
      accountId: account.accountId,
    }),
  );

  if (!account.configured) {
    throw new Error(`PyWxRobot account "${account.accountId}" is not configured`);
  }

  const unregister = registerPluginHttpRoute({
    path: account.webhookPath,
    auth: "plugin",
    replaceExisting: true,
    pluginId: "pywxrobot",
    accountId: account.accountId,
    log: (message: string) => runtime.log?.(message),
    handler: createPyWxRobotWebhookHandler({
      account,
      cfg,
      runtime,
      statusSink: opts.statusSink,
      onMessage: opts.onMessage,
    }),
  });

  runtime.log?.(`pywxrobot: registered gateway webhook route at ${account.webhookPath}`);

  let stopped = false;
  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    unregister();
  };

  if (opts.abortSignal?.aborted) {
    stop();
  } else {
    opts.abortSignal?.addEventListener("abort", stop, { once: true });
  }

  return {
    stop,
  };
}
