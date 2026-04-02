import type { PluginRuntime } from "openclaw/plugin-sdk/core";
import { createPluginRuntimeStore } from "openclaw/plugin-sdk/runtime-store";

const runtimeStore = createPluginRuntimeStore<PluginRuntime>("PyWxRobot runtime not initialized");

export const setPyWxRobotRuntime = runtimeStore.setRuntime;

export function getPyWxRobotRuntime(): PluginRuntime {
  return runtimeStore.getRuntime();
}

export function clearPyWxRobotRuntime(): void {
  runtimeStore.clearRuntime();
}
