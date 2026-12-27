import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiErrorResponse } from "@/lib/server/api-error";
import { importPlayers } from "@/lib/server/player-import";
import { playerBulkCreateSchema } from "@/lib/validations";

export async function POST(request: Request) {
  try {
    const body = playerBulkCreateSchema.parse(await request.json());
    const result = await importPlayers(prisma, body);
    return new URL(request.url).searchParams.get("view") === "summary"
      ? NextResponse.json({ createdCount: result.created.length, skipped: result.skipped })
      : NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error, "批量导入球员失败");
  }
}
