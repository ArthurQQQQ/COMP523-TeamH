import { mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_ICAL_BYTES } from "../src/integrations/twentyfive-live/ical-export";
import { importRoomICalendar, readBoundedRegularFile } from "../src/integrations/twentyfive-live/ical-source";

const args = process.argv.slice(2);
if (args.length !== 2 || !args.every(isAbsolute)) {
  process.stderr.write("Usage: tsx scripts/import-25live-ical.mts <absolute private config JSON> <absolute private snapshot JSON>\n");
  process.exitCode = 1;
} else {
  try {
    const [configPath, outputPath] = args;
    const outputDirectory = await realpath(dirname(outputPath));
    const repository = await realpath(fileURLToPath(new URL("../../", import.meta.url)));
    const relativeOutput = relative(repository, outputDirectory);
    if (!isAbsolute(relativeOutput) && relativeOutput !== ".." && !relativeOutput.startsWith(`..${sep}`)) {
      throw new Error("Output must be outside the repository.");
    }

    const configBytes = await readBoundedRegularFile(configPath, 16 * 1024);
    const config: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(configBytes));
    const { snapshot, counts, sha256 } = await importRoomICalendar(config);
    const output = `${JSON.stringify(snapshot)}\n`;
    if (Buffer.byteLength(output) > MAX_ICAL_BYTES) throw new Error("Generated snapshot exceeds the app size limit.");

    const temporary = await mkdtemp(join(outputDirectory, ".25live-ical-"));
    try {
      const file = join(temporary, "snapshot.json");
      await writeFile(file, output, { mode: 0o600, flag: "wx" });
      await rename(file, join(outputDirectory, basename(outputPath)));
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
    process.stdout.write(`${JSON.stringify({ method: snapshot.method, capturedAt: snapshot.capturedAt, rawSha256: sha256, ...counts })}\n`);
  } catch {
    // Avoid printing download URLs, private paths, raw content, or source-supplied event titles.
    process.stderr.write("The 25Live iCalendar snapshot was not imported. Check the private config, verified source, date scope, and output path.\n");
    process.exitCode = 1;
  }
}
