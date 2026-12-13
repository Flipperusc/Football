"use client";

import type { CSSProperties, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, AutoComplete, Button, Drawer, Dropdown, Empty, Form, Input, Modal, Segmented, Select, Skeleton, Tag } from "antd";
import {
  Activity, ArrowRight, CalendarCheck2, CalendarDays, ChartNoAxesColumn, ChevronDown, ChevronRight, ChevronUp, CircleHelp, Handshake, Images,
  LockKeyhole, Medal, Menu, RefreshCw, Search, Shield, Shirt, Target, TrendingUp, Trophy, UsersRound
} from "lucide-react";
import { RankingRulesModal } from "@/components/RankingRulesModal";
import type { Player, PlayerStats, Season, TeamPhoto, TeamSetting } from "@/lib/client-types";
import { requestJson } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";
import { getRankingRule } from "@/lib/ranking-rules";
import type { PlayerActivity } from "@/lib/stats/player-activity";
import {
  AVERAGE_RANKING_MIN_APPEARANCES,
  filterAverageRankingCandidates,
  getAverageRankingScope
} from "@/lib/stats/ranking-eligibility";
import {
  getInternalMatchLabel,
  normalizeInternalFormat,
  type InternalFormat,
  type InternalTeamColor
} from "@/lib/internal-match";

type LoginValues = { username: string; password: string };
type TeamResultSummary = {
  teamColor: InternalTeamColor;
  matchPoints: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  rank?: number | null;
};
type PublicMatchDaySummary = {
  id: string;
  date: string;
  type: "INTERNAL" | "EXTERNAL";
  internalFormat?: InternalFormat;
  confirmedAt?: string | null;
  goalCount: number;
  playerCount: number;
  teamResults: TeamResultSummary[];
};
type PublicOverview = {
  seasons: Season[];
  selectedSeasonId?: string;
  players: Player[];
  photos: TeamPhoto[];
  settings: TeamSetting;
  stats: PlayerStats[];
  activities: PlayerActivity[];
  matches: PublicMatchDaySummary[];
};
type RankingScope = "all" | "internal" | "external";
type RankingDefinition = {
  key: string;
  title: string;
  description: string;
  icon: ReactNode;
  rows: PlayerStats[];
  metricLabel: string;
  formatter?: (value: number) => string;
  valueGetter: (row: PlayerStats) => number;
  emptyText?: string;
};

