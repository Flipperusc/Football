import { z } from "zod";
import { isAllowedStoredImageUrl, normalizeImageUrl } from "@/lib/image-url";
import { invalidSeasonRange, isSeasonRangeValid } from "@/lib/season-dates";

export const playerStatusSchema = z.enum(["ACTIVE", "INACTIVE"]);
export const aliasTypeSchema = z.enum(["NICKNAME", "TYPO", "SHORT_NAME", "MANUAL"]);
export const seasonStatusSchema = z.enum(["ACTIVE", "ENDED"]);
export const matchTypeSchema = z.enum(["INTERNAL", "EXTERNAL"]);
export const internalFormatSchema = z.enum(["THREE_TEAM", "FOUR_TEAM"]);
export const parseStatusSchema = z.enum(["PENDING", "PARSED", "CONFIRMED", "FAILED"]);
export const adminMatchQuerySchema = z.object({
  seasonId: z.string().trim().min(1).max(128).optional(),
  format: internalFormatSchema.or(z.literal("EXTERNAL")).optional(),
  status: parseStatusSchema.or(z.literal("OPEN")).optional(),
  date: z.string().date().optional(),
  page: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).default("1")
}).strict();
export const recordVersionSchema = z.string().datetime().optional();
export const teamColorSchema = z.enum(["RED", "GREEN", "BLUE", "WHITE", "EXTERNAL"]);
export const assignmentRoleSchema = z.enum(["PLAYER", "GOALKEEPER"]);
export const statAdjustmentMetricSchema = z.enum([
  "INTERNAL_GOALS",
  "INTERNAL_ASSISTS",
  "INTERNAL_APPEARANCES",
  "INTERNAL_SEASON_POINTS",
  "EXTERNAL_GOALS",
  "EXTERNAL_ASSISTS",
  "EXTERNAL_APPEARANCES"
]);
export const statAdjustmentOperationSchema = z.enum(["SET", "ADJUST"]);

export const playerCreateSchema = z.object({
  name: z.string().trim().min(1),
  jerseyNumber: z.number().int().positive().optional().nullable(),
  jerseyName: z.string().trim().max(32, "球衣印名最多 32 个字符").nullish(),
  position: z.string().trim().optional().nullable(),
  avatarUrl: z.string().trim().max(2000).optional().nullable(),
  status: playerStatusSchema.default("ACTIVE"),
  aliases: z
    .array(
      z.object({
        alias: z.string().trim().min(1),
        aliasType: aliasTypeSchema.default("MANUAL")
      })
    )
    .optional()
});

export const playerUpdateSchema = playerCreateSchema.omit({ aliases: true }).partial().extend({
  version: recordVersionSchema
});

export const playerListParseRequestSchema = z.object({
  rawText: z.string().min(1)
});

export const playerBulkCreateSchema = z.object({
  players: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        jerseyNumber: z.number().int().positive().optional().nullable(),
        position: z.string().trim().optional().nullable(),
        avatarUrl: z.string().trim().max(2000).optional().nullable(),
        status: playerStatusSchema.default("ACTIVE"),
        aliases: z
          .array(
            z.object({
              alias: z.string().trim().min(1),
              aliasType: aliasTypeSchema.default("MANUAL")
            })
          )
          .optional()
      })
    )
    .min(1)
});

export const aliasCreateSchema = z.object({
  alias: z.string().trim().min(1),
  aliasType: aliasTypeSchema.default("MANUAL")
});

export const playerStatAdjustmentCreateSchema = z.object({
  seasonId: z.string().min(1).max(128),
  metric: statAdjustmentMetricSchema,
  operation: statAdjustmentOperationSchema.default("ADJUST"),
  value: z.number().int().min(-2147483648).max(2147483647),
  expectedValue: z.number().int().optional(),
  reason: z.string().trim().min(1).max(500)
});

const storedImageUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .transform((value) => normalizeImageUrl(value))
  .refine((value) => isAllowedStoredImageUrl(value), "Invalid image URL");

const photoCaption = z.string().trim().max(100).nullable();
const photoOrder = z.number().int().min(-2147483648).max(2147483647);
export const teamPhotoCreateSchema = z.object({
  imageUrl: storedImageUrlSchema,
  caption: photoCaption.optional(),
  sortOrder: photoOrder.default(0),
  isActive: z.boolean().default(true)
});

export const teamPhotoUpdateSchema = teamPhotoCreateSchema.partial().extend({ version: recordVersionSchema });
export const teamPhotoBatchSchema = z.object({
  updates: z.array(z.object({
    id: z.string().min(1).max(128),
    version: z.string().datetime(),
    caption: photoCaption,
    sortOrder: photoOrder,
    isActive: z.boolean()
  }).strict()).min(1).refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length)
});

// A logo edit must not reset the cover, and vice versa. Two nulls restore automatic selection.
export const teamSettingUpdateSchema = z.union([
  z.object({ logoUrl: storedImageUrlSchema.nullable() }).strict(),
  z.object({
    coverPhotoId: z.string().trim().min(1).max(128).nullable(),
    coverUrl: z.string().regex(/^\/uploads\/team-photos\/[\w-]+\.(?:jpg|png|webp|gif)$/).max(255).nullable()
  }).strict().refine(({ coverPhotoId, coverUrl }) => !(coverPhotoId && coverUrl))
]);

