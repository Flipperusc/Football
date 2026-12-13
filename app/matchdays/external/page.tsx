import { MatchEntryForm } from "@/components/MatchEntryForm";

export default function ExternalMatchDayPage() {
  return (
    <>
      <div className="page-title">
        <h1>队外赛录入</h1>
      </div>
      <MatchEntryForm type="EXTERNAL" />
    </>
  );
}
