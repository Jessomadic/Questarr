import { FaGithub, FaArrowUp } from "react-icons/fa";
import semver from "semver";
import { useLatestQuestarrVersion } from "@/hooks/use-latest-questarr-version";
import { useQuery } from "@tanstack/react-query";

interface GitHubVersionLinkProps {
  className?: string;
}

export function GitHubVersionLink({ className }: Readonly<GitHubVersionLinkProps>) {
  const latestVersion = useLatestQuestarrVersion();
  const { data: installedVersion } = useQuery({
    queryKey: ["/api/version"],
    queryFn: async () => {
      const response = await fetch("/api/version");
      if (!response.ok) throw new Error("Failed to load Questarr version");
      const payload = (await response.json()) as { version?: string };
      return payload.version;
    },
    staleTime: 60_000,
  });
  const currentVersion = installedVersion || "unknown";
  const hasNewerVersion =
    latestVersion &&
    semver.valid(latestVersion) &&
    semver.valid(currentVersion) &&
    semver.gt(latestVersion, currentVersion);

  return (
    <a
      href="https://github.com/Jessomadic/Questarr"
      target="_blank"
      rel="noopener noreferrer"
      className={
        className ??
        "flex items-center gap-1.5 text-xs text-gray-400 hover:opacity-80 transition-opacity"
      }
    >
      <FaGithub size={14} />
      <span>Questarr v{currentVersion}</span>
      {hasNewerVersion && (
        <span className="text-emerald-500/70">
          v{latestVersion} <FaArrowUp className="inline" size={10} />
        </span>
      )}
    </a>
  );
}
