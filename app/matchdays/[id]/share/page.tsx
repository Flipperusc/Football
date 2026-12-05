"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { App, Alert, Button, Empty, Spin, Tag } from "antd";
import { ArrowLeft, Download, RefreshCw, Share2, Trophy } from "lucide-react";
import { toPng } from "html-to-image";
import { requestJson } from "@/lib/client-types";
import type { StoredGoalAttribution } from "@/lib/match-events";
import { shareEventText } from "@/lib/stats/share-events";
import {
  getInternalMatchLabel,
  getInternalTeams,
  internalTeamLabels,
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

const teamLabels: Record<InternalTeamColor, string> = {
  RED: "红",
  GREEN: "绿",
  BLUE: "蓝",
  WHITE: "白"
};
const teamClassNames: Record<InternalTeamColor, string> = {
  RED: "share-team-red",
  GREEN: "share-team-green",
  BLUE: "share-team-blue",
  WHITE: "share-team-white"
};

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
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState<string>();

  async function load() {
    setLoading(true);
    try {
      setLoadError(undefined);
      setMatchDay(await requestJson<ShareMatchDay>("/api/public/matchdays/" + params.id));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "加载赛后战报失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [params.id]);

  const internalFormat = normalizeInternalFormat(matchDay?.internalFormat);
  const teams = getInternalTeams(internalFormat);
  const matchLabel = getInternalMatchLabel(internalFormat);
  const resultPoints = useMemo(
    () => new Map((matchDay?.teamResults ?? []).map((result) => [result.teamColor, result.matchPoints])),
    [matchDay?.teamResults]
  );
  const leaderPoints = Math.max(...Array.from(resultPoints.values()), 0);

  async function downloadImage() {
    if (!cardRef.current || !matchDay) return;
    setExporting(true);
    try {
      await document.fonts.ready;
      const card = cardRef.current;
      const exportWidth = Math.ceil(
        Math.max(card.scrollWidth, card.getBoundingClientRect().width)
      ) + 8;
      const exportHeight = Math.ceil(
        Math.max(card.scrollHeight, card.getBoundingClientRect().height)
      ) + 2;
      const dataUrl = await toPng(card, {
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
      const link = document.createElement("a");
      link.download = "灵眸GPU-赛后战报-" + matchDay.date.slice(0, 10) + ".png";
      link.href = dataUrl;
      link.click();
      message.success("高清战报图片已生成");
    } catch {
      message.error("生成图片失败，请稍后重试");
    } finally {
      setExporting(false);
    }
  }

  async function shareLink() {
    if (!matchDay) return;
    const payload = {
      title: `灵眸GPU ${matchLabel}赛后战报`,
      text: matchDay.date.slice(0, 10) + ` ${matchLabel}结果`,
      url: window.location.href
    };
    try {
      if (navigator.share) await navigator.share(payload);
      else {
        await navigator.clipboard.writeText(window.location.href);
        message.success("分享链接已复制");
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") message.error("分享失败，请稍后重试");
    }
  }

  return (
    <main className="public-share-page">
      <header className="public-share-topbar">
        <Link className="public-brand" href="/">
          <span className="public-brand-mark"><Trophy size={20} /></span>
          <span><strong>灵眸GPU</strong><small>FOOTBALL CLUB</small></span>
        </Link>
        <Link href="/"><Button type="text" icon={<ArrowLeft size={16} />}>返回球队首页</Button></Link>
      </header>

      <section className="public-share-intro">
        <div>
          <span className="public-eyebrow">MATCH REPORT</span>
          <h1>赛后战报</h1>
        </div>
        <div className="public-share-actions">
          <Button icon={<RefreshCw size={16} />} onClick={load} loading={loading}>刷新</Button>
          <Button icon={<Share2 size={16} />} onClick={shareLink} disabled={!matchDay}>分享链接</Button>
          <Button type="primary" icon={<Download size={16} />} onClick={downloadImage} loading={exporting} disabled={!matchDay}>
            下载高清图片
          </Button>
        </div>
      </section>

      {loadError ? <Alert type="error" showIcon message="无法查看战报" description={loadError} /> : null}

      <Spin spinning={loading}>
        {!matchDay && !loadError ? (
          <div className="public-share-empty"><Empty description="正在加载赛后战报" /></div>
        ) : matchDay?.type !== "INTERNAL" ? (
          <div className="public-share-empty"><Empty description="队外赛暂不生成赛后战报" /></div>
        ) : matchDay ? (
          <>
            <div className="public-share-meta">
              <Tag color="blue">{matchDay.season?.name ?? "队内赛"}</Tag>
              <span>{matchDay.date.slice(0, 10)}</span>
              <span>点击“下载高清图片”即可保存分享</span>
            </div>

            <div className="share-shot-wrap">
              <div className={"share-card" + (internalFormat === "FOUR_TEAM" ? " is-four-team" : "")} ref={cardRef}>
                <div className="share-brand-header">
                  <div className="share-brand-mark"><Trophy size={24} /></div>
                  <div><strong>灵眸GPU</strong><span>FOOTBALL CLUB · MATCH REPORT</span></div>
                </div>
                <div className="share-title">
                  <div><span>{matchLabel}</span><strong>赛后战报</strong></div>
                  <time>{matchDay.date.slice(0, 10)}</time>
                </div>
                <table className="match-share-table">
                  <thead>
                    <tr>
                      <th className="share-section-head">节次</th>
                      {teams.map((team) => <th className={teamClassNames[team]} colSpan={4} key={team}>{teamLabels[team]}队</th>)}
                    </tr>
                    <tr>
                      <th className="share-section-head" />
                      {teams.map((team) => <FragmentHeader key={team} />)}
                    </tr>
                  </thead>
                  <tbody>
                    {matchDay.internalGames.map((game) => (
                      <tr key={game.id}>
                        <th>第{game.sectionNo}节</th>
                        {teams.map((team) => (
                          <FragmentCells
                            key={game.id + "-" + team}
                            score={teamScore(game, team)}
                            goals={shareEventText(game, team, matchDay.goalEvents, "NORMAL")}
                            ownGoals={shareEventText(game, team, matchDay.goalEvents, "OWN_GOAL")}
                            assists={shareEventText(game, team, matchDay.goalEvents, "ASSIST")}
                            highlight={teamScore(game, team) !== null && teamScore(game, team) !== 0}
                          />
                        ))}
                      </tr>
                    ))}
                    <tr className="share-points-row">
                      <th>积分</th>
                      {teams.map((team) => {
                        const points = resultPoints.get(team) ?? 0;
                        return <td colSpan={4} key={team} className={points === leaderPoints ? "share-leading-points" : undefined}>{points}</td>;
                      })}
                    </tr>
                  </tbody>
                </table>
                <div className="share-footer-note">
                  {matchDay.goalEvents.some((event) => event.kind === "OWN_GOAL") ? "乌龙球计入得分队比分，不计个人进球和助攻。" : ""}
                  数据由灵眸GPU球队数据中心生成
                </div>
              </div>
            </div>
          </>
        ) : null}
      </Spin>
    </main>
  );
}

function FragmentHeader() {
  return <><th>比分</th><th>进球</th><th>助攻</th><th>乌龙</th></>;
}

function FragmentCells({ score, goals, assists, ownGoals, highlight }: { score: number | null; goals: string; assists: string; ownGoals: string; highlight: boolean }) {
  return <><td className={highlight ? "share-goal-highlight" : undefined}>{score ?? "—"}</td><td>{goals}</td><td>{assists}</td><td>{ownGoals}</td></>;
}
