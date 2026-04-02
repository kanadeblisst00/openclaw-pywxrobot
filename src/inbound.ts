import { createChannelReplyPipeline } from "openclaw/plugin-sdk/channel-reply-pipeline";
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";
import { createNormalizedOutboundDeliverer, type OutboundReplyPayload } from "openclaw/plugin-sdk/reply-payload";
import type { RuntimeEnv } from "openclaw/plugin-sdk/runtime";
import { getPyWxRobotRuntime } from "./runtime.js";
import { sendMessagePyWxRobot } from "./send.js";
import type { NormalizedPyWxRobotInboundText, ResolvedPyWxRobotAccount } from "./types.js";

function hasConfiguredGroupAllowlist(account: ResolvedPyWxRobotAccount): boolean {
  return account.groups.length > 0;
}

function isAllowedGroup(account: ResolvedPyWxRobotAccount, roomId: string): boolean {
  return !hasConfiguredGroupAllowlist(account) || account.groups.includes(roomId);
}

function resolveMentioned(params: {
  cfg: OpenClawConfig;
  account: ResolvedPyWxRobotAccount;
  body: string;
}): boolean {
  const core = getPyWxRobotRuntime();
  const mentionRegexes = core.channel.mentions.buildMentionRegexes(params.cfg);
  if (core.channel.mentions.matchesMentionPatterns(params.body, mentionRegexes)) {
    return true;
  }
  const bodyLower = params.body.toLowerCase();
  return params.account.mentionPrefixes.some((prefix) => bodyLower.includes(prefix.toLowerCase()));
}

async function dispatchInboundReply(params: {
  cfg: OpenClawConfig;
  accountId: string;
  route: {
    agentId: string;
    sessionKey: string;
  };
  storePath: string;
  ctxPayload: ReturnType<ReturnType<typeof getPyWxRobotRuntime>["channel"]["reply"]["finalizeInboundContext"]>;
  deliver: (payload: OutboundReplyPayload) => Promise<void>;
}): Promise<void> {
  const core = getPyWxRobotRuntime();
  await core.channel.session.recordInboundSession({
    storePath: params.storePath,
    sessionKey: params.ctxPayload.SessionKey ?? params.route.sessionKey,
    ctx: params.ctxPayload,
    onRecordError: (error) => {
      throw error;
    },
  });

  const { onModelSelected, ...replyPipeline } = createChannelReplyPipeline({
    cfg: params.cfg,
    agentId: params.route.agentId,
    channel: "pywxrobot",
    accountId: params.accountId,
  });

  await core.channel.reply.dispatchReplyWithBufferedBlockDispatcher({
    ctx: params.ctxPayload,
    cfg: params.cfg,
    dispatcherOptions: {
      ...replyPipeline,
      deliver: createNormalizedOutboundDeliverer(params.deliver),
      onError: (error) => {
        throw error;
      },
    },
    replyOptions: {
      onModelSelected,
    },
  });
}

export async function handlePyWxRobotInbound(params: {
  message: NormalizedPyWxRobotInboundText;
  account: ResolvedPyWxRobotAccount;
  cfg: OpenClawConfig;
  runtime: RuntimeEnv;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
}): Promise<void> {
  const { message, account, cfg, runtime, statusSink } = params;
  if (!isAllowedGroup(account, message.roomId)) {
    runtime.log?.(`pywxrobot: drop group ${message.roomId} (not in configured allowlist)`);
    return;
  }

  const wasMentioned = resolveMentioned({
    cfg,
    account,
    body: message.body,
  });

  if (account.requireMention && !wasMentioned) {
    runtime.log?.(`pywxrobot: drop group ${message.roomId} (missing mention)`);
    return;
  }

  const core = getPyWxRobotRuntime();
  statusSink?.({ lastInboundAt: message.timestamp });
  core.channel.activity.record({
    channel: "pywxrobot",
    accountId: account.accountId,
    direction: "inbound",
    at: message.timestamp,
  });

  const route = core.channel.routing.resolveAgentRoute({
    cfg,
    channel: "pywxrobot",
    accountId: account.accountId,
    peer: {
      kind: "group",
      id: message.roomId,
    },
  });

  const storePath = core.channel.session.resolveStorePath(cfg.session?.store, {
    agentId: route.agentId,
  });
  const previousTimestamp = core.channel.session.readSessionUpdatedAt({
    storePath,
    sessionKey: route.sessionKey,
  });
  const envelope = core.channel.reply.resolveEnvelopeFormatOptions(cfg);
  const body = core.channel.reply.formatAgentEnvelope({
    channel: "PyWxRobot",
    from: message.roomId,
    timestamp: message.timestamp,
    previousTimestamp,
    envelope,
    body: message.body,
  });

  const ctxPayload = core.channel.reply.finalizeInboundContext({
    Body: body,
    RawBody: message.body,
    CommandBody: message.body,
    From: `pywxrobot:group:${message.roomId}`,
    To: `pywxrobot:${message.roomId}`,
    SessionKey: route.sessionKey,
    AccountId: route.accountId,
    ChatType: "group",
    ConversationLabel: message.roomId,
    SenderName: message.senderId,
    SenderId: message.senderId,
    GroupSubject: message.roomId,
    Provider: "pywxrobot",
    Surface: "pywxrobot",
    WasMentioned: wasMentioned,
    MessageSid: message.messageId,
    Timestamp: message.timestamp,
    OriginatingChannel: "pywxrobot",
    OriginatingTo: `pywxrobot:${message.roomId}`,
    CommandAuthorized: true,
  });

  await dispatchInboundReply({
    cfg,
    accountId: account.accountId,
    route,
    storePath,
    ctxPayload,
    deliver: async (payload) => {
      await sendMessagePyWxRobot(message.roomId, payload.text ?? "", {
        cfg,
        accountId: account.accountId,
      });
      statusSink?.({ lastOutboundAt: Date.now() });
    },
  });
}