const seasonDate = z.union([
  z.string().date(), z.string().datetime({ offset: true }), z.number(), z.date()
]).pipe(z.coerce.date());

const seasonFields = z.object({
  name: z.string().trim().min(1),
  startDate: seasonDate,
  endDate: seasonDate,
  status: seasonStatusSchema.default("ACTIVE")
});

const rangeIssue = { message: invalidSeasonRange, path: ["endDate"] };
export const seasonCreateSchema = seasonFields.refine(isSeasonRangeValid, rangeIssue);
export const seasonUpdateSchema = seasonFields.partial()
  .extend({ version: recordVersionSchema })
  .refine(isSeasonRangeValid, rangeIssue);

const recordCount = z.string().regex(/^\d{1,10}$/).transform(Number);
export const seasonDeleteCheckSchema = z.object({
  version: z.string().datetime(),
  matches: recordCount,
  adjustments: recordCount
}).strict();

export const participantCorrectionsSchema = z.array(z.object({
  rawName: z.string().trim().min(1).max(100), playerId: z.string().min(1)
})).max(200).refine((rows) => new Set(rows.map((row) => row.rawName.replace(/\s+/g, "").toLowerCase())).size === rows.length, "同一原始名字只能有一项身份纠正");

export const trialPlayerInputSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  confirmed: z.boolean().default(false)
});
export const trialPlayersInputSchema = z.array(trialPlayerInputSchema).max(100).refine(
  (rows) => new Set(rows.map((row) => row.id)).size === rows.length, "试训身份不能重复"
);

export const resolveTrialSchema = z.object({
  trialId: z.string().uuid(),
  trialPlayers: trialPlayersInputSchema,
  name: z.string().trim().min(1).max(100).optional(),
  playerId: z.string().min(1).optional(),
  matchDayId: z.string().min(1).optional(),
  matchDayVersion: recordVersionSchema,
  parsedJson: z.unknown().optional(),
  participantCorrections: participantCorrectionsSchema.default([])
}).refine((body) => Boolean(body.name) !== Boolean(body.playerId), "请选择创建正式姓名或匹配已有球员")
  .refine((body) => !body.matchDayId || Boolean(body.matchDayVersion), "请重新加载比赛后处理身份")
  .refine((body) => body.trialPlayers.some((trial) => trial.id === body.trialId), "试训身份不在当前待处理名单中");

export const teamAssignmentInputSchema = z.object({
  teamColor: teamColorSchema,
  playerId: z.string().min(1),
  role: assignmentRoleSchema.default("PLAYER"),
  isCaptain: z.boolean().default(false),
  // Retained for old clients; disabling matchday points is no longer supported.
  pointsEligible: z.boolean().optional().transform(() => true)
});

export const matchDayCreateSchema = z.object({
  seasonId: z.string().min(1),
  date: z.coerce.date(),
  type: matchTypeSchema,
  internalFormat: internalFormatSchema.default("THREE_TEAM"),
  rawText: z.string().optional().nullable(),
  participantCorrections: participantCorrectionsSchema.default([]),
  trialPlayers: trialPlayersInputSchema.default([]),
  assignments: z.array(teamAssignmentInputSchema).default([])
});

export const matchDayUpdateSchema = z.object({
  matchDayVersion: recordVersionSchema,
  seasonId: z.string().min(1).optional(),
  date: z.coerce.date().optional(),
  rawText: z.string().optional().nullable(),
  parseStatus: parseStatusSchema.optional(),
  participantCorrections: participantCorrectionsSchema.optional(),
  trialPlayers: trialPlayersInputSchema.optional(),
  assignments: z.array(teamAssignmentInputSchema).optional()
});

export const parseRequestSchema = z.object({
  matchDayVersion: recordVersionSchema,
  rawText: z.string().refine((value) => value.trim().length > 0, "请填写赛后文本"),
  matchType: matchTypeSchema,
  internalFormat: internalFormatSchema.optional(),
  teamAssignments: z.array(teamAssignmentInputSchema).default([])
});

export const rosterParseRequestSchema = z.object({
  rawText: z.string().min(1),
  matchType: matchTypeSchema,
  internalFormat: internalFormatSchema.default("THREE_TEAM")
});

export const confirmRequestSchema = z.object({
  parsedJson: z.unknown(),
  trialPlayers: trialPlayersInputSchema.optional(),
  eventConfirmationToken: z.string().max(256).optional(),
  matchDayVersion: recordVersionSchema,
  teamAssignments: z.array(teamAssignmentInputSchema).optional(),
  manualTeamRanks: z
    .array(
      z.object({
        teamColor: z.enum(["RED", "GREEN", "BLUE", "WHITE"]),
        rank: z.number().int().min(1).max(4)
      })
    )
    .min(1)
    .max(4)
    .superRefine((rows, context) => {
      if (new Set(rows.map((row) => row.teamColor)).size !== rows.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "每支队伍只能设置一次排名"
        });
      }
      if (new Set(rows.map((row) => row.rank)).size !== rows.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "名次不能重复"
        });
      }
    })
    .optional(),
  saveAliases: z
    .array(
      z.object({
        playerId: z.string().min(1),
        rawName: z.string().trim().min(1),
        aliasType: aliasTypeSchema.default("MANUAL")
      })
    )
    .default([])
});
