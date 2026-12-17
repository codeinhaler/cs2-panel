// Typed client for the panel's API.

export type Role = "owner" | "admin" | "moderator";
export type Permission =
  | "view"
  | "players.moderate"
  | "rcon"
  | "server.control"
  | "config.edit"
  | "plugins.manage"
  | "plugins.upload"
  | "game.update"
  | "server.manage"
  | "preset.manage"
  | "server.delete"
  | "server.rawargs"
  | "users.manage"
  | "gameadmins.manage";

import { formatDate, formatDateTime, type Prefs } from "./format";

export interface User {
  id: number;
  steamId: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: Role;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  prefs: Prefs;
}

export interface Me {
  user: User;
  permissions: Permission[];
  dev: boolean;
  version: string;
}

export type ServiceState = "active" | "activating" | "deactivating" | "inactive" | "failed" | "unknown";

export interface Server {
  id: number;
  slug: string;
  name: string;
  presetId: number | null;
  presetName: string | null;
  port: number;
  cpu: number;
  /** The CPU list ("2,14"); the same as `cpu` for servers on one CPU. */
  cpus: string;
  cpuMode: "auto" | "manual";
  map: string;
  gameType: number;
  gameMode: number;
  maxPlayers: number;
  password: string;
  gsltSet: boolean;
  gsltHint: string | null;
  extraArgs: string;
  autostart: boolean;
  createdAt: string;
  status: { state: ServiceState; since: string | null; pid: number | null };
  live: { name: string; map: string; players: number; maxPlayers: number; bots: number; version: string } | null;
  /** Running servers: whether the game answers yet (players can join only when it does). */
  answering: "yes" | "starting" | "no" | null;
}

// ------------------------------------------------------------- CPU Management

export interface CpuPolicy {
  mode: "legacy" | "auto" | "manual";
  includeSmtSiblings: boolean;
  allowSharing: boolean;
  /** A CPU list, "" for none. */
  reserved: string;
  preferPerformance: boolean;
  topologyAware: boolean;
}

export interface CpuServerRow {
  id: number;
  name: string;
  state: ServiceState;
  mode: "auto" | "manual";
  configured: number[];
  configuredText: string;
  launch: number[];
  actual: number[] | null;
  actualText: string | null;
  verify: "match" | "mismatch" | "unknown" | "stopped";
  pendingRestart: boolean;
  missing: number[];
  conflicts: { serverId: number; name: string; kind: "same-cpu" | "same-core"; cpus: string }[];
}

export type CpuFlag = "free" | "assigned" | "shared" | "conflict" | "reserved" | "pending" | "mismatch";

export interface CpuBlock {
  key: string;
  label: string;
  cpus: number[];
  type: "performance" | "efficiency" | null;
  package: number | null;
  node: number | null;
  llc: string | null;
  servers: { id: number; name: string; cpus: number[] }[];
  reservedCpus: number[];
  flags: CpuFlag[];
  status: CpuFlag;
  usage: number | null;
  cpuUsage: Record<number, number | null>;
}

export interface CpuOverview {
  topology: {
    model: string | null;
    kind: "physical" | "guest" | "logical";
    virtualization: { detected: boolean; vendor: string | null };
    smt: boolean;
    hybrid: boolean;
    online: string;
    allowed: string;
    restricted: boolean;
    packages: number;
    nodes: number;
    llcGroups: number;
    cpus: {
      id: number;
      core: string;
      package: number | null;
      siblings: number[];
      llc: string | null;
      node: number | null;
      type: "performance" | "efficiency" | null;
    }[];
    notes: string[];
  };
  policy: CpuPolicy;
  summary: {
    unit: "cores" | "cpus";
    cores: number | null;
    logical: number;
    assigned: number;
    reserved: number;
    free: number;
    conflicts: number;
    mismatches: number;
    pending: number;
    missing: number;
  };
  groups: { key: string; label: string; blocks: CpuBlock[] }[];
  servers: CpuServerRow[];
  usageAvailable: boolean;
}

// ------------------------------------------------------------- Discord bot

export interface DiscordBotSettings {
  enabled: boolean;
  applicationId: string;
  guildId: string;
  waitingChannels: string[];
  category: string;
  teamMode: "configured" | "temporary";
  duelMode: "shared" | "temporary";
  privateChannels: boolean;
  returnAfter: boolean;
  anyChannel: boolean;
  orphanCleanup: boolean;
  hasToken: boolean;
  hasSecret: boolean;
}

export interface DiscordBotInfo {
  settings: DiscordBotSettings;
  status: {
    state: "off" | "not-set-up" | "checking" | "ready" | "error";
    guildName: string | null;
    botUser: string | null;
    lastOk: number | null;
    lastError: string | null;
  };
  guildId: string | null;
  inviteUrl: string | null;
  redirectUri: string | null;
  sessions: { discord_id: string; username: string | null; match_id: number; steam_id: string; channel_id: string; moved_at: string }[];
  channels: { channel_id: string; match_id: number; team: string; name: string; created_at: string; ended_at: string | null }[];
  linked: number;
  optedIn: number;
  actions: { at: number; matchId: number | null; ok: boolean; text: string }[];
}

