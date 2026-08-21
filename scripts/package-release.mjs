import { createHash } from "node:crypto";
import {
    copyFile,
    cp,
    mkdir,
    readFile,
    readdir,
    rm,
    stat,
    writeFile,
} from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ZipArchive } from "archiver";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(
    await readFile(path.join(moduleRoot, "module.json"), "utf8")
);
const distRoot = path.join(moduleRoot, "dist");
const stagingRoot = path.join(distRoot, manifest.id);
const archivePath = path.join(
    distRoot,
    `${manifest.id}-v${manifest.version}.zip`
);
const installArchivePath = path.join(distRoot, "module.zip");
const installManifestPath = path.join(distRoot, "module.json");
const reportPath = path.join(
    moduleRoot,
    "reports",
    "release-summary.json"
);

function assertInside(parent, target, label) {
    const relative = path.relative(path.resolve(parent), path.resolve(target));
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error(`${label} is outside the intended directory: ${target}`);
    }
}

async function walkFiles(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await walkFiles(entryPath)));
        else if (entry.isFile()) files.push(entryPath);
    }
    return files;
}

async function sha256(filePath) {
    return createHash("sha256").update(await readFile(filePath)).digest("hex");
}

assertInside(moduleRoot, distRoot, "Distribution directory");
assertInside(distRoot, stagingRoot, "Release staging directory");
assertInside(distRoot, archivePath, "Release archive");
assertInside(distRoot, installArchivePath, "Install archive");
assertInside(distRoot, installManifestPath, "Install manifest");
await rm(distRoot, { recursive: true, force: true });
await mkdir(stagingRoot, { recursive: true });

for (const fileName of ["module.json", "README.md", "CHANGELOG.md"]) {
    await copyFile(
        path.join(moduleRoot, fileName),
        path.join(stagingRoot, fileName)
    );
}
for (const modulePath of manifest.esmodules ?? []) {
    const source = path.join(moduleRoot, modulePath);
    const destination = path.join(stagingRoot, modulePath);
    assertInside(moduleRoot, source, "Runtime module source");
    assertInside(stagingRoot, destination, "Runtime module destination");
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
}
for (const stylePath of manifest.styles ?? []) {
    const source = path.join(moduleRoot, stylePath);
    const destination = path.join(stagingRoot, stylePath);
    assertInside(moduleRoot, source, "Runtime style source");
    assertInside(stagingRoot, destination, "Runtime style destination");
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
}
for (const language of manifest.languages ?? []) {
    const source = path.join(moduleRoot, language.path);
    const destination = path.join(stagingRoot, language.path);
    assertInside(moduleRoot, source, "Language source");
    assertInside(stagingRoot, destination, "Language destination");
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
}
await cp(path.join(moduleRoot, "templates"), path.join(stagingRoot, "templates"), {
    recursive: true,
});
await cp(path.join(moduleRoot, "assets"), path.join(stagingRoot, "assets"), {
    recursive: true,
});
await cp(path.join(moduleRoot, "foundry"), path.join(stagingRoot, "foundry"), {
    recursive: true,
});
await mkdir(path.join(stagingRoot, "packs"), { recursive: true });
for (const pack of manifest.packs) {
    const source = path.join(moduleRoot, pack.path);
    const destination = path.join(stagingRoot, pack.path);
    await cp(source, destination, { recursive: true });
}

const stagedFiles = await walkFiles(stagingRoot);
const forbiddenSegments = new Set([
    "node_modules",
    "_source",
    "reports",
]);
for (const filePath of stagedFiles) {
    const segments = path.relative(stagingRoot, filePath).split(path.sep);
    if (segments.some((segment) => forbiddenSegments.has(segment))) {
        throw new Error(`Forbidden release file ${filePath}`);
    }
}
const stagedRuntimeModules = new Set(
    stagedFiles
        .map((filePath) =>
            path.relative(stagingRoot, filePath).replaceAll("\\", "/")
        )
        .filter((filePath) => filePath.startsWith("scripts/"))
);
const declaredRuntimeModules = new Set(manifest.esmodules ?? []);
if (
    stagedRuntimeModules.size !== declaredRuntimeModules.size ||
    [...declaredRuntimeModules].some(
        (filePath) => !stagedRuntimeModules.has(filePath)
    )
) {
    throw new Error("Staged runtime modules differ from manifest esmodules");
}
const stagedManifest = JSON.parse(
    await readFile(path.join(stagingRoot, "module.json"), "utf8")
);
if (stagedManifest.id !== manifest.id || stagedManifest.version !== manifest.version) {
    throw new Error("Staged module manifest differs from source manifest");
}

await new Promise((resolve, reject) => {
    const output = createWriteStream(archivePath);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    output.on("close", resolve);
    output.on("error", reject);
    archive.on("warning", reject);
    archive.on("error", reject);
    archive.pipe(output);
    archive.directory(stagingRoot, false);
    archive.finalize();
});
await copyFile(archivePath, installArchivePath);
await copyFile(path.join(moduleRoot, "module.json"), installManifestPath);

const archiveStats = await stat(archivePath);
const stagedBytes = (
    await Promise.all(stagedFiles.map((filePath) => stat(filePath)))
).reduce((total, fileStats) => total + fileStats.size, 0);
const report = {
    module: manifest.id,
    version: manifest.version,
    archive: path.relative(moduleRoot, archivePath).replaceAll("\\", "/"),
    installArchive: path
        .relative(moduleRoot, installArchivePath)
        .replaceAll("\\", "/"),
    installManifest: path
        .relative(moduleRoot, installManifestPath)
        .replaceAll("\\", "/"),
    archiveBytes: archiveStats.size,
    archiveSha256: await sha256(archivePath),
    stagedFiles: stagedFiles.length,
    stagedBytes,
    excludedDevelopmentDirectories: [
        "node_modules",
        "packs/_source",
        "scripts except manifest esmodules",
        "reports",
    ],
    includedOperationalFiles: [
        "foundry/macros",
        "foundry/patches",
        "foundry/exports/active-modules.json",
    ],
};
await mkdir(path.dirname(reportPath), { recursive: true });
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
