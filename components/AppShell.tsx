"use client";

import {
  ArrowUpRight, CalendarRange, ClipboardCheck, Columns3, Grid2X2, Images, Info,
  LayoutDashboard, Menu, Trophy, Users
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Drawer, Popover } from "antd";
import { ClubIdentity, UpdateClubLogo } from "./ClubIdentity";
import { requestJson, type TeamSetting, AI_AVAILABILITY_EVENT, type AiAvailabilityEventDetail } from "@/lib/client-types";

const navigation = [
  { title: "工作台", items: [
    { href: "/admin", icon: LayoutDashboard, label: "控制台" }
  ] },
  { title: "比赛管理", items: [
    { href: "/matchdays/internal", icon: Columns3, label: "三队赛录入" },
    { href: "/matchdays/internal-four", icon: Grid2X2, label: "四队赛录入" },
    { href: "/matchdays/external", icon: ClipboardCheck, label: "队外赛录入" }
  ] },
  { title: "球队资料", items: [
    { href: "/players", icon: Users, label: "球员管理" },
    { href: "/seasons", icon: CalendarRange, label: "赛季管理" },
    { href: "/team-photos", icon: Images, label: "球队风采" }
  ] },
  { title: "数据统计", items: [
    { href: "/rankings", icon: Trophy, label: "赛季榜单" }
  ] }
];

function Navigation({ active, close }: { active?: string; close?: () => void }) {
  return (
    <nav className="admin-nav" aria-label="后台导航">
      {navigation.map(({ title, items }) => (
        <div key={title}>
          <strong>{title}</strong>
          {items.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={active === href ? "page" : undefined} onClick={close}>
              <Icon size={18} aria-hidden />{label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function AppShell({
  children,
  aiConfigured
}: {
  children: ReactNode;
  aiConfigured: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const [logoUrl, setLogoUrl] = useState<string | null>();
  const publicPage = pathname === "/" || /^\/matchdays\/[^/]+\/share$/.test(pathname);
  const [aiAvailable, setAiAvailable] = useState(aiConfigured);

  useEffect(() => {
    function handleAiAvailability(event: Event) {
      const detail = (event as CustomEvent<AiAvailabilityEventDetail>).detail;
      if (typeof detail?.available === "boolean") {
        setAiAvailable(detail.available);
      }
    }

    window.addEventListener(AI_AVAILABILITY_EVENT, handleAiAvailability);
    return () => window.removeEventListener(AI_AVAILABILITY_EVENT, handleAiAvailability);
  }, []);

  useEffect(() => {
    // The dashboard already loads settings together with the club totals.
    if (publicPage || pathname === "/admin" || logoUrl !== undefined) return;
    let current = true;
    requestJson<TeamSetting>("/api/team-settings")
      .then((settings) => { if (current) setLogoUrl(settings.logoUrl ?? null); })
      .catch(() => { if (current) setLogoUrl(null); });
    return () => { current = false; };
  }, [publicPage, pathname, logoUrl]);

  if (publicPage) {
    return <>{children}</>;
  }

  const active = navigation.flatMap(({ items }) => items)
    .find(({ href }) => pathname === href || pathname.startsWith(href + "/"));
  const location = pathname.endsWith("/confirm") ? "比赛确认"
    : pathname.startsWith("/players/") ? "球员详情" : active?.label;

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <ClubIdentity logoUrl={logoUrl} />
        <Navigation active={active?.href} />
      </aside>
      <Drawer
        title={<ClubIdentity logoUrl={logoUrl} />} placement="left" width={272} open={menuOpen}
        onClose={() => setMenuOpen(false)} styles={{ body: { padding: 0 } }}
      >
        <Navigation active={active?.href} close={() => setMenuOpen(false)} />
      </Drawer>
      <div className="admin-workspace">
        <header className="admin-bar">
          <Button type="text" className="admin-menu" aria-label="打开后台导航"
            icon={<Menu size={21} />} onClick={() => setMenuOpen(true)} />
          <span className="admin-path"><Link href="/admin">球队后台</Link> / </span>
          <strong>{location}</strong>
          <div className="admin-tools">
            {!aiAvailable && (
              <Popover
                trigger="click" title="服务器未配置 DeepSeek API Key"
                content={<div className="parser-info">当前使用本地规则解析，识别结果可能不完整，请逐项核对。配置 Key 后，DeepSeek 运行失败时会直接显示错误。</div>}
              >
                <button className="parser-status" type="button"><Info size={15} />本地解析</button>
              </Popover>
            )}
            <Link href="/">返回前台 <ArrowUpRight size={16} /></Link>
          </div>
        </header>
        <main className="admin-content">
          <UpdateClubLogo.Provider value={setLogoUrl}>{children}</UpdateClubLogo.Provider>
        </main>
      </div>
    </div>
  );
}
