import type { diagnose } from "./diagnostics.js";
export function diagnosticText(r: ReturnType<typeof diagnose>) {
  const lines = [
    r.recording.kind +
      " | " +
      r.recording.at +
      " | ksearch " +
      (r.recording.actualVersion ?? "unknown") +
      " | Top " +
      r.recording.topK,
    "expected " +
      r.recording.expectedVersion +
      " | echo analysis " +
      (r.recording.echoAnalysisSupported ? "supported" : "unavailable"),
    JSON.stringify(r.counts),
  ];
  for (const op of r.operations) {
    lines.push(op.id + " " + op.method + " " + op.url);
    for (const p of op.primaries) {
      lines.push("  " + p.status + " " + p.configPointer);
      for (const q of p.queries) {
        lines.push(
          "    " +
            q.role +
            " " +
            JSON.stringify(q.rawQuery) +
            (q.hit
              ? " verified #" +
                q.hit.rank +
                " " +
                q.hit.card +
                " | @1 " +
                q.hit.withinTop1 +
                " @3 " +
                (q.hit.withinTop3 ?? "n/a") +
                " window edge " +
                q.hit.atWindowEdge
              : "") +
            (q.errorFinding ? " " + q.errorFinding : ""),
        );
        if (q.echo)
          lines.push(
            "      expected " +
              JSON.stringify(q.echo.expectedWords) +
              " | echoed " +
              JSON.stringify(q.echo.observedWords) +
              " | dropped " +
              JSON.stringify(q.echo.dropped) +
              " | shown " +
              q.echo.shown +
              "/" +
              q.echo.matched,
          );
        if (q.hit) lines.push("      row " + JSON.stringify(q.hit.rowRef));
        lines.push("      evidence " + JSON.stringify(q.evidenceRefs));
      }
    }
  }
  for (const f of r.findings) {
    lines.push(
      f.id + " " + f.code,
      "  Interpretation " + f.interpretation,
      "  Hypotheses " + JSON.stringify(f.hypotheses),
      "  Facts " + JSON.stringify(f.facts),
      "  Evidence " + JSON.stringify(f.evidenceRefs),
    );
    for (const a of f.affected)
      lines.push(
        "  " +
          a.configPointer +
          " → " +
          a.primaryPointer +
          " " +
          a.verdict +
          " (" +
          (a.impact === "auxiliary"
            ? "auxiliary; does not block this verdict"
            : a.impact) +
          ")",
      );
    for (const a of f.recommendedActions) lines.push("  Next: " + a.text);
  }
  return lines.join("\n");
}
