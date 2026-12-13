import { MatchEntryForm } from "@/components/MatchEntryForm";

export default function InternalFourTeamMatchDayPage() {
  return (
    <>
      <div className="page-title">
        <h1>队内四队录入</h1>
      </div>
      <MatchEntryForm type="INTERNAL" internalFormat="FOUR_TEAM" />
    </>
  );
}
