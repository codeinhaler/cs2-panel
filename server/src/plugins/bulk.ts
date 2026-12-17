/**
 * Shared plugin changes: install, update or remove a catalog plugin on several servers at once.
 *
 * Changes go into a queue and run one at a time (installing a plugin restarts a running server, so
 * this keeps restarts apart). Each can wait until its server is empty and matchmaking isn't using it,
 * like the bridge's own updates, or run right away. A server's own Plugins tab works as before.
 */

import type { AuditLog } from "../audit.js";
import type { HumanCounter } from "../automation/humans.js";
import { badRequest, notFound } from "../errors.js";
import type { ServerRecord } from "../servers/store.js";
import { CATALOG, catalogEntry } from "./catalog.js";
import type { PluginService } from "./service.js";

export type BulkAction = "install" | "remove";
export type TaskState = "queued" | "waiting" | "running" | "done" | "failed" | "cancelled";

export interface BulkTask {
  id: number;
  serverId: number;
  serverName: string;
  pluginId: string;
  pluginName: string;
  /** install: install it, or update it to the newest version. */
  action: BulkAction;
  /** Wait until nobody is on the server and matchmaking isn't using it. */
  waitEmpty: boolean;
  state: TaskState;
  note: string | null;
  queuedBy: number;
  queuedAt: string;
  finishedAt: string | null;
}

export interface SharedPlugin {
  id: string;
  name: string;
  description: string;
  library: boolean;
  requires: string[];
  latest: string | null;
  /** Installed version by server id (servers without it are left out). */
  installed: Record<number, string>;
}

export interface QueueDeps {
  plugins: PluginService;
  servers: () => ServerRecord[];
  humans: HumanCounter;
  /** True while matchmaking uses the server (a match, practice, or the cleanup afterwards). */
  inUse: (serverId: number) => boolean;
  audit: AuditLog;
  /** What's stopping the servers right now (a CS2 update, a restore), or null. */
  gateBusy: () => string | null;
  now?: () => Date;
}

const KEEP_FINISHED = 100;

