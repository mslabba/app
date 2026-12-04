import {
  DEFAULT_PLAYER_CARD_CONFIG,
  PLAYER_CARD_CONFIG_FIELDS,
  SAMPLE_CARD_PLAYER,
  SAMPLE_STADIUM_PLAYER,
  STADIUM_CARD_THEMES,
  extractCardStats,
  formatCardStatValue,
  getBattingStyle,
  getPlayerCardTemplate,
  getStadiumCardTheme,
  normalizePlayerCardConfig,
} from "./playerCardConfig";

describe("normalizePlayerCardConfig (issue #92)", () => {
  it("shows every field when the event was never configured", () => {
    expect(normalizePlayerCardConfig(null)).toEqual({
      ...DEFAULT_PLAYER_CARD_CONFIG,
      template: "classic",
      stadiumTheme: "cyan",
    });
    expect(normalizePlayerCardConfig(undefined)).toEqual({
      ...DEFAULT_PLAYER_CARD_CONFIG,
      template: "classic",
      stadiumTheme: "cyan",
    });
    expect(normalizePlayerCardConfig({})).toEqual({
      ...DEFAULT_PLAYER_CARD_CONFIG,
      template: "classic",
      stadiumTheme: "cyan",
    });
    expect(Object.values(DEFAULT_PLAYER_CARD_CONFIG).every(Boolean)).toBe(true);
  });

  it("keeps explicit false toggles and drops unknown keys", () => {
    const out = normalizePlayerCardConfig({
      showRuns: false,
      showCurrentBid: 0,
      showSerial: 1,
      madeUpKey: true,
    });
    expect(out.showRuns).toBe(false);
    expect(out.showCurrentBid).toBe(false);
    expect(out.showSerial).toBe(true);
    expect(out).not.toHaveProperty("madeUpKey");
    expect(Object.keys(out).sort()).toEqual(
      [...PLAYER_CARD_CONFIG_FIELDS.map((f) => f.key), "template", "stadiumTheme"].sort()
    );
  });

  it("keeps a valid template/theme and falls back on unknown ids", () => {
    expect(
      normalizePlayerCardConfig({ template: "stadium", stadiumTheme: "gold" })
    ).toMatchObject({ template: "stadium", stadiumTheme: "gold" });
    expect(
      normalizePlayerCardConfig({ template: "nope", stadiumTheme: "nope" })
    ).toMatchObject({ template: "classic", stadiumTheme: "cyan" });
  });

  it("covers every template field", () => {
    const keys = PLAYER_CARD_CONFIG_FIELDS.map((f) => f.key);
    for (const key of [
      "showHeader",
      "showLeagueBadge",
      "showPhoto",
      "showSerial",
      "showCategory",
      "showName",
      "showRole",
      "showMatches",
      "showRuns",
      "showWickets",
      "showStrikeRate",
      "showBasePrice",
      "showCurrentBid",
    ]) {
      expect(keys).toContain(key);
    }
  });
});

describe("formatCardStatValue", () => {
  it("formats the template numbers", () => {
    expect(formatCardStatValue("runs", 1186)).toBe("1,186");
    expect(formatCardStatValue("matches", 42)).toBe("42");
    expect(formatCardStatValue("strike_rate", 142.6)).toBe("142.6");
    expect(formatCardStatValue("strike_rate", 142)).toBe("142.0");
    expect(formatCardStatValue("runs", null)).toBeNull();
  });
});

describe("extractCardStats", () => {
  it("returns the four template stats in order", () => {
    expect(extractCardStats(SAMPLE_CARD_PLAYER, null)).toEqual([
      { key: "matches", label: "MATCHES", value: "42" },
      { key: "runs", label: "RUNS", value: "1,186" },
      { key: "wickets", label: "WICKETS", value: "38" },
      { key: "strike_rate", label: "STRIKE RATE", value: "142.6" },
    ]);
  });

  it("omits stats that are switched off or missing", () => {
    const stats = extractCardStats(SAMPLE_CARD_PLAYER, {
      showWickets: false,
      showStrikeRate: false,
    });
    expect(stats.map((s) => s.key)).toEqual(["matches", "runs"]);
    expect(extractCardStats({ stats: { matches: 5 } }, null)).toEqual([
      { key: "matches", label: "MATCHES", value: "5" },
    ]);
    expect(extractCardStats({ stats: null }, null)).toEqual([]);
  });

  it("fills the runs/wickets slots with goals/assists for non-cricket players", () => {
    const stats = extractCardStats({ stats: { matches: 10, goals: 7, assists: 3 } }, null);
    expect(stats).toEqual([
      { key: "matches", label: "MATCHES", value: "10" },
      { key: "runs", label: "GOALS", value: "7" },
      { key: "wickets", label: "ASSISTS", value: "3" },
    ]);
  });
});

describe("stadium template config", () => {
  it("resolves templates and themes, falling back on unknown ids", () => {
    expect(getPlayerCardTemplate("stadium").id).toBe("stadium");
    expect(getPlayerCardTemplate("nope").id).toBe("classic");
    expect(getPlayerCardTemplate(null).id).toBe("classic");
    expect(getStadiumCardTheme("gold").accent).toBe("#f5b301");
    expect(getStadiumCardTheme("nope").id).toBe("cyan");
    expect(getStadiumCardTheme(null).id).toBe("cyan");
  });

  it("covers the ten colourways from the shared design", () => {
    expect(STADIUM_CARD_THEMES.map((t) => t.id)).toEqual([
      "cyan",
      "silver",
      "pink",
      "gold",
      "teal",
      "orange",
      "red",
      "purple",
      "blue",
      "maroon",
    ]);
    for (const theme of STADIUM_CARD_THEMES) {
      expect(theme.accent).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.onAccent).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.tint).toMatch(/^rgba\(/);
    }
  });

  it("reads the batting style only when one is stored", () => {
    expect(getBattingStyle(SAMPLE_STADIUM_PLAYER)).toBe("RIGHT HAND");
    expect(getBattingStyle(SAMPLE_CARD_PLAYER)).toBeNull();
    expect(
      getBattingStyle({ extra_fields: { batting_style: "LEFT HAND" } })
    ).toBe("LEFT HAND");
    expect(getBattingStyle({ batting_style: "  " })).toBeNull();
    expect(getBattingStyle(null)).toBeNull();
  });
});
