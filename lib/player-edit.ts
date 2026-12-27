import type { Player } from "./client-types";
import { normalizeImageUrl } from "./image-url";

export type PlayerFormValues = {
  name: string;
  jerseyNumber?: number;
  jerseyName?: string;
  omitJerseyName?: boolean;
  position?: string;
  avatarUrl?: string;
  status: Player["status"];
  aliasesText?: string;
};

export function playerFormValues(player?: Player): PlayerFormValues {
  if (!player) return { name: "", status: "ACTIVE" };
  return {
    name: player.name,
    jerseyNumber: player.jerseyNumber ?? undefined,
    jerseyName: player.jerseyName || undefined,
    omitJerseyName: player.jerseyName === "",
    position: player.position ?? undefined,
    avatarUrl: player.avatarUrl ?? undefined,
    status: player.status
  };
}

export function playerFields(values: PlayerFormValues) {
  return {
    name: values.name.trim(),
    jerseyNumber: values.jerseyNumber ?? null,
    jerseyName: values.omitJerseyName ? "" : values.jerseyName?.trim() || null,
    position: values.position?.trim() || null,
    avatarUrl: normalizeImageUrl(values.avatarUrl) || null,
    status: values.status
  };
}

type Fields = ReturnType<typeof playerFields>;
type Field = keyof Fields;
const labels: Record<Field, string> = {
  name: "姓名", jerseyNumber: "号码", jerseyName: "印名", position: "位置", avatarUrl: "头像", status: "状态"
};

export function changedPlayerFields(base: Player, next: Fields): Partial<Fields> {
  const initial = playerFields(playerFormValues(base));
  return Object.fromEntries(Object.entries(next).filter(([field, value]) => initial[field as Field] !== value));
}

function valueLabel(field: Field, value: Fields[Field]) {
  if (field === "status") return value === "ACTIVE" ? "活跃" : "停用";
  if (field === "avatarUrl") return value ? "已更新" : "已移除";
  if (field === "jerseyName") return value === "" ? "只印号码" : value ?? "沿用姓名";
  return value ?? "未填写";
}

export function playerChangeSummary(base: Player, latest: Player) {
  const changed = changedPlayerFields(base, playerFields(playerFormValues(latest)));
  return (Object.keys(changed) as Field[]).map((key) => `${labels[key]}（${valueLabel(key, changed[key] ?? null)}）`).join("、");
}
