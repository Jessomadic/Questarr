## Environment Variables

For advanced configurations, the following variables can be passed to the service environment:

| Variable                            | Description                                                   | Default                 |
| ----------------------------------- | ------------------------------------------------------------- | ----------------------- |
| `SQLITE_DB_PATH`                    | Path to the SQLite database file                              | `sqlite.db`             |
| `IGDB_CLIENT_ID`                    | IGDB API client ID                                            | (Set in UI)             |
| `IGDB_CLIENT_SECRET`                | IGDB API client secret                                        | (Set in UI)             |
| `PORT`                              | Application port                                              | `5000`                  |
| `HOST`                              | Bind address                                                  | `0.0.0.0`               |
| `NODE_ENV`                          | Application environment (`development`, `production`, `test`) | `production`            |
| `ALLOWED_ORIGINS`                   | CORS allowed origins (comma-separated)                        | `http://localhost:5000` |
| `JWT_SECRET`                        | Secret key for login sessions                                 | (Auto-generated in DB)  |
| `QUESTARR_DATA_DIR`                 | Persistent data directory for SQLite, backups, and updates    | `./data`                |
| `QUESTARR_INSTALL_DIR`              | Windows install directory used by the updater watchdog        | current working dir     |
| `QUESTARR_UPDATE_REPO`              | GitHub repo used by the updater                               | `Jessomadic/Questarr`   |
| `QUESTARR_ALLOW_CUSTOM_UPDATE_REPO` | Allow non-default update repo when set to `true`              | unset                   |
| `QUESTARR_FILE_BROWSER_ROOT`        | Optional root for certificate/file browser access             | data directory          |
