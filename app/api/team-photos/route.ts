import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { adminRequiredResponse, hasAdminSession } from "@/lib/server/admin-session";
import { apiErrorResponse } from "@/lib/server/api-error";
import { teamPhotoBatchSchema, teamPhotoCreateSchema } from "@/lib/validations";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get("all") === "1";

    if (includeInactive && !(await hasAdminSession())) return adminRequiredResponse();

    const photos = await prisma.teamPhoto.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }, { id: "asc" }]
    });
    return NextResponse.json(photos);
  } catch (error) {
    return apiErrorResponse(error, "获取球队风采照片失败");
  }
}

export async function POST(request: Request) {
  if (!(await hasAdminSession())) return adminRequiredResponse();

  try {
    const body = teamPhotoCreateSchema.parse(await request.json());
    const photo = await prisma.teamPhoto.create({ data: body });
    return NextResponse.json(photo, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error, "保存球队风采照片失败");
  }
}

export async function PATCH(request: Request) {
  if (!(await hasAdminSession())) return adminRequiredResponse();
  const body = teamPhotoBatchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ message: "请检查照片、排序和展示文案" }, { status: 400 });

  // Lock in a consistent order. A stale or deleted photo rolls back the entire batch.
  const updates = body.data.updates.sort((a, b) => a.id.localeCompare(b.id));
  try {
    const saved = await prisma.$transaction(updates.map(({ id, version, ...data }) =>
      prisma.teamPhoto.update({ where: { id, updatedAt: new Date(version) }, data })
    ));
    return NextResponse.json(saved);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2025", "P2034"].includes(error.code)) {
      return NextResponse.json({ message: "照片已变化，本次修改均未保存，请核对最新内容" }, { status: 409 });
    }
    return NextResponse.json({ message: "批量保存失败，请稍后重试" }, { status: 500 });
  }
}
