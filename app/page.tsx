"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AutoComplete, Button, Drawer, Dropdown, Empty, Input, Modal, Segmented, Skeleton } from "antd";
import { PublicMatches } from "@/components/PublicMatches";
import { PublicShareButton } from "@/components/PublicShareButton";
import { PublicRoster } from "@/components/PublicRoster";
import { PublicPlayerProfile } from "@/components/PublicPlayerProfile";
import "./player-profile.css";
import "./matches.css";
import {
  CalendarCheck2, CalendarDays, ChartNoAxesColumn, ChevronDown, ChevronRight, ChevronUp, CircleHelp, Handshake,
  Menu, RefreshCw, Search, Shield, Target, Trophy, UsersRound
} from "lucide-react";
import { RankingRulesModal } from "@/components/RankingRulesModal";
import { PublicRankingTabs } from "@/components/PublicRankingTabs";
import { TeamGallery } from "@/components/TeamGallery";
import { PublicPlayerAvatar } from "@/components/PublicPlayerAvatar";
import { SeasonHonors } from "@/components/SeasonHonors";
import type { Player, PlayerStats, Season, TeamPhoto, TeamSetting } from "@/lib/client-types";
import { ApiRequestError, requestJson } from "@/lib/client-types";
import { getDisplayImageUrl } from "@/lib/image-url";
import { searchPublicPlayers } from "@/lib/player-search";
import { getRankingRuleGroup } from "@/lib/ranking-rules";
import { buildPublicRanking, getPlayerRankLabels, resolvePublicRanking } from "@/lib/stats/public-rankings";
import type { PlayerActivity } from "@/lib/stats/player-activity";
import type { RankingScope } from "@/lib/stats/ranking-eligibility";
import { publicReportLinks, type PublicMatchDaySummary } from "@/lib/public-matches";
import { linkedSeason, publicSelection } from "@/lib/public-share";

const PublicLoginForm = dynamic(() => import("@/components/PublicLoginForm"), {
  loading: () => <div role="status">正在加载登录表单…</div>
});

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
type RankingDefinition = ReturnType<typeof buildPublicRanking<PlayerStats>>;

const emptyOverview: PublicOverview = {
  players: [], seasons: [], stats: [], photos: [], activities: [], matches: [], settings: {}
};
const TEAM_NAME = "灵眸GPU";
const navigation = [
  { href: "#rankings", label: "赛季榜单" },
  { href: "#latest", label: "最近比赛" },
  { href: "#gallery", label: "球队风采" },
  { href: "#players", label: "球员阵容" }
];

function syncUrl(seasonId: string | undefined, ranking: string, playerId?: string, push = false) {
  const url = new URL(window.location.href);
  publicSelection(seasonId, ranking, playerId, url.searchParams);
  url.searchParams.delete("admin");
  if (push) window.history.pushState({ clubPlayer: true }, "", url);
  else window.history.replaceState(playerId && window.history.state?.clubPlayer ? { clubPlayer: true } : null, "", url);
}

function PitchMarkings() {
  return (
    <svg className="club-pitch" viewBox="0 0 560 216" preserveAspectRatio="xMidYMid slice"
      fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <g transform="translate(32 -66) skewX(-13)">
        <path d="M270 0v348M540 0v348M540 71h-85v206h85m0-150h-28v94h28M455 138a46 46 0 0 0 0 72" />
        <circle cx="270" cy="174" r="47" />
        <circle cx="270" cy="174" r="3" fill="currentColor" />
        <circle cx="484" cy="174" r="3" fill="currentColor" />
      </g>
    </svg>
  );
}

function ClubMark({ logoUrl }: { logoUrl: string }) {
  const [brokenLogo, setBrokenLogo] = useState("");
  return (
    <span className="club-mark" aria-hidden="true">
      {logoUrl && brokenLogo !== logoUrl
        ? <Image unoptimized width={128} height={128} loading="eager" src={logoUrl} alt="" onError={() => setBrokenLogo(logoUrl)} />
        : <Trophy size={28} />}
    </span>
  );
}

