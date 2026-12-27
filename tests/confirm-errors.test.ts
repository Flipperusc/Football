import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { POST } from "@/app/api/matchdays/[id]/confirm/route";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: vi.fn() } }));

async function confirm(body: string) {
  return POST(new Request("http://localhost/api/matchdays/m/confirm", { method: "POST", body }), {
    params: Promise.resolve({ id: "m" })
  });
}

describe("match confirmation errors", () => {
  const body = JSON.stringify({ parsedJson: { matchType: "external" } });
  const privateText = "simulated connection details";
  const transaction = vi.mocked(prisma.$transaction);

  it("keeps actionable rule and schema feedback and never writes invalid input", async () => {
    const incomplete = await confirm(JSON.stringify({ parsedJson: { matchType: "internal" } }));
    expect(incomplete.status).toBe(422);
    expect((await incomplete.json()).message).toContain("比分");
    const invalid = await confirm(JSON.stringify({
      parsedJson: { matchType: "internal", games: [
        { sectionNo: 1, teamA: "green", teamB: "blue", scoreA: 0, scoreB: 0, rawText: "" }
      ] }
    }));
    expect(invalid.status).toBe(422);
    expect((await invalid.json()).message).toContain("不支持的颜色");
    const malformed = await confirm("{" + privateText);
    expect(malformed.status).toBe(400);
    expect(await malformed.text()).not.toContain(privateText);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("preserves the revision conflict response for concurrent saves", async () => {
    transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError(privateText, {
      code: "P2034", clientVersion: "test"
    }));
    const result = await confirm(body);
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({ code: "MATCH_DAY_CHANGED" });
  });

  it("never returns a low-level error as a validation message", async () => {
    transaction.mockRejectedValueOnce(new Error(privateText));
    const result = await confirm(body);
    expect(result.status).toBe(500);
    const message = (await result.json()).message;
    expect(message).toContain("核对入库状态");
    expect(message).not.toContain(privateText);
  });
});
