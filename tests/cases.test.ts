import { describe, expect, test } from "vitest";
import { checkReadback } from "../convex/lib/check";
import type { RefillFields } from "../convex/lib/fields";
import { checkStrengthReply } from "../convex/lib/reply";
import data from "./cases.json";

const prescriptions = data.prescriptions as Record<string, RefillFields>;

describe("scored cases", () => {
  test.each(data.cases.map((c) => [`${c.group}: ${c.id}`, c] as const))("%s", (_, c) => {
    const fields = prescriptions[c.prescription];
    if (c.kind === "reply") {
      expect(checkStrengthReply(fields, c.reply!).outcome).toBe(c.expect);
      return;
    }
    const result = checkReadback({ ...fields, phone: c.phone }, c.heard!);
    expect(result.fields.filter((f) => !f.ok).map((f) => f.field)).toEqual(c.expectFailed);
    expect(result.passed).toBe(c.expectFailed!.length === 0);
  });
});
