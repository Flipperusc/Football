import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ClubIdentity } from "@/components/ClubIdentity";
import { prisma } from "@/lib/prisma";

async function ReportIdentity() {
  // The same public logo as the homepage, without loading the entire season overview.
  const settings = await prisma.teamSetting.findUnique({
    where: { id: "default" },
    select: { logoUrl: true }
  }).catch(() => null);
  return <ClubIdentity logoUrl={settings?.logoUrl} />;
}

export default function ReportLayout({ children }: { children: ReactNode }) {
  return (
    <div className="public-share-page">
      <header className="report-bar">
        <div className="report-width">
          <Suspense fallback={<ClubIdentity />}><ReportIdentity /></Suspense>
          <Link className="row-link" href="/"><ArrowLeft size={16} />返回球队首页</Link>
        </div>
      </header>
      {children}
    </div>
  );
}
