import { formatSerialNumber, formatSerialLabel } from "./serialNumber";

describe("formatSerialNumber (issue #91)", () => {
  it('pads to three digits like the card template ("027")', () => {
    expect(formatSerialNumber(27)).toBe("027");
    expect(formatSerialNumber(1)).toBe("001");
    expect(formatSerialNumber(8)).toBe("008");
  });

  it("does not truncate numbers over three digits", () => {
    expect(formatSerialNumber(1234)).toBe("1234");
    expect(formatSerialNumber(100)).toBe("100");
  });

  it("returns null when there is no serial yet", () => {
    expect(formatSerialNumber(null)).toBeNull();
    expect(formatSerialNumber(undefined)).toBeNull();
    expect(formatSerialNumber("")).toBeNull();
    expect(formatSerialNumber("abc")).toBeNull();
  });

  it("accepts numeric strings", () => {
    expect(formatSerialNumber("27")).toBe("027");
  });
});

describe("formatSerialLabel", () => {
  it("builds the board label", () => {
    expect(formatSerialLabel(27)).toBe("Player 027");
    expect(formatSerialLabel(null)).toBeNull();
  });
});
