import { describe, expect, it } from "vitest";
import { occupiedPlayerNames, previewImport, type EditableCandidate } from "@/lib/player-import-preview";

const owners = occupiedPlayerNames([{
  id: "keeper", name: "BOBO", status: "INACTIVE",
  aliases: [{ id: "a", alias: "老队长", aliasType: "MANUAL" }]
}]);

function candidates(...names: string[]): EditableCandidate[] {
  return names.map((name, key) => ({ key, name, recognizedName: name, exists: false }));
}

describe("reviewing player names", () => {
  it("checks trimmed names against inactive players, aliases and the full list, retaining case and spaces", () => {
    const rows = candidates(" BOBO ", "bobo", "老队长", " A B", "AB", " ", "bobo ");
    const result = previewImport(rows, owners);
    expect(result.names).toEqual(["bobo", "A B", "AB"]);
    expect(result.preview.map((row) => row.skip)).toEqual([
      "已存在", null, "已属于 BOBO", null, null, "姓名为空", "名单中重复"
    ]);
    expect(previewImport(rows.slice(2), owners).names).toEqual(["A B", "AB", "bobo"]);
  });

  it("keeps recognition hints until the operator changes the name and restores them on undo", () => {
    const row = { ...candidates("小李")[0], exists: true, existingName: "李老师" };
    expect(previewImport([row], owners).names).toEqual([]);
    expect(previewImport([{ ...row, name: "小吕" }], owners).names).toEqual(["小吕"]);
    expect(previewImport([{ ...row, name: " 小李 " }], owners).preview[0].skip).toBe("已属于 李老师");
  });
});
