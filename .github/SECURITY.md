# Security Policy

Use the latest Questarr release to receive security fixes.

## Reporting A Vulnerability

Do not report vulnerabilities publicly. Open a private security advisory or contact the maintainer directly.

## Deployment Guidance

- Complete the first-run setup immediately so the admin account is claimed.
- Keep the data directory private. The SQLite database stores application state and configured provider secrets.
- Prefer running Questarr behind HTTPS if it is reachable outside localhost.
- Do not expose download clients, indexers, or the Questarr data directory directly to the internet.
- Keep the Windows updater pointed at `Jessomadic/Questarr`. Custom update repositories are disabled unless explicitly opted in with environment configuration.
- Windows installer releases include a SHA256 checksum asset. Questarr verifies the installer before starting a silent update.
- Provider secrets are write-only through the UI. If a secret must change, enter the new value again rather than relying on the old value being displayed.
