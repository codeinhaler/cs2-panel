import type { Db } from "./db.js";

export interface AuditEntry {
  id: number;
  userId: number | null;
  userName: string | null;
  userSteamId: string | null;
  action: string;
  serverId: number | null;
  serverName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AuditEvent {
  userId: number | null;
  action: string;
  serverId: number | null;
  details: Record<string, unknown>;
}

// Filter historical entries on read as well as new events before storage.
function safeDetails(action: string, details: Record<string, unknown>) {
  if (action === "server.rcon") {
    const command = String(details.command ?? "").match(/^[a-zA-Z0-9_]{1,64}\b/)?.[0];
    return { command: command ?? "[redacted]" };
  }
  if (action === "ingame.action" && ["rcon", "cvar"].includes(String(details.action))) {
    const { detail, ...rest } = details;
    return rest;
  }
  return details;
}

export class AuditLog {
  /** Called after every entry (e.g. Discord notifications). Errors in listeners are ignored. */
  readonly listeners: ((e: AuditEvent) => void)[] = [];

  constructor(private readonly db: Db) {}

  record(userId: number | null, action: string, serverId: number | null = null, details: Record<string, unknown> = {}): void {
    details = safeDetails(action, details);
    this.db
      .prepare("INSERT INTO audit_log (user_id, action, server_id, details) VALUES (?, ?, ?, ?)")
      .run(userId, action, serverId, JSON.stringify(details));
    for (const l of this.listeners) {
      try {
        l({ userId, action, serverId, details });
      } catch {
        /* never let a listener break the action that was logged */
      }
    }
  }

  list(opts: { limit?: number; before?: number; serverId?: number } = {}): AuditEntry[] {
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    const where: string[] = [];
    const params: (number | string)[] = [];
    if (opts.before) {
      where.push("a.id < ?");
      params.push(opts.before);
    }
    if (opts.serverId) {
      where.push("a.server_id = ?");
      params.push(opts.serverId);
    }
    const sql = `
      SELECT a.id, a.user_id, u.display_name, u.steam_id, a.action, a.server_id, s.name AS server_name,
             a.details, a.created_at
      FROM audit_log a
      LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN servers s ON s.id = a.server_id
      ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY a.id DESC LIMIT ?`;
    const rows = this.db.prepare(sql).all(...params, limit) as unknown as {
      id: number;
      user_id: number | null;
      display_name: string | null;
      steam_id: string | null;
      action: string;
      server_id: number | null;
      server_name: string | null;
      details: string;
      created_at: string;
    }[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.display_name,
      userSteamId: r.steam_id,
      action: r.action,
      serverId: r.server_id,
      serverName: r.server_name,
      details: safeDetails(r.action, JSON.parse(r.details)),
      createdAt: r.created_at,
    }));
  }
}
