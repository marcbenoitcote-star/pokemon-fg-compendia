import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runeRoot = path.join(root, "packs", "_source", "runes");

function collectStrings(value, output = []) {
    if (typeof value === "string") output.push(value);
    else if (Array.isArray(value)) {
        for (const entry of value) collectStrings(entry, output);
    } else if (value && typeof value === "object") {
        for (const entry of Object.values(value)) collectStrings(entry, output);
    }
    return output;
}

const files = (await readdir(runeRoot)).filter((name) => name.endsWith(".json"));
const runes = await Promise.all(
    files.map(async (name) => JSON.parse(await readFile(path.join(runeRoot, name), "utf8")))
);

assert.equal(runes.length, 224);
assert.equal(new Set(runes.map((rune) => rune._id)).size, 224);
assert.equal(new Set(runes.map((rune) => rune.name)).size, 224);

const counts = {
    automatedRunes: 0,
    rules: 0,
    byKey: {},
};
for (const rune of runes) {
    assert.equal(rune.type, "item", `${rune.name} is not an Item document`);
    assert.equal(rune.system?.category, "Rune", `${rune.name} is not categorized as a Rune`);
    assert(
        !String(rune.img ?? "").startsWith("https://assets.forge-vtt.com/"),
        `${rune.name} retains a Forge-specific image URL`
    );
    const rules = rune.system?.rules ?? [];
    if (rules.length > 0) counts.automatedRunes += 1;
    for (const rule of rules) {
        counts.rules += 1;
        counts.byKey[rule.key] = (counts.byKey[rule.key] ?? 0) + 1;
        if (rule.key !== "ChoiceSet") {
            assert(
                collectStrings(rule.predicate).includes("runic:equipped:{item|id}"),
                `${rune.name} ${rule.key} is not limited to an equipped Rune`
            );
        }
    }
}

assert.equal(counts.automatedRunes, 129);
assert.equal(counts.rules, 169);
assert.deepEqual(counts.byKey, {
    ActiveEffectLike: 3,
    ChoiceSet: 34,
    FlatModifier: 18,
    GrantItem: 96,
    RunicTypeDR: 18,
});

console.log(JSON.stringify({ runes: runes.length, ...counts }, null, 2));
