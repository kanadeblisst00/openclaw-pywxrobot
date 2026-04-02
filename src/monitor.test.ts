import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import type { RuntimeEnv } from "openclaw/plugin-sdk/runtime";
import { createPyWxRobotWebhookHandler } from "./monitor.js";
import type { ResolvedPyWxRobotAccount } from "./types.js";

function makeReq(method: string, body: string, url = "/pywxrobot/inbound"): IncomingMessage {
  const req = Readable.from(body ? [Buffer.from(body)] : []) as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = { "content-type": "application/json" };
  req.socket = { remoteAddress: "127.0.0.1" } as IncomingMessage["socket"];
  return req;
}

function makeRes(): ServerResponse & {
  body: string;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  return {
    statusCode: 0,
    headersSent: false,
    body: "",
    headers,
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    end(body?: string) {
      this.headersSent = true;
      this.body = body ?? "";
      return this;
    },
  } as ServerResponse & {
    body: string;
    headers: Record<string, string>;
  };
}

function makeAccount(): ResolvedPyWxRobotAccount {
  return {
    accountId: "default",
    name: "PyWxRobot",
    enabled: true,
    configured: true,
    webhookPath: "/pywxrobot/inbound",
    sendApiBaseUrl: "http://127.0.0.1:23235",
    sendTextPath: "/sendtext",
    requireMention: false,
    mentionPrefixes: [],
    groups: [],
  };
}

describe("createPyWxRobotWebhookHandler", () => {
  it("rejects non-POST requests", async () => {
    const handler = createPyWxRobotWebhookHandler({
      account: makeAccount(),
      cfg: {} as OpenClawConfig,
      runtime: {} as RuntimeEnv,
    });

    const res = makeRes();
    await handler(makeReq("GET", ""), res);

    expect(res.statusCode).toBe(405);
    expect(JSON.parse(res.body)).toEqual({ ok: false, error: "method not allowed" });
  });

  it("returns accepted false for non-group or non-text payloads", async () => {
    const onMessage = vi.fn();
    const handler = createPyWxRobotWebhookHandler({
      account: makeAccount(),
      cfg: {} as OpenClawConfig,
      runtime: {} as RuntimeEnv,
      onMessage,
    });

    const res = makeRes();
    await handler(
      makeReq(
        "POST",
        JSON.stringify({
          local_type: "34",
          sender: "room-1@chatroom",
          content: "ignored",
        }),
      ),
      res,
    );

    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body)).toEqual({ ok: true, accepted: false });
    expect(onMessage).not.toHaveBeenCalled();
  });

  it("normalizes accepted payloads and forwards them to the inbound handler", async () => {
    const onMessage = vi.fn();
    const runtime = {
      error: vi.fn(),
    } as unknown as RuntimeEnv;
    const handler = createPyWxRobotWebhookHandler({
      account: makeAccount(),
      cfg: {} as OpenClawConfig,
      runtime,
      onMessage,
    });

    const res = makeRes();
    await handler(
      makeReq(
        "POST",
        JSON.stringify({
          local_type: "1",
          sender: "room-1@chatroom",
          recipient: "wxid_bot",
          room_sender: "wxid_alice",
          msgid: 42,
          timestamp: 1_712_345_678,
          content: " hello ",
        }),
      ),
      res,
    );

    expect(onMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        messageId: "42",
        roomId: "room-1@chatroom",
        senderId: "wxid_alice",
        body: "hello",
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true, accepted: true, messageId: "42" });
  });
});
