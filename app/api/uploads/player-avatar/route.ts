import { uploadAdminImage } from "@/lib/server/admin-image-upload";

export const runtime = "nodejs";

export function POST(request: Request) {
  return uploadAdminImage(request, "player-avatar");
}
