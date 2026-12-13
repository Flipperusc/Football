import { MatchEntryForm } from "@/components/MatchEntryForm";

export default function InternalMatchDayPage() {
  return (
    <>
      <div className="page-title">
        <h1>队内赛录入</h1>
      </div>
      <MatchEntryForm type="INTERNAL" />
    </>
  );
}
