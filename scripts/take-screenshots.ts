/**
 * Screenshot script for Questarr prerelease documentation.
 * Seeds a test DB, starts the dev server, takes screenshots of all key pages,
 * and writes them to images/Screenshots/.
 */

import { chromium } from "playwright";
import { execSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import { createId } from "@paralleldrive/cuid2";
import * as bcryptjs from "bcryptjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const DB_PATH = path.join(ROOT, "data", "screenshot.db");
const SCREENSHOTS_DIR = path.join(ROOT, "images", "Screenshots");
const PORT = 5200;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CHROMIUM_PATH = "/opt/pw-browsers/chromium-1194/chrome-linux/chrome";

// Known IGDB cover IDs for popular games
const IGDB_COVERS = {
  cyberpunk: "co2mjs",
  witcher3: "co1aqk",
  rdr2: "co1q1f",
  gta5: "co2lbd",
  eldenring: "co4jni",
  godofwar: "co2uro",
  spiderman: "co6uh3",
  hades: "co20ac",
  hollowknight: "co1rg9",
  sekiro: "co1q9v",
  doom: "co1myj",
  alenwake2: "co6yd0",
  baldursgate3: "co6li7",
  starfield: "co6pnr",
  diablo4: "co6lij",
};

function coverUrl(id: string) {
  return `https://images.igdb.com/igdb/image/upload/t_cover_big/${id}.jpg`;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Seed the database ────────────────────────────────────────────────────────

function seedDatabase() {
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  // Run migrations first
  execSync(`SQLITE_DB_PATH=${DB_PATH} npx tsx server/run-migrations.ts`, {
    cwd: ROOT,
    stdio: "pipe",
    env: { ...process.env, SQLITE_DB_PATH: DB_PATH },
  });

  const db = new Database(DB_PATH);

  // Use a fixed user ID so the auth mock can reference it
  const userId = "screenshot-user-fixed-id-00001";
  const passwordHash = bcryptjs.hashSync("demo1234", 10);

  // Insert user
  db.prepare(`INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)`).run(
    userId,
    "admin",
    passwordHash
  );

  // Insert user settings
  db.prepare(
    `
    INSERT INTO user_settings (id, user_id)
    VALUES (?, ?)
  `
  ).run(createId(), userId);

  // Insert system config
  const configs = [
    ["setup_completed", "true"],
    ["igdb_client_id", "dummy-id"],
    ["igdb_client_secret", "dummy-secret"],
    ["jwt_secret", "super-secret-jwt-key-for-screenshots"],
  ];
  for (const [key, value] of configs) {
    db.prepare(`INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)`).run(key, value);
  }

  // ── Games ──────────────────────────────────────────────────────────────────
  const now = Date.now();
  const games = [
    // Owned games
    {
      id: createId(),
      userId,
      igdbId: 1877,
      title: "Cyberpunk 2077",
      summary:
        "Cyberpunk 2077 is an open-world, action-adventure story set in Night City, a megalopolis obsessed with power, glamour and body modification.",
      coverUrl: coverUrl(IGDB_COVERS.cyberpunk),
      releaseDate: "2020-12-10",
      rating: 8.2,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5", "Xbox Series X|S"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Shooter", "Adventure"]),
      publishers: JSON.stringify(["CD Projekt RED"]),
      developers: JSON.stringify(["CD Projekt RED"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 30,
    },
    {
      id: createId(),
      userId,
      igdbId: 25076,
      title: "Red Dead Redemption 2",
      summary: "America, 1899. Arthur Morgan and the Van der Linde gang are outlaws on the run.",
      coverUrl: coverUrl(IGDB_COVERS.rdr2),
      releaseDate: "2018-10-26",
      rating: 9.7,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 4", "Xbox One"]),
      genres: JSON.stringify(["Adventure", "Shooter"]),
      publishers: JSON.stringify(["Rockstar Games"]),
      developers: JSON.stringify(["Rockstar Games"]),
      status: "completed",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 60,
      completedAt: now - 86400000 * 10,
    },
    {
      id: createId(),
      userId,
      igdbId: 119171,
      title: "Elden Ring",
      summary:
        "Elden Ring is an action RPG developed by FromSoftware and produced by Hidetaka Miyazaki.",
      coverUrl: coverUrl(IGDB_COVERS.eldenring),
      releaseDate: "2022-02-25",
      rating: 9.5,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5", "Xbox Series X|S"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Adventure"]),
      publishers: JSON.stringify(["Bandai Namco Entertainment"]),
      developers: JSON.stringify(["FromSoftware"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 1,
      addedAt: now - 86400000 * 45,
    },
    {
      id: createId(),
      userId,
      igdbId: 3498,
      title: "Grand Theft Auto V",
      summary: "Grand Theft Auto V is a vast open world game set in Los Santos.",
      coverUrl: coverUrl(IGDB_COVERS.gta5),
      releaseDate: "2013-09-17",
      rating: 9.7,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Shooter", "Racing", "Adventure"]),
      publishers: JSON.stringify(["Rockstar Games"]),
      developers: JSON.stringify(["Rockstar Games"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 90,
    },
    {
      id: createId(),
      userId,
      igdbId: 103217,
      title: "God of War",
      summary:
        "His vengeance against the Gods of Olympus years behind him, Kratos now lives as a man in the realm of Norse Gods and monsters.",
      coverUrl: coverUrl(IGDB_COVERS.godofwar),
      releaseDate: "2022-01-14",
      rating: 9.8,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 4"]),
      genres: JSON.stringify(["Hack and slash/Beat 'em up", "Adventure"]),
      publishers: JSON.stringify(["PlayStation PC LLC"]),
      developers: JSON.stringify(["Santa Monica Studio"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 20,
    },
    {
      id: createId(),
      userId,
      igdbId: 6311,
      title: "Hades",
      summary:
        "Defy the god of the dead as you hack and slash out of the Underworld in this rogue-like dungeon crawler.",
      coverUrl: coverUrl(IGDB_COVERS.hades),
      releaseDate: "2020-09-17",
      rating: 9.3,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "Nintendo Switch"]),
      genres: JSON.stringify(["Hack and slash/Beat 'em up", "Indie", "Adventure"]),
      publishers: JSON.stringify(["Supergiant Games"]),
      developers: JSON.stringify(["Supergiant Games"]),
      status: "completed",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 15,
      completedAt: now - 86400000 * 5,
    },
    // Downloading game
    {
      id: createId(),
      userId,
      igdbId: 119277,
      title: "Alan Wake 2",
      summary:
        "Alan Wake 2 is a psychological action thriller game, the sequel to the original Alan Wake.",
      coverUrl: coverUrl(IGDB_COVERS.alenwake2),
      releaseDate: "2023-10-27",
      rating: 8.9,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Shooter", "Adventure"]),
      publishers: JSON.stringify(["Remedy Entertainment"]),
      developers: JSON.stringify(["Remedy Entertainment"]),
      status: "downloading",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 1,
      addedAt: now - 86400000 * 5,
    },
    // Wanted games (in library but wanted status)
    {
      id: createId(),
      userId,
      igdbId: 96259,
      title: "Hollow Knight",
      summary:
        "A challenging, beautiful action adventure game set in the vast ruins of the insect kingdom of Hallownest.",
      coverUrl: coverUrl(IGDB_COVERS.hollowknight),
      releaseDate: "2017-02-24",
      rating: 9.1,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "Nintendo Switch"]),
      genres: JSON.stringify(["Platform", "Indie", "Adventure"]),
      publishers: JSON.stringify(["Team Cherry"]),
      developers: JSON.stringify(["Team Cherry"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 25,
    },
    {
      id: createId(),
      userId,
      igdbId: 101472,
      title: "Sekiro: Shadows Die Twice",
      summary:
        "Carve your own clever path to vengeance in the critically acclaimed action-adventure game from developer FromSoftware.",
      coverUrl: coverUrl(IGDB_COVERS.sekiro),
      releaseDate: "2019-03-22",
      rating: 9.4,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 4"]),
      genres: JSON.stringify(["Action", "Adventure"]),
      publishers: JSON.stringify(["Activision"]),
      developers: JSON.stringify(["FromSoftware"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 35,
    },
    {
      id: createId(),
      userId,
      igdbId: 134597,
      title: "Baldur's Gate 3",
      summary:
        "An epic RPG set in the Forgotten Realms. Gather your party and return to the Forgotten Realms.",
      coverUrl: coverUrl(IGDB_COVERS.baldursgate3),
      releaseDate: "2023-08-03",
      rating: 9.8,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Adventure", "Strategy"]),
      publishers: JSON.stringify(["Larian Studios"]),
      developers: JSON.stringify(["Larian Studios"]),
      status: "completed",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 50,
      completedAt: now - 86400000 * 2,
    },
    {
      id: createId(),
      userId,
      igdbId: 148620,
      title: "Starfield",
      summary: "Starfield is a next generation role-playing game set amongst the stars.",
      coverUrl: coverUrl(IGDB_COVERS.starfield),
      releaseDate: "2023-09-06",
      rating: 7.8,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "Xbox Series X|S"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Shooter", "Adventure"]),
      publishers: JSON.stringify(["Bethesda Softworks"]),
      developers: JSON.stringify(["Bethesda Game Studios"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 40,
    },
    {
      id: createId(),
      userId,
      igdbId: 141445,
      title: "Diablo IV",
      summary: "Hell awaits — return to darkness in Diablo IV, the ultimate action RPG.",
      coverUrl: coverUrl(IGDB_COVERS.diablo4),
      releaseDate: "2023-06-06",
      rating: 8.6,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Hack and slash/Beat 'em up"]),
      publishers: JSON.stringify(["Blizzard Entertainment"]),
      developers: JSON.stringify(["Blizzard Entertainment"]),
      status: "owned",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 55,
    },
  ];

  // Wishlist games (wanted status)
  const wishlistGames = [
    {
      id: createId(),
      userId,
      igdbId: 264268,
      title: "Grand Theft Auto VI",
      summary: "The highly anticipated sequel to Grand Theft Auto V.",
      coverUrl: coverUrl("co8ou3"),
      releaseDate: "2025-05-26",
      rating: null,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Shooter", "Racing", "Adventure"]),
      publishers: JSON.stringify(["Rockstar Games"]),
      developers: JSON.stringify(["Rockstar Games"]),
      status: "wanted",
      releaseStatus: "upcoming",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 10,
    },
    {
      id: createId(),
      userId,
      igdbId: 178048,
      title: "Marvel's Spider-Man 2",
      summary:
        "Spider-Men, Peter Parker and Miles Morales, face the ultimate test of strength inside and outside the mask.",
      coverUrl: coverUrl(IGDB_COVERS.spiderman),
      releaseDate: "2023-10-20",
      rating: 9.0,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Hack and slash/Beat 'em up", "Adventure"]),
      publishers: JSON.stringify(["PlayStation PC LLC"]),
      developers: JSON.stringify(["Insomniac Games"]),
      status: "wanted",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 1,
      addedAt: now - 86400000 * 12,
    },
    {
      id: createId(),
      userId,
      igdbId: 267783,
      title: "Avowed",
      summary: "A first-person action RPG set in Obsidian Entertainment's fantasy world of Eora.",
      coverUrl: coverUrl("co8txh"),
      releaseDate: "2025-02-18",
      rating: 8.2,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "Xbox Series X|S"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Shooter", "Adventure"]),
      publishers: JSON.stringify(["Xbox Game Studios"]),
      developers: JSON.stringify(["Obsidian Entertainment"]),
      status: "wanted",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 1,
      addedAt: now - 86400000 * 7,
    },
    {
      id: createId(),
      userId,
      igdbId: 272382,
      title: "Monster Hunter Wilds",
      summary: "The next major entry in the Monster Hunter franchise.",
      coverUrl: coverUrl("co9bk9"),
      releaseDate: "2025-02-28",
      rating: 9.1,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Adventure"]),
      publishers: JSON.stringify(["Capcom"]),
      developers: JSON.stringify(["Capcom"]),
      status: "wanted",
      releaseStatus: "released",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 20,
    },
    {
      id: createId(),
      userId,
      igdbId: 219130,
      title: "Hollow Knight: Silksong",
      summary: "The sequel to Hollow Knight. Explore, dream and fight in a new kingdom.",
      coverUrl: coverUrl("co4hck"),
      releaseDate: null,
      rating: null,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "Nintendo Switch"]),
      genres: JSON.stringify(["Platform", "Indie", "Adventure"]),
      publishers: JSON.stringify(["Team Cherry"]),
      developers: JSON.stringify(["Team Cherry"]),
      status: "wanted",
      releaseStatus: "upcoming",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 30,
    },
    {
      id: createId(),
      userId,
      igdbId: 266300,
      title: "Death Stranding 2: On the Beach",
      summary: "The sequel to the acclaimed game by Hideo Kojima.",
      coverUrl: coverUrl("co7y9f"),
      releaseDate: "2025-06-26",
      rating: null,
      platforms: JSON.stringify(["PlayStation 5"]),
      genres: JSON.stringify(["Adventure", "Shooter"]),
      publishers: JSON.stringify(["Sony Interactive Entertainment"]),
      developers: JSON.stringify(["Kojima Productions"]),
      status: "wanted",
      releaseStatus: "upcoming",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 8,
    },
  ];

  // Calendar games (upcoming releases)
  const calendarGames = [
    {
      id: createId(),
      userId,
      igdbId: 270982,
      title: "Crimson Desert",
      summary: "An open-world action RPG from Pearl Abyss.",
      coverUrl: coverUrl("co89bh"),
      releaseDate: "2026-03-19",
      rating: null,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Role-playing (RPG)", "Adventure"]),
      publishers: JSON.stringify(["Pearl Abyss"]),
      developers: JSON.stringify(["Pearl Abyss"]),
      status: "wanted",
      releaseStatus: "upcoming",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 3,
    },
    {
      id: createId(),
      userId,
      igdbId: 252278,
      title: "007 First Light",
      summary: "A new James Bond game from IO Interactive.",
      coverUrl: coverUrl("co7d9h"),
      releaseDate: "2026-05-27",
      rating: null,
      platforms: JSON.stringify(["PC (Microsoft Windows)", "PlayStation 5"]),
      genres: JSON.stringify(["Shooter", "Adventure"]),
      publishers: JSON.stringify(["IO Interactive"]),
      developers: JSON.stringify(["IO Interactive"]),
      status: "wanted",
      releaseStatus: "upcoming",
      earlyAccess: 0,
      hidden: 0,
      searchResultsAvailable: 0,
      addedAt: now - 86400000 * 2,
    },
  ];

  const allGames = [...games, ...wishlistGames, ...calendarGames];

  const insertGame = db.prepare(`
    INSERT INTO games (
      id, user_id, igdb_id, title, summary, cover_url, release_date, rating,
      platforms, genres, publishers, developers, status, release_status,
      early_access, hidden, search_results_available, added_at, completed_at
    ) VALUES (
      @id, @userId, @igdbId, @title, @summary, @coverUrl, @releaseDate, @rating,
      @platforms, @genres, @publishers, @developers, @status, @releaseStatus,
      @earlyAccess, @hidden, @searchResultsAvailable, @addedAt, @completedAt
    )
  `);

  for (const g of allGames) {
    insertGame.run({
      ...g,
      completedAt: (g as { completedAt?: number }).completedAt ?? null,
    });
  }

  // ── Indexers ──────────────────────────────────────────────────────────────
  const indexers = [
    {
      id: createId(),
      name: "MyIndexer",
      url: "http://192.168.1.100:9117",
      apiKey: "abc123apikey",
      protocol: "torznab",
      enabled: 1,
      priority: 25,
      categories: JSON.stringify(["PC"]),
      rssEnabled: 1,
      autoSearchEnabled: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId(),
      name: "SecondIndexer",
      url: "http://192.168.1.100:9117",
      apiKey: "def456apikey",
      protocol: "torznab",
      enabled: 1,
      priority: 25,
      categories: JSON.stringify(["PC"]),
      rssEnabled: 1,
      autoSearchEnabled: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId(),
      name: "UsenetIndexer",
      url: "http://192.168.1.100:5076",
      apiKey: "ghi789apikey",
      protocol: "newznab",
      enabled: 1,
      priority: 25,
      categories: JSON.stringify(["PC"]),
      rssEnabled: 0,
      autoSearchEnabled: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const insertIndexer = db.prepare(`
    INSERT INTO indexers (id, name, url, api_key, protocol, enabled, priority, categories, rss_enabled, auto_search_enabled, created_at, updated_at)
    VALUES (@id, @name, @url, @apiKey, @protocol, @enabled, @priority, @categories, @rssEnabled, @autoSearchEnabled, @createdAt, @updatedAt)
  `);
  for (const idx of indexers) insertIndexer.run(idx);

  // ── Downloaders ───────────────────────────────────────────────────────────
  const downloaders = [
    {
      id: createId(),
      name: "qBittorrent",
      type: "qbittorrent",
      url: "http://192.168.1.100",
      port: 8080,
      useSsl: 0,
      username: "admin",
      password: "adminpass",
      category: "games",
      downloadPath: "/downloads/games/",
      enabled: 1,
      priority: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId(),
      name: "SABnzbd",
      type: "sabnzbd",
      url: "http://192.168.1.100",
      port: 8080,
      useSsl: 0,
      username: null,
      password: null,
      category: "games",
      downloadPath: "/downloads/usenet/",
      enabled: 1,
      priority: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const insertDownloader = db.prepare(`
    INSERT INTO downloaders (id, name, type, url, port, use_ssl, username, password, category, download_path, enabled, priority, created_at, updated_at)
    VALUES (@id, @name, @type, @url, @port, @useSsl, @username, @password, @category, @downloadPath, @enabled, @priority, @createdAt, @updatedAt)
  `);
  for (const d of downloaders) {
    insertDownloader.run({
      ...d,
      downloadPath: (d as { downloadPath?: string }).downloadPath ?? null,
    });
  }

  // ── RSS Feeds ─────────────────────────────────────────────────────────────
  const feedId = createId();
  db.prepare(
    `INSERT INTO rss_feeds (id, name, url, type, enabled, last_check, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
  ).run(
    feedId,
    "Scene Releases",
    "http://rss.example.com/feed.xml",
    "custom",
    now - 3600000,
    now,
    now
  );

  db.close();
  console.log("✓ Database seeded at", DB_PATH);
}

// ─── Mock data for API calls that need external services ─────────────────────

// Games in formatGameData() output format (matches what /api/igdb/* endpoints return)
const makeDiscoverGame = (
  igdbId: number,
  title: string,
  coverId: string,
  releaseDate: string,
  rating: number,
  genres: string[],
  summary: string
) => ({
  id: `igdb-${igdbId}`,
  igdbId,
  title,
  summary,
  coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big/${coverId}.jpg`,
  releaseDate,
  rating: Math.round(rating) / 10,
  platforms: ["PC"],
  genres,
  publishers: [],
  developers: [],
  screenshots: [],
  igdbWebsites: [],
  aggregatedRating: undefined,
  status: null,
  isReleased: true,
  releaseYear: parseInt(releaseDate.slice(0, 4)),
  earlyAccess: false,
});

const MOCK_DISCOVER_GAMES = [
  makeDiscoverGame(
    1877,
    "Cyberpunk 2077",
    IGDB_COVERS.cyberpunk,
    "2020-12-10",
    82,
    ["RPG", "Action"],
    "Open-world action RPG set in Night City."
  ),
  makeDiscoverGame(
    119171,
    "Elden Ring",
    IGDB_COVERS.eldenring,
    "2022-02-25",
    95,
    ["RPG", "Action"],
    "Action RPG from FromSoftware."
  ),
  makeDiscoverGame(
    25076,
    "Red Dead Redemption 2",
    IGDB_COVERS.rdr2,
    "2018-10-26",
    97,
    ["Adventure", "Action"],
    "Epic tale of life in America's unforgiving heartland."
  ),
  makeDiscoverGame(
    134597,
    "Baldur's Gate 3",
    IGDB_COVERS.baldursgate3,
    "2023-08-03",
    98,
    ["RPG", "Strategy"],
    "An epic RPG set in the Forgotten Realms."
  ),
  makeDiscoverGame(
    3498,
    "Grand Theft Auto V",
    IGDB_COVERS.gta5,
    "2013-09-17",
    97,
    ["Action", "Adventure"],
    "Open-world action in Los Santos."
  ),
  makeDiscoverGame(
    103217,
    "God of War",
    IGDB_COVERS.godofwar,
    "2022-01-14",
    98,
    ["Action", "Adventure"],
    "Kratos ventures into the Norse realms."
  ),
  makeDiscoverGame(
    6311,
    "Hades",
    IGDB_COVERS.hades,
    "2020-09-17",
    93,
    ["Action", "Roguelike"],
    "Defy the god of the dead in this roguelike."
  ),
  makeDiscoverGame(
    148620,
    "Starfield",
    IGDB_COVERS.starfield,
    "2023-09-06",
    78,
    ["RPG", "Adventure"],
    "Space exploration RPG from Bethesda."
  ),
];

const MOCK_IGDB_SEARCH = [
  makeDiscoverGame(
    3498,
    "Grand Theft Auto V",
    IGDB_COVERS.gta5,
    "2013-09-17",
    97,
    ["Action", "Adventure", "Shooter"],
    "Grand Theft Auto V is a vast open world game set in Los Santos."
  ),
  makeDiscoverGame(
    1020,
    "Grand Theft Auto: San Andreas",
    "co3wu5",
    "2004-10-26",
    95,
    ["Action", "Adventure"],
    "San Andreas follows Carl Johnson as he returns to his hometown."
  ),
];

const MOCK_DOWNLOADS = [
  {
    id: "dl-001",
    name: "Cyberpunk.2077.v2.1-EMPRESS",
    downloaderId: "qbt-1",
    downloaderName: "qBittorrent",
    status: "seeding",
    progress: 100,
    size: 78520123392,
    downloaded: 78520123392,
    uploadSpeed: 2097152,
    downloadSpeed: 0,
    ratio: 1.45,
    eta: null,
    leechers: 0,
    seeders: 99,
    protocol: "torrent",
    category: "games",
    isQuestarrDownload: true,
    gameId: null,
    gameTitle: "Cyberpunk 2077",
  },
  {
    id: "dl-002",
    name: "Elden.Ring.v1.10.REPACK-FLT",
    downloaderId: "qbt-1",
    downloaderName: "qBittorrent",
    status: "seeding",
    progress: 100,
    size: 52428800000,
    downloaded: 52428800000,
    uploadSpeed: 524288,
    downloadSpeed: 0,
    ratio: 0.91,
    eta: null,
    leechers: 2,
    seeders: 47,
    protocol: "torrent",
    category: "games",
    isQuestarrDownload: true,
    gameId: null,
    gameTitle: "Elden Ring",
  },
  {
    id: "dl-003",
    name: "Alan.Wake.2-RUNE",
    downloaderId: "qbt-1",
    downloaderName: "qBittorrent",
    status: "downloading",
    progress: 67.4,
    size: 73400320000,
    downloaded: 49471815680,
    uploadSpeed: 0,
    downloadSpeed: 10485760,
    ratio: 0,
    eta: 2280,
    leechers: 14,
    seeders: 98,
    protocol: "torrent",
    category: "games",
    isQuestarrDownload: true,
    gameId: null,
    gameTitle: "Alan Wake 2",
  },
  {
    id: "dl-004",
    name: "Red.Dead.Redemption.2-CODEX",
    downloaderId: "qbt-1",
    downloaderName: "qBittorrent",
    status: "seeding",
    progress: 100,
    size: 116754341888,
    downloaded: 116754341888,
    uploadSpeed: 3670016,
    downloadSpeed: 0,
    ratio: 3.54,
    eta: null,
    leechers: 1,
    seeders: 122,
    protocol: "torrent",
    category: "games",
    isQuestarrDownload: true,
    gameId: null,
    gameTitle: "Red Dead Redemption 2",
  },
];

const MOCK_XREL_RELEASES = [
  {
    id: "xr001",
    dirname: "Hollow.Knight.Silksong-EMPRESS",
    link_href: "https://www.xrel.to/game-release/1/hollow-knight-silksong.html",
    time: Math.floor((Date.now() - 3600000) / 1000),
    group_name: "EMPRESS",
    sizeMb: 2048,
    sizeUnit: "MB",
    source: "scene",
    ext_info: { title: "Hollow Knight: Silksong", link_href: "https://www.xrel.to/" },
    isWanted: true,
  },
  {
    id: "xr002",
    dirname: "Elden.Ring.Update.v1.10.2-RUNE",
    link_href: "https://www.xrel.to/game-release/2/elden-ring-update.html",
    time: Math.floor((Date.now() - 7200000) / 1000),
    group_name: "RUNE",
    sizeMb: 420,
    sizeUnit: "MB",
    source: "scene",
    ext_info: { title: "Elden Ring", link_href: "https://www.xrel.to/" },
    isWanted: false,
  },
  {
    id: "xr003",
    dirname: "Starfield.Update.v1.14.70.0-EMPRESS",
    link_href: "https://www.xrel.to/game-release/3/starfield-update.html",
    time: Math.floor((Date.now() - 10800000) / 1000),
    group_name: "EMPRESS",
    sizeMb: 1024,
    sizeUnit: "MB",
    source: "scene",
    ext_info: { title: "Starfield", link_href: "https://www.xrel.to/" },
    isWanted: false,
  },
  {
    id: "xr004",
    dirname: "Cyberpunk.2077.Update.v2.13-RUNE",
    link_href: "https://www.xrel.to/game-release/4/cyberpunk-2077-update.html",
    time: Math.floor((Date.now() - 14400000) / 1000),
    group_name: "RUNE",
    sizeMb: 890,
    sizeUnit: "MB",
    source: "scene",
    ext_info: { title: "Cyberpunk 2077", link_href: "https://www.xrel.to/" },
    isWanted: false,
  },
  {
    id: "xr005",
    dirname: "Baldurs.Gate.3.Patch.7-RUNE",
    link_href: "https://www.xrel.to/game-release/5/baldurs-gate-3-patch.html",
    time: Math.floor((Date.now() - 18000000) / 1000),
    group_name: "RUNE",
    sizeMb: 1024,
    sizeUnit: "MB",
    source: "scene",
    ext_info: { title: "Baldur's Gate 3", link_href: "https://www.xrel.to/" },
    isWanted: false,
  },
  {
    id: "xr006",
    dirname: "God.of.War.Ragnarok-RUNE",
    link_href: "https://www.xrel.to/game-release/6/god-of-war-ragnarok.html",
    time: Math.floor((Date.now() - 21600000) / 1000),
    group_name: "RUNE",
    sizeMb: 75 * 1024,
    sizeUnit: "MB",
    source: "p2p",
    ext_info: { title: "God of War: Ragnarök", link_href: "https://www.xrel.to/" },
    isWanted: false,
  },
];

const MOCK_INDEXER_SEARCH = [
  {
    title: "Grand.Theft.Auto.V-RELOADED",
    size: 58179000000,
    seeders: 487,
    leechers: 23,
    date: new Date(Date.now() - 86400000 * 100).toISOString(),
    downloadUrl: null,
    magnetUrl: "magnet:?xt=urn:btih:example",
    indexerName: "MyIndexer",
    protocol: "torrent",
    category: "PC",
    isFreeLeech: false,
    flags: ["SCENE"],
    releaseGroup: "RELOADED",
    version: null,
    categories: ["PC Games"],
    guid: "idx-001",
    infoUrl: null,
    isMainGame: true,
    isUpdate: false,
    isMod: false,
    releaseCategoryLabel: "Main Game",
  },
  {
    title: "Grand.Theft.Auto.V.Complete.Edition.REPACK-FLT",
    size: 35100000000,
    seeders: 312,
    leechers: 11,
    date: new Date(Date.now() - 86400000 * 80).toISOString(),
    downloadUrl: null,
    magnetUrl: "magnet:?xt=urn:btih:example2",
    indexerName: "SecondIndexer",
    protocol: "torrent",
    category: "PC",
    isFreeLeech: false,
    flags: ["SCENE"],
    releaseGroup: "FLT",
    version: null,
    categories: ["PC Games"],
    guid: "idx-002",
    infoUrl: null,
    isMainGame: true,
    isUpdate: false,
    isMod: false,
    releaseCategoryLabel: "Main Game",
  },
  {
    title: "Grand.Theft.Auto.V.Update.v1.68-CODEX",
    size: 820000000,
    seeders: 98,
    leechers: 4,
    date: new Date(Date.now() - 86400000 * 30).toISOString(),
    downloadUrl: null,
    magnetUrl: "magnet:?xt=urn:btih:example3",
    indexerName: "MyIndexer",
    protocol: "torrent",
    category: "PC",
    isFreeLeech: false,
    flags: ["SCENE"],
    releaseGroup: "CODEX",
    version: "v1.68",
    categories: ["PC Games"],
    guid: "idx-003",
    infoUrl: null,
    isMainGame: false,
    isUpdate: true,
    isMod: false,
    releaseCategoryLabel: "Update",
  },
];

// ─── Main screenshot function ─────────────────────────────────────────────────

async function takeScreenshots() {
  console.log("Seeding database...");
  seedDatabase();

  console.log("Starting server (production build)...");
  const server = spawn("node", ["dist/server/index.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      SQLITE_DB_PATH: DB_PATH,
      PORT: String(PORT),
    },
    stdio: "pipe",
  });

  // Wait for server to be ready by polling the health endpoint
  const serverReadyTimeout = Date.now() + 30000;
  while (Date.now() < serverReadyTimeout) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (res.ok) break;
    } catch {
      // not ready yet
    }
    await sleep(500);
  }
  // Extra settle time for vite middleware to finish
  await sleep(3000);
  console.log("Server started. Launching browser...");

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });

    const page = await context.newPage();

    // ── Helper to set up mocks ──────────────────────────────────────────────

    const setupMocks = async () => {
      // Mock auth/me to return immediately — prevents the auth race-condition redirect
      await page.route("**/api/auth/me", (route) => {
        route.fulfill({
          json: { id: "screenshot-user-fixed-id-00001", username: "admin" },
          status: 200,
        });
      });
      // Mock auth/status
      await page.route("**/api/auth/status", (route) => {
        route.fulfill({ json: { hasUsers: true, igdb: { configured: true } }, status: 200 });
      });

      // Mock all IGDB endpoints for discover page (server calls fail in sandbox with dummy creds)
      await page.route("**/api/igdb/popular**", (route) => {
        route.fulfill({ json: MOCK_DISCOVER_GAMES, status: 200 });
      });
      await page.route("**/api/igdb/recent**", (route) => {
        route.fulfill({ json: MOCK_DISCOVER_GAMES.slice(0, 5), status: 200 });
      });
      await page.route("**/api/igdb/upcoming**", (route) => {
        route.fulfill({ json: MOCK_DISCOVER_GAMES.slice(3), status: 200 });
      });
      await page.route("**/api/igdb/genre/**", (route) => {
        route.fulfill({ json: MOCK_DISCOVER_GAMES.slice(0, 6), status: 200 });
      });
      await page.route("**/api/igdb/platform/**", (route) => {
        route.fulfill({ json: MOCK_DISCOVER_GAMES.slice(2), status: 200 });
      });
      await page.route("**/api/igdb/genres**", (route) => {
        route.fulfill({
          json: [
            { id: 12, name: "RPG" },
            { id: 31, name: "Adventure" },
            { id: 5, name: "Shooter" },
            { id: 14, name: "Sport" },
            { id: 15, name: "Strategy" },
            { id: 4, name: "Fighting" },
            { id: 10, name: "Racing" },
            { id: 9, name: "Puzzle" },
            { id: 13, name: "Simulation" },
          ],
          status: 200,
        });
      });
      await page.route("**/api/igdb/platforms**", (route) => {
        route.fulfill({
          json: [
            { id: 6, name: "PC" },
            { id: 48, name: "PlayStation 4" },
            { id: 167, name: "PlayStation 5" },
            { id: 169, name: "Xbox Series X|S" },
          ],
          status: 200,
        });
      });

      // Mock IGDB search for add-game dialog
      await page.route("**/api/igdb/search**", (route) => {
        route.fulfill({ json: MOCK_IGDB_SEARCH, status: 200 });
      });

      // Mock indexer search for download modal
      await page.route("**/api/games/*/search-indexers**", (route) => {
        route.fulfill({
          json: { results: MOCK_INDEXER_SEARCH, total: MOCK_INDEXER_SEARCH.length },
          status: 200,
        });
      });

      // Mock xREL categories so the xREL page doesn't hang
      await page.route("**/api/xrel/categories**", (route) => {
        route.fulfill({
          json: {
            scene: [{ name: "PC Games" }, { name: "Games" }, { name: "Updates" }],
            p2p: [
              { id: "pc-games", meta_cat: "PC", sub_cat: "Games" },
              { id: "pc-updates", meta_cat: "PC", sub_cat: "Updates" },
            ],
          },
          status: 200,
        });
      });

      // Mock downloads list — use exact path to avoid matching /api/downloaders
      await page.route(
        (url) => url.href.includes("/api/downloads") && !url.href.includes("/api/downloaders"),
        (route) => {
          if (
            route.request().url().includes("/summary") ||
            route.request().url().includes("/scan")
          ) {
            route.continue();
          } else {
            route.fulfill({
              json: {
                downloads: MOCK_DOWNLOADS,
                groupedByDownloader: {
                  qBittorrent: {
                    name: "qBittorrent",
                    type: "qbittorrent",
                    downloads: MOCK_DOWNLOADS,
                    stats: { seeding: 3, downloading: 1, paused: 0, total: 4 },
                  },
                },
                stats: { downloading: 1, seeding: 3, paused: 0, error: 0 },
              },
              status: 200,
            });
          }
        }
      );

      // Mock xREL latest releases
      await page.route("**/api/xrel/latest**", (route) => {
        route.fulfill({
          json: {
            list: MOCK_XREL_RELEASES,
            pagination: { current_page: 1, per_page: 50, total_pages: 1 },
            total_count: MOCK_XREL_RELEASES.length,
          },
          status: 200,
        });
      });

      // Mock /api/config — Header.tsx checks this for IGDB configured state
      await page.route("**/api/config**", (route) => {
        route.fulfill({
          json: {
            igdb: { configured: true, source: "database" },
            xrel: { apiBase: "https://api.xrel.to/v2" },
          },
          status: 200,
        });
      });

      // Intercept IGDB CDN image requests — CDN returns 403 in cloud sandbox
      await page.route("**images.igdb.com**", (route) => {
        // Serve a dark placeholder SVG that matches the app's dark theme
        const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="264" height="374" viewBox="0 0 264 374">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#1e2a3a"/>
      <stop offset="100%" style="stop-color:#111827"/>
    </linearGradient>
  </defs>
  <rect width="264" height="374" fill="url(#bg)"/>
  <rect x="52" y="80" width="160" height="160" rx="8" fill="#1f3044" opacity="0.8"/>
  <polygon points="132,120 172,160 132,200 92,160" fill="#2d4a6e" opacity="0.9"/>
  <polygon points="112,145 152,165 112,185" fill="#4a7fa5"/>
  <text x="132" y="300" text-anchor="middle" fill="#4b5563" font-family="system-ui,sans-serif" font-size="11" font-weight="500">Game Cover</text>
</svg>`;
        route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body: Buffer.from(svgContent, "utf-8"),
        });
      });

      // Mock RSS items
      await page.route("**/api/rss/items**", (route) => {
        route.fulfill({
          json: [
            {
              id: "rss-001",
              feedId: "feed-1",
              title: "Hollow.Knight.Silksong-EMPRESS",
              link: "https://rss.example.com/item/1",
              pubDate: new Date(Date.now() - 3600000).toISOString(),
              size: 2097152000,
              category: "PC",
              description: "Hollow Knight Silksong full release",
              isRead: false,
              matchedGameId: null,
            },
            {
              id: "rss-002",
              feedId: "feed-1",
              title: "Elden.Ring.Update.v1.10.2-RUNE",
              link: "https://rss.example.com/item/2",
              pubDate: new Date(Date.now() - 7200000).toISOString(),
              size: 440401920,
              category: "PC",
              description: "Elden Ring update patch",
              isRead: false,
              matchedGameId: null,
            },
          ],
          status: 200,
        });
      });
    };

    // ── Login via API (bypasses reactive auth-check loop in the UI) ─────────
    console.log("Logging in via API...");
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "demo1234" }),
    });
    if (!loginRes.ok) throw new Error(`Login failed: ${loginRes.status} ${await loginRes.text()}`);
    const setCookieHeader = loginRes.headers.get("set-cookie") ?? "";
    const authMatch = setCookieHeader.match(/questarr_auth=([^;]+)/);
    if (!authMatch) throw new Error("No questarr_auth cookie in login response");

    await context.addCookies([
      {
        name: "questarr_auth",
        value: authMatch[1],
        domain: "127.0.0.1",
        path: "/",
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);

    // Set up mocks BEFORE any page load so auth mock applies from the start
    await setupMocks();

    // ── Navigation helper — uses page.goto() since auth mock prevents redirects ──
    const navigate = async (navPath: string) => {
      await page.goto(`${BASE_URL}${navPath}`, { waitUntil: "domcontentloaded" });
      // Wait for real content to appear (not just loading skeleton)
      await page
        .waitForFunction(
          () => {
            const main = document.querySelector("main");
            if (!main) return false;
            return (
              main.querySelectorAll("h1, h2, h3, [data-testid], form, table").length > 0 ||
              (main.textContent?.trim().length ?? 0) > 30
            );
          },
          { timeout: 8000 }
        )
        .catch(() => null);
      await sleep(800);
    };

    const screenshot = async (filename: string) => {
      await sleep(200);
      const dest = path.join(SCREENSHOTS_DIR, filename);
      await page.screenshot({ path: dest, fullPage: false });
      console.log(`  ✓ ${filename} (url: ${page.url()})`);
    };

    // Initial load — use page.goto only once, then navigate client-side
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await sleep(3000);
    console.log("Authenticated. URL:", page.url());

    // ── 1. Dashboard ────────────────────────────────────────────────────────
    await screenshot("dashboard.png");

    // ── 2. Library ──────────────────────────────────────────────────────────
    await navigate("/library");
    await screenshot("library.png");

    // ── 3. Discover ─────────────────────────────────────────────────────────
    // Use sidebar client-side navigation (page.goto causes blank for this page)
    await page.locator('[data-testid="nav-discover"]').click();
    await page.waitForURL(`${BASE_URL}/discover`, { timeout: 5000 }).catch(() => null);
    // Wait for at least one carousel section to appear
    await page
      .waitForSelector('[data-testid^="carousel-section-"]', { state: "attached", timeout: 8000 })
      .catch(() => null);
    await sleep(1500);
    await screenshot("discover.png");

    // ── 4. Wishlist ─────────────────────────────────────────────────────────
    await navigate("/wishlist");
    await screenshot("wishlist.png");

    // ── 5. Calendar ─────────────────────────────────────────────────────────
    await navigate("/calendar");
    await screenshot("calendar.png");

    // ── 6. Stats ────────────────────────────────────────────────────────────
    await navigate("/stats");
    await sleep(1500);
    await screenshot("stats.png");

    // ── 7. Downloads ────────────────────────────────────────────────────────
    await navigate("/downloads");
    await screenshot("downloads.png");

    // ── 8. xREL Releases ────────────────────────────────────────────────────
    await navigate("/xrel");
    await sleep(1500);
    await screenshot("xrelto.png");

    // ── 9. RSS Feeds ────────────────────────────────────────────────────────
    await navigate("/rss");
    await screenshot("rss.png");

    // ── 10. Settings (General) ───────────────────────────────────────────────
    await navigate("/settings");
    await screenshot("settings.png");

    // ── 11. Indexers ────────────────────────────────────────────────────────
    await navigate("/settings/indexers");
    await screenshot("indexers.png");

    // ── 12. Downloaders ─────────────────────────────────────────────────────
    await navigate("/settings/download-clients");
    await screenshot("downloaders.png");

    // ── 13. Game details modal + 15. Download modal ─────────────────────────
    // Open game details, take game_details.png, then click Download Game
    // to also capture download_modal.png — both while the details modal is open.
    await navigate("/");
    await sleep(2000);
    const gameCards = page.locator('[data-testid^="card-game-"]');
    const cardCount = await gameCards.count();
    if (cardCount > 0) {
      const firstCard = gameCards.first();
      await firstCard.hover();
      await sleep(500);
      const detailsBtn = page.locator('[data-testid^="button-details-"]').first();
      let detailsModalOpen = false;
      if (await detailsBtn.isVisible()) {
        await detailsBtn.click();
        detailsModalOpen = true;
      } else {
        await firstCard.click();
        detailsModalOpen = await page.locator('[role="dialog"]').isVisible();
      }
      if (detailsModalOpen) {
        await sleep(1500);
        await screenshot("game_details.png");
        // While the details modal is still open, click Download Game
        const downloadGameBtn = page.locator('[data-testid="button-download-game"]');
        if (await downloadGameBtn.isVisible()) {
          await downloadGameBtn.click();
          await sleep(2500);
          await screenshot("download_modal.png");
          await page.keyboard.press("Escape"); // close download dialog
        }
        await page.keyboard.press("Escape"); // close details modal
      }
    }

    // ── 14. Add game modal ──────────────────────────────────────────────────
    // Use sidebar click for client-side navigation (avoids full-reload blank issue)
    await page.locator('[data-testid="nav-library"]').click();
    await page.waitForURL(`${BASE_URL}/library`, { timeout: 5000 }).catch(() => null);
    await sleep(500);
    // Use data-testid from Header.tsx (button is always present when logged in)
    const addGameBtn = page.locator('[data-testid="button-add-game"]');
    if (await addGameBtn.isVisible()) {
      await addGameBtn.click();
      // Wait for the search input inside AddGameModal
      const searchInput = page.locator('[data-testid="input-game-search"]');
      await searchInput.waitFor({ state: "visible", timeout: 3000 }).catch(() => null);
      if (await searchInput.isVisible()) {
        await searchInput.fill("grand theft auto");
        // Wait for search results to appear
        await page
          .waitForSelector('[data-testid^="search-result-"]', { state: "visible", timeout: 5000 })
          .catch(() => null);
        await sleep(500);
        await screenshot("add_game.png");
      }
      await page.keyboard.press("Escape");
    }
  } finally {
    await browser.close();
    server.kill();
    console.log("Done!");
  }
}

takeScreenshots().catch((err) => {
  console.error("Screenshot script failed:", err);
  process.exit(1);
});
