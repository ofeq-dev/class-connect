import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/** The address Cloudflare saw (the app only listens behind its tunnel, ADR 0003), or the connection's own in development. */
export function clientIp(c: Context): string {
  const header = c.req.header("cf-connecting-ip")?.trim();
  if (header) return header;
  try {
    return getConnInfo(c).remote.address ?? "";
  } catch {
    return "";
  }
}
