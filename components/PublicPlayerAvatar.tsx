"use client";

import { useCallback, useState, type CSSProperties } from "react";
import Image from "next/image";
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

// A single viewport observer serves the whole roster and all leaderboards.
const waiting = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

function useNearViewport<T extends HTMLElement>(priority = false) {
  const [seen, setSeen] = useState(false);
  const ref = useCallback((element: T | null) => {
    if (priority || seen || !element) return;
    if (!window.IntersectionObserver) {
      setSeen(true);
      return;
    }
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) waiting.get(entry.target)?.();
      }
    }, { rootMargin: "120px 0px" });
    waiting.set(element, () => setSeen(true));
    observer.observe(element);
    return () => {
      observer?.unobserve(element);
      waiting.delete(element);
    };
  }, [priority, seen]);
  return { ref, ready: priority || seen };
}

export function PublicPlayerAvatar({ player, className, showJersey, priority }: {
  player: Pick<Player, "name" | "avatarUrl" | "jerseyNumber">;
  className: string;
  showJersey?: boolean;
  priority?: boolean;
}) {
  const src = getDisplayImageUrl(player.avatarUrl, showJersey ? "portrait" : "avatar");
  const { ref, ready } = useNearViewport<HTMLSpanElement>(priority || !src);
  const [failedSrc, setFailedSrc] = useState("");
  return (
    <span ref={ref} className={className} style={avatarStyle(player.name)}>
      {ready && src && src !== failedSrc
        ? <Image unoptimized width={showJersey ? 200 : 96} height={showJersey ? 200 : 96} src={src}
            alt="" loading="eager" fetchPriority={priority ? "high" : "auto"} onError={() => setFailedSrc(src)} />
        : <span aria-hidden="true">{avatarLabel(player.name)}</span>}
      {showJersey && player.jerseyNumber ? <small className="public-jersey">#{player.jerseyNumber}</small> : null}
    </span>
  );
}
