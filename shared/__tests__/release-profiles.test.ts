import { describe, expect, it } from "vitest";
import {
  classifyIndexerCategories,
  DEFAULT_CUSTOM_FORMATS,
  evaluateRelease,
} from "../release-profiles";

describe("release profile evaluation", () => {
  it("classifies numeric and label-based game categories", () => {
    expect(classifyIndexerCategories(["4050"])).toBe("game");
    expect(classifyIndexerCategories(["4000"])).toBe("game");
    expect(classifyIndexerCategories(["4010"])).toBe("game");
    expect(classifyIndexerCategories(["1000"])).toBe("game");
    expect(classifyIndexerCategories(["1070"])).toBe("game");
    expect(classifyIndexerCategories(["PC > Games"])).toBe("game");
    expect(classifyIndexerCategories(["Games"])).toBe("game");
    expect(classifyIndexerCategories(["PC > Games", "4050"])).toBe("game");
  });

  it("classifies non-game categories without treating generic PC as games", () => {
    expect(classifyIndexerCategories(["Movies > HD"])).toBe("non-game");
    expect(classifyIndexerCategories(["TV > HD"])).toBe("non-game");
    expect(classifyIndexerCategories(["Audio > FLAC"])).toBe("non-game");
    expect(classifyIndexerCategories(["Books"])).toBe("non-game");
    expect(classifyIndexerCategories(["PC > Applications"])).toBe("non-game");
    expect(classifyIndexerCategories(["PC"])).toBe("non-game");
  });

  it("scores matching Newznab game releases above unrelated media", () => {
    const good = evaluateRelease({
      title: "Test.Game.Complete.Edition.PC-GRP",
      gameTitle: "Test Game",
      category: ["4000", "4050"],
      downloadType: "usenet",
      grabs: 42,
      files: 18,
    });
    const bad = evaluateRelease({
      title: "Test.Game.OST.FLAC.2024",
      gameTitle: "Test Game",
      category: ["3000"],
      downloadType: "usenet",
      grabs: 100,
      files: 4,
    });

    expect(good.accepted).toBe(true);
    expect(good.score).toBeGreaterThan(bad.score);
    expect(bad.accepted).toBe(false);
    expect(bad.rejectionReasons).toContain("Release looks like non-game media or extras");
  });

  it("rejects wrong game titles even when the indexer category is games", () => {
    const decision = evaluateRelease({
      title: "Different.Game.Windows",
      gameTitle: "Test Game",
      category: ["4000"],
      downloadType: "usenet",
      grabs: 20,
    });

    expect(decision.accepted).toBe(false);
    expect(decision.score).toBeLessThanOrEqual(-100);
    expect(decision.rejectionReasons).toContain("Release title does not match the game title");
  });

  it("does not accept partial-token or repeated-token title drift", () => {
    const dispatcher = evaluateRelease({
      title: "Dispatcher-CODEX",
      gameTitle: "Dispatch",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 18,
    });
    const farWest = evaluateRelease({
      title: "Far.West.GERMAN-Souldrinker",
      gameTitle: "Far Far West",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 1,
    });

    expect(dispatcher.accepted).toBe(false);
    expect(dispatcher.titleMatch).toBe("mismatch");
    expect(dispatcher.rejectionReasons).toContain("Release title does not match the game title");
    expect(farWest.accepted).toBe(false);
    expect(farWest.titleMatch).toBe("mismatch");
    expect(farWest.rejectionReasons).toContain("Release title does not match the game title");
  });

  it("downranks console releases when the default profile prefers PC", () => {
    const decision = evaluateRelease({
      title: "Test.Game.Switch",
      gameTitle: "Test Game",
      category: ["4000"],
      downloadType: "usenet",
      grabs: 20,
    });

    expect(decision.accepted).toBe(false);
    expect(decision.rejectionReasons).toContain("Release platform does not match PC");
  });

  it("rejects sequel and spin-off matches for base-title searches", () => {
    const sequel = evaluateRelease({
      title: "Dishonored.2.Deluxe.Edition-GROUP",
      gameTitle: "Dishonored",
      category: ["4000"],
      downloadType: "usenet",
    });
    const spinOff = evaluateRelease({
      title: "Dishonored.Death.of.the.Outsider-GROUP",
      gameTitle: "Dishonored",
      category: ["4000"],
      downloadType: "usenet",
    });

    expect(sequel.accepted).toBe(false);
    expect(sequel.titleMatch).toBe("ambiguous-title");
    expect(spinOff.accepted).toBe(false);
    expect(spinOff.rejectionReasons).toContain(
      "Release appears to be a sequel or spin-off of the requested game"
    );
  });

  it("accepts exact sequel and subtitle searches", () => {
    expect(
      evaluateRelease({
        title: "Dishonored.2.Deluxe.Edition-GROUP",
        gameTitle: "Dishonored 2",
        category: ["4000"],
        downloadType: "usenet",
      }).accepted
    ).toBe(true);
    expect(
      evaluateRelease({
        title: "Dishonored.Death.of.the.Outsider-GROUP",
        gameTitle: "Dishonored Death of the Outsider",
        category: ["4000"],
        downloadType: "usenet",
      }).accepted
    ).toBe(true);
  });

  it("accepts exact remaster titles before stripping remaster metadata", () => {
    const decision = evaluateRelease({
      title: "The.Elder.Scrolls.IV.Oblivion.Remastered-RUNE",
      gameTitle: "The Elder Scrolls IV: Oblivion Remastered",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 337,
      xrelTrustedReleaseTitles: ["The.Elder.Scrolls.IV.Oblivion.Remastered-RUNE"],
    });

    expect(decision.accepted).toBe(true);
    expect(decision.titleMatch).toBe("exact");
    expect(decision.xrelMatchedRelease).toBe("The.Elder.Scrolls.IV.Oblivion.Remastered-RUNE");
    expect(decision.rejectionReasons).not.toContain("Release title does not match the game title");
  });

  it("accepts label-based game categories without a numeric category id", () => {
    const decision = evaluateRelease({
      title: "DISHONORED.2-STEAMPUNKS",
      gameTitle: "Dishonored 2",
      category: ["PC > Games"],
      downloadType: "usenet",
      grabs: 155,
      files: 1,
    });

    expect(decision.accepted).toBe(true);
    expect(decision.matchedFormats).toContain("Games category");
    expect(decision.matchedFormats).not.toContain("Non-game category");
    expect(decision.rejectionReasons).not.toContain("Indexer category is not a games category");
  });

  it("keeps sequel hard rejects when the category is valid", () => {
    const decision = evaluateRelease({
      title: "DISHONORED.2-STEAMPUNKS",
      gameTitle: "Dishonored",
      category: ["PC > Games"],
      downloadType: "usenet",
      grabs: 155,
      files: 1,
    });

    expect(decision.accepted).toBe(false);
    expect(decision.titleMatch).toBe("ambiguous-title");
    expect(decision.rejectionReasons).toContain(
      "Release appears to be a sequel or spin-off of the requested game"
    );
    expect(decision.rejectionReasons).not.toContain("Indexer category is not a games category");
  });

  it("allows metadata-only suffixes for base-title searches", () => {
    const decision = evaluateRelease({
      title: "Portal.Complete.Edition.GOG.Win64.MULTi.Repack.v1.2-GROUP",
      gameTitle: "Portal",
      category: ["4000"],
      downloadType: "usenet",
    });

    expect(decision.accepted).toBe(true);
    expect(decision.titleMatch).toBe("contains");
  });

  it("uses release group custom formats as score boosts", () => {
    const base = evaluateRelease({
      title: "Test.Game-GROUP",
      gameTitle: "Test Game",
      category: ["4000"],
      downloadType: "usenet",
    });
    const boosted = evaluateRelease(
      {
        title: "Test.Game-GROUP",
        gameTitle: "Test Game",
        category: ["4000"],
        downloadType: "usenet",
      },
      undefined,
      [
        ...DEFAULT_CUSTOM_FORMATS,
        {
          id: "group-boost",
          name: "Release group: GROUP",
          description: "",
          conditionType: "release_group",
          matcherMode: "exact",
          matcherValue: "GROUP",
          score: 75,
          enabled: true,
          hardReject: false,
          builtIn: false,
        },
      ]
    );

    expect(boosted.score).toBe(base.score + 75);
    expect(boosted.matchedFormats).toContain("Release group: GROUP");
  });

  it("scores Usenet poster emails and games newsgroups", () => {
    const decision = evaluateRelease({
      title: "Test.Game-GROUP",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      poster: "uploader@example.com",
      group: "alt.binaries.games",
    });

    expect(decision.accepted).toBe(true);
    expect(decision.matchedFormats).toContain("Usenet poster email");
    expect(decision.matchedFormats).toContain("Games newsgroup");
  });

  it("does not penalize releases within twenty percent of the expected size", () => {
    const expectedSize = 50 * 1024 ** 3;
    const decision = evaluateRelease({
      title: "Test.Game.PC-GROUP",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      size: expectedSize * 1.2,
      expectedSize,
      grabs: 10,
    });

    expect(decision.accepted).toBe(true);
    expect(decision.matchedFormats).not.toContain("Expected size mismatch");
    expect(decision.rejectionReasons.join(" ")).not.toContain("Release size differs");
  });

  it("massively downranks releases more than twenty percent away from the expected size", () => {
    const expectedSize = 50 * 1024 ** 3;
    const matchingSize = evaluateRelease({
      title: "Test.Game.PC-GROUP",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      size: expectedSize,
      expectedSize,
      grabs: 10,
    });
    const wrongSize = evaluateRelease({
      title: "Test.Game.PC-GROUP",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      size: expectedSize * 1.25,
      expectedSize,
      grabs: 10,
    });

    expect(wrongSize.accepted).toBe(false);
    expect(wrongSize.score).toBeLessThanOrEqual(matchingSize.score - 150);
    expect(wrongSize.matchedFormats).toContain("Expected size mismatch");
    expect(wrongSize.rejectionReasons).toContain(
      "Release size differs from expected by 25% (limit 20%)"
    );
  });

  it("boosts exact xREL PreDB release-name matches", () => {
    const base = evaluateRelease({
      title: "Test.Game-CODEX",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 10,
    });
    const boosted = evaluateRelease({
      title: "Test.Game-CODEX",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 10,
      xrelTrustedReleaseTitles: ["Test.Game-CODEX"],
    });

    expect(boosted.score).toBe(base.score + 125);
    expect(boosted.matchedFormats).toContain("xREL PreDB match");
    expect(boosted.xrelMatchedRelease).toBe("Test.Game-CODEX");
  });

  it("surfaces xREL nuke reasons for exact release-name matches", () => {
    const decision = evaluateRelease({
      title: "R.I.P.Reincarnation.Insurance.Program-SKIDROW",
      gameTitle: "R.I.P.: Reincarnation Insurance Program",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 10,
      xrelTrustedReleaseTitles: ["R.I.P.Reincarnation.Insurance.Program-SKIDROW"],
      xrelReleaseMatches: [
        {
          title: "R.I.P.Reincarnation.Insurance.Program-SKIDROW",
          trusted: true,
          nukeReason: "mislabeled.early.access",
        },
      ],
    });

    expect(decision.xrelMatchedRelease).toBe("R.I.P.Reincarnation.Insurance.Program-SKIDROW");
    expect(decision.xrelCandidateRelease).toBe("R.I.P.Reincarnation.Insurance.Program-SKIDROW");
    expect(decision.xrelNukeReason).toBe("mislabeled.early.access");
  });

  it("does not boost non-exact xREL PreDB release-name matches", () => {
    const decision = evaluateRelease({
      title: "Test.Game.Update-CODEX",
      gameTitle: "Test Game",
      category: ["4050"],
      downloadType: "usenet",
      grabs: 10,
      xrelTrustedReleaseTitles: ["Test.Game-CODEX"],
    });

    expect(decision.matchedFormats).not.toContain("xREL PreDB match");
    expect(decision.xrelMatchedRelease).toBeUndefined();
  });

  it("allows uploader custom formats to match poster emails", () => {
    const decision = evaluateRelease(
      {
        title: "Test.Game-GROUP",
        gameTitle: "Test Game",
        category: ["4050"],
        downloadType: "usenet",
        poster: "trusted-uploader@example.com",
      },
      undefined,
      [
        ...DEFAULT_CUSTOM_FORMATS,
        {
          id: "trusted-uploader",
          name: "Trusted uploader",
          description: "",
          conditionType: "uploader",
          matcherMode: "contains",
          matcherValue: "trusted-uploader@example.com",
          score: 50,
          enabled: true,
          hardReject: false,
          builtIn: false,
        },
      ]
    );

    expect(decision.matchedFormats).toContain("Trusted uploader");
  });
});