function PlayerLookup({ players, ready, failed, onOpenPlayer }: {
  players: Player[];
  ready: boolean;
  failed: boolean;
  onOpenPlayer: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const keyword = query.trim();
  const options = keyword ? searchPublicPlayers(players, keyword).map(player => ({
    value: player.id,
    label: (
      <span className="club-lookup-item">
        <PublicPlayerAvatar player={player} className="public-mini-avatar" />
        <strong>{player.name}
          {player.jerseyName && player.jerseyName !== player.name && <small>{player.jerseyName}</small>}
        </strong>
        <span>{[player.jerseyNumber ? "#" + player.jerseyNumber : "", player.position, player.status === "INACTIVE" ? "停用" : ""].filter(Boolean).join(" · ")}</span>
      </span>
    )
  })) : [];

  return (
    <AutoComplete
      className="club-lookup"
      disabled={!ready}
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
      notFoundContent={keyword ? "没有匹配的球员，试试其他姓名、印名、号码或位置" : null}
    >
      <Input
        aria-label="查找球员"
        prefix={<Search size={19} />}
        placeholder={ready ? "搜索姓名、印名、号码或位置" : failed ? "暂时无法读取球员名单" : "正在读取球员名单…"}
        allowClear
        autoComplete="off"
      />
    </AutoComplete>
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
  const { rows, valueGetter, metricLabel, formatter } = definition;
  if (!rows.length) {
    return <div className="public-ranking-board public-ranking-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={definition.emptyText} /></div>;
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
                <PublicPlayerAvatar player={row} className="public-mini-avatar" priority={index < 3} />
                <span className="public-rank-identity">
                  <strong className="public-rank-name">{row.name}</strong>
                  <span className="public-rank-context">
                    {row.jerseyNumber != null && <span>#{row.jerseyNumber}</span>}
                    {metricLabel === "场" ? row.position : <span><span className="rank-attendance">出勤 </span>{appearances} 场</span>}
                  </span>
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

function LoginDialog({ open, onClose }: { open?: boolean; onClose: () => void }) {
  const params = useSearchParams();
  const visible = open ?? params.get("admin") === "login_required";
  return (
    <Modal title="管理员登录" open={visible} footer={null} onCancel={onClose} destroyOnClose>
      {visible && <PublicLoginForm onSuccess={onClose} />}
    </Modal>
  );
}

export default function PublicTeamPage() {
  const [overview, setOverview] = useState<PublicOverview>();
  const seasonId = overview?.selectedSeasonId;
  const [pendingSeasonId, setPendingSeasonId] = useState<string>();
  const [failedSeasonId, setFailedSeasonId] = useState<string>();
  const activeRequest = useRef<AbortController | null>(null);
  const loadedSeason = useRef<string | undefined>(undefined);
  const defaultSeason = useRef<string | undefined>(undefined);
  const [activeRankingKey, setActiveRankingKey] = useState("all-goals");
  const [rankingExpanded, setRankingExpanded] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>();
  const [loginOpen, setLoginOpen] = useState<boolean>();
  const [honorsOpen, setHonorsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [failedCovers, setFailedCovers] = useState<string[]>([]);

  const load = useCallback(async (nextSeasonId?: string, initial = false) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const params = new URLSearchParams(window.location.search);
    const querySeasonId = nextSeasonId ?? (initial ? linkedSeason(params) : loadedSeason.current);
    setPendingSeasonId(querySeasonId);
    setLoading(true);
    setLoadError(undefined);
    try {
      const query = querySeasonId ? "?seasonId=" + encodeURIComponent(querySeasonId) : "";
      const data = await requestJson<PublicOverview>("/api/public/overview" + query, { signal: controller.signal });
      if (controller.signal.aborted) return;
      loadedSeason.current = data.selectedSeasonId;
      if (!querySeasonId) defaultSeason.current = data.selectedSeasonId;
      setOverview(data);
      setFailedCovers([]);
      const current = new URLSearchParams(window.location.search);
      const playerId = current.get("player");
      const player = data.players.find(item => item.id === playerId);
      setSelectedPlayerId(player?.id);
      const ranking = resolvePublicRanking(current.get("ranking")).rule.key;
      if (initial) setActiveRankingKey(ranking);
      if (!initial || current.has("season") || current.has("player") || current.has("ranking")) {
        syncUrl(data.selectedSeasonId, ranking, player?.id);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setFailedSeasonId(querySeasonId);
      setLoadError(error instanceof ApiRequestError ? error.message : "球队数据加载失败，请检查网络后再试。");
    } finally {
      if (!controller.signal.aborted) {
        activeRequest.current = null;
        setPendingSeasonId(undefined);
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(undefined, true);

    function restoreLocation() {
      if (window.location.pathname !== "/") return;
      const params = new URLSearchParams(window.location.search);
      setSelectedPlayerId(params.get("player") ?? undefined);
      setActiveRankingKey(resolvePublicRanking(params.get("ranking")).rule.key);
      // A previous history entry can be just "/" even after a season was selected.
      const season = linkedSeason(params) ?? defaultSeason.current;
      if (season !== loadedSeason.current) void load(undefined, true);
    }

    window.addEventListener("popstate", restoreLocation);
    return () => {
      window.removeEventListener("popstate", restoreLocation);
      activeRequest.current?.abort();
    };
  }, [load]);

  const ready = Boolean(overview);
  useEffect(() => {
    // Section links can arrive before the asynchronously loaded panels exist.
    if (ready && navigation.some(item => item.href === window.location.hash)) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    }
  }, [ready]);

  const { seasons, players, stats, activities, matches: matchDays, photos: teamPhotos } = overview ?? emptyOverview;
  const selectedCover = overview?.settings.coverUrl;
  const cover = selectedCover && !failedCovers.includes(selectedCover)
    ? selectedCover
    : teamPhotos.find((photo) => photo.imageUrl && !failedCovers.includes(photo.imageUrl))?.imageUrl;
  const teamLogoUrl = getDisplayImageUrl(overview?.settings.logoUrl, "logo");
  const currentSeason = seasons.find((season) => season.id === seasonId);
  const reportLinks = useMemo(
    () => publicReportLinks(matchDays, seasonId, activeRankingKey),
    [matchDays, seasonId, activeRankingKey]
  );
  const latest = matchDays[0];
  const latestReport = latest && reportLinks.get(latest.id);

  const statsByPlayerId = useMemo(
    () => new Map(stats.map((item) => [item.playerId, item])),
    [stats]
  );

  const { group: rankingGroup } = resolvePublicRanking(activeRankingKey);
  const rankingScope = rankingGroup.scope;
  const activeRanking = useMemo(() => buildPublicRanking(stats, activeRankingKey), [stats, activeRankingKey]);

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
    syncUrl(seasonId, key);
  }

  function openPlayer(playerId: string) {
    if (!players.some(item => item.id === playerId)) return;
    setSelectedPlayerId(playerId);
    // One browser Back closes a profile opened here. A shared profile can still close in place.
    syncUrl(seasonId, activeRankingKey, playerId, true);
  }

  function closePlayer() {
    if (window.history.state?.clubPlayer) {
      window.history.back();
      return;
    }
    setSelectedPlayerId(undefined);
    syncUrl(seasonId, activeRankingKey);
  }

  function changeRankingScope(value: string | number) {
    selectRanking(getRankingRuleGroup(value as RankingScope).rules[0].key);
  }

  const selectedPlayer = players.find(player => player.id === selectedPlayerId);
  const selectedStats = selectedPlayer ? statsByPlayerId.get(selectedPlayer.id) : undefined;
  const rankLabels = useMemo(
    () => selectedPlayerId ? getPlayerRankLabels(stats, selectedPlayerId) : [],
    [stats, selectedPlayerId]
  );
  const selectedActivities = selectedPlayer
    ? activities.filter((activity) => activity.playerId === selectedPlayer.id)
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
            <button type="button" aria-haspopup="dialog" onClick={() => setHonorsOpen(true)}>荣誉殿堂</button>
          </nav>
          <div className="club-header-actions">
            <label className="club-season">
              <CalendarDays size={17} aria-hidden="true" />
              <select
                value={pendingSeasonId ?? seasonId ?? ""}
                title={currentSeason?.name}
                onChange={(event) => void load(event.target.value)}
                aria-label="选择赛季"
                disabled={!seasons.length}
                aria-busy={loading}
              >
                {!seasons.length ? <option value="">选择赛季</option> : null}
                {seasons.map((season) => (
                  <option key={season.id} value={season.id}>
                    {season.id === pendingSeasonId && season.id !== seasonId ? "切换中…" : season.name}
                    {season.startDate && seasons.some(other => other.id !== season.id && other.name === season.name)
                      ? " · " + season.startDate.slice(0, 10) : ""}
                  </option>
                ))}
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
                  { key: "honors", label: "荣誉殿堂", icon: <Trophy size={16} />, onClick: () => setHonorsOpen(true) },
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
          {cover ? (
            <picture style={{ display: "contents" }}>
              <source media="(max-width: 640px)" srcSet={getDisplayImageUrl(cover, "gallery")} />
              <img className="club-cover" fetchPriority="high" src={getDisplayImageUrl(cover, "cover")}
                alt="" onError={() => setFailedCovers((prev) => [...prev, cover])} />
            </picture>
          ) : <PitchMarkings />}
          <div className="club-intro">
            <h1>球队数据中心</h1>
            {currentSeason?.startDate && currentSeason.endDate && (
              <p className="club-period">
                {currentSeason.status === "ENDED" ? "赛季已结束" : "赛季进行中"}
                <span>{currentSeason.startDate.slice(0, 10).replace(/-/g, ".")} – {currentSeason.endDate.slice(0, 10).replace(/-/g, ".")}</span>
              </p>
            )}
            {latest && (
              <Link href={latestReport ?? "#latest"} prefetch={false} className="club-quick-match">
                <CalendarDays size={15} aria-hidden />
                <time dateTime={latest.date.slice(0, 10)}>{latest.date.slice(5, 10).replace("-", ".")}</time>
                {latestReport ? "查看最新战报" : "查看最近比赛"}<ChevronRight size={16} aria-hidden />
              </Link>
            )}
          </div>
          <PlayerLookup players={players} ready={ready} failed={Boolean(loadError)} onOpenPlayer={openPlayer} />
        </section>

        {loadError ? (
          <div className="public-alert" role="alert">
            <span>{loadError}</span>
            <Button type="link" icon={<RefreshCw size={15} />} onClick={() => void load(failedSeasonId, !overview || !failedSeasonId)}>重新加载</Button>
          </div>
        ) : null}

        {!overview ? (
          !loadError ? <div className="public-loading-shell" role="status" aria-label="正在读取球队数据"><Skeleton active paragraph={{ rows: 8 }} /></div> : null
        ) : (
          <>
            <div className="club-dashboard">
              <section className="club-panel club-rankings" id="rankings" aria-busy={loading}>
                <div className="club-ranking-controls">
                  <h2><Trophy />赛季榜单</h2>
                  <Segmented
                    aria-label="选择榜单数据范围"
                    value={rankingScope}
                    options={[
                      { label: "总数据", value: "all" },
                      { label: "队内赛", value: "internal" },
                      { label: "队外赛", value: "external" }
                    ]}
                    onChange={changeRankingScope}
                  />
                  <div className="public-ranking-actions">
                    <button className="public-rules-trigger" type="button" onClick={() => setRulesOpen(true)}>
                      <CircleHelp size={16} />规则
                    </button>
                    {currentSeason && <PublicShareButton seasonId={seasonId} ranking={activeRankingKey}
                      description={currentSeason.name + " · " + activeRanking.title} />}
                  </div>
                </div>
                <PublicRankingTabs scope={rankingScope} options={rankingGroup.rules}
                  selected={activeRanking.key} onSelect={selectRanking} />
                <div role="tabpanel" id="ranking-panel" aria-label={activeRanking.title}>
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
                <PublicMatches key={seasonId} matches={matchDays} reportLinks={reportLinks} seasonName={currentSeason?.name} />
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

            <TeamGallery photos={teamPhotos} />

            <PublicRoster players={players} stats={statsByPlayerId} onOpenPlayer={openPlayer} />
          </>
        )}

        <footer className="public-footer">
          <a className="club-brand" href="#top"><ClubMark logoUrl={teamLogoUrl} /><strong>{TEAM_NAME}</strong></a>
          <p>榜单根据已确认比赛和人工调整实时计算</p>
          <Button type="text" icon={<RefreshCw size={14} />} onClick={() => void load(seasonId)} loading={loading}>刷新数据</Button>
        </footer>
      </div>

      <Drawer
        rootClassName="player-drawer"
        aria-label={selectedPlayer ? selectedPlayer.name + "的球员档案" : "球员档案"}
        width="min(520px, 100vw)"
        open={Boolean(selectedPlayer)}
        onClose={closePlayer}
        title={<div className="player-drawer-title">
          <ClubMark logoUrl={teamLogoUrl} />
          <strong>{TEAM_NAME}</strong>
          <span className="player-drawer-season">{currentSeason?.name}</span>
          {selectedPlayer && <PublicShareButton seasonId={seasonId} ranking={activeRankingKey} playerId={selectedPlayer.id}
            description={[currentSeason?.name, selectedPlayer.name + "的球员档案"].filter(Boolean).join(" · ")} />}
        </div>}
      >
        {selectedPlayer && <PublicPlayerProfile key={selectedPlayer.id} player={selectedPlayer}
          stats={selectedStats} activities={selectedActivities} rankLabels={rankLabels} reportLinks={reportLinks} />}
      </Drawer>

      <RankingRulesModal open={rulesOpen} initialScope={rankingScope} initialKey={activeRanking.key} onClose={() => setRulesOpen(false)} />
      <SeasonHonors open={honorsOpen} onClose={() => setHonorsOpen(false)} />
      <Suspense fallback={null}>
        <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
      </Suspense>
    </main>
  );
}
