import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, getRequestErrorMessage, requestJson } from "@/lib/client-types";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestJson", () => {
  it("distinguishes a failed read from an interrupted write and preserves cancellation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(requestJson("/api/players")).rejects.toMatchObject({
      code: "NETWORK_ERROR", message: expect.stringContaining("检查网络")
    });
    await expect(requestJson("/api/matchdays", { method: "POST" })).rejects.toMatchObject({
      code: "NETWORK_ERROR", message: expect.stringContaining("核对")
    });
    const controller = new AbortController();
    controller.abort();
    const cancelled = new DOMException("Cancelled", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(cancelled));
    await expect(requestJson("/api/players", { signal: controller.signal })).rejects.toBe(cancelled);
  });

  it("returns undefined for a successful DELETE response with no content", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));

    await expect(
      requestJson<void>("/api/players/p1/aliases/a1", { method: "DELETE" })
    ).resolves.toBeUndefined();
  });

  it("reports AI unavailability when an API response uses the local fallback", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    vi.stubGlobal(
      "CustomEvent",
      class TestCustomEvent {
        constructor(
          public type: string,
          public init: { detail: { available: boolean } }
        ) {}
      }
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ parsed: {}, usedFallback: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await requestJson("/api/roster/parse", { method: "POST" });

    expect(dispatchEvent).toHaveBeenCalledOnce();
    expect(dispatchEvent.mock.calls[0][0]).toMatchObject({
      type: "football:ai-availability",
      init: { detail: { available: false } }
    });
  });

  it("lets the browser set the multipart boundary for FormData requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    const formData = new FormData();
    formData.append("file", new Blob(["image"], { type: "image/png" }), "roster.png");

    await requestJson("/api/roster/parse-image", {
      method: "POST",
      body: formData
    });

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.body).toBe(formData);
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });

  it.each(["", "?view=entry"])("turns an nginx HTML 504 into a Chinese match-parse error %s", async (view) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<html><body><h1>504 Gateway Time-out</h1></body></html>", {
          status: 504,
          headers: { "Content-Type": "text/html" }
        })
      )
    );

    const error = await requestJson("/api/matchdays/m1/parse" + view, { method: "POST" }).catch(
      (caught) => caught
    );

    expect(error).toBeInstanceOf(ApiRequestError);
    if (!(error instanceof ApiRequestError)) throw new Error("Expected ApiRequestError");
    expect(error).toMatchObject({
      status: 504,
      message: "服务器等待 DeepSeek 响应超时。比赛信息已经保存，请点击“重新解析”再次尝试。"
    });
    expect(error.message).not.toContain("<html>");
  });

  it("preserves structured API status and error code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "DeepSeek 请求过多，请稍后重试。", code: "AI_RATE_LIMITED" }), {
          status: 429,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    const error = await requestJson("/api/roster/parse", { method: "POST" }).catch(
      (caught) => caught
    );

    expect(error).toMatchObject({ status: 429, code: "AI_RATE_LIMITED" });
  });
});

describe("getRequestErrorMessage", () => {
  it("uses the API error message when available", () => {
    expect(getRequestErrorMessage(new Error("球员名称已存在"), "新增球员失败")).toBe(
      "球员名称已存在"
    );
  });

  it("uses the operation fallback for non-Error values", () => {
    expect(getRequestErrorMessage("unknown", "保存球员别名失败")).toBe("保存球员别名失败");
  });
});
