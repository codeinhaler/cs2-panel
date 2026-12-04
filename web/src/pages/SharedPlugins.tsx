import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type PluginTask, type SharedPluginInfo, type SharedPlugins } from "../api";
import { useAction, useApp, usePolling } from "../app-context";
import { formatDateTime } from "../format";

const PILL: Record<PluginTask["state"], string> = {
  queued: "inactive",
  waiting: "activating",
  running: "activating",
  done: "active",
  failed: "failed",
  cancelled: "inactive",
};
const STATE_LABEL: Record<PluginTask["state"], string> = {
  queued: "Queued",
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

/** One plugin on several servers at once: install, update, remove. A server's own Plugins tab still works as before. */
export function SharedPluginsPage() {
  const { can } = useApp();
  const manage = can("plugins.manage");
  const { busy, run } = useAction();
  const { data, refresh } = usePolling(() => api.sharedPlugins(), 5000);
  const [waitEmpty, setWaitEmpty] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  if (!data) return null;
  const outdated = data.plugins.reduce((n, p) => n + (p.latest ? Object.values(p.installed).filter((v) => v !== p.latest).length : 0), 0);
  const pending = data.tasks.filter((t) => t.state === "queued" || t.state === "waiting" || t.state === "running");

  const updateAll = async () => {
    const msg = waitEmpty
      ? `Update ${outdated} plugin installs? Each server is updated when nobody is on it and matchmaking isn't using it.`
      : `Update ${outdated} plugin installs right away? Running servers restart, and players on them are dropped.`;
    if (!window.confirm(msg)) return;
    if (await run(() => api.updateAllPlugins(waitEmpty), "Queued.")) await refresh();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Shared plugins</h1>
          <p>
            Install, update or remove a plugin on several servers at once. Changes run one at a time, because installing a plugin restarts a running server. A
            single server's plugins are still on its own Plugins tab.
          </p>
        </div>
      </div>

      {manage && (
        <div className="panel">
          <h2 style={{ marginBottom: 8 }}>When changes run</h2>
          <fieldset className="choice-list">
            <legend className="visually-hidden">When changes run</legend>
            <label className="choice">
              <input type="radio" checked={waitEmpty} onChange={() => setWaitEmpty(true)} />
              <span>
                When the server is empty
                <small className="hint" style={{ display: "block" }}>
                  Waits until nobody is on it and matchmaking isn't using it (a match, practice or the cleanup after). Stopped servers go right away.
                </small>
              </span>
            </label>
            <label className="choice">
              <input type="radio" checked={!waitEmpty} onChange={() => setWaitEmpty(false)} />
              <span>
                Right away
                <small className="hint" style={{ display: "block" }}>
                  A running server restarts: players on it are dropped, and a match on it breaks.
                </small>
              </span>
            </label>
          </fieldset>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={busy || outdated === 0} onClick={() => void updateAll()}>
              {outdated === 0 ? "Everything is up to date" : `Update everything (${outdated})`}
            </button>
          </div>
        </div>
      )}

      <Queue tasks={data.tasks} manage={manage} busy={busy} run={run} refresh={refresh} pending={pending.length} />

      <div className="panel">
        <h2 style={{ marginBottom: 10 }}>Plugins</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Plugin</th>
                <th>Newest</th>
                <th>Installed on</th>
                <th>
                  <span className="visually-hidden">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.plugins.map((p) => {
                const on = Object.keys(p.installed).length;
                const old = p.latest ? Object.values(p.installed).filter((v) => v !== p.latest).length : 0;
                return (
                  <PluginRow
                    key={p.id}
                    plugin={p}
                    data={data}
                    summary={
                      <>
                        {on} of {data.servers.length}
                        {old > 0 && <span className="hint"> · {old} need an update</span>}
                      </>
                    }
                    open={open === p.id}
                    onToggle={() => setOpen(open === p.id ? null : p.id)}
                    manage={manage}
                    waitEmpty={waitEmpty}
                    busy={busy}
                    run={run}
                    refresh={refresh}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

type Run = ReturnType<typeof useAction>["run"];

function PluginRow({
  plugin,
  data,
  summary,
  open,
  onToggle,
  manage,
  waitEmpty,
  busy,
  run,
  refresh,
}: {
  plugin: SharedPluginInfo;
  data: SharedPlugins;
  summary: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  manage: boolean;
  waitEmpty: boolean;
  busy: boolean;
  run: Run;
  refresh: () => Promise<void>;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (id: number, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  const queue = async (action: "install" | "remove") => {
    const names = data.servers.filter((s) => picked.includes(s.id)).map((s) => s.name);
    const what = action === "install" ? `Install or update ${plugin.name}` : `Remove ${plugin.name}`;
    const when = waitEmpty ? "each when it's empty" : "right away (running servers restart)";
    if (!window.confirm(`${what} on ${names.join(", ")}, ${when}?`)) return;
    if (await run(() => api.queuePlugin(plugin.id, picked, action, waitEmpty), "Queued.")) {
      setPicked([]);
      await refresh();
    }
  };
  const pickOld = () =>
    setPicked(
      Object.entries(plugin.installed)
        .filter(([, v]) => v !== plugin.latest)
        .map(([id]) => Number(id)),
    );

  return (
    <>
      <tr>
        <td>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            style={{ background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: "pointer" }}
          >
            <b>{plugin.name}</b>
          </button>
          {plugin.library && <span className="hint"> · library</span>}
        </td>
        <td>{plugin.latest ?? <span className="hint">unknown</span>}</td>
        <td>{summary}</td>
        <td style={{ textAlign: "right" }}>
          <button type="button" className="btn small" onClick={onToggle}>
            {open ? "Close" : "Servers"}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={4} style={{ background: "var(--panel-sunk)" }}>
            <p className="hint" style={{ marginTop: 0 }}>
              {plugin.description}
              {plugin.requires.length > 0 && ` Needs ${plugin.requires.join(", ")}: installed with it when missing.`}
            </p>
            <div className="exec-list">
              {data.servers.map((s) => {
                const v = plugin.installed[s.id];
                return (
                  <label key={s.id} className="check">
                    <input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} disabled={!manage} />
                    <span>
                      <Link to={`/servers/${s.id}/plugins`}>{s.name}</Link>{" "}
                      <span className="hint">
                        {v ? (plugin.latest && v !== plugin.latest ? `${v} → ${plugin.latest} available` : v) : "not installed"}
                        {s.running ? " · running" : " · stopped"}
                        {s.inUse ? " · matchmaking is using it" : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {manage && (
              <div className="row-actions" style={{ marginTop: 12, flexWrap: "wrap" }}>
                <button type="button" className="btn small ghost" onClick={() => setPicked(data.servers.map((s) => s.id))}>
                  Tick all
                </button>
                {plugin.latest && Object.values(plugin.installed).some((v) => v !== plugin.latest) && (
                  <button type="button" className="btn small ghost" onClick={pickOld}>
                    Tick the ones that need an update
                  </button>
                )}
                <button type="button" className="btn small primary" disabled={busy || picked.length === 0} onClick={() => void queue("install")}>
                  Install / update on {picked.length || "ticked"}
                </button>
                <button type="button" className="btn small danger" disabled={busy || picked.length === 0} onClick={() => void queue("remove")}>
                  Remove from {picked.length || "ticked"}
                </button>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function Queue({
  tasks,
  manage,
  busy,
  run,
  refresh,
  pending,
}: {
  tasks: PluginTask[];
  manage: boolean;
  busy: boolean;
  run: Run;
  refresh: () => Promise<void>;
  pending: number;
}) {
  if (tasks.length === 0) return null;
  return (
    <div className="panel">
      <div className="panel-head">
        <h2>
          Queue <span className="hint">({pending} to go)</span>
        </h2>
        {manage && tasks.some((t) => t.finishedAt) && (
          <button className="btn small ghost" disabled={busy} onClick={() => void run(() => api.clearPluginTasks()).then(() => refresh())}>
            Clear finished
          </button>
        )}
      </div>
      <div className="table-wrap" style={{ marginTop: 10 }}>
        <table className="table">
          <thead>
            <tr>
              <th>Change</th>
              <th>Server</th>
              <th>State</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {[...tasks].reverse().map((t) => (
              <tr key={t.id}>
                <td>
                  {t.action === "install" ? "Install / update" : "Remove"} {t.pluginName}
                  <div className="hint">
                    {t.waitEmpty ? "when empty" : "right away"} · queued {formatDateTime(new Date(t.queuedAt))}
                  </div>
                </td>
                <td>{t.serverName}</td>
                <td>
                  <span className="state-pill" data-state={PILL[t.state]}>
                    {STATE_LABEL[t.state]}
                  </span>
                  {t.note && <div className="hint">{t.note}</div>}
                </td>
                <td style={{ textAlign: "right" }}>
                  {manage && (t.state === "queued" || t.state === "waiting") && (
                    <button className="btn small ghost" disabled={busy} onClick={() => void run(() => api.cancelPluginTask(t.id)).then(() => refresh())}>
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
