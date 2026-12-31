import type { PlayerSeasonStats } from "@/lib/stats/types";
import type { StatAdjustmentMetric, StatAdjustmentOperation } from "@/lib/stat-adjustments";

export type Player = {
  id: string;
  updatedAt?: string;
  name: string;
  jerseyNumber?: number | null;
  jerseyName?: string | null;
  position?: string | null;
  avatarUrl?: string | null;
  status: "ACTIVE" | "INACTIVE";
  aliases?: { id: string; alias: string; aliasType: string }[];
};

export type Season = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: "ACTIVE" | "ENDED";
};

export type TrialPlayer = { id: string; name: string; confirmed: boolean; matchDayId?: string };

export type TrialIdentityChoice = { name: string; playerId?: never } | { playerId: string; name?: never };
export type TrialResolutionResponse = {
  player: Player;
  trialPlayers: TrialPlayer[];
  participantCorrections: { rawName: string; playerId: string }[];
  matchDayVersion?: string;
  parsedJson?: unknown;
};

export type MatchDay = {
  participantCorrections?: { rawName: string; playerId: string }[];
  id: string;
  updatedAt?: string;
  seasonId: string;
  date: string;
  type: "INTERNAL" | "EXTERNAL";
  internalFormat?: "THREE_TEAM" | "FOUR_TEAM";
  rawText?: string | null;
  parseStatus: "PENDING" | "PARSED" | "CONFIRMED" | "FAILED";
  season?: Season;
  trialPlayers?: TrialPlayer[];
  assignments?: {
    id: string;
    teamColor: "RED" | "GREEN" | "BLUE" | "WHITE" | "EXTERNAL";
    playerId: string;
    role: "PLAYER" | "GOALKEEPER";
    isCaptain: boolean;
    pointsEligible?: boolean;
    player?: Player;
  }[];
  parseResults?: {
    id: string;
    parsedJson: unknown;
    status: string;
    modelName: string;
    createdAt: string;
  }[];
};

export type PlayerStats = PlayerSeasonStats & {
  jerseyNumber?: number | null;
  avatarUrl?: string | null;
};

export type ScoringLeader = Pick<PlayerStats,
  "playerId" | "name" | "totalGoals" | "totalAssists" | "totalAppearances" | "internalSeasonPoints"
>;

export type PlayerStatAdjustment = {
  id: string;
  playerId: string;
  seasonId: string;
  metric: StatAdjustmentMetric;
  operation: StatAdjustmentOperation;
  value: number;
  reason: string;
  createdAt: string;
  season?: Season;
};

export type AdjustmentPreview = {
  seasonId: string;
  stats: PlayerStats;
  history: PlayerStatAdjustment[];
};

export type TeamPhoto = {
  id: string;
  imageUrl: string;
  caption?: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TeamSetting = {
  logoUrl?: string | null;
  coverUrl?: string | null;
  coverPhotoId?: string | null;
};

export const AI_AVAILABILITY_EVENT = "football:ai-availability";

export type AiAvailabilityEventDetail = {
  available: boolean;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly matchDayVersion?: string;

  constructor(message: string, status: number, code?: string, matchDayVersion?: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.matchDayVersion = matchDayVersion;
  }
}

function reportAiAvailability(available: boolean) {
  if (typeof window === "undefined") return;

  window.dispatchEvent(
    new CustomEvent<AiAvailabilityEventDetail>(AI_AVAILABILITY_EVENT, {
      detail: { available }
    })
  );
}

export function getRequestErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function defaultHttpErrorMessage(status: number, url: string) {
  if (status === 504) {
    return /\/api\/matchdays\/[^/?#]+\/parse(?:[?#]|$)/.test(url)
      ? "服务器等待 DeepSeek 响应超时。比赛信息已经保存，请点击“重新解析”再次尝试。"
      : "服务器等待 DeepSeek 响应超时，请稍后重试。";
  }
  if (status === 502) return "上游服务响应异常，请稍后重试。";
  if (status === 503) return "服务暂时不可用，请稍后重试。";
  return `请求失败：${status}`;
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch (error) {
    if (init?.signal?.aborted || !(error instanceof TypeError)) throw error;
    const read = ["GET", "HEAD"].includes(init?.method?.toUpperCase() ?? "GET");
    throw new ApiRequestError(
      read ? "连接失败，请检查网络后重试" : "网络连接中断，未收到操作结果，请先核对最新数据再重试",
      0, "NETWORK_ERROR"
    );
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let message: string | undefined;
    let code: string | undefined;

    if (text) {
      try {
        const parsed = JSON.parse(text) as { message?: string; code?: string };
        message = parsed.message;
        code = parsed.code;
      } catch {
        const looksLikeHtml = /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(text);
        if (!looksLikeHtml && text.length <= 300) message = text;
      }
    }

    throw new ApiRequestError(
      message ?? defaultHttpErrorMessage(response.status, url),
      response.status,
      code,
      response.headers?.get("X-Match-Day-Version") ?? undefined
    );
  }
  if (response.status === 204) return undefined as T;
  const data = (await response.json()) as T;

  if (
    data &&
    typeof data === "object" &&
    "usedFallback" in data &&
    typeof data.usedFallback === "boolean"
  ) {
    reportAiAvailability(!data.usedFallback);
  }

  return data;
}
