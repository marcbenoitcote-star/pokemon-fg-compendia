import { createHash } from "node:crypto";
import {
    access,
    mkdir,
    readFile,
    readdir,
    writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.dirname(moduleRoot);
const spriteRoot = path.join(moduleRoot, "assets", "ptu", "images", "sprites");
const originalSpriteRoot = path.join(
    projectRoot,
    "PTR - Pokemon FG Systeme",
    "static",
    "images",
    "sprites"
);
const reportPath = path.join(
    moduleRoot,
    "reports",
    "sprite-optimization.json"
);

function integerOption(name, fallback) {
    const prefix = `--${name}=`;
    const argument = process.argv.find((value) => value.startsWith(prefix));
    const parsed = Number(argument?.slice(prefix.length) ?? fallback);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`Invalid --${name} value`);
    }
    return parsed;
}

const maximumDimension = integerOption("max-dimension", 768);
const initialQuality = integerOption("quality", 85);
const minimumPsnr = 40;

async function exists(target) {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

function sha256(buffer) {
    return createHash("sha256").update(buffer).digest("hex");
}

async function visiblePixelPsnr(reference, optimizedBuffer) {
    const optimized = await sharp(optimizedBuffer)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    if (
        reference.info.width !== optimized.info.width ||
        reference.info.height !== optimized.info.height ||
        reference.info.channels !== 4 ||
        optimized.info.channels !== 4
    ) {
        throw new Error("Unable to compare optimized sprite dimensions");
    }

    let squaredError = 0;
    let comparedChannels = 0;
    let alphaChangedPixels = 0;
    for (let index = 0; index < reference.data.length; index += 4) {
        const referenceAlpha = reference.data[index + 3];
        const optimizedAlpha = optimized.data[index + 3];
        if (referenceAlpha !== optimizedAlpha) alphaChangedPixels += 1;
        if (referenceAlpha === 0 && optimizedAlpha === 0) continue;
        for (let channel = 0; channel < 3; channel += 1) {
            const difference =
                reference.data[index + channel] - optimized.data[index + channel];
            squaredError += difference * difference;
            comparedChannels += 1;
        }
    }
    const mse = comparedChannels > 0 ? squaredError / comparedChannels : 0;
    return {
        psnrDb: mse === 0 ? null : 10 * Math.log10((255 * 255) / mse),
        alphaChangedPixels,
    };
}

async function encode(referencePipeline, quality) {
    return referencePipeline
        .clone()
        .webp({
            quality,
            alphaQuality: 100,
            effort: 4,
            smartSubsample: true,
            preset: "picture",
        })
        .toBuffer();
}

const files = (await readdir(spriteRoot, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".webp"))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right, "en"));

const results = [];
let totalBefore = 0;
let totalAfter = 0;
for (const fileName of files) {
    const destination = path.join(spriteRoot, fileName);
    const original = path.join(originalSpriteRoot, fileName);
    const sourcePath = (await exists(original)) ? original : destination;
    const sourceBuffer = await readFile(sourcePath);
    const sourceMetadata = await sharp(sourceBuffer).metadata();
    const shouldResize =
        Math.max(sourceMetadata.width ?? 0, sourceMetadata.height ?? 0) >
        maximumDimension;
    const referencePipeline = sharp(sourceBuffer).rotate().resize({
        width: maximumDimension,
        height: maximumDimension,
        fit: "inside",
        withoutEnlargement: true,
        kernel: sharp.kernel.lanczos3,
    });
    const reference = await referencePipeline
        .clone()
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    let quality = initialQuality;
    let optimizedBuffer = await encode(referencePipeline, quality);
    let comparison = await visiblePixelPsnr(reference, optimizedBuffer);
    let encoding = "lossy";
    while (
        comparison.psnrDb !== null &&
        comparison.psnrDb < minimumPsnr &&
        quality < 95
    ) {
        quality += 5;
        optimizedBuffer = await encode(referencePipeline, quality);
        comparison = await visiblePixelPsnr(reference, optimizedBuffer);
    }
    if (
        comparison.psnrDb !== null &&
        comparison.psnrDb < minimumPsnr
    ) {
        optimizedBuffer = await referencePipeline
            .clone()
            .webp({ lossless: true, effort: 4 })
            .toBuffer();
        comparison = await visiblePixelPsnr(reference, optimizedBuffer);
        encoding = "lossless";
        quality = null;
    }

    totalBefore += sourceBuffer.length;
    const keepOptimized =
        shouldResize || optimizedBuffer.length < sourceBuffer.length;
    const finalBuffer = keepOptimized ? optimizedBuffer : sourceBuffer;
    await writeFile(destination, finalBuffer);
    if (!keepOptimized) {
        comparison = { psnrDb: null, alphaChangedPixels: 0 };
        encoding = "original";
        quality = null;
    }
    const finalMetadata = await sharp(finalBuffer).metadata();
    totalAfter += finalBuffer.length;
    results.push({
        file: fileName,
        source: path.relative(projectRoot, sourcePath).replaceAll("\\", "/"),
        original: {
            bytes: sourceBuffer.length,
            width: sourceMetadata.width,
            height: sourceMetadata.height,
            sha256: sha256(sourceBuffer),
        },
        optimized: {
            applied: keepOptimized,
            bytes: finalBuffer.length,
            width: finalMetadata.width,
            height: finalMetadata.height,
            encoding,
            quality,
            psnrDb:
                keepOptimized && comparison.psnrDb !== null
                    ? Number(comparison.psnrDb.toFixed(2))
                    : null,
            alphaChangedPixels: keepOptimized
                ? comparison.alphaChangedPixels
                : 0,
            sha256: sha256(finalBuffer),
        },
        savedBytes: sourceBuffer.length - finalBuffer.length,
    });
    console.log(
        `[${results.length}/${files.length}] ${fileName}: ` +
            `${sourceBuffer.length} -> ${finalBuffer.length} bytes`
    );
}

await mkdir(path.dirname(reportPath), { recursive: true });
const report = {
    settings: {
        maximumDimension,
        initialQuality,
        minimumPsnr,
        preserveOriginals: true,
        originalSpriteRoot,
    },
    sprites: results.length,
    totalBefore,
    totalAfter,
    savedBytes: totalBefore - totalAfter,
    reductionPercent: Number(
        (((totalBefore - totalAfter) / totalBefore) * 100).toFixed(2)
    ),
    results,
};
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(
    JSON.stringify(
        {
            sprites: report.sprites,
            totalBefore: report.totalBefore,
            totalAfter: report.totalAfter,
            savedBytes: report.savedBytes,
            reductionPercent: report.reductionPercent,
            minimumMeasuredPsnr: Math.min(
                ...results
                    .map((entry) => entry.optimized.psnrDb)
                    .filter((value) => typeof value === "number")
            ),
        },
        null,
        2
    )
);
