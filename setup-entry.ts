import { defineSetupPluginEntry } from "openclaw/plugin-sdk/core";
import { pywxrobotPlugin } from "./src/channel.js";

export default defineSetupPluginEntry(pywxrobotPlugin);