const TEAM_NAME = "灵眸GPU";
const ROSTER_PREVIEW_COUNT = 12;
const navigation = [
  { href: "#rankings", label: "赛季榜单" },
  { href: "#latest", label: "最近比赛" },
  { href: "#gallery", label: "球队风采" },
  { href: "#players", label: "球员阵容" }
];
const avatarPalettes = [
  ["#dbebff", "#173f9e"], ["#e2e6fd", "#343d93"], ["#d2f2f7", "#075d76"], ["#dce5f0", "#294566"]
];
const teamLabels: Record<TeamResultSummary["teamColor"], string> = {
  RED: "红队", GREEN: "绿队", BLUE: "蓝队", WHITE: "白队"
};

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
function formatRate(value?: number) {
  return (value ?? 0).toFixed(2);
}
function formatMatchDate(value: string) {
  const date = new Date(value);
  return date.toLocaleDateString("zh-CN", { month: "long", day: "numeric" }) + " " +
    date.toLocaleDateString("zh-CN", { weekday: "short" });
}
function ClubMark({ logoUrl }: { logoUrl: string }) {
  const [brokenLogo, setBrokenLogo] = useState("");
  return (
    <span className="club-mark" aria-hidden="true">
      {logoUrl && brokenLogo !== logoUrl
        ? <img src={logoUrl} alt="" onError={() => setBrokenLogo(logoUrl)} />
        : <Trophy size={28} />}
    </span>
  );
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

function PlayerAvatar({ player, className, showJersey, priority }: {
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

function matchesPlayer(player: Player, keyword: string) {
  return [player.name, player.position, player.jerseyNumber]
    .some((value) => value != null && String(value).toLocaleLowerCase("zh-CN").includes(keyword));
}

function PlayerLookup({ players, onOpenPlayer }: {
  players: Player[];
  onOpenPlayer: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const keyword = query.trim().toLocaleLowerCase("zh-CN");
  const options = keyword ? players.filter((player) => matchesPlayer(player, keyword)).map((player) => ({
    value: player.id,
    label: (
      <span className="club-lookup-item">
        <PlayerAvatar player={player} className="public-mini-avatar" />
        <strong>{player.name}</strong>
        <span>{[player.jerseyNumber ? "#" + player.jerseyNumber : "", player.position, player.status === "INACTIVE" ? "停用" : ""].filter(Boolean).join(" · ")}</span>
      </span>
    )
  })) : [];

  return (
    <AutoComplete
      className="club-lookup"
      popupClassName="club-lookup-menu"
      value={query}
      options={options}
      onChange={setQuery}
      onSelect={(id) => {
        setQuery("");
        // Let AutoComplete restore input focus before the drawer takes focus.
        window.setTimeout(() => onOpenPlayer(id), 0);
      }}
      filterOption={false}
      virtual={false}
      notFoundContent={keyword ? "没有匹配的球员，试试其他姓名、号码或位置" : null}
    >
      <Input
        aria-label="查找球员"
        prefix={<Search size={19} />}
        placeholder="搜索球员姓名、号码或位置"
        allowClear
        autoComplete="off"
      />
    </AutoComplete>
  );
}

function safeAverage(total: number, appearances: number) {
  return appearances > 0 ? total / appearances : 0;
}
function rankBy(rows: PlayerStats[], valueGetter: (row: PlayerStats) => number) {
  return [...rows].filter((row) => valueGetter(row) > 0).sort((a, b) => {
    const valueDiff = valueGetter(b) - valueGetter(a);
    if (valueDiff !== 0) return valueDiff;
    const appearanceDiff = b.totalAppearances - a.totalAppearances;
    if (appearanceDiff !== 0) return appearanceDiff;
    return a.name.localeCompare(b.name, "zh-CN");
  });
}

function rankGoalkeeperRows(rows: PlayerStats[]) {
  return [...rows]
    .filter((row) => row.position?.trim() === "门将")
    .sort(
      (a, b) =>
        b.internalSeasonPoints - a.internalSeasonPoints ||
        b.internalAppearances - a.internalAppearances ||
        a.name.localeCompare(b.name, "zh-CN")
    );
}

function RankingBoard({
  definition, scope, expanded, onToggleExpanded, onOpenPlayer
}: {
  definition: RankingDefinition;
  scope: RankingScope;
  expanded: boolean;
  onToggleExpanded: () => void;
  onOpenPlayer: (playerId: string) => void;
}) {
  const { rows, valueGetter, metricLabel, formatter = String } = definition;
  if (!rows.length) {
    return <div className="public-ranking-board public-ranking-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={definition.emptyText ?? "本赛季暂无该项数据"} /></div>;
  }
  const leadingValue = valueGetter(rows[0]);
  return (
    <div className="public-ranking-board">
      <ol className="public-ranking-list" aria-label={definition.title}>
        {(expanded ? rows : rows.slice(0, 10)).map((row, index) => {
          const value = valueGetter(row);
          const appearances = scope === "internal" ? row.internalAppearances : scope === "external" ? row.externalAppearances : row.totalAppearances;
          return (
            <li key={row.playerId}>
              <button className="public-ranking-row" type="button" onClick={() => onOpenPlayer(row.playerId)}>
                <span className="public-rank-index">{index + 1}</span>
                <PlayerAvatar player={row} className="public-mini-avatar" priority={index < 3} />
                <strong className="public-rank-name">{row.name}</strong>
                <span className="public-rank-context">
                  {metricLabel === "场" ? row.position : "出勤 " + appearances + " 场"}
                </span>
                <span className="public-rank-track" aria-hidden="true">
                  <span style={{ width: (leadingValue > 0 ? Math.max(0, value) / leadingValue * 100 : 0) + "%" }} />
                </span>
                <span className="public-rank-value">{formatter(value)}<small>{metricLabel}</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
      {rows.length > 10 ? (
        <button type="button" className="public-ranking-more" onClick={onToggleExpanded} aria-expanded={expanded}>
          {expanded ? "收起榜单" : "查看全部 " + rows.length + " 人"}
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      ) : null}
    </div>
  );
}

function LatestMatch({ match }: { match?: PublicMatchDaySummary }) {
  return (
    <section className="club-panel club-latest" id="latest">
      <h2><CalendarDays />最近比赛</h2>
      {match ? (
        <>
          <div className="club-match-meta">
            <time dateTime={match.date.slice(0, 10)}>{formatMatchDate(match.date)}</time>
            <span>{match.type === "INTERNAL" ? getInternalMatchLabel(normalizeInternalFormat(match.internalFormat)) : "队外赛"}</span>
          </div>
          {match.type === "INTERNAL" ? (
            <>
              <ol className="club-results">
                {[...match.teamResults].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map((result) => (
                  <li key={result.teamColor} className={"kit-" + result.teamColor.toLowerCase()}>
                    <Shirt size={38} strokeWidth={1.4} aria-hidden="true" />
                    <span>{teamLabels[result.teamColor]}</span>
                    <strong>{result.matchPoints}<small>分</small></strong>
                    {result.rank ? <span>第 {result.rank} 名</span> : null}
                  </li>
                ))}
              </ol>
              <Link className="club-match-link" href={"/matchdays/" + match.id + "/share"}>
                查看赛后战报 <ArrowRight size={17} />
              </Link>
            </>
          ) : (
            <div className="club-external">
              <span><strong>{match.goalCount}</strong> 粒进球</span>
              <span><strong>{match.playerCount}</strong> 人出勤</span>
            </div>
          )}
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本赛季还没有已确认比赛" />}
    </section>
  );
}

function GalleryImage({ photo, index, onImageError }: {
  photo: TeamPhoto;
  index: number;
  onImageError: (src: string) => void;
}) {
  const { ref, ready } = useNearViewport<HTMLImageElement>();
  return (
    <img ref={ref} src={ready ? getDisplayImageUrl(photo.imageUrl, "gallery") : undefined}
      alt={ready ? photo.caption ?? "球队风采 " + (index + 1) : ""}
      onError={() => onImageError(photo.imageUrl)} />
  );
}

function TeamGallery({ photos, onImageError }: { photos: TeamPhoto[]; onImageError: (src: string) => void }) {
  const [previewPhoto, setPreviewPhoto] = useState<TeamPhoto>();
  const visiblePhotos = photos.slice(0, 7);
  return (
    <>
      {photos.length ? (
        <div className="public-gallery-grid">
          {visiblePhotos.map((photo, index) => (
            <button className={"public-gallery-item " + (index === 0 ? "public-gallery-featured" : "")} key={photo.id} type="button" onClick={() => setPreviewPhoto(photo)}>
              <GalleryImage photo={photo} index={index} onImageError={onImageError} />
              {photo.caption || (index === visiblePhotos.length - 1 && photos.length > visiblePhotos.length) ? <span className="public-gallery-shade" /> : null}
              {photo.caption ? <strong>{photo.caption}</strong> : null}
              {index === visiblePhotos.length - 1 && photos.length > visiblePhotos.length ? <span className="public-gallery-more">+{photos.length - visiblePhotos.length}</span> : null}
            </button>
          ))}
        </div>
      ) : (
        <div className="public-gallery-empty"><Images size={34} /><strong>球队精彩瞬间正在整理</strong><span>比赛、训练和聚会照片会展示在这里</span></div>
      )}
      <Modal open={Boolean(previewPhoto)} footer={null} centered width={860} className="public-photo-modal" onCancel={() => setPreviewPhoto(undefined)} title={previewPhoto?.caption ?? "球队风采"}>
        {previewPhoto ? <img className="public-photo-preview" src={getDisplayImageUrl(previewPhoto.imageUrl)} alt={previewPhoto.caption ?? "球队风采"} /> : null}
      </Modal>
    </>
  );
}
export default function PublicTeamPage() {
  const router = useRouter();
  const { message } = App.useApp();
  const [overview, setOverview] = useState<PublicOverview>();
  const seasonId = overview?.selectedSeasonId;
  const [failedSeasonId, setFailedSeasonId] = useState<string>();
  const loadVersion = useRef(0);
  const [rankingScope, setRankingScope] = useState<RankingScope>("all");
  const [activeRankingKey, setActiveRankingKey] = useState("all-goals");
  const [rankingExpanded, setRankingExpanded] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [positionFilter, setPositionFilter] = useState("all");
  const [rosterMode, setRosterMode] = useState<"active" | "all">("active");
  const [rosterExpanded, setRosterExpanded] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState<Player>();
  const [loginOpen, setLoginOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [hiddenPhotos, setHiddenPhotos] = useState<string[]>([]);

  async function load(nextSeasonId?: string, initial = false) {
    const version = ++loadVersion.current;
    const params = new URLSearchParams(window.location.search);
    const querySeasonId = nextSeasonId ?? (initial ? params.get("season") ?? undefined : seasonId);
    setLoading(true);
    setLoadError(undefined);
    try {
      const query = querySeasonId ? "?seasonId=" + encodeURIComponent(querySeasonId) : "";
      const data = await requestJson<PublicOverview>("/api/public/overview" + query);
      if (version !== loadVersion.current) return;
      setOverview(data);
      setHiddenPhotos([]);
      if (initial) {
        const playerId = params.get("player");
        if (playerId) setSelectedPlayer(data.players.find((player) => player.id === playerId));
      } else {
        syncUrl(data.selectedSeasonId, selectedPlayer?.id);
      }
    } catch (error) {
      if (version !== loadVersion.current) return;
      setFailedSeasonId(querySeasonId);
      setLoadError(error instanceof Error ? error.message : "加载球队数据失败");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }

  async function login(values: LoginValues) {
    setLoginLoading(true);
    try {
      await requestJson<{ ok: boolean }>("/api/admin/login", {
        method: "POST",
        body: JSON.stringify(values)
      });
      message.success("登录成功");
      setLoginOpen(false);
      router.push("/admin");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "登录失败");
    } finally {
      setLoginLoading(false);
    }
  }

  useEffect(() => {
    void load(undefined, true);
    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("admin") === "login_required"
    ) setLoginOpen(true);
  }, []);

  const seasons = overview?.seasons ?? [];
  const players = overview?.players ?? [];
  const stats = overview?.stats ?? [];
  const activities = overview?.activities ?? [];
  const matchDays = overview?.matches ?? [];
  const teamPhotos = (overview?.photos ?? []).filter((photo) => !hiddenPhotos.includes(photo.imageUrl));
  function hideBrokenPhoto(src: string) {
    if (src) setHiddenPhotos((prev) => prev.includes(src) ? prev : [...prev, src]);
  }
  const teamLogoUrl = getDisplayImageUrl(overview?.settings.logoUrl, "logo");
  const currentSeason = seasons.find((season) => season.id === seasonId);
  const latestMatch = matchDays[0];

  const statsByPlayerId = useMemo(
    () => new Map(stats.map((item) => [item.playerId, item])),
    [stats]
  );

  const allPlayerCards = useMemo(
    () =>
      players
        .map((player) => ({ player, stats: statsByPlayerId.get(player.id) }))
        .sort((a, b) => {
          if (a.player.status !== b.player.status) return a.player.status === "ACTIVE" ? -1 : 1;
          const scoreA = (a.stats?.internalSeasonPoints ?? 0) + (a.stats?.totalGoals ?? 0);
          const scoreB = (b.stats?.internalSeasonPoints ?? 0) + (b.stats?.totalGoals ?? 0);
          if (scoreB !== scoreA) return scoreB - scoreA;
          return a.player.name.localeCompare(b.player.name, "zh-CN");
        }),
    [players, statsByPlayerId]
  );

  const positions = useMemo(
    () =>
      Array.from(
        new Set(players.map((player) => player.position?.trim()).filter(Boolean) as string[])
      ).sort((a, b) => a.localeCompare(b, "zh-CN")),
    [players]
  );

  const filteredPlayerCards = useMemo(() => {
    const keyword = playerSearch.trim().toLocaleLowerCase("zh-CN");
    return allPlayerCards.filter(({ player }) => {
      if (rosterMode === "active" && player.status !== "ACTIVE") return false;
      if (positionFilter !== "all" && player.position !== positionFilter) return false;
      if (!keyword) return true;
      return matchesPlayer(player, keyword);
    });
  }, [allPlayerCards, playerSearch, positionFilter, rosterMode]);

  const visiblePlayerCards =
    rosterExpanded || playerSearch.trim() || positionFilter !== "all"
      ? filteredPlayerCards
      : filteredPlayerCards.slice(0, ROSTER_PREVIEW_COUNT);

  const rankingDefinitions = useMemo<RankingDefinition[]>(() => {
    const make = (
      key: string,
      title: string,
      description: string,
      icon: ReactNode,
      valueGetter: (row: PlayerStats) => number,
      metricLabel: string,
      formatter?: (value: number) => string
    ): RankingDefinition => {
      const rule = getRankingRule(key);
      const averageScope = getAverageRankingScope(key);
      const candidates = averageScope ? filterAverageRankingCandidates(stats, averageScope) : stats;
      return {
        key,
        title: rule?.title ?? title,
        description: rule?.description ?? description,
        icon,
        rows: rankBy(candidates, valueGetter),
        valueGetter,
        metricLabel,
        formatter,
        emptyText: averageScope ? `暂无球员达到 ${AVERAGE_RANKING_MIN_APPEARANCES} 场出勤门槛` : undefined
      };
    };

    if (rankingScope === "all") {
      return [
        make("all-goals", "总射手榜", "队内赛与队外赛进球总和", <Target size={18} />, (row) => row.totalGoals, "球"),
        make("all-assists", "总助攻榜", "队内赛与队外赛助攻总和", <Handshake size={18} />, (row) => row.totalAssists, "助"),
        make("all-appearances", "总出勤榜", "全部已确认比赛出勤次数", <Activity size={18} />, (row) => row.totalAppearances, "场"),
        make("all-goals-rate", "场均进球", "总进球除以总出勤", <TrendingUp size={18} />, (row) => row.goalsPerAppearance, "球/场", formatRate)
      ];
    }
    if (rankingScope === "external") {
      return [
        make("external-goals", "队外射手榜", "队外赛进球统计", <Target size={18} />, (row) => row.externalGoals, "球"),
        make("external-assists", "队外助攻榜", "队外赛助攻统计", <Handshake size={18} />, (row) => row.externalAssists, "助"),
        make("external-appearances", "队外出勤榜", "队外赛出勤次数", <Activity size={18} />, (row) => row.externalAppearances, "场")
      ];
    }
    return [
      make("internal-points", "队内积分榜", "按队内赛名次获得的个人赛季积分", <Medal size={18} />, (row) => row.internalSeasonPoints, "分"),
      {
        key: "internal-goalkeepers",
        title: getRankingRule("internal-goalkeepers")?.title ?? "门将榜",
        description: getRankingRule("internal-goalkeepers")?.description ?? "按队内积分和出勤排序",
        icon: <Shield size={18} />,
        rows: rankGoalkeeperRows(stats),
        valueGetter: (row) => row.internalSeasonPoints,
        metricLabel: "分"
      },
      make("internal-goals", "队内射手榜", "队内赛进球统计", <Target size={18} />, (row) => row.internalGoals, "球"),
      make("internal-assists", "队内助攻榜", "队内赛助攻统计", <Handshake size={18} />, (row) => row.internalAssists, "助"),
      make("internal-appearances", "队内出勤榜", "队内赛阵容出勤次数", <Activity size={18} />, (row) => row.internalAppearances, "场"),
      make("best-defenders", "最佳后卫榜", "获得最佳后卫奖项次数", <Shield size={18} />, (row) => row.bestDefenderAwards, "次"),
      make("internal-points-rate", "场均积分", "队内积分除以队内出勤", <TrendingUp size={18} />, (row) => safeAverage(row.internalSeasonPoints, row.internalAppearances), "分/场", formatRate),
      make("internal-goals-rate", "队内场均进球", "队内进球除以队内出勤", <Trophy size={18} />, (row) => safeAverage(row.internalGoals, row.internalAppearances), "球/场", formatRate)
    ];
  }, [rankingScope, stats]);

  const activeRanking =
    rankingDefinitions.find((definition) => definition.key === activeRankingKey) ??
    rankingDefinitions[0];

  const summary = useMemo(
    () => ({
      players: players.filter((player) => player.status === "ACTIVE").length,
      confirmedMatchDays: matchDays.length,
      goals: stats.reduce((sum, item) => sum + item.totalGoals, 0),
      assists: stats.reduce((sum, item) => sum + item.totalAssists, 0)
    }),
    [matchDays, players, stats]
  );

  function selectRanking(key: string) {
    setActiveRankingKey(key);
    setRankingExpanded(false);
  }

  function syncUrl(nextSeasonId?: string, playerId?: string) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (nextSeasonId) url.searchParams.set("season", nextSeasonId);
    else url.searchParams.delete("season");
    if (playerId) url.searchParams.set("player", playerId);
    else url.searchParams.delete("player");
    url.searchParams.delete("admin");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  function openPlayer(playerId: string) {
    const player = players.find((item) => item.id === playerId);
    if (!player) return;
    setSelectedPlayer(player);
    syncUrl(seasonId, player.id);
  }

  function closePlayer() {
    setSelectedPlayer(undefined);
    syncUrl(seasonId);
  }

  function changeRankingScope(value: string | number) {
    const nextScope = value as RankingScope;
    setRankingScope(nextScope);
    selectRanking(
      nextScope === "all" ? "all-goals" : nextScope === "internal" ? "internal-points" : "external-goals"
    );
  }

  const selectedStats = selectedPlayer ? statsByPlayerId.get(selectedPlayer.id) : undefined;
  const selectedActivities = selectedPlayer
    ? activities.filter((activity) => activity.playerId === selectedPlayer.id).slice(0, 12)
    : [];
  return (
    <main className="public-page" id="top">
      <header className="public-topbar">
        <div className="club-container">
          <a className="club-brand" href="#top" aria-label={TEAM_NAME + " 首页"}>
            <ClubMark logoUrl={teamLogoUrl} />
            <span><strong>{TEAM_NAME}</strong><small>FOOTBALL CLUB</small></span>
          </a>
          <nav className="public-nav" aria-label="前台导航">
            {navigation.map(({ href, label }) => <a key={href} href={href}>{label}</a>)}
          </nav>
          <div className="club-header-actions">
            <label className="club-season">
              <CalendarDays size={17} aria-hidden="true" />
              <select
                value={seasonId ?? ""}
                onChange={(event) => void load(event.target.value)}
                aria-label="选择赛季"
                disabled={loading || !seasons.length}
              >
                {!seasons.length ? <option value="">选择赛季</option> : null}
                {seasons.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </label>
            <button className="public-admin-button" type="button" onClick={() => setLoginOpen(true)}>
              <Shield size={16} />后台
            </button>
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              menu={{
                items: [
                  ...navigation.map(({ href, label }) => ({ key: href, label: <a href={href}>{label}</a> })),
                  { type: "divider" },
                  { key: "admin", label: "后台", icon: <Shield size={16} />, onClick: () => setLoginOpen(true) }
                ],
                className: "club-mobile-menu"
              }}
            >
              <button className="club-menu" type="button" aria-label="打开导航"><Menu size={22} /></button>
            </Dropdown>
          </div>
        </div>
      </header>

      <div className="club-container">
        <section className="club-banner" aria-label="球队数据中心">
          {teamPhotos[0] ? (
            <picture style={{ display: "contents" }}>
              <source media="(max-width: 640px)" srcSet={getDisplayImageUrl(teamPhotos[0].imageUrl, "gallery")} />
              <img className="club-cover" {...{ fetchpriority: "high" }} src={getDisplayImageUrl(teamPhotos[0].imageUrl, "cover")}
                alt="" onError={() => hideBrokenPhoto(teamPhotos[0].imageUrl)} />
            </picture>
          ) : null}
          <h1>球队数据中心</h1>
          <PlayerLookup players={players} onOpenPlayer={openPlayer} />
        </section>

        {loadError ? (
          <div className="public-alert" role="alert">
            <span>{loadError}</span>
            <Button type="link" icon={<RefreshCw size={15} />} onClick={() => void load(failedSeasonId, !overview)}>重新加载</Button>
          </div>
        ) : null}

        {!overview ? (
          !loadError ? <div className="public-loading-shell"><Skeleton active paragraph={{ rows: 8 }} /></div> : null
        ) : (
          <>
            <div className="club-dashboard">
              <section className="club-panel club-rankings" id="rankings" aria-busy={loading}>
                <div className="club-ranking-controls">
                  <h2><Trophy />赛季榜单</h2>
                  <Segmented
                    value={rankingScope}
                    options={[
                      { label: "总数据", value: "all" },
                      { label: "队内赛", value: "internal" },
                      { label: "队外赛", value: "external" }
                    ]}
                    onChange={changeRankingScope}
                  />
                  <button className="public-rules-trigger" type="button" onClick={() => setRulesOpen(true)}>
                    <CircleHelp size={16} />规则
                  </button>
                </div>
                <div className="public-ranking-tabs" role="tablist" aria-label="选择榜单" key={rankingScope}>
                  {rankingDefinitions.map((definition, index) => (
                    <button
                      key={definition.key}
                      id={"tab-" + definition.key}
                      type="button"
                      role="tab"
                      title={definition.description}
                      aria-controls="ranking-panel"
                      aria-selected={definition.key === activeRanking.key}
                      tabIndex={definition.key === activeRanking.key ? 0 : -1}
                      onClick={() => selectRanking(definition.key)}
                      onKeyDown={(event) => {
                        const count = rankingDefinitions.length;
                        const next = {
                          ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1
                        }[event.key];
                        if (next === undefined) return;
                        event.preventDefault();
                        const key = rankingDefinitions[next].key;
                        selectRanking(key);
                        document.getElementById("tab-" + key)?.focus();
                      }}
                    >
                      {definition.icon}<span>{definition.title}</span>
                    </button>
                  ))}
                </div>
                <div role="tabpanel" id="ranking-panel" aria-labelledby={"tab-" + activeRanking.key}>
                  {!currentSeason ? <Empty description="还没有可展示的赛季数据" /> : (
                    <RankingBoard
                      definition={activeRanking}
                      scope={rankingScope}
                      expanded={rankingExpanded}
                      onToggleExpanded={() => setRankingExpanded((value) => !value)}
                      onOpenPlayer={openPlayer}
                    />
                  )}
                </div>
              </section>

              <aside className="club-sidebar">
                <LatestMatch match={latestMatch} />
                <section className="club-panel club-summary">
                  <h2><ChartNoAxesColumn />赛季概览</h2>
                  <dl>
                    <div><dt><UsersRound />活跃球员</dt><dd>{summary.players}</dd></div>
                    <div><dt><CalendarCheck2 />已确认比赛</dt><dd>{summary.confirmedMatchDays}</dd></div>
                    <div><dt><Target />赛季总进球</dt><dd>{summary.goals}</dd></div>
                    <div><dt><Handshake />赛季总助攻</dt><dd>{summary.assists}</dd></div>
                  </dl>
                </section>
              </aside>
            </div>

            <section className="public-section" id="gallery">
              <div className="public-section-heading">
                <div><h2>球队风采</h2><p>比赛、训练和聚会中的精彩瞬间。</p></div>
                <span className="public-section-count">{teamPhotos.length} 张照片</span>
              </div>
              <TeamGallery photos={teamPhotos} onImageError={hideBrokenPhoto} />
            </section>

            <section className="public-section" id="players">
              <div className="public-section-heading public-roster-heading">
                <div><h2>球员阵容</h2><p>搜索姓名、号码或位置，点击球员查看赛季表现。</p></div>
                <span className="public-section-count">{filteredPlayerCards.length} 名球员</span>
              </div>
              <div className="public-roster-toolbar">
                <Input prefix={<Search size={16} />} allowClear value={playerSearch} onChange={(event) => setPlayerSearch(event.target.value)} placeholder="搜索球员、号码或位置" aria-label="搜索球员" />
                <Select
                  value={positionFilter}
                  onChange={setPositionFilter}
                  options={[{ label: "全部位置", value: "all" }, ...positions.map((position) => ({ label: position, value: position }))]}
                  aria-label="按位置筛选球员"
                />
                <Segmented value={rosterMode} options={[{ label: "活跃", value: "active" }, { label: "全部", value: "all" }]} onChange={(value) => setRosterMode(value as "active" | "all")} />
              </div>

              {visiblePlayerCards.length ? (
                <div className="public-roster-grid">
                  {visiblePlayerCards.map(({ player, stats: playerStats }) => (
                    <button className="public-player-card" key={player.id} type="button" onClick={() => openPlayer(player.id)}>
                      <PlayerAvatar player={player} className="public-avatar" showJersey />
                      <strong>{player.name}</strong>
                      <span>{player.position ?? "球员"}</span>
                      <div className="public-player-metrics">
                        <span><b>{playerStats?.internalSeasonPoints ?? 0}</b>积分</span>
                        <span><b>{playerStats?.totalGoals ?? 0}</b>进球</span>
                        <span><b>{playerStats?.totalAssists ?? 0}</b>助攻</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="public-roster-empty"><Empty description="没有找到符合条件的球员" /></div>
              )}

              {!playerSearch.trim() && positionFilter === "all" && filteredPlayerCards.length > ROSTER_PREVIEW_COUNT ? (
                <Button className="public-roster-more" icon={rosterExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />} onClick={() => setRosterExpanded((value) => !value)}>
                  {rosterExpanded ? "收起阵容" : "查看全部 " + filteredPlayerCards.length + " 名球员"}
                </Button>
              ) : null}
            </section>
          </>
        )}

        <footer className="public-footer">
          <a className="club-brand" href="#top"><ClubMark logoUrl={teamLogoUrl} /><strong>{TEAM_NAME}</strong></a>
          <p>榜单根据已确认比赛和人工调整实时计算</p>
          <Button type="text" icon={<RefreshCw size={14} />} onClick={() => void load(seasonId)} loading={loading}>刷新数据</Button>
        </footer>
      </div>

      <Drawer
        width="min(520px, 100vw)"
        open={Boolean(selectedPlayer)}
        onClose={closePlayer}
        title={selectedPlayer ? (
          <div className="public-drawer-title">
            <PlayerAvatar player={selectedPlayer} className="public-mini-avatar" />
            <div><strong>{selectedPlayer.name}</strong><span>{currentSeason?.name}</span></div>
          </div>
        ) : null}
      >
        {selectedPlayer ? (
          <>
            <div className="public-player-profile">
              <Tag color={selectedPlayer.status === "ACTIVE" ? "blue" : "default"}>{selectedPlayer.status === "ACTIVE" ? "活跃" : "停用"}</Tag>
              <span>{selectedPlayer.position ?? "未设置位置"}</span>
              <span>{selectedPlayer.jerseyNumber ? "#" + selectedPlayer.jerseyNumber : "暂无号码"}</span>
            </div>
            <div className="public-player-hero-stats">
              <div><span>总进球</span><strong>{selectedStats?.totalGoals ?? 0}</strong></div>
              <div><span>总助攻</span><strong>{selectedStats?.totalAssists ?? 0}</strong></div>
              <div><span>总出勤</span><strong>{selectedStats?.totalAppearances ?? 0}</strong></div>
              <div><span>总场均进球</span><strong>{formatRate(selectedStats?.goalsPerAppearance)}</strong></div>
            </div>
            <h3 className="public-detail-title">队内赛</h3>
            <div className="public-detail-grid">
              <div><span>赛季积分</span><strong>{selectedStats?.internalSeasonPoints ?? 0}</strong></div>
              <div><span>场均积分</span><strong>{formatRate(selectedStats?.pointsPerInternalAppearance)}</strong></div>
              <div><span>进球</span><strong>{selectedStats?.internalGoals ?? 0}</strong></div>
              <div><span>助攻</span><strong>{selectedStats?.internalAssists ?? 0}</strong></div>
              <div><span>出勤</span><strong>{selectedStats?.internalAppearances ?? 0}</strong></div>
              <div><span>最佳后卫</span><strong>{selectedStats?.bestDefenderAwards ?? 0}</strong></div>
            </div>
            <h3 className="public-detail-title">队外赛</h3>
            <div className="public-detail-grid">
              <div><span>进球</span><strong>{selectedStats?.externalGoals ?? 0}</strong></div>
              <div><span>助攻</span><strong>{selectedStats?.externalAssists ?? 0}</strong></div>
              <div><span>出勤</span><strong>{selectedStats?.externalAppearances ?? 0}</strong></div>
            </div>
            <h3 className="public-detail-title">最近数据变动</h3>
            {selectedActivities.length > 0 ? (
              <div className="public-adjustment-list">
                {selectedActivities.map((activity) => (
                  <div className="public-adjustment-item" key={activity.id}>
                    <div className="public-adjustment-heading">
                      <strong>{activity.description}</strong>
                      <span
                        className={
                          "public-adjustment-value " +
                          (activity.changeLabel.includes("-") ? "is-negative" : "is-positive")
                        }
                      >
                        {activity.changeLabel}
                      </span>
                    </div>
                    <time>{activity.kind === "MANUAL" ? "人工调整" : "比赛记录"}</time>
                  </div>
                ))}
              </div>
            ) : (
              <div className="public-adjustment-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本赛季暂无积分、进球或助攻变动" /></div>
            )}
          </>
        ) : null}
      </Drawer>

      <RankingRulesModal open={rulesOpen} initialScope={rankingScope} initialKey={activeRanking.key} onClose={() => setRulesOpen(false)} />
      <Modal title="管理员登录" open={loginOpen} footer={null} onCancel={() => setLoginOpen(false)} destroyOnClose>
        <Form<LoginValues> layout="vertical" onFinish={login}>
          <Form.Item name="username" label="管理员账号" rules={[{ required: true, message: "请输入管理员账号" }]}><Input autoComplete="username" /></Form.Item>
          <Form.Item name="password" label="管理员密码" rules={[{ required: true, message: "请输入管理员密码" }]}><Input.Password autoComplete="current-password" /></Form.Item>
          <Button block type="primary" htmlType="submit" icon={<LockKeyhole size={16} />} loading={loginLoading}>进入后台</Button>
        </Form>
      </Modal>
    </main>
  );
}
