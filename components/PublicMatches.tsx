"use client";

import { useState } from "react";
import Link from "next/link";
import { Drawer, Empty, Segmented } from "antd";
import { ArrowRight, CalendarDays, ChevronRight, Shirt } from "lucide-react";
import { internalTeamLabels } from "@/lib/internal-match";
import type { PublicMatchDaySummary } from "@/lib/public-matches";

type MatchProps = {
  matches: PublicMatchDaySummary[];
  reportLinks: ReadonlyMap<string, string>;
  seasonName?: string;
};

const matchDate = new Intl.DateTimeFormat("zh-CN", {
  month: "long", day: "numeric", weekday: "short", timeZone: "UTC"
});

function matchType(match: PublicMatchDaySummary) {
  if (match.type === "EXTERNAL") return "队外赛";
  return match.internalFormat === "FOUR_TEAM" ? "四队队内赛" : "三队队内赛";
}

function resultsByRank(match: PublicMatchDaySummary) {
  return [...match.teamResults].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
}

function MatchHistory({ matches, reportLinks, seasonName }: MatchProps) {
  const [scope, setScope] = useState<"ALL" | PublicMatchDaySummary["type"]>("ALL");
  const visible = matches.filter(match => scope === "ALL" || match.type === scope);
  return (
    <>
      <div className="history-filter">
        <p>{seasonName}<span role="status">共 {visible.length} 场</span></p>
        <Segmented block aria-label="筛选比赛类型" value={scope} onChange={setScope}
          options={[
            { label: "全部", value: "ALL" },
            { label: "队内赛", value: "INTERNAL" },
            { label: "队外赛", value: "EXTERNAL" }
          ]} />
      </div>
      {visible.length ? (
        <ol key={scope} className="history-list" aria-label="已确认比赛">
          {visible.map(match => {
            const href = reportLinks.get(match.id);
            const content = (
              <>
                <span className="history-date">
                  <time dateTime={match.date.slice(0, 10)}>{match.date.slice(0, 10)}</time>
                  {matchType(match)}
                </span>
                {match.type === "INTERNAL" && match.teamResults.length > 0 ? (
                  <span className="history-points">
                    {resultsByRank(match).map(result => (
                      <span key={result.teamColor} className={"kit-" + result.teamColor.toLowerCase()}>
                        <Shirt size={16} aria-hidden />{internalTeamLabels[result.teamColor]} <b>{result.matchPoints}</b> 分
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="history-totals">{match.goalCount} 粒进球 · {match.playerCount} 人出勤</span>
                )}
                {href ? <span className="history-report">查看战报 <ChevronRight size={16} aria-hidden /></span>
                  : match.type === "INTERNAL" && <span className="history-missing">暂无小节记录</span>}
              </>
            );
            return <li key={match.id}>
              {href ? <Link href={href} prefetch={false}>{content}</Link> : <div>{content}</div>}
            </li>;
          })}
        </ol>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={"本赛季暂无" + (scope === "INTERNAL" ? "队内赛" : "队外赛")} />}
    </>
  );
}

export function PublicMatches(props: MatchProps) {
  const { matches, reportLinks } = props;
  const [open, setOpen] = useState(false);
  const match = matches[0];
  const href = match && reportLinks.get(match.id);
  return (
    <section className="club-panel club-latest" id="latest">
      <div className="club-match-heading">
        <h2><CalendarDays aria-hidden />最近比赛</h2>
        {matches.length > 1 && (
          <button className="gallery-open" type="button" onClick={() => setOpen(true)} aria-haspopup="dialog">
            全部 {matches.length} 场<ChevronRight size={17} aria-hidden />
          </button>
        )}
      </div>
      {match ? (
        <>
          <div className="club-match-meta">
            <time dateTime={match.date.slice(0, 10)}>{matchDate.format(new Date(match.date))}</time>
            <span>{matchType(match)}</span>
          </div>
          {match.type === "INTERNAL" && match.teamResults.length ? (
            <ol className="club-results" aria-label="比赛积分">
              {resultsByRank(match).map(result => (
                <li key={result.teamColor} className={"kit-" + result.teamColor.toLowerCase()}>
                  <Shirt size={38} strokeWidth={1.4} aria-hidden />
                  <span>{internalTeamLabels[result.teamColor]}</span>
                  <strong>{result.matchPoints}<small>分</small></strong>
                  <span>{result.rank ? "第 " + result.rank + " 名" : "待核对"}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="club-external">
              <span><strong>{match.goalCount}</strong> 粒进球</span>
              <span><strong>{match.playerCount}</strong> 人出勤</span>
            </div>
          )}
          {href ? (
            <Link className="club-match-link" href={href} prefetch={false}>
              查看赛后战报 <ArrowRight size={17} aria-hidden />
            </Link>
          ) : match.type === "INTERNAL" && <p className="club-match-missing">本场暂无小节记录</p>}
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本赛季还没有已确认比赛" />}
      {matches.length > 1 && (
        <Drawer title="赛季比赛" aria-label="赛季比赛" rootClassName="match-history" width="min(500px, 100vw)"
          open={open} onClose={() => setOpen(false)} destroyOnClose>
          <MatchHistory {...props} />
        </Drawer>
      )}
    </section>
  );
}
