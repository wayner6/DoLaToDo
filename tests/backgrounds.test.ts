import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { presetTone, presetUrl, THEME_PRESETS } from "@dolatodo/core";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ASSET_DIR = join(REPO_ROOT, "packages", "assets", "backgrounds");

function assetPath(...parts: string[]): string {
  return join(ASSET_DIR, ...parts);
}

function expectVectorSource(path: string, viewBox: string) {
  expect(existsSync(path), `${path} is missing`).toBe(true);
  expect(statSync(path).size, `${path} is empty`).toBeGreaterThan(0);

  const svg = readFileSync(path, "utf8");
  expect(svg, `${path} viewBox`).toContain(`viewBox="${viewBox}"`);
  expect(svg, `${path} preserveAspectRatio`).toContain(
    'preserveAspectRatio="xMidYMid slice"',
  );
  expect(svg, `${path} must not embed raster images`).not.toContain("<image");
  expect(svg, `${path} must not use filters`).not.toContain("<filter");
}

describe("background presets", () => {
  it("keeps the 14 preset ids unique and vector-backed", () => {
    expect(THEME_PRESETS).toHaveLength(14);

    const ids = THEME_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const preset of THEME_PRESETS) {
      expect(preset.ext).toBe("svg");
      expect(["light", "dark"]).toContain(preset.tone);
      expect(presetTone(preset.id)).toBe(preset.tone);
      expect(presetUrl(preset.id)).toBe(`/backgrounds/${preset.id}.svg`);
    }
  });

  it("ships a landscape SVG source for desktop", () => {
    for (const preset of THEME_PRESETS) {
      expectVectorSource(
        assetPath("desktop", `${preset.id}.svg`),
        "0 0 1920 1200",
      );
    }
  });

  it("ships a portrait SVG source for mobile", () => {
    for (const preset of THEME_PRESETS) {
      expectVectorSource(
        assetPath("mobile", `${preset.id}.svg`),
        "0 0 1080 1920",
      );
    }
  });

  it("ships 1800x3200 WebP exports for mobile", async () => {
    for (const preset of THEME_PRESETS) {
      const file = join("exports", `${preset.id}.webp`);
      const path = assetPath(file);
      expect(existsSync(path), `${file} is missing`).toBe(true);
      expect(statSync(path).size, `${file} is empty`).toBeGreaterThan(0);

      const header = readFileSync(path).subarray(0, 12);
      expect(header.subarray(0, 4).toString("ascii"), `${file} RIFF header`).toBe("RIFF");
      expect(header.subarray(8, 12).toString("ascii"), `${file} WEBP header`).toBe("WEBP");

      const metadata = await sharp(path).metadata();
      expect(metadata.width, `${file} width`).toBe(1800);
      expect(metadata.height, `${file} height`).toBe(3200);
    }
  });
});
