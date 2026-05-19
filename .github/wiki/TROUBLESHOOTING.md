### Common Issues

**Search is disabled**

- **Cause:** Missing IGDB credentials.
- **Solution:** Open Settings and configure IGDB Client ID and Client Secret.

**Download status is not updating**

- **Cause:** The downloader connection, category, or queue/history API is failing.
- **Solution:** Test the downloader in Settings, confirm the category exists in the client, and check System Logs.

**Database errors**

- **Cause:** The SQLite database path is not writable or the data directory is inaccessible.
- **Solution:** Confirm `QUESTARR_DATA_DIR` or `SQLITE_DB_PATH` points to a writable location. Windows installer builds store data under `C:\ProgramData\Questarr\data` by default.

**Port already in use**

- **Cause:** Another service is using port 5000.
- **Solution:** Change `PORT` to an available port, then restart the Questarr service.

**Silent update fails**

- **Cause:** The installer checksum is missing or mismatched, the update is not from `Jessomadic/Questarr`, or the service could not restart.
- **Solution:** Check System Status and System Logs, then run the downloaded installer manually if needed.

### Getting Help

- **Issues:** [GitHub Issues](https://github.com/Jessomadic/Questarr/issues)
