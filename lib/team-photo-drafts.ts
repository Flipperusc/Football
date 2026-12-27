import type { TeamPhoto } from "./client-types";

export type PhotoDraft = {
  version: string;
  caption: string;
  sortOrder: number;
  isActive: boolean;
};
export type PhotoDrafts = Record<string, PhotoDraft>;

export function photoFields(photo: TeamPhoto): PhotoDraft {
  return {
    version: photo.updatedAt, caption: photo.caption ?? "", sortOrder: photo.sortOrder, isActive: photo.isActive
  };
}

export function discardPhotoDrafts(drafts: PhotoDrafts, ids: string[]) {
  const remaining = { ...drafts };
  for (const id of ids) delete remaining[id];
  return remaining;
}

export function editPhotoDraft(drafts: PhotoDrafts, photo: TeamPhoto, change: Partial<PhotoDraft>) {
  const original = photoFields(photo);
  const next = { ...(drafts[photo.id] ?? original), ...change };
  if (next.caption === original.caption && next.sortOrder === original.sortOrder && next.isActive === original.isActive) {
    return discardPhotoDrafts(drafts, [photo.id]);
  }
  return { ...drafts, [photo.id]: next };
}

// Only saved order changes should move a row. Keep other edits attached to IDs.
export function mergePhotos(photos: TeamPhoto[], saved: TeamPhoto[]) {
  const indexed = new Map(photos.map((photo) => [photo.id, photo]));
  for (const photo of saved) indexed.set(photo.id, photo);
  return [...indexed.values()].sort((a, b) =>
    a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
  );
}
