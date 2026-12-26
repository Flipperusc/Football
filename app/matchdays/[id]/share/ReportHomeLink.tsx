"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { reportHomeHref } from "@/lib/public-matches";

export function ReportHomeLink() {
  const params = useSearchParams();
  return (
    <Link className="row-link" href={reportHomeHref(params)}>
      <ArrowLeft size={16} aria-hidden />返回球队首页
    </Link>
  );
}
