import type { IncidentState } from "@devrescue/contracts";
import type { Demo, IncidentDetail, Probe } from "./schema";

export function label(value: string) {
  return value
    .toLowerCase()
    .replaceAll(/[_\-.]/g, " ")
    .replace(/^\w/, (first) => first.toUpperCase());
}
export function when(value: string | number | null | undefined) {
  return value == null
    ? "—"
    : new Date(value).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
}
export function stateTone(state: IncidentState) {
  if (state === "RECOVERED") return "good";
  if (
    ["AI_UNAVAILABLE", "VALIDATION_FAILED", "REJECTED", "RECONCILIATION_REQUIRED"].includes(state)
  )
    return "bad";
  if (state === "CLOSED_BY_RESET") return "neutral";
  if (["DETECTED", "AWAITING_APPROVAL", "ROLLING_BACK", "ROLLBACK_COMPLETE"].includes(state))
    return "warn";
  return "accent";
}
export function isCurrent(incident: IncidentDetail, demo: Demo | undefined) {
  const { proposal } = incident;
  return Boolean(
    demo &&
    proposal &&
    demo.epoch === proposal.epoch &&
    demo.configRevision === proposal.expectedRevision &&
    incident.targetRevision === proposal.expectedRevision,
  );
}
export function canDecide(
  incident: IncidentDetail,
  demo: Demo | undefined,
  decision: "approve" | "reject",
) {
  const { validation, proposal } = incident;
  return (
    isCurrent(incident, demo) &&
    incident.state === "AWAITING_APPROVAL" &&
    incident.actionsAllowed.includes(decision) &&
    !incident.decision &&
    !incident.recovery &&
    validation?.status === "passed" &&
    validation.cleanup === "clean" &&
    validation.revision === proposal?.expectedRevision &&
    validation.outcomes?.engine === "docker" &&
    validation.outcomes.exitCode === 0 &&
    validation.outcomes.report?.jobId === validation.id &&
    validation.outcomes.report.manifestDigest === validation.manifestDigest
  );
}
export function probePoints(items: Probe[]) {
  return items
    .slice(0, 24)
    .reverse()
    .map((item) => ({
      time: new Date(item.observedAt).getTime(),
      request: item.payload.legs.find((leg) => leg.leg === "request")?.elapsedMs ?? null,
      ready: item.payload.legs.find((leg) => leg.leg === "ready")?.elapsedMs ?? null,
    }));
}
