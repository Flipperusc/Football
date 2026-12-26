"use client";

import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

const AdminShell = dynamic(() => import("@/components/AppShell").then(module => module.AppShell));

export function RouteShell({ children, aiConfigured }: { children: ReactNode; aiConfigured: boolean }) {
  const pathname = usePathname();
  if (pathname === "/" || /^\/matchdays\/[^/]+\/share$/.test(pathname)) return <>{children}</>;
  return <AdminShell aiConfigured={aiConfigured}>{children}</AdminShell>;
}
