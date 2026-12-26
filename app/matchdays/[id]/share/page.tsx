"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { App, Alert, Button, Empty, Spin } from "antd";
import { Download, RefreshCw, Share2 } from "lucide-react";
import { TeamKit } from "@/components/ClubIdentity";
import { MatchPoster } from "@/components/MatchPoster";
import type { MatchPosterSummary } from "@/lib/stats/match-poster";
import { ApiRequestError, requestJson } from "@/lib/client-types";
import type { StoredGoalAttribution } from "@/lib/match-events";
import { shareEventText } from "@/lib/stats/share-events";
import {
  getInternalMatchLabel,
  getInternalTeams,
  normalizeInternalFormat,
  type InternalFormat,
  type InternalTeamColor
} from "@/lib/internal-match";

type TeamColor = InternalTeamColor | "EXTERNAL";

type ShareMatchDay = {
  id: string;
  date: string;
  type: "INTERNAL" | "EXTERNAL";
  internalFormat?: InternalFormat;
  parseStatus: "CONFIRMED";
  season?: { name: string };
  poster?: MatchPosterSummary & { logoUrl: string | null };
  internalGames: {
    id: string;
    sectionNo: number;
    teamA: InternalTeamColor;
    teamB: InternalTeamColor;
    scoreA: number;
    scoreB: number;
  }[];
  goalEvents: (StoredGoalAttribution & {
    id: string;
    internalGameId?: string | null;
    teamColor?: TeamColor | null;
    scorerId: string | null;
    assistPlayerId?: string | null;
    count: number;
    scorer: { id: string; name: string } | null;
    scorerTrialPlayer?: { id: string; name: string } | null;
    assistTrialPlayer?: { id: string; name: string } | null;
    assistPlayer?: { id: string; name: string } | null;
  })[];
  teamResults: {
    teamColor: InternalTeamColor;
    matchPoints: number;
    goalsFor: number;
    goalsAgainst: number;
    goalDifference: number;
    rank?: number | null;
  }[];
};

const eventKinds = [
  { key: "NORMAL", label: "进球" },
  { key: "ASSIST", label: "助攻" },
  { key: "OWN_GOAL", label: "乌龙" }
] as const;

type Game = ShareMatchDay["internalGames"][number];