export type DiscordBotInput = Omit<DiscordBotSettings, "hasToken" | "hasSecret"> & {
  token?: string;
  clientSecret?: string;
  clearToken?: boolean;
  clearSecret?: boolean;
};

export type CheckResult = { ok: boolean; items: { ok: boolean; text: string }[] };

export interface Preset {
  id: number;
  key: string;
  name: string;
  description: string;
  builtin: boolean;
  gameType: number;
  gameMode: number;
  defaultMap: string;
  maxPlayers: number;
  /** Relative to cfg/ → content. */
  configFiles: Record<string, string>;
  /** cfg files run on every map start. */
  execConfigs: string[];
}

/** Maps a Casual server moves through at the end of each match (installed names or workshop:ID). */
export interface MapCycle {
  maps: string[];
  random: boolean;
}

export type PresetInput = Omit<Preset, "id" | "key" | "builtin">;

export interface HostInfo {
  cpuCount: number;
  suggestedCpu: number;
  usedPorts: { serverId: number; name: string; port: number }[];
  cs2: { installed: boolean; patchVersion: string | null; buildId: string | null };
  busy: string | null;
  update: { available: boolean; latestBuild: string | null; policy: UpdatePolicy; deadline: string | null };
}

export interface ConfigFileInfo {
  path: string;
  source: "stock" | "modified" | "custom";
  size: number;
  readOnly: boolean;
}

export interface Revision {
  id: number;
  createdAt: string;
  authorName: string | null;
  comment: string;
  deleted: boolean;
  sha256: string | null;
}

export interface ConfigFile {
  path: string;
  content: string;
  source: "stock" | "modified" | "custom";
  readOnly: boolean;
  revisions: Revision[];
}

export interface PluginStatus {
  id: string;
  name: string;
  description: string;
  homepage: string | null;
  requires: string[];
  custom: boolean;
  installed: { version: string; installedAt: string; installedBy: string | null } | null;
  dependents: string[];
  previousVersion: string | null;
  latest: string | null;
  latestError: string | null;
  library: boolean;
  databaseBenefit: string | null;
}

export interface CatalogPlugin {
  id: string;
  name: string;
  description: string;
  requires: string[];
  library: boolean;
  /** Installed automatically together with this plugin. */
  companionOf: string | null;
}

export interface PluginHealth {
  reachable: boolean;
  error: string | null;
  metamodLoaded: boolean;
  cssharpLoaded: boolean;
  metamodOutput: string;
  cssharpOutput: string;
}

export interface OnlinePlayer {
  userId: number;
  name: string;
  time: string | null;
  ping: number;
  loss: number;
  state: string;
  address: string | null;
  bot: boolean;
  steamId: string | null;
}

export interface ModerationInfo {
  provider: string | null;
  shared: boolean;
  canAct: boolean;
  flagPresets: { label: string; flags: string }[];
  mapMenu: boolean;
  error: string | null;
}

export interface MapMenu {
  maps: string[];
  workshop: { name: string; id: string }[];
}

export interface Ban {
  id: number;
  steamId: string | null;
  playerName: string | null;
  reason: string;
  adminName: string;
  duration: number;
  createdAt: string;
  endsAt: string | null;
  status: "active" | "expired" | "unbanned";
}

/** A ban the panel owns; it applies on every server running the bridge. */
export interface PanelBan {
  id: number;
  steamId: string;
  name: string | null;
  reason: string;
  createdBy: string | null;
  createdAt: string;
  serverName: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  status: "active" | "expired" | "unbanned";
}

export interface BanCoverage {
  pending: string[];
  enforced: { id: number; name: string }[];
  missing: { id: number; name: string }[];
}

export interface WorkshopInfo {
  id: string;
  kind: "map" | "collection";
  status: "ok" | "missing" | "removed" | "private" | "wrong-game" | "wrong-kind" | "unknown";
  title: string | null;
  sizeBytes: number | null;
  itemCount: number | null;
  message: string;
}

export type MetricRange = "1h" | "6h" | "24h" | "7d" | "30d" | "90d";

export interface MetricPoint {
  t: number;
  cpu: number | null;
  cpuMax: number | null;
  mem: number | null;
  memTotal: number | null;
  players: number | null;
  bots: number | null;
  diskUsed: number | null;
  diskTotal: number | null;
  netRx: number | null;
  netTx: number | null;
}

export interface MetricSeries {
  from: number;
  to: number;
  bucketMs: number;
  points: MetricPoint[];
}

