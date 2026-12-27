import { describe, expect, it } from "vitest";
import { discardPhotoDrafts, editPhotoDraft, mergePhotos } from "@/lib/team-photo-drafts";
import { teamPhotoBatchSchema } from "@/lib/validations";

const first = {
  id: "a", imageUrl: "/uploads/team-photos/a.png", caption: "训练", isActive: true, sortOrder: 1,
  createdAt: "2026-12-25T00:00:00.000Z", updatedAt: "2026-12-25T00:00:00.000Z"
};
const second = { ...first, id: "b", sortOrder: 2 };

describe("photo editing", () => {
  it("keeps other drafts after a save and drops edits when all fields match again", () => {
    const initial = editPhotoDraft({}, first, { isActive: false });
    const both = editPhotoDraft(initial, second, { caption: "比赛" });
    expect(discardPhotoDrafts(both, ["b"])).toEqual(initial);
    expect(editPhotoDraft(both, second, { caption: second.caption })).toEqual(initial);
    expect(editPhotoDraft(initial, first, { isActive: true })).toEqual({});
    const changed = editPhotoDraft(both, { ...second, updatedAt: "new" }, { sortOrder: 3 });
    expect(changed.b).toMatchObject({ caption: "比赛", version: second.updatedAt, sortOrder: 3 });
    expect(both.b.sortOrder).toBe(2);
  });

  it("sorts after save, leaves the original list intact, and rejects duplicate or incomplete batch rows", () => {
    const current = [first, second];
    const updated = { ...second, sortOrder: 0 };
    expect(mergePhotos(current, [updated])).toEqual([updated, first]);
    expect(current[0]).toBe(first);
    const item = { id: "a", version: first.updatedAt, caption: "照片", sortOrder: 2, isActive: true };
    expect(teamPhotoBatchSchema.safeParse({ updates: [item] }).success).toBe(true);
    expect(teamPhotoBatchSchema.safeParse({ updates: [item, item] }).success).toBe(false);
    expect(teamPhotoBatchSchema.safeParse({ updates: [{ ...item, version: undefined }] }).success).toBe(false);
    expect(teamPhotoBatchSchema.safeParse({ updates: [{ ...item, sortOrder: 1.2 }] }).success).toBe(false);
    expect(teamPhotoBatchSchema.safeParse({ updates: [] }).success).toBe(false);
  });
});
