import { describe, expect, it } from "vitest";
import { changedPlayerFields, playerChangeSummary, playerFields, playerFormValues } from "@/lib/player-edit";

const base = {
  id: "p", name: "李远", position: "前锋", jerseyName: "", jerseyNumber: 9, status: "ACTIVE" as const
};

describe("profile changes", () => {
  it("retains the number-only shirt when editing another field", () => {
    const values = playerFormValues(base);
    const diff = changedPlayerFields(base, playerFields({ ...values, jerseyNumber: 19 }));
    expect(diff).toEqual({ jerseyNumber: 19 });
    const incoming = { ...base, position: "门将" };
    const merged = playerFields(playerFormValues({ ...incoming, ...diff }));
    expect(merged).toMatchObject({ position: "门将", jerseyNumber: 19, jerseyName: "" });
    expect(changedPlayerFields(incoming, merged)).toEqual(diff);
    expect(playerChangeSummary(base, incoming)).toBe("位置（门将）");
  });

  it("keeps an explicit clearing distinct from an untouched empty field", () => {
    const values = playerFormValues(base);
    expect(changedPlayerFields(base, playerFields(values))).toEqual({});
    expect(changedPlayerFields(base, playerFields({ ...values, omitJerseyName: false, jerseyNumber: undefined })))
      .toEqual({ jerseyName: null, jerseyNumber: null });
    expect(playerChangeSummary(base, { ...base, jerseyName: null, status: "INACTIVE" })).toBe("印名（沿用姓名）、状态（停用）");
  });
});
