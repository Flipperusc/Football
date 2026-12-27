import { NextResponse } from "next/server";
import { apiErrorResponse } from "./api-error";

/** Missing season, empty results and failed queries have different meanings to the operator. */
export async function seasonResponse<T>(
  query: Promise<T | null>,
  respond: (stats: T) => Response = (stats) => NextResponse.json(stats)
) {
  try {
    const stats = await query;
    if (stats === null) {
      return NextResponse.json({ message: "赛季不存在或已删除，请重新选择赛季" }, { status: 404 });
    }
    return respond(stats);
  } catch (error) {
    return apiErrorResponse(error, "加载赛季统计失败，请稍后重试");
  }
}
