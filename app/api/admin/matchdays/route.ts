import { NextResponse } from "next/server";
import { adminRequiredResponse, hasAdminSession } from "@/lib/server/admin-session";
import { loadAdminMatches } from "@/lib/server/admin-dashboard";
import { adminMatchQuerySchema } from "@/lib/validations";

export async function GET(request: Request) {
  if (!(await hasAdminSession())) return adminRequiredResponse();
  const params = new URL(request.url).searchParams;
  const query = adminMatchQuerySchema.safeParse(Object.fromEntries(params));
  if (!query.success) return NextResponse.json({ message: "比赛筛选条件无效，请重置筛选" }, { status: 400 });

  try {
    return NextResponse.json(await loadAdminMatches(query.data));
  } catch {
    return NextResponse.json({ message: "无法加载比赛列表，请稍后重试" }, { status: 503 });
  }
}
