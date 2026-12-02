import { describe, expect, it } from "vitest";
import {
  ICON_BY_KEY,
  ICON_CATALOG,
  ICON_ENTRIES,
  getIconGlyph,
  findIcon,
} from "./iconCatalog";

const categoryCounts = [
  ["Pinball & arcade", 30],
  ["Smileys", 35],
  ["Animals", 50],
  ["Sea, reptiles & bugs", 25],
  ["Food", 40],
  ["Drinks & sweets", 20],
  ["Objects", 30],
  ["Funny", 30],
  ["Hands & body", 15],
  ["People & jobs", 22],
  ["Nature & space", 25],
  ["Plants & flowers", 20],
  ["Sports & games", 24],
  ["Vehicles & travel", 24],
  ["Buildings & places", 21],
  ["Music & party", 25],
  ["Holidays & seasons", 16],
  ["Fantasy & legends", 24],
  ["Symbols", 24],
] as const;

describe("icon catalogue", () => {
  it("contains exactly 500 unique entries in 19 ordered categories", () => {
    expect(ICON_CATALOG).toHaveLength(19);
    expect(ICON_ENTRIES).toHaveLength(500);
    expect(new Set(ICON_ENTRIES.map((entry) => entry.key)).size).toBe(500);
    expect(ICON_CATALOG.map((category) => [category.name, category.icons.length])).toEqual(
      categoryCounts.map(([name, count]) => [name, count]),
    );
  });

  it("preserves category counts and catalogue boundaries", () => {
    for (const [category, count] of ICON_CATALOG.map((category, index) => [
      category,
      categoryCounts[index][1],
    ])) {
      expect(category.count).toBe(count);
      expect(category.icons).toHaveLength(count);
    }
    expect(ICON_ENTRIES[0].key).toBe("pinball");
    expect(ICON_ENTRIES.at(-1)?.key).toBe("vs");
  });

  it("contains exact key glyph samples, including the dummy and ZWJ entries", () => {
    expect(findIcon("pinball")).toMatchObject({
      glyph: "🎱",
      codePoints: [0x1f3b1],
      codePointStrings: ["U+1F3B1"],
    });
    expect(findIcon("dummy")).toMatchObject({
      glyph: "🪆",
      codePoints: [0x1fa86],
      codePointStrings: ["U+1FA86"],
    });
    expect(findIcon("polar_bear")).toMatchObject({
      glyph: "🐻‍❄️",
      codePoints: [0x1f43b, 0x200d, 0x2744, 0xfe0f],
      codePointStrings: ["U+1F43B", "U+200D", "U+2744", "U+FE0F"],
    });
    expect(ICON_BY_KEY.pirate.codePointStrings).toEqual([
      "U+1F3F4",
      "U+200D",
      "U+2620",
      "U+FE0F",
    ]);
    expect(getIconGlyph("pinball")).toBe("🎱");
    expect(getIconGlyph("unknown-icon")).toBe("🎱");
  });
});
