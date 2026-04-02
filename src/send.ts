import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import { getPyWxRobotRuntime } from "./runtime.js";
import { buildPyWxRobotSendUrl, normalizePyWxRobotRoomId, resolvePyWxRobotAccount } from "./types.js";

export type SendPyWxRobotResult = {
  messageId: string;
  roomId: string;
  timestamp: number;
};

type SendPyWxRobotOptions = {
  cfg?: OpenClawConfig;
  accountId?: string | null;
  replyToId?: string;
};

function recordPyWxRobotOutboundActivity(accountId: string): void {
  getPyWxRobotRuntime().channel.activity.record({
    channel: "pywxrobot",
    accountId,
    direction: "outbound",
  });
}

export async function sendMessagePyWxRobot(
  to: string,
  text: string,
  opts: SendPyWxRobotOptions = {},
): Promise<SendPyWxRobotResult> {
  const runtime = getPyWxRobotRuntime();
  const cfg = (opts.cfg ?? runtime.config.loadConfig()) as OpenClawConfig;
  const account = resolvePyWxRobotAccount({
    cfg,
    accountId: opts.accountId,
  });
  const roomId = normalizePyWxRobotRoomId(to);
  if (!roomId) {
    throw new Error("PyWxRobot target must be a group id ending with @chatroom");
  }

  const body = text.trim();
  if (!body) {
    throw new Error("Message must be non-empty for PyWxRobot sends");
  }

  const response = await fetch(buildPyWxRobotSendUrl(account), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      wxid: roomId,
      content: body,
      ...(opts.replyToId ? { reply_to: opts.replyToId } : {}),
    }),
  });

  if (!response.ok) {
    const responseText = await response.text().catch(() => "");
    throw new Error(
      `PyWxRobot send failed (${response.status}${responseText ? `: ${responseText}` : ""})`,
    );
  }

  const timestamp = Date.now();
  const messageId = `pywxrobot-out-${timestamp}`;
  recordPyWxRobotOutboundActivity(account.accountId);

  return {
    messageId,
    roomId,
    timestamp,
  };
}
