import {
  DEFAULT_PLAYER_CARD_CONFIG,
  PLAYER_CARD_CONFIG_FIELDS,
  SAMPLE_CARD_PLAYER,
  extractCardStats,
  formatCardStatValue,
  normalizePlayerCardConfig,
} from "./playerCardConfig";

describe("normalizePlayerCardConfig (issue #92)", () => {
  it("shows every field when the event was never configured", () => {
    expect(normalizePlayerCardConfig(null)).toEqual(DEFAULT_PLAYER_CARD_CONFIG);
    expect(normalizePlayerCardConfig(undefined)).toEqual(DEFAULT_PLAYER_CARD_CONFIG);
    expect(normalizePlayerCardConfig({})).toEqual(DEFAULT_PLAYER_CARD_CONFIG);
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
      PLAYER_CARD_CONFIG_FIELDS.map((f) => f.key).sort()
    );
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