export interface PanelAlert {
  id: number;
  kind: string;
  serverId: number | null;
  serverName: string | null;
  message: string;
  startedAt: string;
  resolvedAt: string | null;
}

export interface MonitorOverview {
  latest: Record<string, MetricPoint>;
  alerts: PanelAlert[];
  cpuCount: number;
  servers: { id: number; name: string; cpu: number }[];
}

export interface BackupInfo {
  id: string;
  kind: "server" | "panel";
  file: string;
  serverId: number | null;
  serverName: string | null;
  sizeBytes: number;
  createdAt: string;
  createdBy: string | null;
  trigger: "manual" | "nightly" | "before-restore";
}

export interface BackupSettings {
  enabled: boolean;
  time: string;
  keep: number;
}

export interface SharedConfig {
  hostnamePrefix: string;
  tags: string;
  cvars: string;
  excluded: number[];
}

export type EventGroup = "problems" | "updates" | "restarts" | "moderation" | "servers";

export interface DiscordSettings {
  webhookSet: boolean;
  webhookHint: string | null;
  events: Record<EventGroup, boolean>;
}

export interface PluginPage {
  pluginId: string;
  label: string;
  kind: "moderation";
}

export interface ServerDetail {
  server: Server;
  pluginPages: PluginPage[];
  bridge: boolean;
  execConfigs: string[];
  /** The GSLT itself; only sent to roles that may change it. */
  gslt?: string;
}

export interface GameAdmin {
  steamId: string;
  name: string;
  flags: string[];
  group: string | null;
  immunity: number;
  endsAt: string | null;
}

export interface RecentPlayer {
  name: string;
  steamId: string | null;
  serverId: number;
  serverName: string | null;
  lastSeenAt: string;
  online: boolean;
}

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

export type UpdatePolicy = "off" | "notify" | "when-empty" | "now";

export interface UpdateSettings {
  policy: UpdatePolicy;
  checkMinutes: number;
  maxWaitMinutes: number;
  warnSeconds: number;
  holdForPlugins: boolean;
}

export interface AutoUpdateStatus {
  settings: UpdateSettings;
  installedBuild: string | null;
  latestBuild: string | null;
  latestUpdatedAt: string | null;
  checkedAt: string | null;
  error: string | null;
  pendingSince: string | null;
  updateAvailable: boolean;
  checking: boolean;
  deadline: string | null;
  heldFor: string[];
}

export interface GameState {
  cs2: { installed: boolean; patchVersion: string | null; buildId: string | null };
  job: {
    state: "idle" | "running" | "succeeded" | "failed" | "servers-down";
    down?: { name: string; reason: string }[];
    startedAt: string | null;
    finishedAt: string | null;
    trigger: string | null;
  };
  lines: string[];
  next: number;
  auto: AutoUpdateStatus;
}

export interface RestartSchedule {
  restartAt: string | null;
  ifPlayers: "wait" | "restart";
  maxWaitMinutes: number;
}

