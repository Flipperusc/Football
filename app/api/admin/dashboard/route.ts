import { NextResponse } from "next/server";
import { adminRequiredResponse, hasAdminSession } from "@/lib/server/admin-session";
import { loadAdminOverview } from "@/lib/server/admin-dashboard";

export async function GET() {
  if (!(await hasAdminSession())) return adminRequiredResponse();
  try {
    return NextResponse.json(await loadAdminOverview());
  } catch {
    return NextResponse.json({ message: "无法加载球队概览，请稍后重试" }, { status: 503 });
  }
}
