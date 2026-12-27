import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { DeepSeekError } from "@/lib/ai/deepseek-client";
import { PlayerIdentityConflictError } from "@/lib/server/player-identities";
import { MatchInputError } from "@/lib/server/match-input-error";

function failure(status: number, message: string) {
  return NextResponse.json({ message }, { status });
}

function databaseFailure(error: unknown) {
  // Driver messages can contain connection parameters, queries and file paths.
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return failure(503, "数据库暂时不可用，请稍后重试。如持续失败，请联系管理员检查连接配置。");
  }
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  switch (error.code) {
    case "P2002":
      return failure(409, "这条记录已存在，请检查是否重复提交");
    case "P2003":
      return failure(409, "关联记录不存在或仍在使用，请刷新后核对");
    case "P2025":
      return failure(404, "记录不存在或已被删除，请刷新后重试");
    case "P2034":
      return failure(409, "数据已被其他操作更新，请刷新后核对");
    case "P2024":
    case "P2028":
      return failure(503, "数据库繁忙，请稍后核对保存结果再重试");
    case "P1000":
    case "P1001":
    case "P1003":
    case "P2021":
    case "P2022":
      return failure(503, "数据库尚未就绪，请联系管理员检查连接配置和迁移状态");
    default:
      return null;
  }
}

export function apiErrorResponse(error: unknown, fallback = "请求处理失败") {
  if (error instanceof DeepSeekError) {
    return NextResponse.json(
      {
        message: error.message,
        code: error.code
      },
      { status: error.status }
    );
  }

  if (error instanceof PlayerIdentityConflictError) {
    return NextResponse.json(
      {
        message: error.message,
        code: error.code,
        value: error.value
      },
      { status: error.status }
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        message: "提交数据格式不正确",
        issues: error.issues
      },
      { status: 400 }
    );
  }

  if (error instanceof MatchInputError) return failure(422, error.message);
  if (error instanceof SyntaxError) return failure(400, "请求内容格式不正确，请检查后重试");
  return databaseFailure(error) ?? failure(500, fallback);
}
