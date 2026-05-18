import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { getArchiveExtractionInfo } from "../extraction";

const tempDirs: string[] = [];

async function makeTempDir() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "questarr-extract-test-"));
  tempDirs.push(tempDir);
  return tempDir;
}

async function writeFile(filePath: string, size = 1) {
  await fs.writeFile(filePath, Buffer.alloc(size));
}

describe("archive extraction detection", () => {
  afterEach(async () => {
    await Promise.all(
      tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
    );
  });

  it("selects the main .rar entrypoint for old-style multipart scene releases", async () => {
    const tempDir = await makeTempDir();
    await writeFile(path.join(tempDir, "rune-forza.horizon.6.r00"), 10);
    await writeFile(path.join(tempDir, "rune-forza.horizon.6.s00"), 10);
    await writeFile(path.join(tempDir, "rune-forza.horizon.6.t00"), 10);
    await writeFile(path.join(tempDir, "rune-forza.horizon.6.rar"), 10);
    await writeFile(path.join(tempDir, "rune.nfo"), 1);

    const info = await getArchiveExtractionInfo(tempDir);

    expect(info?.state).toBe("needed");
    expect(info?.archiveName).toBe("rune-forza.horizon.6.rar");
    expect(info?.destinationPath).toBe(tempDir);
  });

  it("ignores non-first multipart rar files", async () => {
    const tempDir = await makeTempDir();
    await writeFile(path.join(tempDir, "game.part02.rar"), 10);
    await writeFile(path.join(tempDir, "game.part03.rar"), 10);

    const info = await getArchiveExtractionInfo(tempDir);

    expect(info?.state).toBe("not-needed");
  });

  it("uses the first multipart rar entrypoint", async () => {
    const tempDir = await makeTempDir();
    await writeFile(path.join(tempDir, "game.part01.rar"), 10);
    await writeFile(path.join(tempDir, "game.part02.rar"), 10);

    const info = await getArchiveExtractionInfo(tempDir);

    expect(info?.state).toBe("needed");
    expect(info?.archiveName).toBe("game.part01.rar");
  });

  it.each([
    {
      folderName: "Scene.Release-GROUP",
      archiveName: "group-scene.release.iso",
    },
    {
      folderName: "Game With Spaces",
      archiveName: "setup.7z",
    },
    {
      folderName: "Nested.Payload.v1.2",
      archiveName: "payload.part01.rar",
    },
  ])(
    "finds nested archive layers without depending on a specific release name: $folderName",
    async ({ folderName, archiveName }) => {
      const tempDir = await makeTempDir();
      const nestedDir = path.join(tempDir, folderName);
      await fs.mkdir(nestedDir);
      await writeFile(path.join(nestedDir, archiveName), 10);

      const info = await getArchiveExtractionInfo(tempDir);

      expect(info?.state).toBe("needed");
      expect(info?.archiveName).toBe(archiveName);
      expect(info?.destinationPath).toBe(nestedDir);
    }
  );
});
