<div align="center">
  <img src="images/Questarr_Logo-nobg.png" alt="Questarr Logo" width="400">

  <p>
    A video game management application inspired by the *Arr ecosystem (Sonarr, Radarr, Prowlarr...) and GamezServer. Track and organize your video game collection with automated discovery and download management.
  </p>

  <p>
    <a href="https://github.com/Jessomadic/Questarr/blob/main/COPYING">
      <img src="https://img.shields.io/github/license/Jessomadic/Questarr" alt="License">
    </a>
    <a href="https://github.com/Jessomadic/Questarr/actions/workflows/ci.yml">
      <img src="https://github.com/Jessomadic/Questarr/actions/workflows/ci.yml/badge.svg" alt="CI">
    </a>
    <a href="https://github.com/Jessomadic/Questarr/actions/workflows/windows-release.yml">
      <img src="https://github.com/Jessomadic/Questarr/actions/workflows/windows-release.yml/badge.svg" alt="Windows Release">
    </a>
    <a href="https://codecov.io/gh/Jessomadic/Questarr">
      <img src="https://codecov.io/gh/Jessomadic/Questarr/branch/main/graph/badge.svg" alt="Codecov">
    </a>
  </p>
</div>

> **About this fork:** This is an actively maintained fork of the original Questarr project. Development focuses on the Windows installer path, indexer search performance, download workflow improvements, and security hardening. See [What's new in this fork](#whats-new-in-this-fork) for the full list.

## Features

- **🎮 Game Discovery**: Browse popular games, new releases, and upcoming titles via IGDB integration and xREL.to. Sync your Steam wishlist.
- **📚 Library Management**: Track your game collection with status indicators (Wanted, Owned, Playing, Completed), user ratings, and Early Access badges.
- **⬇️ Download Management**: Integrate with indexers (Prowlarr/Torznab/Newznab) and torrent/usenet downloaders (qBittorrent, Transmission, rTorrent, SABnzbd, NZBGet). Optional auto-download fires the moment a release is found.
- **🔀 Split Game / Updates downloads**: Pull the base game and ongoing updates through separate flows so update releases don't crowd out the initial download.
- **🔍 Search & Filter**: Find games by genre, platform, and search terms. Automatic background search keeps wanted titles in the queue until a release lands. Blacklist unwanted releases and set preferred release groups and platforms.
- **🗂️ Rich Metadata**: Game details enriched with IGDB, Steam, HowLongToBeat, PCGamingWiki, and NexusMods (including trending mods per game).
- **📊 Stats Page**: Visualize your collection statistics.
- **📰 RSS Feeds**: Monitor releases from your favorite groups directly within the app, with xREL.to releases matched to IGDB games.
- **🔒 Privacy Focused**: No external CDN dependencies (Google Fonts are locally hosted), hardened security (CSP, SSRF protection, secret hardening), and SSL support.
- **✨ Clean Interface**: UI optimized for browsing game covers and metadata, with light/dark mode.

## Screenshots

<details open>
<summary><b>👀 See the app in action</b></summary>

### Dashboard

Your central hub for recent activity, collection overview and downloading available games.

<a href="images/Screenshots/dashboard.png?v=2"><img src="images/Screenshots/dashboard.png?v=2" /></a>

<p float="left">
  <a href="images/Screenshots/game_details.png?v=2"><img src="images/Screenshots/game_details.png?v=2" width="49%" /></a>
  <a href="images/Screenshots/download_modal.png?v=2"><img src="images/Screenshots/download_modal.png?v=2" width="49%" /></a>
</p>

### Discover Games

Browse and find new games to add to your collection.

<p float="left">
  <a href="images/Screenshots/discover.png?v=2"><img src="images/Screenshots/discover.png?v=2" width="49%" /></a>
  <a href="images/Screenshots/xrelto.png?v=2"><img src="images/Screenshots/xrelto.png?v=2" width="49%" /></a>
</p>

### Library & Wishlist

Manage your wanted and owned games.

<p float="left">
  <a href="images/Screenshots/library.png?v=2"><img src="images/Screenshots/library.png?v=2" width="49%" /></a>
  <a href="images/Screenshots/wishlist.png?v=2"><img src="images/Screenshots/wishlist.png?v=2" width="49%" /></a>
</p>

### Calendar

Keep track of upcoming releases.
<a href="images/Screenshots/calendar.png?v=2"><img src="images/Screenshots/calendar.png?v=2" /></a>

### Downloads Queue

Monitor your downloaders' active downloads and history.

<a href="images/Screenshots/downloads.png?v=2"><img src="images/Screenshots/downloads.png?v=2" /></a>

### Statistics

Check out your library statistics.

<a href="images/Screenshots/stats.png?v=2"><img src="images/Screenshots/stats.png?v=2" /></a>

### RSS & xRel.to feeds

Custom RSS feeds and xRel.to flux matched to IGDB games directly into the app

<p float="left">
  <a href="images/Screenshots/rss.png?v=2"><img src="images/Screenshots/rss.png?v=2" width="49%" /></a>
  <a href="images/Screenshots/xrelto.png?v=2"><img src="images/Screenshots/xrelto.png?v=2" width="49%" /></a>
</p>

### Settings

Configure indexers, downloaders, and application preferences.

<p float="left">
  <a href="images/Screenshots/indexers.png?v=2"><img src="images/Screenshots/indexers.png?v=2" width="49%" /></a>
  <a href="images/Screenshots/downloaders.png?v=2"><img src="images/Screenshots/downloaders.png?v=2" width="49%" /></a>
</p>

<a href="images/Screenshots/settings.png?v=2"><img src="images/Screenshots/settings.png?v=2" /></a>

</details>

## Tech Stack

<div align="center">
  <p>
    <img src="https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB" alt="React">
    <img src="https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white" alt="TypeScript">
    <img src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white" alt="Vite">
    <img src="https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat&logo=tailwind-css&logoColor=white" alt="Tailwind CSS">
    <img src="https://img.shields.io/badge/Node.js-43853D?style=flat&logo=node.js&logoColor=white" alt="Node.js">
    <img src="https://img.shields.io/badge/SQLite-07405E?style=flat&logo=sqlite&logoColor=white" alt="SQLite">
  </p>
</div>

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui
- **Backend**: Node.js, Express, TypeScript
- **Database**: SQLite with Drizzle ORM
- **APIs**: IGDB (game metadata), Torznab/Newznab (indexer search), HowLongToBeat, PCGamingWiki, NexusMods, xREL.to
- **AI assistance**: Claude and Codex are used for AI-assisted coding, code review, and automation of small tasks.

## Installation

### Windows Installer (Recommended)

The Windows release workflow builds an x64 installer on `windows-latest`. The installer:

- Adds Questarr as a Windows service that starts with the OS
- Creates an inbound Windows Firewall rule for the bundled runtime
- Stores runtime data under `C:\ProgramData\Questarr`
- Handles upgrades cleanly (the service is stopped before files are replaced)
- Supports auto-update with prerelease opt-in via the in-app updater

Grab the latest installer from the [Releases page](https://github.com/Jessomadic/Questarr/releases) and run it. After installation, open `http://localhost:5000` in your browser.

### Manual Installation (npm)

For development or custom deployments.

1. **Clone and install dependencies:**

   ```bash
   git clone https://github.com/Jessomadic/Questarr.git
   cd Questarr
   npm install
   ```

2. **Configure environment variables in `.env`:**
   See `.env.example` for available variables.

3. **Initialize the database:**

   ```bash
   npm run db:migrate
   ```

4. **Development mode (hot reload):**

   ```bash
   npm run dev
   ```

5. **Production build & start:**

   ```bash
   npm run build
   npm start
   ```

6. **Access the application:**
   Open your browser to `http://localhost:5000`

## Configuration

1. **First-time setup:**
   - Create your admin account
   - Configure the IGDB credentials

2. Once logged-in:
   - Configure indexers
   - Add downloaders
   - Add games!

See [Configuration on the Wiki](https://github.com/Jessomadic/Questarr/wiki/Configuring-the-application#configure-app-behavior-in-settings--general) for more detailed info.

<details>
<summary><b>Getting IGDB API Credentials</b></summary>

IGDB provides game metadata (covers, descriptions, ratings, release dates, etc.).

1. Go to [Twitch Developer Console](https://dev.twitch.tv/console)
2. Log in with your Twitch account (create one if needed)
3. Click "Register Your Application"
4. Fill in:
   - **Name**: Questarr (or any name)
   - **OAuth Redirect URLs**: `http://localhost` (not used, but required)
   - **Category**: Application Integration
5. Click "Create"
6. Copy your **Client ID** and **Client Secret**
7. Add them to your `.env` file

</details>

## What's new in this fork

This fork has been actively developed since branching from the upstream project. Highlights:

### Platform & deployment

- **Windows installer release pipeline** — x64 installer with service registration, firewall rule, and upgrade-safe service stop
- **Auto-updater** with restart handling and prerelease channel
- **Descriptive GitHub release titles and notes** generated from commits
- **Windows CI job** for build + tests in addition to Linux

### Search, downloads & releases

- **Split Download Game vs. Download Updates** so the initial release and update releases use independent flows
- **Bounded indexer search latency** via conservative request timeouts
- **Search status UI** with a fix for the cache 500 caused by Date-bound queries
- **Dashboard search preloading** to make first results feel instant
- **xREL.to RIP search fix** and improved upstream-fix cherry-picks
- **Search title matching** improvements
- **NZB profiles with custom formats** for finer-grained Usenet pickups
- **SABnzbd extraction handback** with layered/nested archive support

### Stability & security

- **Foundation stabilization** pass
- **Auth secret hardening** and updater security tightening
- **StepSecurity workflow hardening** and dependency vulnerability fixes
- **Pinned React-runtime deps** to known-good versions to stop runtime breakage
- **Disabled Docker CI build** — this fork no longer ships Docker images

### Bug fixes

- Game download dialog loading
- Search 500 from Date-bound cache query

## Troubleshooting

See [Troubleshooting on the Wiki](https://github.com/Jessomadic/Questarr/wiki/Troubleshooting).

### Getting Help

- **Issues**: [GitHub Issues](https://github.com/Jessomadic/Questarr/issues)
- **Discussions**: [GitHub Discussions](https://github.com/Jessomadic/Questarr/discussions)

## Contributing

See [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) for guidelines on how to contribute to this project.

## Contributors

<a href="https://github.com/Jessomadic/Questarr/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Jessomadic/Questarr" />
</a>

Made with [contrib.rocks](https://contrib.rocks).

## License

GPL3 License - see [COPYING](COPYING) file for details.

## Acknowledgments

- Inspired by [Sonarr](https://sonarr.tv/) and [GamezServer](https://github.com/05sonicblue/GamezServer)
- Game metadata powered by [IGDB API](https://www.igdb.com/)
- UI components from [shadcn/ui](https://ui.shadcn.com/)
