import { configuredRooms } from "@/lib/rooms";
import { integrationMode } from "../types";
import { exportFileClient } from "./export-file";
import { mockTwentyFiveLiveClient } from "./mock";
import type { TwentyFiveLiveClient } from "./types";

export type { TwentyFiveLiveClient };

export function twentyFiveLiveEnabled(): boolean {
  return twentyFiveLiveMode() !== "off";
}

/** "mock", "live", or "off" like the other integrations, plus "file" for an export from ITS. */
export function twentyFiveLiveMode(): "mock" | "live" | "off" | "file" {
  return process.env.TWENTYFIVE_LIVE_MODE === "file" ? "file" : integrationMode("TWENTYFIVE_LIVE_MODE");
}

/** TWENTYFIVE_LIVE_MODE=live will call the real API once we have access; for now it's the mock or an export file. */
export function getTwentyFiveLiveClient(): TwentyFiveLiveClient {
  const mode = twentyFiveLiveMode();
  if (mode === "off") throw new Error("25Live is turned off (TWENTYFIVE_LIVE_MODE=off).");
  if (mode === "live") {
    throw new Error("25Live live mode isn't implemented yet (waiting on API access). Unset TWENTYFIVE_LIVE_MODE to use mock data.");
  }
  if (mode === "file") {
    const file = process.env.TWENTYFIVE_LIVE_FILE;
    if (!file) throw new Error("TWENTYFIVE_LIVE_MODE=file needs TWENTYFIVE_LIVE_FILE, the path to the 25Live export (CSV).");
    return exportFileClient(file, [...configuredRooms().keys()]);
  }
  return mockTwentyFiveLiveClient;
}
