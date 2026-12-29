import { describe, expect, it } from "vitest";
import { CostMeter, median, turnCost } from "../src/cost";

const audio = (tokenCount: number) => [{ modality: "AUDIO", tokenCount }];

describe("turnCost", () => {
  it("prices text and audio separately, and adds thinking as text output", () => {
    const { cost } = turnCost({
      promptTokensDetails: [{ modality: "TEXT", tokenCount: 1_000_000 }, ...audio(1_000_000)],
      responseTokensDetails: audio(1_000_000),
      thoughtsTokenCount: 1_000_000,
    });
    expect(cost).toBeCloseTo(0.75 + 3 + 12 + 4.5);
  });
  it("gives cached audio its 95% discount and reports the undiscounted price too", () => {
    const result = turnCost({ promptTokensDetails: audio(1_000_000), cacheTokensDetails: audio(1_000_000) });
    expect(result.cost).toBeCloseTo(0.15);
    expect(result.costWithoutCache).toBeCloseTo(3);
  });
  it("never discounts more tokens than were sent", () => {
    expect(turnCost({ promptTokensDetails: audio(10), cacheTokensDetails: audio(999) }).cachedTokens).toBe(10);
  });
});

describe("CostMeter", () => {
  it("counts only the last report of a turn, and adds turns together", () => {
    const meter = new CostMeter();
    meter.report({ responseTokensDetails: audio(100) });
    meter.report({ responseTokensDetails: audio(250) });
    meter.beginTurn();
    meter.report({ responseTokensDetails: audio(250) });
    expect(meter.totals().turns).toBe(2);
    expect(meter.totals().cost).toBeCloseTo(500 * 12e-6);
  });
  it("includes an estimate for transcripts", () => {
    const meter = new CostMeter();
    meter.addTranscript("x".repeat(400));
    expect(meter.totals().cost).toBeCloseTo(100 * 4.5e-6);
  });
});

it("median handles odd, even and empty lists", () => {
  expect([median([3, 1, 2]), median([4, 1, 2, 3])]).toEqual([2, 2.5]);
  expect(median([])).toBeNaN();
});
