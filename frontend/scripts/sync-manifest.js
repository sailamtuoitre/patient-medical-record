import { mkdir, readFile, writeFile } from "node:fs/promises";

// Both apps derive configuration from the root deployment export. Never hand-copy an ABI.
const source = new URL("../../deployment.json", import.meta.url);
const directory = new URL("../public/", import.meta.url);
await mkdir(directory, { recursive: true });
try {
  const manifest = JSON.parse(await readFile(source, "utf8"));
  if (!manifest.abi || !manifest.registryAddress || !manifest.deploymentInstance) {
    throw new Error("Incomplete deployment manifest");
  }
  await writeFile(new URL("deployment.json", directory), `${JSON.stringify(manifest, null, 2)}\n`);
} catch (error) {
  throw new Error("Deploy the registry first to generate root deployment.json", { cause: error });
}
