import { describe, it, expect, vi, beforeEach } from "vitest";
import express, { type NextFunction, type Request, type Response } from "express";
import request from "supertest";
import { registerRoutes } from "../routes.js";
import { storage } from "../storage.js";
import { db } from "../db.js";
import { igdbClient } from "../igdb.js";
import type { User } from "../../shared/schema.js";

const { mockConfig } = vi.hoisted(() => ({
  mockConfig: {
    server: {
      isProduction: false,
      allowedOrigins: [],
      port: 5000,
      nodeEnv: "test",
    },
    igdb: {
      isConfigured: true,
      clientId: "test-id",
      clientSecret: "test-secret",
    },
    auth: {
      jwtSecret: "test-secret",
    },
    database: {
      url: "test.db",
    },
    ssl: {
      enabled: false,
      port: 5001,
      certPath: "",
      keyPath: "",
      redirectHttp: false,
    },
  },
}));

vi.mock("../auth.js", () => ({
  authenticateToken: vi.fn((req: Request, res: Response, next: NextFunction) => {
    if (req.headers.authorization === "Bearer valid-token") {
      req.user = { id: "user-1", username: "testuser" } as unknown as User;
      next();
      return;
    }

    res.status(401).json({ error: "Authentication required" });
  }),
  optionalAuthenticateToken: vi.fn((req: Request, _res: Response, next: NextFunction) => {
    if (req.headers.authorization === "Bearer valid-token") {
      req.user = { id: "user-1", username: "testuser" } as unknown as User;
    }
    next();
  }),
  comparePassword: vi.fn().mockResolvedValue(true),
  generateToken: vi.fn().mockResolvedValue("mock-token"),
  hashPassword: vi.fn().mockResolvedValue("hashed-password"),
}));

vi.mock("../storage.js", () => ({
  storage: {
    countUsers: vi.fn().mockResolvedValue(1),
    getUserGames: vi.fn().mockResolvedValue([]),
    getUserGamesByStatus: vi.fn().mockResolvedValue([]),
    searchUserGames: vi.fn().mockResolvedValue([]),
    getUserByUsername: vi.fn(),
    assignOrphanGamesToUser: vi.fn(),
    getSystemConfig: vi.fn(),
    setSystemConfig: vi.fn(),
    getUserSettings: vi.fn().mockResolvedValue({}),
    getAllIndexers: vi.fn().mockResolvedValue([]),
    getEnabledIndexers: vi.fn().mockResolvedValue([]),
    getAllDownloaders: vi.fn().mockResolvedValue([]),
    getEnabledDownloaders: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../igdb.js", () => ({
  igdbClient: {
    getPopularGames: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../db.js", () => ({
  db: {
    get: vi.fn().mockResolvedValue({ ok: 1 }),
  },
}));

vi.mock("../config.js", () => ({
  config: mockConfig,
}));

vi.mock("../config-loader.js", () => ({
  configLoader: {
    getSslConfig: vi.fn().mockReturnValue({
      enabled: false,
      port: 5001,
      certPath: "",
      keyPath: "",
      redirectHttp: false,
    }),
    saveConfig: vi.fn(),
    getConfigDir: vi.fn().mockReturnValue("/tmp/config"),
  },
}));

vi.mock("../logger.js", () => ({
  routesLogger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn().mockReturnThis(),
  },
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn().mockReturnThis(),
  },
}));

