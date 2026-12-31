import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminRequiredResponse, hasAdminSession } from "@/lib/server/admin-session";
import { apiErrorResponse } from "@/lib/server/api-error";
import { teamSettingUpdateSchema } from "@/lib/validations";

const TEAM_SETTING_ID = "default";

export async function GET() {
  if (!(await hasAdminSession())) return adminRequiredResponse();

  try {
    const settings = await prisma.teamSetting.findUnique({ where: { id: TEAM_SETTING_ID } });
    return NextResponse.json(settings ?? { id: TEAM_SETTING_ID, logoUrl: null, coverUrl: null, coverPhotoId: null });
  } catch (error) {
    return apiErrorResponse(error, "获取球队设置失败");
  }
}

export async function PATCH(request: Request) {
  if (!(await hasAdminSession())) return adminRequiredResponse();

  try {
    const body = teamSettingUpdateSchema.parse(await request.json());
    if ("coverPhotoId" in body && body.coverPhotoId) {
      const visible = await prisma.teamPhoto.findUnique({
        where: { id: body.coverPhotoId, isActive: true }, select: { id: true }
      });
      if (!visible) {
        return NextResponse.json({ message: "照片已隐藏或删除，请重新选择封面" }, { status: 409 });
      }
    }
    const settings = await prisma.teamSetting.upsert({
      where: { id: TEAM_SETTING_ID },
      create: { id: TEAM_SETTING_ID, ...body },
      update: body
    });
    return NextResponse.json(settings);
  } catch (error) {
    return apiErrorResponse(error, "保存球队设置失败");
  }
}
