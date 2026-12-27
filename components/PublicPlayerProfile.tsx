"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronDown, RefreshCw } from "lucide-react";
import type { Player, PlayerStats } from "@/lib/client-types";
import { activityDetail, groupPlayerActivities, type PlayerActivity } from "@/lib/stats/player-activity";
import { PublicPlayerAvatar } from "./PublicPlayerAvatar";

function Metric({ name, value, rank }: { name: string; value?: number | string; rank?: string }) {
  return <div><strong>{value ?? 0}</strong><span>{name}</span>{rank && <small>{rank}</small>}</div>;
}

function SeasonPerformance({ stats }: { stats?: PlayerStats }) {
  const [internal, setInternal] = useState(true);
  const appearances = stats?.externalAppearances ?? 0;
  const externalRate = (total = 0) => (appearances ? total / appearances : 0).toFixed(2);
  return (
    <section>
      <div className="profile-performance">
        <h3>赛季表现</h3>
        <div role="group" aria-label="赛事范围">
          <button type="button" aria-pressed={internal} onClick={() => setInternal(true)}>队内赛</button>
          <button type="button" aria-pressed={!internal} onClick={() => setInternal(false)}>队外赛</button>
        </div>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div className="profile-metrics">
          <Metric name="出勤" value={internal ? stats?.internalAppearances : appearances} />
          <Metric name="进球" value={internal ? stats?.internalGoals : stats?.externalGoals} />
          <Metric name="助攻" value={internal ? stats?.internalAssists : stats?.externalAssists} />
        </div>
        <div className="profile-extra">
          {internal ? <>
            <Metric name="赛季积分" value={stats?.internalSeasonPoints} />
            <Metric name="场均积分" value={(stats?.pointsPerInternalAppearance ?? 0).toFixed(2)} />
            <Metric name="最佳后卫" value={(stats?.bestDefenderAwards ?? 0) + " 次"} />
          </> : <>
            <Metric name="场均进球" value={externalRate(stats?.externalGoals)} />
            <Metric name="场均助攻" value={externalRate(stats?.externalAssists)} />
          </>}
        </div>
      </div>
    </section>
  );
}

function RecentActivities({ activities, reportLinks }: {
  activities: PlayerActivity[];
  reportLinks: ReadonlyMap<string, string>;
}) {
  const groups = groupPlayerActivities(activities).slice(0, 12);
  return (
    <section className="profile-activity">
      <h3>最近动态</h3>
      {!groups.length && <p>本赛季暂无数据变动</p>}
      {groups.map(({ id, label, date, summary, events }) => {
        const href = events[0].matchId && reportLinks.get(events[0].matchId);
        return <details key={id}>
          <summary>
            <time dateTime={date}>{date.slice(5, 10).replace("-", ".")}</time>
            <b>{label}</b>
            <strong>{summary}</strong>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <ul>
            {events.map((event) => (
              <li key={event.id}>
                <span>{activityDetail(event)}</span>
                <b>{event.changeLabel}</b>
              </li>
            ))}
          </ul>
          {href && <Link className="activity-report" href={href} prefetch={false}>
            查看本场战报 <ArrowRight size={16} aria-hidden />
          </Link>}
        </details>;
      })}
    </section>
  );
}

function PlayerJersey({ player }: { player: Player }) {
  const [back, setBack] = useState(player.jerseyNumber != null);
  // An explicitly blank print name means number only. Legacy profiles follow the roster.
  const name = (player.jerseyName ?? player.name).trim();
  const number = String(player.jerseyNumber ?? Array.from(player.name.trim())[0] ?? "G");
  const printWidth = Array.from(name).reduce((width, char) =>
    width + (/[MW]/.test(char) ? 1 : /[a-zA-Z0-9]/.test(char) ? 0.72 : 1), 0);
  const action = back ? "查看球衣正面" : "查看球衣背面";
  return (
    <button type="button" className="profile-kit" aria-label={action} title={action}
      onClick={() => setBack(!back)}>
      <span className="jersey-turn" data-back={back} aria-hidden="true">
        <Image unoptimized loading="eager" src="/team-jersey-front.webp" width={480} height={551} alt="" />
        <span className="jersey-back">
          <Image unoptimized loading="eager" src="/team-jersey-back.webp" width={480} height={551} alt="" />
          {name && <span className="jersey-name" style={{ fontSize: Math.min(9, 48 / printWidth) + "cqi" }}>{name}</span>}
          <b style={{ fontSize: Math.min(35, 82 / number.length) + "cqi" }}>{number}</b>
        </span>
      </span>
      <RefreshCw size={22} aria-hidden="true" />
    </button>
  );
}

export function PublicPlayerProfile({ player, stats, activities, rankLabels, reportLinks }: {
  player: Player;
  rankLabels: string[];
  reportLinks: ReadonlyMap<string, string>;
  stats?: PlayerStats;
  activities: PlayerActivity[];
}) {
  const active = player.status === "ACTIVE";
  return (
    <article className="public-player-profile">
      <div className="profile-cover">
        <div className="profile-identity">
          <div>
            {player.avatarUrl && <PublicPlayerAvatar className="profile-photo" player={player} priority />}
            {player.jerseyNumber != null && <b>#{player.jerseyNumber}</b>}
          </div>
          <h2>{player.name}</h2>
          <span>{player.position || "未设置位置"}</span>
          <span className={active ? "is-active" : undefined}>{active ? "活跃" : "停用"}</span>
        </div>
        <PlayerJersey player={player} />
      </div>
      <div className="profile-totals" role="group" aria-label="赛季总数据与排名">
        <Metric name="总进球" value={stats?.totalGoals} rank={rankLabels[0]} />
        <Metric name="总助攻" value={stats?.totalAssists} rank={rankLabels[1]} />
        <Metric name="总出勤" value={stats?.totalAppearances} rank={rankLabels[2]} />
        <Metric name="场均进球" value={(stats?.goalsPerAppearance ?? 0).toFixed(2)} rank={rankLabels[3]} />
      </div>
      <SeasonPerformance stats={stats} />
      <RecentActivities activities={activities} reportLinks={reportLinks} />
    </article>
  );
}