vi.mock("../steam-routes.js", () => ({
  steamRoutes: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock("../pcgamingwiki-router.js", () => ({
  pcgamingwikiRouter: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

vi.mock("../rss.js", () => ({
  rssService: {
    refreshFeeds: vi.fn().mockResolvedValue(undefined),
    refreshFeed: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../torznab.js", () => ({
  torznabClient: {
    testConnection: vi.fn().mockResolvedValue({ success: true }),
    searchGames: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    getCategories: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../newznab.js", () => ({
  newznabClient: {
    testConnection: vi.fn().mockResolvedValue({ success: true }),
    search: vi.fn().mockResolvedValue([]),
    getCategories: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../prowlarr.js", () => ({
  prowlarrClient: {
    getIndexers: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../search.js", () => ({
  searchAllIndexers: vi.fn().mockResolvedValue({ items: [], total: 0, errors: [] }),
  filterBlacklistedReleases: vi.fn((items: unknown[]) => items),
}));

vi.mock("../xrel.js", () => ({
  xrelClient: {
    getLatestGames: vi.fn().mockResolvedValue({ list: [], total: 0 }),
    searchReleases: vi.fn().mockResolvedValue([]),
  },
  DEFAULT_XREL_BASE: "https://api.xrel.to",
  ALLOWED_XREL_DOMAINS: ["api.xrel.to", "xrel-api.nfos.to"],
}));

vi.mock("../downloaders.js", () => ({
  DownloaderManager: {
    initialize: vi.fn(),
    testDownloader: vi.fn().mockResolvedValue({ success: true }),
    getAllDownloads: vi.fn().mockResolvedValue([]),
    getDownloadStatus: vi.fn(),
    getDownloadDetails: vi.fn(),
    addDownload: vi.fn().mockResolvedValue({ success: true }),
    addDownloadWithFallback: vi.fn().mockResolvedValue({ success: true }),
    pauseDownload: vi.fn().mockResolvedValue({ success: true }),
    resumeDownload: vi.fn().mockResolvedValue({ success: true }),
    removeDownload: vi.fn().mockResolvedValue({ success: true }),
    getFreeSpace: vi.fn().mockResolvedValue(1000000000),
  },
}));

vi.mock("../updater.js", () => ({
  checkForUpdate: vi.fn().mockResolvedValue({ updateAvailable: false }),
  downloadUpdate: vi.fn().mockResolvedValue({ success: true }),
  installUpdate: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("../version.js", () => ({
  getInstalledVersion: vi.fn().mockResolvedValue("1.3.0"),
}));

vi.mock("../cron.js", () => ({
  checkDownloadStatus: vi.fn().mockResolvedValue(undefined),
  checkGameUpdates: vi.fn().mockResolvedValue(undefined),
  checkSteamWishlist: vi.fn().mockResolvedValue(undefined),
  checkXrelReleases: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../nexusmods.js", () => ({
  nexusmodsClient: {
    getGameDomain: vi.fn(),
    getTrendingMods: vi.fn(),
  },
}));

vi.mock("../hltb.js", () => ({
  hltbClient: {
    lookupGame: vi.fn(),
  },
}));

describe("API authentication boundary", () => {
  let app: express.Express;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = express();
    app.use(express.json());
    await registerRoutes(app);
  });

  it("allows only setup and health-style endpoints without a token", async () => {
    await expect(request(app).get("/api/auth/status")).resolves.toMatchObject({ status: 200 });
    await expect(request(app).get("/api/health")).resolves.toMatchObject({ status: 200 });
    await expect(request(app).get("/api/version")).resolves.toMatchObject({ status: 200 });
    await expect(request(app).get("/api/ready")).resolves.toMatchObject({ status: 200 });
    await expect(request(app).post("/api/auth/setup/check-igdb").send({})).resolves.toMatchObject({
      status: 403,
    });

    expect(storage.countUsers).toHaveBeenCalled();
    expect(db.get).toHaveBeenCalled();
    expect(igdbClient.getPopularGames).toHaveBeenCalledWith(1);
  });

  it("rejects sensitive read endpoints without a token", async () => {
    const endpoints = [
      "/api/games",
      "/api/indexers",
      "/api/downloaders",
      "/api/settings",
      "/api/system/status",
      "/api/xrel/latest",
      "/api/rss/feeds",
      "/api/search?query=Dishonored",
    ];

    for (const endpoint of endpoints) {
      const response = await request(app).get(endpoint);
      expect(response.status).toBe(401);
      expect(response.body.error).toBe("Authentication required");
    }
  });

  it("rejects sensitive mutation endpoints without a token", async () => {
    const postEndpoints = [
      "/api/indexers/test",
      "/api/downloaders/test",
      "/api/system/updates/download",
      "/api/settings",
      "/api/rss/refresh",
      "/api/search/evaluate",
    ];

    for (const endpoint of postEndpoints) {
      const response = await request(app).post(endpoint).send({});
      expect(response.status).toBe(401);
      expect(response.body.error).toBe("Authentication required");
    }
  });

  it("allows authenticated callers to reach protected handlers", async () => {
    const response = await request(app)
      .get("/api/games")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
    expect(storage.getUserGames).toHaveBeenCalledWith("user-1", false, undefined);
  });
});
