import type { ChannelPlugin, OpenClawConfig } from "openclaw/plugin-sdk/core";
import { DEFAULT_ACCOUNT_ID, createChatChannelPlugin } from "openclaw/plugin-sdk/core";
import { runStoppablePassiveMonitor } from "openclaw/plugin-sdk/extension-shared";
import { createComputedAccountStatusAdapter, createDefaultChannelRuntimeState } from "openclaw/plugin-sdk/status-helpers";
import { createAccountStatusSink } from "openclaw/plugin-sdk/channel-runtime";
import { monitorPyWxRobotProvider } from "./monitor.js";
import { sendMessagePyWxRobot } from "./send.js";
import {
  DEFAULT_WEBHOOK_PATH,
  listPyWxRobotAccountIds,
  normalizePyWxRobotRoomId,
  resolvePyWxRobotAccount,
  resolvePyWxRobotChannelSection,
  pywxrobotChannelConfigSchema,
  pywxrobotSetupAdapter,
  type ResolvedPyWxRobotAccount,
} from "./types.js";

export const pywxrobotPlugin: ChannelPlugin<ResolvedPyWxRobotAccount> = createChatChannelPlugin({
  base: {
    id: "pywxrobot",
    meta: {
      id: "pywxrobot",
      label: "PyWxRobot",
      selectionLabel: "PyWxRobot (Local Webhook)",
      detailLabel: "PyWxRobot",
      docsPath: "/plugins/sdk-channel-plugins",
      docsLabel: "pywxrobot",
      blurb: "Local webhook bridge for group text messages.",
      systemImage: "bubble.left.and.bubble.right",
    },
    capabilities: {
      chatTypes: ["group"],
      blockStreaming: true,
    },
    setup: pywxrobotSetupAdapter,
    reload: { configPrefixes: ["channels.pywxrobot"] },
    configSchema: pywxrobotChannelConfigSchema,
    config: {
      listAccountIds: () => listPyWxRobotAccountIds(),
      resolveAccount: (cfg, accountId) => resolvePyWxRobotAccount({ cfg, accountId }),
      defaultAccountId: () => DEFAULT_ACCOUNT_ID,
      inspectAccount: (cfg) => resolvePyWxRobotChannelSection(cfg),
      isConfigured: (account) => account.configured,
      isEnabled: (account) => account.enabled,
      describeAccount: (account) => ({
        accountId: account.accountId,
        name: account.name,
        enabled: account.enabled,
        configured: account.configured,
        webhookPath: account.webhookPath,
        baseUrl: account.sendApiBaseUrl,
      }),
      setAccountEnabled: ({ cfg, enabled }) => ({
        ...cfg,
        channels: {
          ...(cfg.channels ?? {}),
          pywxrobot: {
            ...resolvePyWxRobotChannelSection(cfg),
            enabled,
          },
        },
      }),
      deleteAccount: ({ cfg }) => {
        const channels = { ...(cfg.channels ?? {}) } as Record<string, unknown>;
        delete channels.pywxrobot;
        return {
          ...cfg,
          channels,
        };
      },
    },
    groups: {
      resolveRequireMention: ({ cfg, accountId }) =>
        resolvePyWxRobotAccount({ cfg: cfg as OpenClawConfig, accountId }).requireMention,
    },
    messaging: {
      normalizeTarget: (target) => normalizePyWxRobotRoomId(target),
      targetResolver: {
        looksLikeId: (target) => Boolean(normalizePyWxRobotRoomId(target)),
        hint: "<groupWxid@chatroom>",
      },
    },
    status: createComputedAccountStatusAdapter<ResolvedPyWxRobotAccount>({
      defaultRuntime: createDefaultChannelRuntimeState(DEFAULT_ACCOUNT_ID, {
        mode: "webhook",
        lastInboundAt: null,
        lastOutboundAt: null,
      }),
      buildChannelSummary: ({ account, snapshot }) => ({
        configured: snapshot.configured ?? false,
        mode: "webhook",
        running: snapshot.running ?? false,
        lastStartAt: snapshot.lastStartAt ?? null,
        lastStopAt: snapshot.lastStopAt ?? null,
        lastError: snapshot.lastError ?? null,
        path: account.webhookPath,
        sendApiBaseUrl: account.sendApiBaseUrl,
      }),
      resolveAccountSnapshot: ({ account }) => ({
        accountId: account.accountId,
        name: account.name,
        enabled: account.enabled,
        configured: account.configured,
        extra: {
          webhookPath: account.webhookPath,
          baseUrl: account.sendApiBaseUrl,
        },
      }),
    }),
    gateway: {
      startAccount: async (ctx) => {
        const statusSink = createAccountStatusSink({
          accountId: ctx.accountId,
          setStatus: ctx.setStatus,
        });
        const account = resolvePyWxRobotAccount({
          cfg: ctx.cfg,
          accountId: ctx.accountId,
        });
        if (!account.configured) {
          throw new Error(`PyWxRobot is not configured for account "${ctx.accountId}"`);
        }
        ctx.log?.info(
          `[${ctx.accountId}] starting PyWxRobot provider on gateway route ${account.webhookPath}`,
        );
        await runStoppablePassiveMonitor({
          abortSignal: ctx.abortSignal,
          start: async () =>
            await monitorPyWxRobotProvider({
              accountId: ctx.accountId,
              cfg: ctx.cfg,
              runtime: ctx.runtime,
              abortSignal: ctx.abortSignal,
              statusSink,
            }),
        });
      },
    },
  },
  outbound: {
    base: {
      deliveryMode: "direct",
      textChunkLimit: 1200,
      resolveTarget: ({ to }) => {
        const roomId = normalizePyWxRobotRoomId(to);
        if (!roomId) {
          return {
            ok: false as const,
            error: new Error("PyWxRobot target must be a group wxid ending with @chatroom"),
          };
        }
        return { ok: true as const, to: roomId };
      },
    },
    attachedResults: {
      channel: "pywxrobot",
      sendText: async (ctx) => {
        const result = await sendMessagePyWxRobot(ctx.to, ctx.text, {
          cfg: ctx.cfg,
          accountId: ctx.accountId,
          replyToId: typeof ctx.replyToId === "string" ? ctx.replyToId : undefined,
        });
        return {
          messageId: result.messageId,
          roomId: result.roomId,
          timestamp: result.timestamp,
        };
      },
    },
  },
});

export const __testing = {
  DEFAULT_WEBHOOK_PATH,
};
