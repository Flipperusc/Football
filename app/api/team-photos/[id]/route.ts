import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { adminRequiredResponse, hasAdminSession } from "@/lib/server/admin-session";
import { apiErrorResponse } from "@/lib/server/api-error";
import { recordVersionSchema, teamPhotoUpdateSchema } from "@/lib/validations";

function conflict() {
  return NextResponse.json({ message: "照片已更新或已删除，请核对最新内容" }, { status: 409 });
}

export async function PATCH(request: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  if (!(await hasAdminSession())) return adminRequiredResponse();

  try {
    const { version, ...data } = teamPhotoUpdateSchema.parse(await request.json());
    const photo = await prisma.teamPhoto.update({
      where: { id: params.id, updatedAt: version ? new Date(version) : undefined },
      data
    });
    return NextResponse.json(photo);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return conflict();
    return apiErrorResponse(error, "更新球队风采照片失败");
  }
}

export async function DELETE(request: Request, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  if (!(await hasAdminSession())) return adminRequiredResponse();

  const versions = new URL(request.url).searchParams.getAll("version");
  const version = recordVersionSchema.safeParse(versions[0]);
  if (!version.success || versions.length > 1) {
    return NextResponse.json({ message: "照片版本无效，请刷新列表" }, { status: 400 });
  }
  try {
    const deleted = await prisma.teamPhoto.deleteMany({
      where: { id: params.id, updatedAt: version.data ? new Date(version.data) : undefined }
    });
    if (!deleted.count) return conflict();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error, "删除球队风采照片失败");
  }
}
