# cs2-panel

A self-hosted web panel for running a handful of CS2 community servers on one Debian box, plus a small matchmaking site for LAN-style CS evenings.

I built this because I wanted to run a few servers for friends without SSH-ing in every time something needed restarting, and LinuxGSM never really clicked for me. A small team of admins signs in with Steam and can create servers, start and stop them, edit configs, install plugins, kick and ban players, and keep CS2 updated, all from the browser.

It's made for one machine on a home or club network. It isn't a hosting platform, and the panel itself isn't meant to be exposed to the internet.

## Features

**Servers**
- Create, duplicate and delete servers from the panel, each with its own game mode (Casual, Competitive, Wingman, Arms Race, Deathmatch, or your own presets)
- Start / stop / restart, live status, player counts and a live RCON console
- Config editor with history, diff, restore and "revert to stock"
- Common commands as buttons: change map, warmup, pause, swap/scramble teams, bots, messages to players
- Workshop maps and collections, map cycles for casual servers, scheduled daily restarts
- Shared settings (hostname prefix, tags, cvars) applied to every server
- CPU pinning per server, with a view of cores, P/E cores and conflicts

**CS2 and plugins**
- One shared CS2 install for all servers through SteamCMD, so an update is done once
- Automatic CS2 updates: when servers are empty, right away, or just notify
- Plugin catalog per server: Metamod:Source, CounterStrikeSharp and CS2-SimpleAdmin, with pinned versions, update and rollback. Custom plugin uploads for the Owner
- A health check after each CS2 update that confirms Metamod and CounterStrikeSharp still load

**Players and moderation**
- Who's online, recent players (90 days), kick and ban
- One ban list for all servers, SteamID-based, enforced by the bundled CS2 Panel Bridge plugin
- Roles: **Owner**, **Admin** and **Moderator**, and an Activity log of who did what

**Keeping an eye on things**
- Monitor page with CPU, memory, disk, network and player graphs (up to 90 days)
- Warnings for crashed, stuck or overloaded servers and a full disk
- Discord webhook notifications
- Nightly backups of each server's files and the panel database, with one-click restore

**Matchmaking**
- A separate public page where players sign in with Steam, pick a lobby (Competitive, Wingman, 1v1, fixed teams) and get balanced teams based on their Premier/FACEIT rating from Leetify
- FACEIT-style map veto, bots fill short teams so nobody sits out, people can join a running match
- The panel starts a free server, locks it to the match's players, shows a live scoreboard and cleans the server up afterwards
- Optional casual servers listed for anyone to join
- HTTPS with Let's Encrypt (DNS check through Cloudflare), optional certificate push to a Palo Alto firewall
- Optional Discord bot that moves players into their team's voice channel

See [docs/matchmaking.md](docs/matchmaking.md) for how it all works and how to set up the Discord bot.

## Requirements

- Debian 13, x86_64, with root access
- About 70 GB of free disk (CS2 alone is ~60 GB)
- Roughly one CPU core and 2–3 GB of RAM per running CS2 server

## Installing

Releases are built by GitHub Actions whenever a version tag is pushed. On the server:

```sh
sudo apt install -y git
git clone https://github.com/codeinhaler/cs2-panel.git
cd cs2-panel/deploy
sudo ./install.sh
```

The installer asks for your SteamID64 (that account becomes the Owner) and the panel port (default 8080), then downloads the latest release and CS2. The CS2 download takes a while; add `--skip-cs2` to do it later from the **Game update** page instead.

Then open `http://<server-ip>:8080` and sign in with Steam. Admins and Moderators are added from the **Team** page.

**Ports to forward on your router:**
- Each game server's port as **UDP** only (e.g. 27015). Leave TCP closed, since RCON uses TCP on the same port.
- The matchmaking site, if you use it: TCP 8090, or TCP 80 and 443 with HTTPS turned on.
- Never the panel port.

**Optional: shared database for plugins.** CS2-SimpleAdmin (and other plugins that support it) can share a MariaDB database across all servers, so a ban applies everywhere. This sets one up on 127.0.0.1:

```sh
sudo /opt/cs2-panel/deploy/setup-mariadb.sh
```

## Updating

```sh
sudo /opt/cs2-panel/deploy/update.sh             # latest release
sudo /opt/cs2-panel/deploy/update.sh v0.10.21    # a specific release
sudo /opt/cs2-panel/deploy/update.sh --rollback  # back to the previous version
```

Game servers keep running while the panel updates. The CS2 Panel Bridge plugin updates itself on each server once the server is empty; all other plugins are only updated when you do it by hand.

## Making a release

```sh
git tag v0.10.22
git push origin v0.10.22
```

The release workflow runs the tests, builds the panel and the bridge plugin, bundles a Node.js runtime and attaches the tarball to a GitHub release, which is what `install.sh` and `update.sh` download.

## Where things live

| Path | What |
|---|---|
| `/opt/cs2-panel` | The panel |
| `/etc/cs2-panel/panel.json` | Panel settings (port, Owner SteamID, encryption key) |
| `/var/lib/cs2-panel/panel.db` | Panel database (SQLite) |
| `/var/lib/cs2-panel/backups/` | Database backups |
| `/srv/cs2/base` | The shared CS2 install |
| `/srv/cs2/instances/<name>/upper` | A server's own configs, plugins and maps |
| `/srv/cs2/backups/servers/` | Server backups |
| `/srv/cs2/backups/deleted` | Files from deleted servers |

Logs: `journalctl -u cs2-panel` for the panel, `journalctl -u cs2@<name>` for a game server.

To restore the panel database from a backup: `sudo /opt/cs2-panel/deploy/restore-db.sh` (lists backups), then run it again with a file name.

## How it works

Each server is a systemd unit (`cs2@<name>`) running on top of the shared CS2 install with an overlay filesystem, so a new server only costs its own configs and plugins. The panel runs as an unprivileged user and only gets root through `cs2ctl`, a small script that accepts a fixed set of commands (start, stop, mount, update and so on) via sudo.

The panel talks to the servers over RCON and A2S. The **CS2 Panel Bridge** (in [`bridge/`](bridge/)) is a small CounterStrikeSharp plugin that handles the things RCON can't: enforcing bans, reporting SteamIDs, locking a server for a match, scoreboards, and the in-game `!panel` menu. It has no network access of its own; the panel writes files into the server and tells it to reload.

Stack: Node.js + TypeScript (Fastify) on the backend, React + Vite on the frontend, SQLite for storage. The bridge is C# (.NET 10).

The original design notes are in [docs/DESIGN.md](docs/DESIGN.md). They describe the first version, so some details are outdated.

## Development

Needs Node.js 22.13 or newer.

```sh
npm install
npm test             # backend tests
npm run typecheck
npm run build        # frontend + backend bundle

# Run the panel with fake servers (no systemd or CS2 needed):
CS2PANEL_DEV=1 CS2PANEL_DEV_FAKE_BASE=1 npm run dev:server
npm run dev:web      # http://localhost:5173, then open /api/auth/dev to sign in
```

In dev mode `/api/auth/dev` signs you in without Steam and every server action is simulated.

To build the bridge plugin locally you need the .NET 10 SDK: `bridge/package.sh cs2panel-bridge.zip`.
