import { afterEach, describe, expect, it, vi } from "vitest";
import { linkedSeason, publicSelection, sharePublicLink } from "@/lib/public-share";

const data = { title: "分享榜单", text: "秋季联赛", url: "https://club.example/?season=fall#rankings" };

describe("public sharing", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("keeps valid seasons and falls back to the default for broken links", () => {
    expect(linkedSeason(new URLSearchParams("season=+s1+"))).toBe("s1");
    expect(linkedSeason(new URLSearchParams("season=+"))).toBeUndefined();
    expect(linkedSeason(new URLSearchParams({ season: "a".repeat(128) }))).toHaveLength(128);
    expect(linkedSeason(new URLSearchParams({ season: "a".repeat(129) }))).toBeUndefined();
  });

  it("encodes the selected view without adding default or empty fields", () => {
    expect(publicSelection("秋&冬", "internal-goals", "a/b").toString())
      .toBe("season=%E7%A7%8B%26%E5%86%AC&ranking=internal-goals&player=a%2Fb");
    expect(publicSelection(undefined, "all-goals").toString()).toBe("");
    const params = new URLSearchParams("season=1&ranking=internal-assists&player=p&source=club");
    expect(publicSelection("2", "all-goals", undefined, params).toString()).toBe("season=2&source=club");
  });

  it("uses the native share sheet and leaves the clipboard untouched on success or cancellation", async () => {
    const share = vi.fn().mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new DOMException("Dismissed", "AbortError"));
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    expect(await sharePublicLink(data)).toBe("shared");
    expect(share).toHaveBeenCalledWith(data);
    expect(await sharePublicLink(data)).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies only the link when sharing is unavailable and offers manual copy when that fails", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue(new Error("unsupported")), clipboard: { writeText } });
    expect(await sharePublicLink(data)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(data.url);
    expect(await sharePublicLink(data)).toBe("manual");
    vi.stubGlobal("navigator", {});
    expect(await sharePublicLink(data)).toBe("manual");
  });
});
