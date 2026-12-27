"use client";

import { createContext, useState } from "react";
import Image from "next/image";
import { getDisplayImageUrl } from "@/lib/image-url";
import Link from "next/link";
import { Shirt } from "lucide-react";
import { internalTeamLabels, type InternalTeamColor } from "@/lib/internal-match";

export const UpdateClubLogo = createContext<(url: string | null) => void>(() => {});

export function ClubIdentity({ logoUrl }: { logoUrl?: string | null }) {
  const [broken, setBroken] = useState<string>();
  const src = getDisplayImageUrl(logoUrl, "logo");
  return (
    <Link href="/" className="club-brand" aria-label="灵眸GPU 首页">
      <Image unoptimized loading="eager" width={38} height={38} src={src && src !== broken ? src : "/icon.svg"}
        style={{ objectFit: "contain" }} alt="" onError={() => setBroken(src)} />
      <span><strong>灵眸GPU</strong><small>FOOTBALL CLUB</small></span>
    </Link>
  );
}

export function TeamKit({ team }: { team: InternalTeamColor }) {
  return (
    <span className="team-kit" data-team={team}>
      <Shirt size={19} strokeWidth={1.6} aria-hidden />
      {internalTeamLabels[team]}
    </span>
  );
}