function SectionReport({ match, game }: { match: ShareMatchDay; game: Game }) {
  return (
    <article className="section-report">
      <h3>第 {game.sectionNo} 节</h3>
      <div className="section-score">
        <TeamKit team={game.teamA} />
        <strong>{game.scoreA} <span>∶</span> {game.scoreB}</strong>
        <TeamKit team={game.teamB} />
      </div>
      <dl>
        {eventKinds.map(({ key, label }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{shareEventText(game, game.teamA, match.goalEvents, key)}</dd>
            <dd>{shareEventText(game, game.teamB, match.goalEvents, key)}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function teamScore(game: ShareMatchDay["internalGames"][number], teamColor: InternalTeamColor) {
  if (game.teamA === teamColor) return game.scoreA;
  if (game.teamB === teamColor) return game.scoreB;
  return null;
}

export default function MatchDaySharePage() {
  const params = useParams<{ id: string }>();
  const { message } = App.useApp();
  const cardRef = useRef<HTMLDivElement>(null);
  const [matchDay, setMatchDay] = useState<ShareMatchDay>();
  const [compact, setCompact] = useState(false);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [manualLink, setManualLink] = useState("");
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setManualLink("");
    try {
      setLoadError(undefined);
      const result = await requestJson<ShareMatchDay>("/api/public/matchdays/" + encodeURIComponent(params.id), {
        signal: controller.signal
      });
      if (!controller.signal.aborted) setMatchDay(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      setMatchDay(undefined);
      setLoadError(error instanceof ApiRequestError && error.status === 404
        ? error.message : "暂时无法加载赛后战报，请检查网络后刷新。");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  const internalFormat = normalizeInternalFormat(matchDay?.internalFormat);
  const teams = getInternalTeams(internalFormat);
  const four = internalFormat === "FOUR_TEAM";
  const reportReady = matchDay?.type === "INTERNAL" && matchDay.internalGames.length > 0;

  useEffect(() => {
    const query = window.matchMedia(four ? "(max-width: 1231px)" : "(max-width: 991px)");
    function syncLayout() { setCompact(query.matches); }
    syncLayout();
    query.addEventListener("change", syncLayout);
    return () => query.removeEventListener("change", syncLayout);
  }, [four]);
  const matchLabel = getInternalMatchLabel(internalFormat);
  const resultPoints = useMemo(
    () => new Map((matchDay?.teamResults ?? []).map((result) => [result.teamColor, result.matchPoints])),
    [matchDay?.teamResults]
  );
  const leaderPoints = Math.max(...Array.from(resultPoints.values()), 0);

  const classicFilename = "灵眸GPU-赛后战报-" + matchDay?.date.slice(0, 10) + ".png";
  const renderClassic = useCallback(async () => {
    setExporting(true);
    try {
      await document.fonts.ready;
      // Let the offscreen, full-width comparison table mount on small screens.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const card = cardRef.current;
      if (!card) throw new Error("战报尚未就绪");
      const exportWidth = Math.ceil(
        Math.max(card.scrollWidth, card.getBoundingClientRect().width)
      );
      const exportHeight = Math.ceil(
        Math.max(card.scrollHeight, card.getBoundingClientRect().height)
      );
      const { toPng } = await import("html-to-image");
      const image = await toPng(card, {
        backgroundColor: "#ffffff",
        cacheBust: true,
        pixelRatio: 2,
        width: exportWidth,
        height: exportHeight,
        style: {
          width: `${exportWidth}px`,
          minWidth: `${exportWidth}px`,
          maxWidth: "none",
          margin: "0",
          overflow: "visible"
        }
      });
      if (!image.startsWith("data:image/png")) throw new Error("战报生成失败");
      return image;
    } finally {
      setExporting(false);
    }
  }, []);

  async function downloadImage() {
    if (!reportReady || !matchDay || exporting) return;
    try {
      const link = document.createElement("a");
      link.download = classicFilename;
      link.href = await renderClassic();
      link.click();
      message.success("高清战报图片已生成");
    } catch {
      message.error("生成图片失败，请稍后重试");
    }
  }

  async function shareLink() {
    if (!matchDay) return;
    const url = window.location.origin + window.location.pathname;
    const payload = {
      title: `灵眸GPU ${matchLabel}赛后战报`,
      text: matchDay.date.slice(0, 10) + ` ${matchLabel}结果`,
      url
    };
    setManualLink("");
    if (navigator.share) {
      try {
        await navigator.share(payload);
        return;
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      message.success("分享链接已复制");
    } catch {
      setManualLink(url);
    }
  }

  return (
    <main className="report-width">
      <div className="report-controls">
        <h1>赛后战报</h1>
        <div className="report-actions">
          <Button icon={<RefreshCw size={16} />} onClick={load} loading={loading} disabled={exporting}>刷新</Button>
          <Button icon={<Share2 size={16} />} onClick={shareLink} disabled={!reportReady || loading}>分享链接</Button>
          <Button icon={<Download size={16} />} onClick={downloadImage} loading={exporting} disabled={!reportReady || loading}
            title="直接下载经典战报（横版高清详表）">
            下载高清图片
          </Button>
          <MatchPoster report={matchDay} disabled={!reportReady || loading || exporting}
            classic={{ render: renderClassic, filename: classicFilename }} />
        </div>
      </div>

      {manualLink && <label className="report-copy">
        浏览器无法自动复制，请选中下方链接复制分享
        <input readOnly value={manualLink} aria-label="战报链接" onFocus={event => event.currentTarget.select()} />
      </label>}

      {loadError ? <Alert type="error" showIcon message="无法查看战报" description={loadError} /> :
        loading ? <div className="report-empty"><Spin /></div> :
        !reportReady || !matchDay ? (
          <div className="report-empty">
            <Empty description={matchDay?.type === "EXTERNAL" ? "队外赛暂不生成赛后战报" : "本场暂无小节记录"} />
          </div>
        ) : (
          <>
            {compact && (
              <section className="match-sections">
                <div className="report-cover">
                  <time>{matchDay.date.slice(0, 10)}</time>
                  <h2>{matchLabel}</h2>
                  <span>{matchDay.season?.name}</span>
                </div>
                <div className="report-standings">
                  <h3>比赛积分</h3>
                  <div>
                    {teams.map(team => {
                      const rank = matchDay.poster?.standings.find(row => row.teamColor === team)?.rank;
                      return <div data-team={team} key={team}>
                        <TeamKit team={team} />
                        <strong>{resultPoints.get(team) ?? "—"}</strong>
                        <small>{rank ? "第 " + rank + " 名" : "待核对"}</small>
                      </div>;
                    })}
                  </div>
                </div>
                {matchDay.internalGames.map((game) => <SectionReport match={matchDay} game={game} key={game.id} />)}
              </section>
            )}
            {(!compact || exporting) && (
              <div className={compact ? "report-offscreen" : undefined} aria-hidden={compact}>
                <div className={four ? "share-card is-four-team" : "share-card"} ref={cardRef}>
                  <div className="report-cover">
                    <div>
                      <span>灵眸GPU　/　{matchDay.season?.name ?? "足球俱乐部"}</span>
                      <h2>{matchLabel} · 赛后战报</h2>
                    </div>
                    <time>{matchDay.date.slice(0, 10)}</time>
                  </div>
                  <table className="match-share-table">
                    <colgroup><col style={{ width: 72 }} /></colgroup>
                    {teams.map((team) => (
                      <colgroup key={team}>
                        <col style={{ width: 46 }} /><col /><col /><col />
                      </colgroup>
                    ))}
                    <thead>
                      <tr>
                        <th rowSpan={2} scope="col" className="share-section-head">节次</th>
                        {teams.map((team) => (
                          <th scope="colgroup" data-team={team} colSpan={4} key={team}><TeamKit team={team} /></th>
                        ))}
                      </tr>
                      <tr>
                        {teams.map((team) => <FragmentHeader key={team} />)}
                      </tr>
                    </thead>
                    <tbody>
                      {matchDay.internalGames.map((game) => (
                        <tr key={game.id}>
                          <th scope="row">第{game.sectionNo}节</th>
                          {teams.map((team) => (
                            <TeamEvents key={team} game={game} team={team} match={matchDay} />
                          ))}
                        </tr>
                      ))}
                      <tr className="share-points-row">
                        <th scope="row">积分</th>
                        {teams.map((team) => {
                          const points = resultPoints.get(team);
                          return <td colSpan={4} key={team} className={points === leaderPoints ? "share-leading-points" : undefined}>{points ?? "—"}</td>;
                        })}
                      </tr>
                    </tbody>
                  </table>
                  <div className="share-footer-note">
                    <span>{matchDay.goalEvents.some((event) => event.kind === "OWN_GOAL") && "乌龙球计入受益队比分，不计个人进球和助攻。"}</span>
                    <strong>灵眸GPU · 球队数据中心</strong>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
    </main>
  );
}

function FragmentHeader() {
  return <><th scope="col">比分</th>{eventKinds.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</>;
}

function TeamEvents({ match, game, team }: { match: ShareMatchDay; game: Game; team: InternalTeamColor }) {
  const score = teamScore(game, team);
  return (
    <>
      <td className={score ? "share-goal-highlight" : "share-score"}>{score ?? "—"}</td>
      {eventKinds.map(({ key }) => (
        <td key={key}>{score === null ? "—" : shareEventText(game, team, match.goalEvents, key)}</td>
      ))}
    </>
  );
}
