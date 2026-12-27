"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "antd";
import { Activity, Check, ChevronDown, Handshake, Medal, Shield, Target, TrendingUp, Trophy } from "lucide-react";
import type { RankingScope } from "@/lib/stats/ranking-eligibility";
import type { RankingRuleDefinition } from "@/lib/ranking-rules";

function RankingIcon({ ruleKey }: { ruleKey: string }) {
  const Icon = ruleKey === "internal-points" ? Medal
    : ruleKey === "internal-goalkeepers" || ruleKey === "best-defenders" ? Shield
    : ruleKey === "internal-goals-rate" ? Trophy
    : ruleKey.endsWith("-rate") ? TrendingUp
    : ruleKey.endsWith("-assists") ? Handshake
    : ruleKey.endsWith("-appearances") ? Activity : Target;
  return <Icon size={18} aria-hidden />;
}

const mobilePrimary = new Set(["internal-points", "internal-goals", "internal-assists"]);

export function PublicRankingTabs({ scope, options, selected, onSelect }: {
  scope: RankingScope;
  options: RankingRuleDefinition[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState(false);
  const currentChoice = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 680px)");
    function sync() {
      setMobile(media.matches);
      if (!media.matches) setOpen(false);
    }
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const compact = mobile && scope === "internal";
  const direct = compact ? options.filter((item) => mobilePrimary.has(item.key)) : options;
  const extra = compact ? options.filter((item) => !mobilePrimary.has(item.key)) : [];
  const currentExtra = extra.find((item) => item.key === selected);
  const shortName = (title: string) => mobile ? title.replace(/^(队内|队外)/, "") : title;

  return (
    <>
      <div
        className="public-ranking-tabs"
        data-scope={scope}
        role={compact ? "group" : "tablist"}
        aria-label="选择榜单"
        onKeyDown={(event) => {
          const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          const count = buttons.length;
          const next = {
            ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count, Home: 0, End: count - 1
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          buttons[next].focus();
          if (!compact) onSelect(direct[next].key);
        }}
      >
        {direct.map((item) => (
          <button
            key={item.key}
            id={"tab-" + item.key}
            type="button"
            title={item.description}
            aria-label={item.title}
            aria-controls="ranking-panel"
            {...(compact
              ? { "aria-pressed": item.key === selected }
              : { role: "tab", "aria-selected": item.key === selected, tabIndex: item.key === selected ? 0 : -1 })}
            onClick={() => onSelect(item.key)}
          >
            <RankingIcon ruleKey={item.key} /><span>{shortName(item.title)}</span>
          </button>
        ))}
        {compact && (
          <button
            type="button" className="ranking-extra" onClick={() => setOpen(true)}
            onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
            aria-pressed={Boolean(currentExtra)} aria-haspopup="dialog" aria-expanded={open}
            aria-label={currentExtra ? currentExtra.title + "，更多榜单" : "更多榜单"}
          >
            {currentExtra ? shortName(currentExtra.title) : "更多"}<ChevronDown size={14} aria-hidden />
          </button>
        )}
      </div>
      {compact && (
        <Modal open={open} title="更多队内榜单" width={360} centered footer={null}
          afterOpenChange={(visible) => { if (visible) currentChoice.current?.focus(); }}
          onCancel={() => setOpen(false)}>
          <div className="ranking-choices">
            {extra.map((item) => (
              <button type="button" key={item.key} aria-pressed={item.key === selected}
                ref={item === (currentExtra ?? extra[0]) ? currentChoice : undefined}
                onClick={() => { onSelect(item.key); setOpen(false); }}>
                <RankingIcon ruleKey={item.key} />{item.title}
                {item.key === selected && <Check size={18} aria-hidden />}
              </button>
            ))}
            <button type="button" onClick={() => setOpen(false)}>取消</button>
          </div>
        </Modal>
      )}
    </>
  );
}
