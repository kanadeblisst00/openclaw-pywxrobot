import type { ChannelPlugin } from "openclaw/plugin-sdk/core";
import { defineChannelPluginEntry } from "openclaw/plugin-sdk/core";
import { pywxrobotPlugin } from "./src/channel.js";
import { setPyWxRobotRuntime } from "./src/runtime.js";

export { pywxrobotPlugin } from "./src/channel.js";
export { setPyWxRobotRuntime } from "./src/runtime.js";

export default defineChannelPluginEntry({
  id: "pywxrobot",
  name: "PyWxRobot",
  description: "Local webhook channel plugin for group text messages",
  plugin: pywxrobotPlugin as ChannelPlugin,
  setRuntime: setPyWxRobotRuntime,
});
