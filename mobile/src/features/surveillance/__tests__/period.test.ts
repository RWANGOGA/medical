import { periodRange } from "../period";

describe("periodRange", () => {
  it("handles year boundaries", () => {
    expect(periodRange("3m", "2026-02-10")).toEqual({ from: "2025-12-01", to: "2026-02-10" });
    expect(periodRange("last_month", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(periodRange("12m", "2026-12-16")).toEqual({ from: "2026-01-01", to: "2026-12-16" });
  });
  it("gives the right month end", () => {
    expect(periodRange("last_month", "2024-03-05")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  });
});
