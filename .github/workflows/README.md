# Questarr Workflows

Questarr releases are produced by `windows-release.yml`.

The upstream Docker deployment and slash-command dispatch workflows were removed from this fork because they required broad PAT/Docker credentials and published images to upstream-oriented targets. Reintroduce Docker deployment only with a Questarr-owned workflow, least-privilege credentials, and current release documentation.