export class PluginQueue {
  private tasks: BulkTask[] = [];
  private nextId = 1;
  private running: Promise<void> | null = null;
  private again: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly d: QueueDeps) {}

  private now(): string {
    return (this.d.now?.() ?? new Date()).toISOString();
  }

  list(): BulkTask[] {
    return this.tasks.map((t) => ({ ...t }));
  }

  /** Every catalog plugin with its newest version and where it's installed. */
  async overview(): Promise<SharedPlugin[]> {
    const servers = this.d.servers();
    return Promise.all(
      CATALOG.map(async (e) => {
        const installed: Record<number, string> = {};
        for (const s of servers) {
          const v = this.d.plugins.installedVersion(s.id, e.id);
          if (v) installed[s.id] = v;
        }
        return {
          id: e.id,
          name: e.name,
          description: e.description,
          library: !!e.library,
          requires: e.requires,
          latest: await this.d.plugins.latestVersion(e.id).catch(() => null),
          installed,
        };
      }),
    );
  }

  /** Queues one change per server. A change already waiting for the same plugin on a server is replaced. */
  enqueue(pluginId: string, serverIds: number[], action: BulkAction, waitEmpty: boolean, actorId: number): BulkTask[] {
    const entry = catalogEntry(pluginId);
    if (!entry) throw notFound("Unknown plugin.");
    if (!serverIds.length) throw badRequest("Tick at least one server.");
    const servers = new Map(this.d.servers().map((s) => [s.id, s]));
    const added: BulkTask[] = [];
    for (const id of [...new Set(serverIds)]) {
      const s = servers.get(id);
      if (!s) throw badRequest("One of those servers doesn't exist.");
      const pending = this.tasks.find((t) => t.serverId === id && t.pluginId === pluginId && (t.state === "queued" || t.state === "waiting"));
      if (pending) {
        pending.state = "cancelled";
        pending.note = "Replaced by a newer change.";
        pending.finishedAt = this.now();
      }
      const task: BulkTask = {
        id: this.nextId++,
        serverId: id,
        serverName: s.name,
        pluginId,
        pluginName: entry.name,
        action,
        waitEmpty,
        state: "queued",
        note: null,
        queuedBy: actorId,
        queuedAt: this.now(),
        finishedAt: null,
      };
      this.tasks.push(task);
      added.push(task);
    }
    this.d.audit.record(actorId, "plugin.bulk", null, {
      plugin: entry.name,
      action,
      servers: added.map((t) => t.serverName),
      when: waitEmpty ? "when empty" : "now",
    });
    this.trim();
    this.kick();
    return added;
  }

  /** Every installed catalog plugin that isn't on its newest version, on every server. */
  async enqueueAllUpdates(waitEmpty: boolean, actorId: number): Promise<BulkTask[]> {
    const out: BulkTask[] = [];
    for (const p of await this.overview()) {
      if (!p.latest) continue;
      const ids = Object.entries(p.installed)
        .filter(([, v]) => v !== p.latest)
        .map(([id]) => Number(id));
      if (ids.length) out.push(...this.enqueue(p.id, ids, "install", waitEmpty, actorId));
    }
    if (!out.length) throw badRequest("Every plugin is already on its newest version.");
    return out;
  }

  cancel(id: number): void {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) throw notFound("That change isn't in the queue.");
    if (t.state !== "queued" && t.state !== "waiting") throw badRequest(t.state === "running" ? "It's running right now." : "It has already finished.");
    t.state = "cancelled";
    t.note = "Cancelled.";
    t.finishedAt = this.now();
  }

  clearFinished(): void {
    this.tasks = this.tasks.filter((t) => t.state === "queued" || t.state === "waiting" || t.state === "running");
  }

  private trim(): void {
    const finished = this.tasks.filter((t) => t.finishedAt);
    if (finished.length > KEEP_FINISHED) {
      const drop = new Set(finished.slice(0, finished.length - KEEP_FINISHED).map((t) => t.id));
      this.tasks = this.tasks.filter((t) => !drop.has(t.id));
    }
  }

  private kick(): void {
    void this.tick().catch(() => undefined);
  }

  /** Runs the next change that may run now; changes run one at a time, in the order they were queued. */
  tick(): Promise<void> {
    // One runner; a tick while it runs waits for it (and then looks again for anything queued meanwhile).
    if (this.running) {
      this.again ??= this.running.then(() => {
        this.again = null;
        return this.tick();
      });
      return this.again;
    }
    this.running = (async () => {
      for (;;) {
        const next = await this.pick();
        if (!next) return;
        if (!this.pending(next)) continue;
        if (this.d.gateBusy() || this.d.plugins.isBusy(next.serverId) || (next.waitEmpty && this.d.inUse(next.serverId))) continue;
        await this.run(next);
      }
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private pending(t: BulkTask): boolean {
    return t.state === "queued" || t.state === "waiting";
  }

  private async pick(): Promise<BulkTask | null> {
    for (const t of this.tasks) {
      if (t.state !== "queued" && t.state !== "waiting") continue;
      if (!this.d.servers().some((s) => s.id === t.serverId)) {
        this.finish(t, "failed", "The server was deleted.");
        continue;
      }
      const job = this.d.gateBusy();
      if (job) {
        t.state = "waiting";
        t.note = `Waiting: ${job} is in progress.`;
        continue;
      }
      if (this.d.plugins.isBusy(t.serverId)) {
        t.state = "waiting";
        t.note = "Another plugin change is running on this server.";
        continue;
      }
      if (t.waitEmpty) {
        if (this.d.inUse(t.serverId)) {
          t.state = "waiting";
          t.note = "Waiting: matchmaking is using the server.";
          continue;
        }
        const people = await this.d.humans(t.serverId);
        if (!this.pending(t)) continue;
        if (people !== 0) {
          t.state = "waiting";
          t.note = people === null ? "Waiting: couldn't tell who's on the server." : `Waiting for ${people === 1 ? "1 player" : `${people} players`} to leave.`;
          continue;
        }
      }
      return t;
    }
    return null;
  }

  private finish(t: BulkTask, state: TaskState, note: string): void {
    t.state = state;
    t.note = note;
    t.finishedAt = this.now();
  }

  private async run(t: BulkTask): Promise<void> {
    t.state = "running";
    t.note = t.action === "install" ? "Installing…" : "Removing…";
    try {
      const have = this.d.plugins.installedVersion(t.serverId, t.pluginId);
      if (t.action === "remove") {
        if (!have) return this.finish(t, "done", "Wasn't installed.");
        const { restarted } = await this.d.plugins.uninstall(t.serverId, t.pluginId, t.queuedBy);
        return this.finish(t, "done", `Removed ${have}${restarted ? " (server restarted)" : ""}.`);
      }
      const latest = await this.d.plugins.latestVersion(t.pluginId);
      if (have && latest && have === latest) return this.finish(t, "done", `Already on ${have}.`);
      const { installed, restarted } = await this.d.plugins.install(t.serverId, t.pluginId, undefined, t.queuedBy);
      const version = installed.at(-1)?.version ?? latest ?? "";
      this.finish(t, "done", `${have ? `Updated ${have} → ${version}` : `Installed ${version}`}${restarted ? " (server restarted)" : ""}.`);
    } catch (e) {
      this.finish(t, "failed", (e as Error).message);
    }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.kick(), 15_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
