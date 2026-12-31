import { describe, expect, it } from "vitest";
import { cropPhoto, photoPosition } from "@/lib/team-photo-crop";
import { teamSettingUpdateSchema } from "@/lib/validations";

const source = { left: 0, top: 0, width: 2400, height: 1600 };

describe("team photo framing", () => {
  it("keeps original pixels and maps an off-center crop to the preview", () => {
    expect(cropPhoto(source, 1.5)).toEqual(source);
    const crop = cropPhoto(source, 3, 1, 0.5, 1);
    expect(crop).toEqual({ left: 0, top: 800, width: 2400, height: 800 });
    expect(photoPosition(source, crop)).toEqual({ left: "0%", top: "-100%", width: "100%", height: "200%" });
  });

  it("clamps zoom and pan inside the original and nested banner previews inside the crop", () => {
    const square = cropPhoto(source, 1, 2, 4, -1);
    expect(square).toEqual({ left: 1600, top: 0, width: 800, height: 800 });
    expect(cropPhoto(square, 2, 1, 0.5, 0.7)).toEqual({ left: 1600, top: 280, width: 800, height: 400 });
    expect(cropPhoto({ ...source, width: 1 }, 3, 4)).toMatchObject({ width: 1, height: 1 });
  });
});

it("keeps logo and cover updates independent and disallows conflicting cover sources", () => {
  const valid = (body: unknown) => teamSettingUpdateSchema.safeParse(body).success;
  const coverUrl = "/uploads/team-photos/2026-abc.jpg";
  expect(valid({ logoUrl: null })).toBe(true);
  expect(valid({ coverUrl, coverPhotoId: null })).toBe(true);
  expect(valid({ coverUrl: null, coverPhotoId: "photo" })).toBe(true);
  expect(valid({ coverUrl: null, coverPhotoId: null })).toBe(true);
  expect(valid({ coverUrl, coverPhotoId: "photo" })).toBe(false);
  expect(valid({ coverUrl: "/uploads/players/abc.jpg", coverPhotoId: null })).toBe(false);
  expect(valid({ coverUrl: "/uploads/team-photos/../secret.png", coverPhotoId: null })).toBe(false);
  expect(valid({})).toBe(false);
});
