import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { DiscordBotPanel } from "./DiscordBot";
import { PREFIRE_MAPS, api, type MatchmakingInfo, type MatchmakingSettings, type MapImagesInfo, type MmPractice, type MmRating, type MmScoreRow } from "../api";
import { useAction, useApp, usePolling } from "../app-context";
import { formatDateTime } from "../format";
import { LookSettings } from "./MatchmakingLook";
import { HttpsSettings } from "./MatchmakingHttps";
import { WorkshopNote, useWorkshopInfo } from "../components/MapPicker";

const SOURCE = { leetify: "Leetify", self: "self-set", admin: "set by you", none: "no rating", bot: "bot" } as const;
const PHASE = {
  veto: "Banning maps",
  side: "Picking sides",
  starting: "Starting",
  live: "On the server",
  over: "Finished",
  cancelled: "Cancelled",
  abandoned: "Ended",
} as const;

/** A map's name: Steam's title for Workshop maps when known. */
const mapLabel = (m: string, names: Record<string, string> = {}) => (m.startsWith("workshop:") ? (names[m] ?? `Workshop ${m.slice(9)}`) : m);
const utc = (t: string) => new Date(`${t.replace(" ", "T")}Z`);

/** The matchmaking site for players: settings, who's in the lobby, matches. */
const TABS = [
  { key: "overview", label: "Overview" },
  { key: "lobbies", label: "Lobbies" },
  { key: "discord", label: "Discord" },
  { key: "casual", label: "Casual" },
  { key: "practice", label: "Practice" },
  { key: "site", label: "Site" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export function MatchmakingPage() {
  const { can, toast } = useApp();
  // The open tab lives in the address (?tab=discord), so it survives a reload and can be bookmarked.
  const [params, setParams] = useSearchParams();
  const tab: Tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "overview") as Tab;
  const setTab = (t: Tab) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });
  const { busy, run } = useAction();
  const { data, refresh } = usePolling(() => api.matchmaking(), 4000);
  const [form, setForm] = useState<MatchmakingSettings | null>(null);
  /** Titles of Workshop maps just added, before the panel has them. */
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<MatchmakingSettings | null>(null);
  const [key, setKey] = useState("");

  useEffect(() => {
    if (data && !saved) {
      setSaved(data.settings);
      setForm(data.settings);
    }
  }, [data, saved]);

  if (!data || !form || !saved) return null;
  const manage = can("server.manage");
  const names = { ...data.mapNames, ...titles };
  const moderate = can("players.moderate");
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof MatchmakingSettings>(k: K, v: MatchmakingSettings[K]) => setForm({ ...form, [k]: v });

  const save = async (e: React.FormEvent, leetifyKey?: string | null) => {
    e.preventDefault();
    if (leetifyKey !== undefined && dirty) {
      toast("Save your pending matchmaking changes before changing the key.", "warn");
      return;
    }
    const r = await run(() => api.saveMatchmaking(form, leetifyKey));
    if (!r) return;
    setSaved(r.settings);
    setForm(r.settings);
    setKey("");
    if (r.site.error) toast(`Saved, but the site couldn't start: ${r.site.error}`, "warn");
    else toast(r.settings.enabled ? `Saved. The matchmaking site is open on port ${r.site.port}.` : "Saved. The matchmaking site is closed.", "ok");
    void refresh();
  };

  const pageUrl = data.site.port ? `http://${window.location.hostname}:${data.site.port}` : null;
  // The match servers: every server ticked in one of the lobbies (never a casual one).
  const matchIds = [...new Set(MODES.flatMap((m) => form.modes[m].serverIds ?? []))].filter((id) => !form.casual.serverIds.includes(id));
  const poolServers = data.servers.filter((s) => matchIds.includes(s.id));
  const missingBridge = poolServers.filter((s) => !s.hasBridge);
  // Discord: lists built from the servers that exist and are ticked right now (by server ID).
  const serversIn = (mode: (typeof MODES)[number]) =>
    data.servers.filter((s) => (form.modes[mode].serverIds ?? []).includes(s.id) && !form.casual.serverIds.includes(s.id));
  const TEAM_MODES = ["competitive", "wingman", "fixed5", "fixed2"] as const;
  const teamServers = data.servers.filter((s) => TEAM_MODES.some((m) => serversIn(m).includes(s)));
  const casualServers = data.servers.filter((s) => form.casual.serverIds.includes(s.id));
  const setDiscord = (key: "duel" | "casual", v: string) => set("discord", { ...form.discord, [key]: v.trim() });
  const setServerChannel = (key: "duelServers" | "casualServers", id: number, v: string) => {
    const map = { ...(form.discord[key] ?? {}) };
    if (v.trim()) map[String(id)] = v.trim();
    else delete map[String(id)];
    set("discord", { ...form.discord, [key]: map });
  };

  /** One lobby's server tick boxes, with each ticked server's state (free, in a match, being emptied …). */
  const lobbyServers = (mode: (typeof MODES)[number]) => {
    const ids = form.modes[mode].serverIds ?? [];
    const setIds = (next: number[]) => set("modes", { ...form.modes, [mode]: { ...form.modes[mode], serverIds: next } });
    if (data.servers.length === 0) return <p className="hint">No servers yet.</p>;
    return (
      <div className="exec-list" style={{ marginTop: 4 }}>
        {data.servers.map((s) => {
          const casual = form.casual.serverIds.includes(s.id);
          const on = ids.includes(s.id) && !casual;
          const st = on ? stateOf(s.name) : undefined;
          return (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))}
                disabled={!manage || casual}
              />
              <span>
                <Link to={`/servers/${s.id}`}>{s.name}</Link> <span className="hint">port {s.port}</span>
                {st && (
                  <span
                    className="state-pill"
                    data-state={{ free: "active", "no-bridge": "failed", "cleanup-failed": "failed" }[st.state] ?? "activating"}
                    style={{ marginLeft: 10 }}
                  >
                    {st.label}
                  </span>
                )}
                {st?.state === "cleanup-failed" && moderate && (
                  <span className="row-actions" style={{ marginLeft: 8, display: "inline-flex" }}>
                    <button type="button" className="btn small" onClick={() => void cleanup(s.id, "retry")}>
                      Try again now
                    </button>
                    <button
                      type="button"
                      className="btn ghost small"
                      title="Only after you've checked the server by hand (e.g. restarted it): frees it for matches without the cleanup."
                      onClick={() => void cleanup(s.id, "release")}
                    >
                      It's clean: free it
                    </button>
                  </span>
                )}
                {casual ? (
                  <span className="hint"> · casual server, not used for matches</span>
                ) : (
                  !s.hasBridge && !st && <span className="hint"> · needs CounterStrikeSharp (with CS2 Panel Bridge) installed</span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    );
  };

  const cleanup = async (serverId: number, action: "retry" | "release") => {
    if (
      action === "release" &&
      !window.confirm("Free this server for matches without the cleanup? Only do this after checking it by hand (nobody on it, its own password).")
    )
      return;
    await run(() => api.matchmakingCleanup(serverId, action), action === "retry" ? "Tried the cleanup again." : "Server freed for matches.");
    void refresh();
  };
  const stateOf = (name: string) => data.state.serverStates?.find((x) => x.name === name);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Matchmaking</h1>
          <p>A page where players sign in with Steam, get put in even teams by their Premier rating, ban maps and join a server.</p>
        </div>
      </div>
      {data.settings.testMode && (
        <div className="notice warn" style={{ marginBottom: 16 }}>
          <b>Test mode is on.</b> One ready player can make teams and bots fill the rest. Turn it off on the Site tab before players come.
        </div>
      )}

      <nav className="tabs" aria-label="Matchmaking sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab tab-button${tab === t.key ? " active" : ""}`}
            aria-current={tab === t.key ? "page" : undefined}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
        {dirty && (
          <span className="tab-note" role="status">
            Unsaved changes
          </span>
        )}
      </nav>

      {tab === "overview" && (
        <>
          <SiteStatus info={data} pageUrl={pageUrl} />
          <LiveSection info={data} moderate={moderate} refresh={refresh} />
          <PracticeSessions info={data} moderate={moderate} refresh={refresh} />
          <HistorySection info={data} />
        </>
      )}

      <form onSubmit={(e) => save(e)}>
        {tab === "site" && (
          <div className="panel">
            <h2 style={{ marginBottom: 14 }}>Settings</h2>
            <div className="form-grid">
              <label className="check wide">
                <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} disabled={!manage} />
                <span>
                  <b>Matchmaking site is open</b>
                  <br />
                  <span className="hint">When it's off, the page isn't served at all. Running matches finish either way.</span>
                </span>
              </label>
              <label className="field">
                <span>Name on the page</span>
                <input value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={60} disabled={!manage} />
              </label>
              <label className="field">
                <span>Port</span>
                <input type="number" min={1024} max={65535} value={form.port} onChange={(e) => set("port", Number(e.target.value))} disabled={!manage} />
                <small>Players open the page on this port. Forward it (TCP) on your router to let people outside your network in.</small>
              </label>
              <label className="field">
                <span>Address players connect to</span>
                <input value={form.gameAddress} onChange={(e) => set("gameAddress", e.target.value)} placeholder="Same as the page" disabled={!manage} />
                <small>Leave empty to use the address people opened the page with. Set it if they reach the page through another name than the servers.</small>
              </label>
              <label className="field">
                <span>Seconds per ban</span>
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={form.vetoSeconds}
                  onChange={(e) => set("vetoSeconds", Number(e.target.value))}
                  disabled={!manage}
                />
                <small>A captain who runs out of time bans a random map. Also the time to pick a side.</small>
              </label>
              <label className="check wide">
                <input type="checkbox" checked={!!form.testMode} onChange={(e) => set("testMode", e.target.checked)} disabled={!manage} />
                <span>
                  <b>Test mode</b>
                  <br />
                  <span className="hint">
                    For trying a lobby alone: one ready player can make teams (or start a Fixed teams match), and bots fill every other spot, also in 1v1. A
                    team of only bots gets a bot captain, which bans and picks its side within 2 seconds. Test matches are left out of the site's match lists.
                    The site shows a banner while it's on.
                  </span>
                </span>
              </label>
            </div>
          </div>
        )}

        {tab === "discord" && (
          <div className="panel">
            <h2 style={{ marginBottom: 6 }}>Discord</h2>
            <p className="hint" style={{ marginTop: 0 }}>
              Players get a <b>Join Discord channel</b> button for their voice channel. Right-click a voice channel in Discord, pick <b>Copy Link</b> and paste
              it here. The lists follow the servers ticked on the Lobbies and Casual tabs; an empty field shows no button.
            </p>
            <label className="field" style={{ maxWidth: 480 }}>
              <span>Invite link (shown as "Not on our Discord? Join here")</span>
              <input
                value={form.discord.invite}
                placeholder="https://discord.gg/…"
                onChange={(e) => set("discord", { ...form.discord, invite: e.target.value.trim() })}
                disabled={!manage}
              />
            </label>

            <h3 className="mm-discord-head">1v1</h3>
            <p className="hint" style={{ marginTop: 0 }}>
              One channel for everyone in 1v1 matches. Every 1v1 server uses it, unless you give a server its own.
            </p>
            <label className="field" style={{ maxWidth: 480 }}>
              <span>Shared 1v1 voice channel</span>
              <input
                value={form.discord.duel}
                placeholder="https://discord.com/channels/…"
                onChange={(e) => setDiscord("duel", e.target.value)}
                disabled={!manage}
              />
            </label>
            {serversIn("duel").map((s) => (
              <label key={s.id} className="field mm-discord-row">
                <span>
                  {s.name}{" "}
                  <span className="hint">
                    · {(form.discord.duelServers ?? {})[String(s.id)] ? "own channel" : form.discord.duel ? "uses the shared channel" : "no channel yet"}
                  </span>
                </span>
                <input
                  value={(form.discord.duelServers ?? {})[String(s.id)] ?? ""}
                  placeholder="Optional: its own channel instead of the shared one"
                  onChange={(e) => setServerChannel("duelServers", s.id, e.target.value)}
                  disabled={!manage}
                />
              </label>
            ))}
            {serversIn("duel").length === 0 && <p className="hint">No servers ticked for 1v1.</p>}

            <h3 className="mm-discord-head">Competitive and Wingman</h3>
            <p className="hint" style={{ marginTop: 0 }}>
              Two channels per server, one per team. A server in both lobbies is listed once.
            </p>
            {teamServers.map((s) => {
              const ch = form.discord.channels[String(s.id)] ?? { a: "", b: "" };
              const setCh = (team: "a" | "b", v: string) => {
                const next = { ...ch, [team]: v.trim() };
                const channels = { ...form.discord.channels };
                if (!next.a && !next.b) delete channels[String(s.id)];
                else channels[String(s.id)] = next;
                set("discord", { ...form.discord, channels });
              };
              const lobbies = TEAM_MODES.filter((m) => (form.modes[m].serverIds ?? []).includes(s.id)).map((m) => MODE_TEXT[m].label);
              return (
                <div key={s.id} style={{ marginTop: 10 }}>
                  <b>{s.name}</b> <span className="hint">· {lobbies.join(" and ")}</span>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 4, maxWidth: 980 }}>
                    {(["a", "b"] as const).map((t) => (
                      <label key={t} className="field" style={{ flex: "1 1 280px" }}>
                        <span>Team {t === "a" ? 1 : 2} voice channel</span>
                        <input value={ch[t]} placeholder="https://discord.com/channels/…" onChange={(e) => setCh(t, e.target.value)} disabled={!manage} />
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
            {teamServers.length === 0 && <p className="hint">No servers ticked for Competitive or Wingman.</p>}

            <h3 className="mm-discord-head">Casual</h3>
            <label className="field" style={{ maxWidth: 480 }}>
              <span>Shared casual voice channel</span>
              <input
                value={form.discord.casual}
                placeholder="https://discord.com/channels/…"
                onChange={(e) => setDiscord("casual", e.target.value)}
                disabled={!manage}
              />
            </label>
            {casualServers.map((s) => (
              <label key={s.id} className="field mm-discord-row">
                <span>
                  {s.name}{" "}
                  <span className="hint">
                    · {(form.discord.casualServers ?? {})[String(s.id)] ? "own channel" : form.discord.casual ? "uses the shared channel" : "no channel"}
                  </span>
                </span>
                <input
                  value={(form.discord.casualServers ?? {})[String(s.id)] ?? ""}
                  placeholder="Optional: its own channel instead of the shared one"
                  onChange={(e) => setServerChannel("casualServers", s.id, e.target.value)}
                  disabled={!manage}
                />
              </label>
            ))}
            {casualServers.length === 0 && <p className="hint">No casual servers ticked.</p>}
          </div>
        )}

        {tab === "casual" && (
          <div className="panel">
            <h2 style={{ marginBottom: 6 }}>Casual servers</h2>
            <p className="hint" style={{ marginTop: 0 }}>
              Shown on the site to everyone, signed in or not, with a button to join. No ratings, no teams made by the site and no map voting: people join any
              time and are put on the smaller team, and can switch teams afterwards. The server's password (if it has one) is shown on the site.
            </p>
            <label className="field" style={{ maxWidth: 320 }}>
              <span>Name on the site</span>
              <input value={form.casual.name} onChange={(e) => set("casual", { ...form.casual, name: e.target.value })} maxLength={40} disabled={!manage} />
            </label>
            <div className="exec-list" style={{ marginTop: 12 }}>
              {data.servers.map((s) => (
                <label key={s.id} className="check">
                  <input
                    type="checkbox"
                    checked={form.casual.serverIds.includes(s.id)}
                    onChange={(e) =>
                      set("casual", {
                        ...form.casual,
                        serverIds: e.target.checked ? [...form.casual.serverIds, s.id] : form.casual.serverIds.filter((x) => x !== s.id),
                      })
                    }
                    disabled={!manage}
                  />
                  <span>
                    <Link to={`/servers/${s.id}`}>{s.name}</Link> <span className="hint">port {s.port}</span>
                    {!s.hasBridge && form.casual.serverIds.includes(s.id) && (
                      <span className="hint"> · without CounterStrikeSharp, CS2's own auto-balance picks teams instead</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {tab === "practice" && <PracticeSettings info={data} value={form.practice} manage={manage} onChange={(p) => set("practice", p)} />}

        {tab === "lobbies" && (
          <div className="panel">
            <h2 style={{ marginBottom: 6 }}>Lobbies</h2>
            <p className="hint" style={{ marginTop: 0 }}>
              Players pick one of the open lobbies when they come to the page. Each has its own map pool: the captains take turns banning from it until one is
              left, like on FACEIT, and the team that didn't make the last ban picks its side.
            </p>
            <p className="hint">
              Tick the servers each lobby runs on. A free one is started if it's stopped, set to the lobby's game mode on the voted map, locked to the match's
              players with a password, and emptied when the match ends. A server can serve more than one lobby; pick servers nobody else plays on during the
              event.
            </p>
            {missingBridge.length > 0 && (
              <p className="notice warn">
                {missingBridge.map((s) => s.name).join(", ")} can't be used until CounterStrikeSharp is installed on its Plugins tab. The CS2 Panel Bridge comes
                with it and keeps strangers off the server during a match.
              </p>
            )}
            <div className="mm-lobbies">
              {MODES.map((mode) => (
                <LobbySettings
                  key={mode}
                  mode={mode}
                  value={form.modes[mode]}
                  stock={data.maps}
                  manage={manage}
                  names={names}
                  onChange={(v) => set("modes", { ...form.modes, [mode]: v })}
                  onMapRemoved={(map) =>
                    // On the latest form, so edits made meanwhile (unsaved too) stay.
                    setForm((f) => (f ? { ...f, modes: { ...f.modes, [mode]: { ...f.modes[mode], maps: f.modes[mode].maps.filter((x) => x !== map) } } } : f))
                  }
                  onTitle={(map, title) => setTitles((t) => ({ ...t, [map]: title }))}
                  servers={lobbyServers(mode)}
                />
              ))}
            </div>
            <label className="field" style={{ marginTop: 16, maxWidth: 320 }}>
              <span>Bot for odd numbers</span>
              <select value={form.botDifficulty} onChange={(e) => set("botDifficulty", Number(e.target.value))} disabled={!manage}>
                {BOT_LEVELS.map((b, i) => (
                  <option key={b.label} value={i}>
                    {b.label} (counts as {b.rating.toLocaleString("en")})
                  </option>
                ))}
              </select>
              <small>Bots fill empty spots in every lobby but 1v1, unless both captains of a match say no.</small>
            </label>
            <FaceitSettings value={form.faceit ?? { blend: "average", table: [] }} onChange={(faceit) => setForm({ ...form, faceit })} disabled={!manage} />
          </div>
        )}

        {tab === "site" && <LookSettings info={data} look={form.look} manage={manage} onChange={(look) => set("look", look)} onImages={() => void refresh()} />}
        {tab === "site" && <MapImagesPanel maps={[...new Set(MODES.flatMap((m) => form.modes[m].maps))]} names={data.mapNames} manage={manage} />}

        {/* One Save for all settings tabs; it stays in view at the bottom while there are changes. */}
        {manage && tab !== "overview" && (
          <div className={`row-actions mm-savebar${dirty ? " dirty" : ""}`}>
            <button className="btn primary" disabled={busy || !dirty}>
              Save
            </button>
            {dirty && (
              <button type="button" className="btn ghost" onClick={() => setForm(saved)}>
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>

      {/* Its own form (it saves on its own), so outside the settings form. */}
      {tab === "discord" && <DiscordBotPanel />}
      {tab === "site" && <HttpsSettings manage={manage} />}

      {tab === "site" && (
        <div className="panel">
          <h2 style={{ marginBottom: 6 }}>Leetify</h2>
          <p className="hint" style={{ marginTop: 0 }}>
            Premier ratings come from Leetify's public API; players Leetify doesn't know can type in their own. It works without a key, but a key from{" "}
            <a href="https://leetify.com/app/developer" target="_blank" rel="noreferrer">
              leetify.com/app/developer
            </a>{" "}
            gets higher limits. Leetify's data isn't stored, as their rules ask; it's looked up again when needed.
          </p>
          {manage ? (
            <form className="row-actions" onSubmit={(e) => save(e, key)}>
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={data.leetifyKeyHint ? `Key set (${data.leetifyKeyHint})` : "Leetify API key"}
                style={{ maxWidth: 320 }}
                aria-label="Leetify API key"
              />
              <button className="btn" disabled={busy || !key.trim()}>
                {data.leetifyKeyHint ? "Replace key" : "Save key"}
              </button>
              {data.leetifyKeyHint && (
                <button type="button" className="btn ghost danger" disabled={busy} onClick={(e) => save(e, null)}>
                  Remove key
                </button>
              )}
            </form>
          ) : (
            <p className="hint">{data.leetifyKeyHint ? `A key is set (${data.leetifyKeyHint}).` : "No key set."}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Thumbnails on the site: from the game files or Steam, or your own upload (which wins). */
function MapImagesPanel({ maps, names, manage }: { maps: string[]; names: Record<string, string>; manage: boolean }) {
  const { toast } = useApp();
  const [info, setInfo] = useState<MapImagesInfo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api
      .mapImages()
      .then(setInfo)
      .catch(() => setInfo({ images: {}, urls: {} }));
  }, []);
  const keyOf = (m: string) => (m.startsWith("workshop:") ? `workshop-${m.slice(9)}` : m);
  const rows: { key: string; label: string }[] = [
    ...maps.map((m) => ({ key: keyOf(m), label: mapLabel(m, names) })),
    { key: "side-t", label: "Terrorists icon" },
    { key: "side-ct", label: "Counter-Terrorists icon" },
  ];
  const run = async (f: () => Promise<MapImagesInfo>, done?: string) => {
    setBusy(true);
    try {
      setInfo(await f());
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, "warn");
    } finally {
      setBusy(false);
    }
  };
  if (!info) return null;
  return (
    <div className="panel">
      <h2 style={{ marginBottom: 4 }}>Map images</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Thumbnails on the map veto, match cards and recent matches, and the T/CT icons. Built-in maps come from the game files (read again after every CS2
        update), Workshop maps from Steam. Upload your own to replace any of them. Without an image the site shows a tile with the map's name.
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>Map</th>
            <th>Image</th>
            <th>From</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const img = info.images[r.key];
            return (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td>
                  {img ? (
                    <img src={`/api/matchmaking/map-images/${r.key}?v=${img.v}`} alt="" style={{ height: 36, borderRadius: 4 }} />
                  ) : (
                    <span className="hint">none</span>
                  )}
                </td>
                <td className="hint">{!img ? "" : img.source === "custom" ? "Uploaded" : r.key.startsWith("workshop-") ? "Steam Workshop" : "Game files"}</td>
                <td>
                  {manage && (
                    <div className="row-actions">
                      <label className="btn small">
                        Upload
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          hidden
                          disabled={busy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void run(() => api.uploadMapImage(r.key, f), "Image saved.");
                          }}
                        />
                      </label>
                      {img?.source === "custom" && (
                        <button type="button" className="btn small ghost" disabled={busy} onClick={() => void run(() => api.removeMapImage(r.key))}>
                          Remove upload
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {manage && (
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const r = await api.refreshMapImages();
                toast(`Found ${r.found.maps} map images${r.found.sides ? ` and ${r.found.sides} team icons` : ""} in the game files.`);
                return r;
              })
            }
          >
            Read images from the game files again
          </button>
        </div>
      )}
    </div>
  );
}

/** FACEIT Elo (from Leetify) next to Premier: how it counts, and the Elo → Premier table. */
function FaceitSettings({
  value,
  onChange,
  disabled,
}: {
  value: { blend: "average" | "faceit" | "premier" | "off"; table: [number, number][] };
  onChange: (v: { blend: "average" | "faceit" | "premier" | "off"; table: [number, number][] }) => void;
  disabled: boolean;
}) {
  const [text, setText] = useState(() => value.table.map(([e, p]) => `${e} = ${p}`).join("\n"));
  const parse = (t: string): [number, number][] | null => {
    const rows = t
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => /^(\d+)\s*=\s*(\d+)$/.exec(l));
    return rows.every(Boolean) ? rows.map((m) => [Number(m![1]), Number(m![2])] as [number, number]) : null;
  };
  return (
    <div style={{ marginTop: 16 }}>
      <label className="field" style={{ maxWidth: 420 }}>
        <span>FACEIT Elo</span>
        <select value={value.blend} disabled={disabled} onChange={(e) => onChange({ ...value, blend: e.target.value as typeof value.blend })}>
          <option value="average">Use it: average of FACEIT and Premier when a player has both</option>
          <option value="faceit">Use it: FACEIT first when a player has both</option>
          <option value="premier">Use it only when there's no Premier rating</option>
          <option value="off">Don't use FACEIT</option>
        </select>
        <small>Comes from Leetify with the Premier rating. Players see the stronger one in its own format (e.g. "FACEIT 9 · 1,850").</small>
      </label>
      {value.blend !== "off" && (
        <details className="mm-config" style={{ marginTop: 8 }}>
          <summary>
            FACEIT Elo → Premier table <span className="hint">· a provisional estimate, used only for balancing</span>
          </summary>
          <textarea
            className="mono"
            rows={8}
            value={text}
            disabled={disabled}
            spellCheck={false}
            aria-label="FACEIT Elo to Premier table"
            onChange={(e) => {
              setText(e.target.value);
              const t = parse(e.target.value);
              if (t) onChange({ ...value, table: t });
            }}
          />
          <small className="hint">One line per point, "Elo = Premier", both going up. Values in between are drawn as straight lines.</small>
        </details>
      )}
    </div>
  );
}

const MODES = ["competitive", "wingman", "duel", "fixed5", "fixed2"] as const;
const MODE_TEXT = {
  competitive: { label: "Competitive", size: "up to 5v5", hint: "Classic maps." },
  wingman: { label: "Wingman", size: "2v2", hint: "Wingman maps; short halves." },
  duel: { label: "1v1", size: "1v1", hint: "Runs in Wingman mode. Aim maps from the Workshop work well." },
  fixed5: { label: "Fixed teams 5v5", size: "up to 5v5", hint: "Players pick their own team. Bots fill empty spots unless both captains say no." },
  fixed2: { label: "Fixed teams 2v2", size: "2v2", hint: "Players pick their own team, in Wingman. Bots fill empty spots unless both captains say no." },
} as const;
const BOT_LEVELS = [
  { label: "Easy", rating: 3000 },
  { label: "Normal", rating: 6000 },
  { label: "Hard", rating: 9000 },
  { label: "Expert", rating: 12000 },
];

function LobbySettings({
  mode,
  value,
  stock,
  manage,
  names,
  onChange,
  onMapRemoved,
  onTitle,
  servers,
}: {
  mode: (typeof MODES)[number];
  value: { enabled: boolean; maps: string[]; config: string; keepWeapons: boolean; serverIds: number[] };
  stock: string[];
  manage: boolean;
  names: Record<string, string>;
  onChange: (v: { enabled: boolean; maps: string[]; config: string; keepWeapons: boolean; serverIds: number[] }) => void;
  /** After the panel removed a Workshop map (and maybe its files). */
  onMapRemoved: (map: string) => void;
  onTitle: (map: string, title: string) => void;
  /** The server tick boxes for this lobby, built by the page (they need the live server states). */
  servers: React.ReactNode;
}) {
  const [workshop, setWorkshop] = useState("");
  const { toast } = useApp();
  // Same check as the map picker on a server's page: ask Steam about the item as it's typed.
  const workshopId = /(\d{3,20})/.exec(workshop)?.[1] ?? "";
  const info = useWorkshopInfo(workshopId, "map");
  const canAdd = !!workshopId && info !== null && info !== "loading" && (info.status === "ok" || info.status === "unknown");
  const text = MODE_TEXT[mode];
  // Maps from the install, plus whatever is in the pool that isn't installed (Workshop maps).
  const installed = stock.filter((m) => /^(de|cs|ar|aim)_/.test(m));
  const choices = [...installed, ...value.maps.filter((m) => !installed.includes(m))];
  const toggle = (m: string, on: boolean) => onChange({ ...value, maps: on ? [...value.maps, m] : value.maps.filter((x) => x !== m) });
  return (
    <div className={`mm-lobby ${value.enabled ? "" : "off"}`}>
      <label className="check">
        <input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} disabled={!manage} />
        <span>
          <b>{text.label}</b> <span className="hint">{text.size}</span>
          <br />
          <span className="hint">{text.hint}</span>
        </span>
      </label>
      {value.enabled && (
        <>
          <div className="mm-lobby-servers">
            <b>Servers</b> <span className="hint">· a free one of these is used for each match</span>
            {servers}
          </div>
          <b style={{ display: "block", marginTop: 10 }}>Maps</b>
          <div className="mm-maps">
            {choices.map((m) => (
              <label key={m} className="check">
                <input type="checkbox" checked={value.maps.includes(m)} onChange={(e) => toggle(m, e.target.checked)} disabled={!manage} />
                <span>
                  {mapLabel(m, names)}
                  {m.startsWith("workshop:") && <span className="hint"> · Workshop {m.slice(9)}</span>}
                </span>
                {m.startsWith("workshop:") && manage && (
                  <button
                    type="button"
                    className="btn small ghost danger"
                    style={{ marginLeft: 6, padding: "0 6px" }}
                    title="Remove from this lobby and delete the downloaded map from the servers (kept if something else uses it)"
                    aria-label={`Remove ${mapLabel(m, names)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      if (!window.confirm(`Remove ${mapLabel(m, names)} from ${text.label} and delete its downloaded files from the servers?`)) return;
                      // The form changes only once the panel has done it (a refused removal leaves everything as it was).
                      void api
                        .removeWorkshopMap(m.slice(9), mode)
                        .then((r) => {
                          onMapRemoved(m);
                          toast(
                            r.keptBecause.length
                              ? `Removed from ${text.label}. The files stay on the servers because ${r.keptBecause.join(", ")} still uses it.`
                              : `Removed from ${text.label} and deleted from ${r.deleted} server${r.deleted === 1 ? "" : "s"}.`,
                            r.keptBecause.length ? "info" : undefined,
                          );
                        })
                        .catch((err: Error) => toast(err.message, "warn"));
                    }}
                  >
                    ×
                  </button>
                )}
              </label>
            ))}
          </div>
          {manage && (
            <div className="mm-workshop-add">
              <div className="row-actions">
                <input
                  value={workshop}
                  onChange={(e) => setWorkshop(e.target.value)}
                  placeholder="Workshop map ID or link"
                  style={{ maxWidth: 240 }}
                  aria-label={`Workshop map for ${text.label}`}
                />
                <button
                  type="button"
                  className="btn small"
                  disabled={!canAdd}
                  onClick={() => {
                    const map = `workshop:${workshopId}`;
                    if (info && info !== "loading" && info.title) onTitle(map, info.title);
                    if (!value.maps.includes(map)) onChange({ ...value, maps: [...value.maps, map] });
                    setWorkshop("");
                  }}
                >
                  Add Workshop map
                </button>
              </div>
              <WorkshopNote info={info} />
            </div>
          )}
          <p className="hint" style={{ margin: "8px 0 0" }}>
            {value.maps.length} map{value.maps.length === 1 ? "" : "s"} in the pool.
          </p>
          <label className="check" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={value.keepWeapons} onChange={(e) => onChange({ ...value, keepWeapons: e.target.checked })} disabled={!manage} />
            <span>
              Keep bought weapons <span className="hint">· after dying, players respawn with the gun and pistol they last bought (bridge 1.7.0)</span>
            </span>
          </label>
          <details className="mm-config" open={false}>
            <summary>
              Rules config <span className="hint">{value.config.trim() ? "· in use" : "· none, the game mode's own rules"}</span>
            </summary>
            <textarea
              className="mono"
              rows={12}
              value={value.config}
              onChange={(e) => onChange({ ...value, config: e.target.value })}
              disabled={!manage}
              spellCheck={false}
              placeholder={"mp_maxrounds 24\nmp_freezetime 10"}
              aria-label={`Rules config for ${text.label}`}
            />
            <small className="hint">
              Runs on the match server after every map load, then the match's password and bot settings are put back on top. Lines that would fight the match
              are skipped: warmup and restart commands, map changes, sv_password, bot_ commands, exec. Needs CS2 Panel Bridge 1.5.0.
            </small>
          </details>
        </>
      )}
    </div>
  );
}

function SiteStatus({ info, pageUrl }: { info: MatchmakingInfo; pageUrl: string | null }) {
  if (info.site.error)
    return (
      <div className="notice error" style={{ marginBottom: 16 }}>
        The matchmaking site couldn't start: {info.site.error}
      </div>
    );
  if (!info.settings.enabled)
    return (
      <div className="notice info" style={{ marginBottom: 16 }}>
        The matchmaking site is closed. Open it on the Site tab ("Matchmaking site is open") and save.
      </div>
    );
  if (!info.site.listening)
    return (
      <div className="notice warn" style={{ marginBottom: 16 }}>
        The matchmaking site isn't running. Check the panel's log.
      </div>
    );
  if (info.httpsDomain)
    return (
      <div className="notice ok" style={{ marginBottom: 16 }}>
        Open on{" "}
        <a href={`https://${info.httpsDomain}`} target="_blank" rel="noreferrer">
          https://{info.httpsDomain}
        </a>
        . Forward TCP 443 (and 80, for the redirect) to this server. {info.state.freeServers} server{info.state.freeServers === 1 ? "" : "s"} free for a match.
      </div>
    );
  return (
    <div className="notice ok" style={{ marginBottom: 16 }}>
      Open on port {info.site.port}. On your network:{" "}
      <a href={pageUrl!} target="_blank" rel="noreferrer">
        {pageUrl}
      </a>
      . For people outside, give them your public address with <b>:{info.site.port}</b> and forward TCP port {info.site.port} on the router.{" "}
      {info.state.freeServers} server
      {info.state.freeServers === 1 ? "" : "s"} free for a match.
    </div>
  );
}

function RatingText({ r }: { r: MmRating }) {
  return (
    <span title={r.note ?? undefined}>
      <b>{r.value === null ? "—" : r.value.toLocaleString("en")}</b> <span className="hint">{r.pending ? "asking Leetify…" : SOURCE[r.source]}</span>
    </span>
  );
}

const PREFIRE_LABEL = (m: string) => {
  const bare = m.replace(/^de_/, "");
  return bare.charAt(0).toUpperCase() + bare.slice(1);
};

function PracticeSettings({ info, value, manage, onChange }: { info: MatchmakingInfo; value: MmPractice; manage: boolean; onChange: (v: MmPractice) => void }) {
  const [installing, setInstalling] = useState(false);
  const { can } = useApp();
  const canInstall = can("plugins.manage");
  const set = <K extends keyof MmPractice>(k: K, v: MmPractice[K]) => onChange({ ...value, [k]: v });
  const picked = info.servers.filter((s) => value.serverIds.includes(s.id));
  const missing = picked.filter((s) => !s.hasPrefire);
  const noPrefire = value.prefire.length > 0 && picked.length > 0 && !picked.some((s) => s.hasPrefire);
  return (
    <div className="panel">
      <h2 style={{ marginBottom: 6 }}>Practice</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Signed-in players pick a practice on the site and get a free server from the ones ticked below, password-locked to the site's players. Someone already
        practising the same thing? They join that server instead. It's emptied and given back when nobody has been on it for a while. The servers are shared
        with the lobbies: whichever is free.
      </p>
      <label className="check">
        <input type="checkbox" checked={value.enabled} onChange={(e) => set("enabled", e.target.checked)} disabled={!manage} />
        <span>Show practice on the site</span>
      </label>
      <div className="form-grid" style={{ marginTop: 12 }}>
        <label className="field">
          <span>Name on the site</span>
          <input value={value.name} onChange={(e) => set("name", e.target.value)} maxLength={40} disabled={!manage} />
        </label>
        <label className="field">
          <span>Close after nobody has been on it for (minutes)</span>
          <input type="number" min={2} max={60} value={value.idleMinutes} onChange={(e) => set("idleMinutes", Number(e.target.value))} disabled={!manage} />
        </label>
      </div>

      <h3 style={{ margin: "18px 0 6px" }}>Servers</h3>
      <div className="exec-list">
        {info.servers
          .filter((s) => !info.settings.casual.serverIds.includes(s.id))
          .map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={value.serverIds.includes(s.id)}
                onChange={(e) => set("serverIds", e.target.checked ? [...value.serverIds, s.id] : value.serverIds.filter((x) => x !== s.id))}
                disabled={!manage}
              />
              <span>
                <Link to={`/servers/${s.id}`}>{s.name}</Link> <span className="hint">port {s.port}</span>
                {value.serverIds.includes(s.id) && !s.hasBridge && <span className="hint"> · needs CounterStrikeSharp (with CS2 Panel Bridge)</span>}
                {value.serverIds.includes(s.id) && s.hasBridge && !s.hasPrefire && value.prefire.length > 0 && (
                  <span className="hint"> · no OpenPrefirePrac: Workshop maps only</span>
                )}
              </span>
            </label>
          ))}
      </div>
      {noPrefire && (
        <p className="notice warn" style={{ marginTop: 10 }}>
          None of these servers has OpenPrefirePrac, so prefire won't start.
        </p>
      )}
      {canInstall && value.prefire.length > 0 && missing.length > 0 && (
        <div className="row-actions" style={{ marginTop: 10 }}>
          <button type="button" className="btn small primary" onClick={() => setInstalling(true)}>
            Install OpenPrefirePrac…
          </button>
          <span className="hint">{missing.length === 1 ? "1 ticked server doesn't" : `${missing.length} ticked servers don't`} have it.</span>
        </div>
      )}
      {installing && <InstallPrefireDialog info={info} preselect={missing.map((s) => s.id)} onClose={() => setInstalling(false)} />}

      <h3 style={{ margin: "18px 0 6px" }}>Prefire routes</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        OpenPrefirePrac (install it on the servers' Plugins tab): bots wait where enemies usually hold, and the player clears the route. Players type !prefire
        in chat to pick one. For more than 5 bots on a team, add <code>-maxplayers_override 64</code> to the server's extra launch arguments.
      </p>
      <div className="exec-list">
        {PREFIRE_MAPS.map((m) => (
          <label key={m} className="check">
            <input
              type="checkbox"
              checked={value.prefire.includes(m)}
              onChange={(e) =>
                set("prefire", e.target.checked ? PREFIRE_MAPS.filter((x) => x === m || value.prefire.includes(x)) : value.prefire.filter((x) => x !== m))
              }
              disabled={!manage}
            />
            <span>{PREFIRE_LABEL(m)}</span>
          </label>
        ))}
      </div>

      <h3 style={{ margin: "18px 0 6px" }}>Workshop maps</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Aim, recoil, movement or any other practice map from the Steam Workshop. Each one is a practice players can pick on the site.
      </p>
      {value.workshop.length === 0 ? (
        <p className="hint">None yet.</p>
      ) : (
        <div className="mm-maps">
          {value.workshop.map((w) => (
            <span key={w.id} className="check">
              <span>
                {w.title || `Workshop map ${w.id}`} <span className="hint">· Workshop {w.id}</span>
              </span>
              {manage && (
                <button
                  type="button"
                  className="btn small ghost danger"
                  style={{ marginLeft: 6, padding: "0 6px" }}
                  aria-label={`Remove ${w.title || w.id}`}
                  onClick={() =>
                    set(
                      "workshop",
                      value.workshop.filter((x) => x.id !== w.id),
                    )
                  }
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {manage && <PracticeWorkshopAdd onAdd={(id, title) => !value.workshop.some((w) => w.id === id) && set("workshop", [...value.workshop, { id, title }])} />}
      <label className="field" style={{ marginTop: 14 }}>
        <span>Config for Workshop practice maps</span>
        <textarea rows={10} value={value.config} onChange={(e) => set("config", e.target.value)} disabled={!manage} spellCheck={false} className="mono" />
        <small>Run after the map loads (the map is started in Casual). Prefire sets itself up and doesn't use it.</small>
      </label>
    </div>
  );
}

/** Adding a Workshop practice map, checked with Steam as it's typed (like a lobby's map pool). */
function PracticeWorkshopAdd({ onAdd }: { onAdd: (id: string, title: string) => void }) {
  const [text, setText] = useState("");
  const id = /(\d{3,20})/.exec(text)?.[1] ?? "";
  const info = useWorkshopInfo(id, "map");
  const canAdd = !!id && info !== null && info !== "loading" && (info.status === "ok" || info.status === "unknown");
  return (
    <div className="mm-workshop-add">
      <div className="row-actions">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Workshop map ID or link"
          style={{ maxWidth: 260 }}
          aria-label="Workshop practice map"
        />
        <button
          type="button"
          className="btn small"
          disabled={!canAdd}
          onClick={() => {
            onAdd(id, info && info !== "loading" && info.title ? info.title.slice(0, 60) : "");
            setText("");
          }}
        >
          Add Workshop map
        </button>
      </div>
      <WorkshopNote info={info} />
    </div>
  );
}

/** Installs OpenPrefirePrac on servers through the shared plugin queue. */
function InstallPrefireDialog({ info, preselect, onClose }: { info: MatchmakingInfo; preselect: number[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { busy, run } = useAction();
  const [ids, setIds] = useState<number[]>(preselect);
  const [waitEmpty, setWaitEmpty] = useState(true);
  useEffect(() => ref.current?.showModal(), []);
  const candidates = info.servers.filter((s) => !info.settings.casual.serverIds.includes(s.id));
  // The dialog sits in document.body (not inside the settings form, where a nested form would submit the page).
  const submit = async () => {
    const ok = await run(
      () => api.queuePlugin("openprefireprac", ids, "install", waitEmpty),
      waitEmpty ? "Queued: each server gets it when it's empty. Follow it under Shared plugins." : "Queued: installing now. Follow it under Shared plugins.",
    );
    if (ok) ref.current?.close();
  };
  return createPortal(
    <dialog ref={ref} onClose={onClose}>
      <div>
        <h2>Install OpenPrefirePrac</h2>
        <p className="hint">
          Prefire routes for the site's Practice. CounterStrikeSharp and Metamod are installed with it where they're missing. Installing restarts a running
          server.
        </p>
        <div className="exec-list">
          {candidates.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={ids.includes(s.id)}
                disabled={s.hasPrefire}
                onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))}
              />
              <span>
                {s.name} {s.hasPrefire && <span className="hint">already has it</span>}
              </span>
            </label>
          ))}
        </div>
        <fieldset className="choice-list" style={{ marginTop: 12 }}>
          <legend className="visually-hidden">When</legend>
          <label className="choice">
            <input type="radio" checked={waitEmpty} onChange={() => setWaitEmpty(true)} />
            <span>When the server is empty (nobody on it, no match or practice)</span>
          </label>
          <label className="choice">
            <input type="radio" checked={!waitEmpty} onChange={() => setWaitEmpty(false)} />
            <span>Right away (running servers restart; players are dropped)</span>
          </label>
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy || ids.length === 0} onClick={() => void submit()}>
            Install on {ids.length || "…"}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

function PracticeSessions({ info, moderate, refresh }: { info: MatchmakingInfo; moderate: boolean; refresh: () => Promise<void> }) {
  const { run, busy } = useAction();
  const list = info.practiceSessions ?? [];
  if (!info.settings.practice?.enabled && list.length === 0) return null;
  const end = async (id: number) => {
    if (!window.confirm("End this practice? Everyone on it is sent back to the site.")) return;
    if (await run(() => api.mmEndPractice(id), "Practice ended.")) void refresh();
  };
  return (
    <div className="panel">
      <h2 style={{ marginBottom: 10 }}>
        Practice <span className="hint">({list.length})</span>
      </h2>
      {list.length === 0 ? (
        <p className="hint">Nobody is practising.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Practice</th>
              <th>Server</th>
              <th>Started by</th>
              <th>Status</th>
              {moderate && <th />}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.title}</td>
                <td>{p.serverName}</td>
                <td>{p.startedBy}</td>
                <td>{p.phase === "ready" ? `${p.people} on it` : p.status}</td>
                {moderate && (
                  <td>
                    <button className="btn small danger" disabled={busy} onClick={() => void end(p.id)}>
                      End
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function LiveSection({ info, moderate, refresh }: { info: MatchmakingInfo; moderate: boolean; refresh: () => Promise<void> }) {
  const { run, busy } = useAction();
  const { lobby, matches } = info.state;
  const setRating = async (steamId: string, name: string, current: number | null) => {
    const answer = window.prompt(`Rating for ${name} (Premier, 0 to 40000). Leave empty to use Leetify or their own again.`, current?.toString() ?? "");
    if (answer === null) return;
    const value = answer.trim() === "" ? null : Number(answer.replace(/[\s,.]/g, ""));
    if (value !== null && !Number.isInteger(value)) return;
    if (await run(() => api.mmSetRating(steamId, value), "Rating saved.")) void refresh();
  };
  const remove = async (steamId: string) => {
    if (await run(() => api.mmRemove(steamId), "Removed from the lobby.")) void refresh();
  };
  const cancel = async (id: number) => {
    if (!window.confirm("Cancel this match? The server is unlocked right away.")) return;
    if (await run(() => api.mmCancel(id), "Match cancelled.")) void refresh();
  };

  return (
    <>
      <div className="panel">
        <h2 style={{ marginBottom: 10 }}>
          Lobby <span className="hint">({lobby.length})</span>
        </h2>
        {lobby.length === 0 ? (
          <p className="hint">Nobody is in the lobby.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Player</th>
                <th>Rating</th>
                <th>Lobby</th>
                <th>Status</th>
                {moderate && <th />}
              </tr>
            </thead>
            <tbody>
              {lobby.map((p) => (
                <tr key={p.steamId}>
                  <td>
                    <a href={`https://steamcommunity.com/profiles/${p.steamId}`} target="_blank" rel="noreferrer">
                      {p.name}
                    </a>
                  </td>
                  <td>
                    <RatingText r={p.rating} />
                  </td>
                  <td>{MODE_TEXT[p.mode].label}</td>
                  <td>{{ ready: "Ready", away: "Not ready", "in-match": "In a match" }[p.status]}</td>
                  {moderate && (
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        className="btn small ghost"
                        disabled={busy}
                        onClick={() => setRating(p.steamId, p.name, p.rating.source === "admin" ? p.rating.value : null)}
                      >
                        Set rating
                      </button>
                      <button className="btn small ghost danger" disabled={busy} onClick={() => remove(p.steamId)}>
                        Remove
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {matches.length > 0 && (
        <div className="panel">
          <h2 style={{ marginBottom: 10 }}>Matches now</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Map</th>
                <th>Teams</th>
                <th>Server</th>
                <th>Status</th>
                {moderate && <th />}
              </tr>
            </thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.map ? mapLabel(m.map, info.mapNames) : "—"}
                    <div className="hint">{m.modeLabel}</div>
                  </td>
                  <td>
                    {m.teamA.map((p) => p.name).join(", ")} <span className="hint">vs</span> {m.teamB.map((p) => p.name).join(", ")}
                    {m.score && (
                      <b>
                        {" "}
                        ({m.score.a}–{m.score.b})
                      </b>
                    )}
                  </td>
                  <td>{m.serverName ?? "—"}</td>
                  <td>
                    {PHASE[m.phase]}
                    <div className="hint">{m.status}</div>
                  </td>
                  {moderate && (
                    <td style={{ textAlign: "right" }}>
                      {["veto", "side", "starting", "live"].includes(m.phase) && (
                        <button className="btn small ghost danger" disabled={busy} onClick={() => cancel(m.id)}>
                          Cancel
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function HistorySection({ info }: { info: MatchmakingInfo }) {
  const done = info.history.filter((h) => !["veto", "side", "starting", "live"].includes(h.status));
  const [open, setOpen] = useState<number | null>(null);
  const [boards, setBoards] = useState<Record<number, MmScoreRow[]>>({});
  if (done.length === 0) return null;
  const toggle = (id: number) => {
    setOpen(open === id ? null : id);
    if (!boards[id])
      void api
        .mmScoreboard(id)
        .then((r) => setBoards((b) => ({ ...b, [id]: r.rows })))
        .catch(() => setBoards((b) => ({ ...b, [id]: [] })));
  };
  const serverName = (id: number | null) => info.servers.find((s) => s.id === id)?.name ?? "—";
  return (
    <div className="panel">
      <h2 style={{ marginBottom: 10 }}>Earlier matches</h2>
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Map</th>
            <th>Teams</th>
            <th>Server</th>
            <th>Result</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {done.map((h) => (
            <Fragment key={h.id}>
              <tr>
                <td>{formatDateTime(utc(h.createdAt))}</td>
                <td>
                  {h.map ? mapLabel(h.map, info.mapNames) : "—"}
                  <div className="hint">{MODE_TEXT[h.mode as keyof typeof MODE_TEXT]?.label ?? h.mode}</div>
                </td>
                <td>
                  {h.teamA.map((p) => p.name).join(", ")} <span className="hint">vs</span> {h.teamB.map((p) => p.name).join(", ")}
                  {h.test && (
                    <>
                      {" "}
                      <span className="state-pill" data-state="inactive">
                        Test
                      </span>
                    </>
                  )}
                </td>
                <td>{serverName(h.serverId)}</td>
                <td>
                  {h.status === "over" && h.scoreA !== null ? `${h.scoreA}–${h.scoreB}` : (PHASE[h.status as keyof typeof PHASE] ?? h.status)}
                  {h.note && h.status !== "over" && <div className="hint">{h.note}</div>}
                </td>
                <td>
                  {(h.status === "over" || h.status === "abandoned") && (
                    <button type="button" className="btn small ghost" onClick={() => toggle(h.id)} aria-expanded={open === h.id}>
                      {open === h.id ? "Hide" : "Scoreboard"}
                    </button>
                  )}
                </td>
              </tr>
              {open === h.id && (
                <tr>
                  <td colSpan={6}>
                    {!boards[h.id] ? (
                      <span className="hint">Loading…</span>
                    ) : boards[h.id]!.length === 0 ? (
                      <span className="hint">No scoreboard for this match (played before scoreboards were recorded, or the bridge is older than 1.11.0).</span>
                    ) : (
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Team</th>
                            <th>Player</th>
                            <th>K</th>
                            <th>D</th>
                            <th>A</th>
                            <th>K/D</th>
                            <th>ADR</th>
                          </tr>
                        </thead>
                        <tbody>
                          {boards[h.id]!.map((r, i) => (
                            <tr key={i}>
                              <td>{r.team === "a" ? "Team 1" : "Team 2"}</td>
                              <td>{r.steamId === "BOT" ? `BOT ${r.name}` : r.name}</td>
                              <td>{r.kills}</td>
                              <td>{r.deaths}</td>
                              <td>{r.assists}</td>
                              <td>{(r.kills / Math.max(1, r.deaths)).toFixed(2)}</td>
                              <td>{Math.round(r.damage / Math.max(1, (h.scoreA ?? 0) + (h.scoreB ?? 0)))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
