"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Player } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";

const avatarPalettes = [
  ["#dbebff", "#173f9e"], ["#e2e6fd", "#343d93"], ["#d2f2f7", "#075d76"], ["#dce5f0", "#294566"]
];

function avatarStyle(name: string): CSSProperties {
  const hash = Array.from(name).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const palette = avatarPalettes[hash % avatarPalettes.length];
  return { backgroundColor: palette[0], color: palette[1] };
}
function avatarLabel(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "球员";
  const words = trimmed.split(/\s+/);
  if (words.length > 1) return words.slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  return Array.from(trimmed).slice(0, 2).join("");
}

function useNearViewport<T extends HTMLElement>(priority = false) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (priority || seen || !ref.current) return;
    if (!window.IntersectionObserver) {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setSeen(true);
    }, { rootMargin: "120px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [priority, seen]);
  return { ref, ready: priority || seen };
}

export function PublicPlayerAvatar({ player, className, showJersey, priority }: {
  player: Pick<Player, "name" | "avatarUrl" | "jerseyNumber">;
  className: string;
  showJersey?: boolean;
  priority?: boolean;
}) {
  const { ref, ready } = useNearViewport<HTMLSpanElement>(priority);
  const src = getDisplayImageUrl(player.avatarUrl, showJersey ? "portrait" : "avatar");
  const [failedSrc, setFailedSrc] = useState("");
  return (
    <span ref={ref} className={className} style={avatarStyle(player.name)}>
      {ready && src && src !== failedSrc
        ? <img src={src} alt="" {...{ fetchpriority: priority ? "high" : "auto" }} onError={() => setFailedSrc(src)} />
        : <span aria-hidden="true">{avatarLabel(player.name)}</span>}
      {showJersey && player.jerseyNumber ? <small className="public-jersey">#{player.jerseyNumber}</small> : null}
    </span>
  );
}
