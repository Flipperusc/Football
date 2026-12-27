import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { DeepSeekError } from "@/lib/ai/deepseek-client";
import { apiErrorResponse } from "@/lib/server/api-error";

describe("API error responses", () => {
  const internal = "private server details must stay off the wire";

  it.each([
    ["P2002", 409, "已存在"],
    ["P2003", 409, "关联"],
    ["P2025", 404, "不存在"],
    ["P2034", 409, "更新"],
    ["P2024", 503, "稍后"],
    ["P2021", 503, "数据库"],
    ["P9999", 500, "保存资料失败"]
  ] as const)("turns %s into an actionable, safe response", async (code, status, text) => {
    const error = new Prisma.PrismaClientKnownRequestError(internal, { code, clientVersion: "test" });
    const response = apiErrorResponse(error, "保存资料失败");
    expect(response.status).toBe(status);
    const body = await response.json();
    expect(body.message).toContain(text);
    expect(JSON.stringify(body)).not.toContain(internal);
  });

  it("returns the operation context without raw runtime or connection errors", async () => {
    const response = apiErrorResponse(new Prisma.PrismaClientInitializationError(internal, "test"));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(internal);
    for (const error of [
      new Error(internal),
      new Prisma.PrismaClientUnknownRequestError(internal, { clientVersion: "test" }),
      new Prisma.PrismaClientValidationError(internal, { clientVersion: "test" })
    ]) {
      const result = apiErrorResponse(error, "更新赛季失败");
      expect(result.status).toBe(500);
      expect(await result.json()).toEqual({ message: "更新赛季失败" });
    }
  });

  it("preserves DeepSeek status, Chinese message, and code", async () => {
    const response = apiErrorResponse(
      new DeepSeekError({
        code: "AI_BALANCE_INSUFFICIENT",
        message: "DeepSeek 账户余额不足，请充值后重试。",
        status: 402,
        retryable: false,
        upstreamStatus: 402
      })
    );

    expect(response.status).toBe(402);
    await expect(response.json()).resolves.toEqual({
      message: "DeepSeek 账户余额不足，请充值后重试。",
      code: "AI_BALANCE_INSUFFICIENT"
    });
  });
});
