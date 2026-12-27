import { useState } from "react";
import Image from "next/image";
import type { Player } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";

export function PlayerAvatar({ player, large }: { player: Player; large?: boolean }) {
  const src = getDisplayImageUrl(player.avatarUrl, large ? "portrait" : "avatar");
  const [broken, setBroken] = useState<string>();
  return (
    <span className={"admin-player-avatar" + (large ? " admin-player-avatar-large" : "")} aria-hidden>
      {src && broken !== src ? <Image unoptimized width={large ? 64 : 38} height={large ? 64 : 38}
        src={src} alt="" onError={() => setBroken(src)} />
        : Array.from(player.name.trim()).slice(0, 2).join("") || "球"}
    </span>
  );
}
