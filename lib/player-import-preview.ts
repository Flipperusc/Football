import type { Player } from "./client-types";

export type ImportCandidate = {
  name: string;
  exists: boolean;
  existingName?: string | null;
};

export type EditableCandidate = ImportCandidate & { key: number; recognizedName: string };
export type ImportReceipt = { createdCount: number; skipped: { name: string; reason: string }[] };

export function occupiedPlayerNames(players: readonly Player[]) {
  const owners = new Map<string, string>();
  for (const player of players) {
    owners.set(player.name.trim(), player.name);
    for (const { alias } of player.aliases ?? []) owners.set(alias.trim(), player.name);
  }
  return owners;
}

export function previewImport(rows: readonly EditableCandidate[], owners: ReadonlyMap<string, string>) {
  const seen = new Set<string>();
  const names: string[] = [];
  const preview = rows.map((row) => {
    const name = row.name.trim();
    if (!name) return { ...row, skip: "姓名为空" };
    // Keep the recognizer's existing-player hint only for its original text.
    // A hand-corrected name follows the bulk endpoint's exact comparison.
    const recognized = row.exists && name === row.recognizedName;
    const owner = owners.get(name) ?? (recognized ? row.existingName || name : undefined);
    if (owner) return { ...row, skip: owner === name ? "已存在" : "已属于 " + owner };
    if (seen.has(name)) return { ...row, skip: "名单中重复" };
    seen.add(name);
    names.push(name);
    return { ...row, skip: null };
  });
  return { preview, names };
}
