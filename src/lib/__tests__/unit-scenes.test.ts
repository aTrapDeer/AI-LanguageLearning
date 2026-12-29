import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getUnitsForLevel } from "../curriculum";
import { sceneForUnit, sceneUrl } from "../unit-scenes";

const units = Array.from({ length: 10 }, (_, index) => getUnitsForLevel(index + 1)).flat();

describe("unit scenes", () => {
  it("has a drawing file for every unit", () => {
    expect(units.length).toBeGreaterThan(100);
    for (const scene of new Set(units.map(sceneForUnit))) {
      expect(existsSync(join(process.cwd(), "public", sceneUrl(scene)))).toBe(true);
    }
  });

  it("names only units that exist", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/unit-scenes.ts"), "utf8");
    const listed = source.match(/"l\d+-[a-z-]+"/g)?.map((id) => id.slice(1, -1)) ?? [];
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(units.map((unit) => unit.id).sort());
  });
});