export interface ScheduleView {
  schedule: RestartSchedule;
  nextAt: string | null;
  waitingSince: string | null;
  deadline: string | null;
  timezone: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// ------------------------------------------------------------- matchmaking

export const PREFIRE_MAPS = ["de_inferno", "de_ancient", "de_mirage", "de_overpass", "de_anubis", "de_dust2", "de_nuke", "de_vertigo", "de_train"] as const;
export interface MmPractice {
  enabled: boolean;
  name: string;
  serverIds: number[];
  prefire: string[];
  workshop: { id: string; title: string }[];
  config: string;
  idleMinutes: number;
}

export interface MatchmakingSettings {
  enabled: boolean;
  port: number;
  title: string;
  serverIds: number[];
  modes: Record<
    "competitive" | "wingman" | "duel" | "fixed5" | "fixed2",
    { enabled: boolean; maps: string[]; config: string; keepWeapons: boolean; serverIds: number[] }
  >;
  botDifficulty: number;
  faceit?: { blend: "average" | "faceit" | "premier" | "off"; table: [number, number][] };
  look: MmLook;
  casual: { name: string; serverIds: number[] };
  gameAddress: string;
  vetoSeconds: number;
  testMode: boolean;
  practice: MmPractice;
  /** Discord: one voice-channel link per team on each match server (keyed by server ID), plus an invite link. */
  discord: {
    invite: string;
    channels: Record<string, { a: string; b: string }>;
    casual: string;
    duel: string;
    /** Optional own 1v1 channel per server ID (else the shared `duel`). */
    duelServers?: Record<string, string>;
    /** Optional own channel per casual server ID (else the shared `casual`). */
    casualServers?: Record<string, string>;
  };
}

export type MmColorKey = "paper" | "panel" | "ink" | "accent" | "teamA" | "teamB";
export interface MmLook {
  layout?: "classic" | "board";
  language?: "en" | "da";
  theme: string;
  colors: Partial<Record<MmColorKey, string>>;
}
export interface MmTheme {
  id: string;
  label: string;
  mode: "auto" | "light" | "dark";
  colors: Record<MmColorKey, string> | null;
}

export interface MapImagesInfo {
  images: Record<string, { source: "custom" | "auto"; v: number }>;
  urls: Record<string, string>;
}

export interface MmScoreRow {
  steamId: string;
  name: string;
  team: "a" | "b";
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
}

export interface MmRating {
  value: number | null;
  badge?: string | null;
  source: "admin" | "leetify" | "self" | "none" | "bot";
  note: string | null;
  pending?: boolean;
}

export interface MmMember {
  steamId: string;
  name: string;
  avatarUrl: string | null;
  rating: MmRating;
}

export interface MmMatch {
  id: number;
  mode: "competitive" | "wingman" | "duel" | "fixed5" | "fixed2";
  modeLabel: string;
  phase: "veto" | "side" | "starting" | "live" | "over" | "cancelled" | "abandoned";
  teamA: MmMember[];
  teamB: MmMember[];
  map: string | null;
  serverName: string | null;
  status: string;
  connected: number;
  expected: number;
  score: { a: number; b: number } | null;
}

export interface MatchmakingInfo {
  settings: MatchmakingSettings;
  leetifyKeyHint: string | null;
  site: { listening: boolean; port: number | null; https?: boolean; error: string | null };
  httpsDomain: string | null;
  servers: { id: number; name: string; port: number; inPool: boolean; hasBridge: boolean; hasPrefire?: boolean }[];
  practiceSessions?: {
    id: number;
    serverId: number;
    serverName: string;
    title: string;
    phase: string;
    status: string;
    people: number;
    startedBy: string;
    startedAt: number;
  }[];
  maps: string[];
  state: {
    lobby: (MmMember & { status: "ready" | "away" | "in-match"; leetifyUrl: string; mode: "competitive" | "wingman" | "duel" | "fixed5" | "fixed2" })[];
    drafts: { id: number; teamA: MmMember[]; teamB: MmMember[] }[];
    matches: MmMatch[];
    freeServers: number;
    serverStates?: { name: string; state: string; label: string }[];
  };
  mapNames: Record<string, string>;
  themes: MmTheme[];
  layouts?: { id: "classic" | "board"; label: string; hint: string }[];
  images: { icon: string | null; banner: string | null };
  history: {
    id: number;
    serverId: number | null;
    mode: string;
    map: string | null;
    teamA: { steamId: string; name: string }[];
    teamB: { steamId: string; name: string }[];
    scoreA: number | null;
    scoreB: number | null;
    status: string;
    note: string | null;
    createdAt: string;
    endedAt: string | null;
    test?: boolean;
  }[];
}

export interface SharedPluginInfo {
  id: string;
  name: string;
  description: string;
  library: boolean;
  requires: string[];
  latest: string | null;
  installed: Record<string, string>;
}
export interface PluginTask {
  id: number;
  serverId: number;
  serverName: string;
  pluginId: string;
  pluginName: string;
  action: "install" | "remove";
  waitEmpty: boolean;
  state: "queued" | "waiting" | "running" | "done" | "failed" | "cancelled";
  note: string | null;
  queuedAt: string;
  finishedAt: string | null;
}
export interface SharedPlugins {
  plugins: SharedPluginInfo[];
  servers: { id: number; name: string; running: boolean; inUse: boolean }[];
  tasks: PluginTask[];
}

export interface InGamePermInfo {
  id: string;
  label: string;
  hint: string;
}
export interface InGameRole {
  id: number;
  name: string;
  perms: string[];
  people: number;
}
export interface InGameAdmin {
  id: number;
  steamId: string;
  name: string;
  roleId: number;
  roleName: string;
  serverId: number | null;
  serverName: string | null;
  expiresAt: string | null;
  expired: boolean;
  createdBy: string | null;
  createdAt: string;
}
export interface InGameInfo {
  perms: InGamePermInfo[];
  roles: InGameRole[];
  admins: InGameAdmin[];
  maps: { id: string; title: string | null }[];
  coverage: { enforced: { id: number; name: string }[]; missing: { id: number; name: string }[] };
}
export interface InGameAdminInput {
  steam: string;
  name: string;
  roleId: number;
  serverId: number | null;
  expiresAt: string | null;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith("/api/me")) window.location.assign("/login");
    throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`);
  }
  return data as T;
}

const q = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][]).toString();

export const api = {
  me: () => request<Me>("GET", "/api/me"),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout", {}),
  savePrefs: (prefs: Prefs) => request<{ prefs: Prefs }>("PUT", "/api/me/prefs", prefs),

  users: () => request<{ users: User[] }>("GET", "/api/users"),
  addUser: (steam: string, role: "admin" | "moderator") => request<{ user: User }>("POST", "/api/users", { steam, role }),
  updateUser: (id: number, changes: { role?: "admin" | "moderator"; disabled?: boolean }) => request<{ user: User }>("PATCH", `/api/users/${id}`, changes),
  removeUser: (id: number) => request<{ ok: true }>("DELETE", `/api/users/${id}`),

  audit: (params: { before?: number; serverId?: number; limit?: number } = {}) => request<{ entries: AuditEntry[] }>("GET", `/api/audit?${q(params)}`),

  host: () => request<HostInfo>("GET", "/api/host"),
  discordBot: () => request<DiscordBotInfo>("GET", "/api/discord-bot"),
  saveDiscordBot: (v: DiscordBotInput) => request<{ settings: DiscordBotSettings }>("PUT", "/api/discord-bot", v),
  checkDiscordBot: () => request<CheckResult>("POST", "/api/discord-bot/check", {}),
  testDiscordMove: () => request<CheckResult>("POST", "/api/discord-bot/test-move", {}),
  reconcileDiscordBot: () => request<{ ok: true }>("POST", "/api/discord-bot/reconcile", {}),
  cpu: (refresh = false) => request<CpuOverview>("GET", `/api/cpu${refresh ? "?refresh=1" : ""}`),
  cpuUsage: () => request<{ available: boolean; cpus: Record<number, number | null>; blocks: Record<string, number | null> }>("GET", "/api/cpu/usage"),
  cpuSuggest: () => request<{ mode: "auto" | "manual"; cpus: string; warnings: string[]; policy: CpuPolicy["mode"] }>("GET", "/api/cpu/suggest"),
  setCpuPolicy: (p: CpuPolicy) => request<{ policy: unknown }>("PUT", "/api/cpu/policy", p),
  setServerCpu: (id: number, v: { mode: "auto" | "manual"; cpus?: string }) =>
    request<{ row: CpuServerRow; warnings: string[] }>("PUT", `/api/servers/${id}/cpu`, v),
  gameMode: (id: number) =>
    request<{
      saved: { presetId: number | null; presetName: string | null; gameType: number; gameMode: number; map: string };
      live: { presetName: string; map: string } | null;
    }>("GET", `/api/servers/${id}/gamemode`),
  switchGameMode: (id: number, body: { presetId: number; map?: string; keep: boolean; applyConfigs: boolean }) =>
    request<{ output: string; maxPlayersNote: string | null }>("POST", `/api/servers/${id}/gamemode`, body),
  command: (id: number, body: { action: string; [k: string]: unknown }) => request<{ output: string }>("POST", `/api/servers/${id}/commands`, body),
  workshop: (id: string, kind: "map" | "collection") => request<WorkshopInfo>("GET", `/api/workshop/${id}?kind=${kind}`),
  shared: () => request<{ shared: SharedConfig; preview: { id: number; name: string; hostname: string; uses: boolean }[] }>("GET", "/api/shared"),
  saveShared: (c: SharedConfig) => request<{ shared: SharedConfig; liveOn: string[] }>("PUT", "/api/shared", c),
  matchmaking: () => request<MatchmakingInfo>("GET", "/api/matchmaking"),
  mmScoreboard: (id: number) => request<{ rows: MmScoreRow[] }>("GET", `/api/matchmaking/matches/${id}/scoreboard`),
  removeWorkshopMap: (id: string, mode: string) =>
    request<{ deleted: number; keptBecause: string[] }>("DELETE", `/api/matchmaking/workshop/${encodeURIComponent(id)}?mode=${encodeURIComponent(mode)}`),
  saveMatchmaking: (settings: MatchmakingSettings, leetifyKey?: string | null) =>
    request<{ settings: MatchmakingSettings; site: MatchmakingInfo["site"]; leetifyKeyHint: string | null }>("PUT", "/api/matchmaking", {
      settings,
      ...(leetifyKey !== undefined ? { leetifyKey } : {}),
    }),
  mmSetRating: (steamId: string, rating: number | null) => request<{ ok: true }>("PUT", `/api/matchmaking/players/${steamId}/rating`, { rating }),
  mmRemove: (steamId: string) => request<{ ok: true }>("POST", `/api/matchmaking/players/${steamId}/remove`, {}),
  mmUploadImage: async (kind: "icon" | "banner", file: File) => {
    const res = await fetch(`/api/matchmaking/images/${kind}`, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; images?: MatchmakingInfo["images"] };
    if (!res.ok) throw new Error(data.error ?? `Upload failed (${res.status})`);
    return data as { images: MatchmakingInfo["images"] };
  },
  mapImages: () => request<MapImagesInfo>("GET", "/api/matchmaking/map-images"),
  uploadMapImage: async (key: string, file: File) => {
    const res = await fetch(`/api/matchmaking/map-images/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Upload failed (${res.status})`);
    return data as MapImagesInfo;
  },
  removeMapImage: (key: string) => request<MapImagesInfo>("DELETE", `/api/matchmaking/map-images/${encodeURIComponent(key)}`),
  refreshMapImages: () => request<MapImagesInfo & { found: { maps: number; sides: number } }>("POST", "/api/matchmaking/map-images/refresh", {}),
  mmRemoveImage: (kind: "icon" | "banner") => request<{ images: MatchmakingInfo["images"] }>("DELETE", `/api/matchmaking/images/${kind}`),
  mmCancel: (id: number) => request<{ ok: true }>("POST", `/api/matchmaking/matches/${id}/cancel`, {}),
  mmEndPractice: (id: number) => request<{ ok: true }>("POST", `/api/matchmaking/practice/${id}/end`, {}),
  backups: () => request<{ backups: BackupInfo[]; settings: BackupSettings; totalBytes: number }>("GET", "/api/backups"),
  backupServer: (id: number) => request<{ backup: BackupInfo }>("POST", `/api/servers/${id}/backups`, {}),
  backupPanel: () => request<{ backup: BackupInfo }>("POST", "/api/backups/panel", {}),
  deleteBackup: (id: string) => request<{ ok: true }>("DELETE", `/api/backups?id=${encodeURIComponent(id)}`),
  restoreBackup: (id: string) => request<{ safetyBackup: string; restarted: boolean }>("POST", "/api/backups/restore", { id }),
  saveBackupSettings: (s: BackupSettings) => request<{ settings: BackupSettings }>("PUT", "/api/backups/settings", s),
  backupDownloadUrl: (id: string) => `/api/backups/download?id=${encodeURIComponent(id)}`,
  notifications: () => request<{ discord: DiscordSettings; groups: Record<EventGroup, string> }>("GET", "/api/notifications"),
  saveNotifications: (body: { webhook?: string; events: Partial<Record<EventGroup, boolean>> }) =>
    request<{ discord: DiscordSettings }>("PUT", "/api/notifications", body),
  testNotification: () => request<{ ok: true }>("POST", "/api/notifications/test", {}),
  monitor: () => request<MonitorOverview>("GET", "/api/monitor"),
  metrics: (scope: "machine" | number, range: MetricRange) => request<MetricSeries>("GET", `/api/metrics?scope=${scope}&range=${range}`),
  alerts: (all = false) => request<{ alerts: PanelAlert[] }>("GET", `/api/alerts${all ? "?all=1" : ""}`),
  installedMaps: () => request<{ maps: string[] }>("GET", "/api/maps"),
  presets: () => request<{ presets: Preset[] }>("GET", "/api/presets"),
  createPreset: (p: PresetInput) => request<{ preset: Preset }>("POST", "/api/presets", p),
  updatePreset: (id: number, p: PresetInput) => request<{ preset: Preset }>("PUT", `/api/presets/${id}`, p),
  deletePreset: (id: number) => request<{ serversUsing: number }>("DELETE", `/api/presets/${id}`),
  saveAsPreset: (serverId: number, name: string, description: string) =>
    request<{ preset: Preset }>("POST", `/api/servers/${serverId}/save-preset`, { name, description }),
  mapCycle: (serverId: number) =>
    request<{ mapCycle: MapCycle; casual: boolean; bridge: boolean; next: string | null }>("GET", `/api/servers/${serverId}/map-cycle`),
  matchmakingCleanup: (serverId: number, action: "retry" | "release") =>
    request<{ ok: true }>("POST", `/api/matchmaking/servers/${serverId}/cleanup`, { action }),
  setMapCycle: (serverId: number, cycle: MapCycle) => request<{ mapCycle: MapCycle }>("PUT", `/api/servers/${serverId}/map-cycle`, cycle),
  setExecConfigs: (serverId: number, configs: string[]) => request<{ execConfigs: string[] }>("PUT", `/api/servers/${serverId}/exec-configs`, { configs }),
  checkPort: (port: number, serverId?: number) => request<{ problem: string | null }>("GET", `/api/ports/check?${q({ port, serverId })}`),

  servers: () => request<{ servers: Server[] }>("GET", "/api/servers"),
  sharedPlugins: () => request<SharedPlugins>("GET", "/api/plugins/shared"),
  queuePlugin: (pluginId: string, serverIds: number[], action: "install" | "remove", waitEmpty: boolean) =>
    request<{ tasks: PluginTask[] }>("POST", "/api/plugins/shared/queue", { pluginId, serverIds, action, waitEmpty }),
  updateAllPlugins: (waitEmpty: boolean) => request<{ tasks: PluginTask[] }>("POST", "/api/plugins/shared/update-all", { waitEmpty }),
  cancelPluginTask: (id: number) => request<{ tasks: PluginTask[] }>("DELETE", `/api/plugins/shared/tasks/${id}`),
  clearPluginTasks: () => request<{ tasks: PluginTask[] }>("POST", "/api/plugins/shared/clear", {}),
  ingame: () => request<InGameInfo>("GET", "/api/ingame"),
  saveIngameRole: (id: number | null, role: { name: string; perms: string[] }) =>
    request<{ role: InGameRole }>(id === null ? "POST" : "PUT", id === null ? "/api/ingame/roles" : `/api/ingame/roles/${id}`, role),
  deleteIngameRole: (id: number) => request<{ ok: true }>("DELETE", `/api/ingame/roles/${id}`),
  saveIngameAdmin: (id: number | null, a: InGameAdminInput) =>
    request<{ admin: InGameAdmin }>(id === null ? "POST" : "PUT", id === null ? "/api/ingame/admins" : `/api/ingame/admins/${id}`, a),
  deleteIngameAdmin: (id: number) => request<{ ok: true }>("DELETE", `/api/ingame/admins/${id}`),
  addIngameMap: (id: string) => request<{ maps: InGameInfo["maps"] }>("POST", "/api/ingame/maps", { id }),
  removeIngameMap: (id: string) => request<{ maps: InGameInfo["maps"] }>("DELETE", `/api/ingame/maps/${id}`),
  server: (id: number) => request<ServerDetail>("GET", `/api/servers/${id}`),
  createServer: (input: Record<string, unknown>) => request<{ server: Server }>("POST", "/api/servers", input),
  updateServer: (id: number, input: Record<string, unknown>) => request<{ server: Server; restartRequired: boolean }>("PATCH", `/api/servers/${id}`, input),
  duplicateServer: (id: number, input: Record<string, unknown>) => request<{ server: Server }>("POST", `/api/servers/${id}/duplicate`, input),
  deleteServer: (id: number, confirm: string) => request<{ ok: true }>("DELETE", `/api/servers/${id}`, { confirm }),
  control: (id: number, action: "start" | "stop" | "restart" | "kill") => request<{ server: Server }>("POST", `/api/servers/${id}/${action}`, {}),
  rcon: (id: number, command: string) => request<{ output: string }>("POST", `/api/servers/${id}/rcon`, { command }),

  configs: (id: number) => request<{ files: ConfigFileInfo[] }>("GET", `/api/servers/${id}/configs`),
  config: (id: number, path: string) => request<ConfigFile>("GET", `/api/servers/${id}/configs/file?${q({ path })}`),
  saveConfig: (id: number, body: { path: string; content: string; comment?: string; apply: "save" | "exec" | "restart" }) =>
    request<{ changed: boolean; applied: string; file: ConfigFile }>("PUT", `/api/servers/${id}/configs/file`, body),
  revertConfig: (id: number, path: string) => request<{ result: "stock" | "deleted" }>("DELETE", `/api/servers/${id}/configs/file?${q({ path })}`),
  revision: (id: number, revId: number) => request<{ path: string; content: string | null }>("GET", `/api/servers/${id}/configs/revisions/${revId}`),
  rollback: (id: number, revisionId: number) =>
    request<{ path: string; file: ConfigFile | null }>("POST", `/api/servers/${id}/configs/rollback`, { revisionId }),

  plugins: (id: number, refresh = false) =>
    request<{ plugins: PluginStatus[]; databaseConfigured: boolean; warnings: string[] }>("GET", `/api/servers/${id}/plugins${refresh ? "?refresh=true" : ""}`),
  catalog: () => request<{ plugins: CatalogPlugin[] }>("GET", "/api/plugins/catalog"),
  pluginVersions: (pluginId: string) =>
    request<{ versions: { version: string; publishedAt: string | null; prerelease: boolean }[] }>(
      "GET",
      `/api/plugins/${encodeURIComponent(pluginId)}/versions`,
    ),
  installPlugin: (id: number, pluginId: string, version?: string) =>
    request<{ installed: { id: string; version: string }[]; restarted: boolean }>(
      "POST",
      `/api/servers/${id}/plugins/${encodeURIComponent(pluginId)}/install`,
      version ? { version } : {},
    ),
  rollbackPlugin: (id: number, pluginId: string) =>
    request<{ version: string; restarted: boolean }>("POST", `/api/servers/${id}/plugins/${encodeURIComponent(pluginId)}/rollback`, {}),
  removePlugin: (id: number, pluginId: string) => request<{ restarted: boolean }>("DELETE", `/api/servers/${id}/plugins/${encodeURIComponent(pluginId)}`),
  uploadPlugin: async (id: number, file: File) => {
    const res = await fetch(`/api/servers/${id}/plugins/upload?${q({ name: file.name })}`, {
      method: "POST",
      headers: { "Content-Type": "application/zip" },
      body: file,
      credentials: "same-origin",
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; name?: string; restarted?: boolean };
    if (!res.ok) throw new ApiError(res.status, data.error ?? `Upload failed (${res.status}).`);
    return data as { name: string; restarted: boolean };
  },
  pluginHealth: (id: number) => request<PluginHealth>("GET", `/api/servers/${id}/plugins/health`),

  players: (id: number) => request<{ running: boolean; players: OnlinePlayer[]; error: string | null }>("GET", `/api/servers/${id}/players`),
  kick: (id: number, userId: number, reason: string) => request<{ ok: true }>("POST", `/api/servers/${id}/players/${userId}/kick`, { reason }),
  recentPlayers: (serverId?: number) => request<{ players: RecentPlayer[] }>("GET", `/api/players/recent?${q({ serverId })}`),
  panelBans: (all: boolean) => request<{ bans: PanelBan[] }>("GET", `/api/bans${all ? "?all=1" : ""}`),
  banCoverage: () => request<BanCoverage>("GET", "/api/bans/coverage"),
  panelBan: (body: { serverId?: number; userId?: number; steam?: string; name?: string; minutes: number; reason: string }) =>
    request<{ ban: PanelBan; coverage: BanCoverage }>("POST", "/api/bans", body),
  panelUnban: (banId: number, reason = "") => request<{ ok: true }>("POST", `/api/bans/${banId}/unban`, { reason }),

  // A moderation plugin's own bans and admins (CS2-SimpleAdmin), shown on its tab.
  moderation: (id: number) => request<ModerationInfo>("GET", `/api/servers/${id}/moderation`),
  bans: (id: number, all: boolean) => request<{ bans: Ban[] }>("GET", `/api/servers/${id}/moderation/bans${all ? "?all=true" : ""}`),
  ban: (id: number, body: { userId?: number; steam?: string; minutes: number; reason: string }) =>
    request<{ ok: true }>("POST", `/api/servers/${id}/moderation/bans`, body),
  unban: (id: number, steamId: string, reason = "") => request<{ ok: true }>("POST", `/api/servers/${id}/moderation/bans/unban`, { steamId, reason }),
  mapMenu: (id: number) => request<{ menu: (MapMenu & { file: string }) | null; installed: string[] }>("GET", `/api/servers/${id}/moderation/maps`),
  saveMapMenu: (id: number, menu: MapMenu) => request<{ changed: boolean; menu: MapMenu }>("PUT", `/api/servers/${id}/moderation/maps`, menu),
  gameAdmins: (id: number) => request<{ admins: GameAdmin[] }>("GET", `/api/servers/${id}/moderation/admins`),
  addGameAdmin: (id: number, body: { steam: string; name: string; flags: string; immunity: number; minutes: number }) =>
    request<{ ok: true }>("POST", `/api/servers/${id}/moderation/admins`, body),
  removeGameAdmin: (id: number, steamId: string) => request<{ ok: true }>("DELETE", `/api/servers/${id}/moderation/admins/${steamId}`),

  game: (since = 0) => request<GameState>("GET", `/api/game?${q({ since })}`),
  startUpdate: (validate: boolean, warnSeconds: number) => request<{ ok: true }>("POST", "/api/game/update", { validate, warnSeconds }),
  saveAutoUpdate: (settings: UpdateSettings) => request<{ auto: AutoUpdateStatus }>("PUT", "/api/game/auto", settings),
  checkForUpdate: () => request<{ auto: AutoUpdateStatus }>("POST", "/api/game/check", {}),
  schedule: (id: number) => request<ScheduleView>("GET", `/api/servers/${id}/schedule`),
  saveSchedule: (id: number, schedule: RestartSchedule) => request<ScheduleView>("PUT", `/api/servers/${id}/schedule`, schedule),
};

export const GAME_MODE_NAMES: Record<string, string> = {
  "0/0": "Casual",
  "0/1": "Competitive",
  "0/2": "Wingman",
  "1/0": "Arms Race",
  "1/1": "Demolition",
  "1/2": "Deathmatch",
};

export function modeName(s: { gameType: number; gameMode: number; presetName?: string | null }): string {
  return s.presetName ?? GAME_MODE_NAMES[`${s.gameType}/${s.gameMode}`] ?? `Type ${s.gameType} / mode ${s.gameMode}`;
}

/** SQLite timestamps are UTC without a zone marker. */
export function parseTime(t: string): Date {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : t.replace(" ", "T") + "Z");
}

export function timeAgo(t: string | null): string {
  if (!t) return "never";
  const s = Math.round((Date.now() - parseTime(t).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return formatDate(parseTime(t));
}

export function uptime(since: string | null): string {
  if (!since) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(since).getTime()) / 1000));
  if (s < 60) return "under a minute";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** Full date and time in the user's format, for tooltips and logs. */
export function fullTime(t: string | null): string {
  return t ? formatDateTime(parseTime(t)) : "";
}
