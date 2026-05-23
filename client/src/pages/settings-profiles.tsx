import SettingsTabsHeader from "@/components/SettingsTabsHeader";
import ReleaseScoringSettings from "@/components/ReleaseScoringSettings";

export default function SettingsProfilesPage() {
  return (
    <div className="h-full overflow-auto p-6">
      <SettingsTabsHeader active="profiles" />
      <div className="mb-6">
        <h1 className="hf-page-h1">Release Profiles</h1>
        <p
          className="hf-mono mt-1"
          style={{
            fontSize: 10.5,
            letterSpacing: ".08em",
            color: "var(--hf-fg-3)",
            textTransform: "uppercase",
          }}
        >
          Custom formats · scoring · required & ignored terms
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Score releases before they are sorted and grabbed. Release groups are configured as custom
          formats.
        </p>
      </div>

      <ReleaseScoringSettings />
    </div>
  );
}
