import {
  evaluateRecording,
  type Observation,
  type Status,
} from "./evaluate.js";
import {
  completeWindow,
  EvidenceError,
  expectedWords,
  key,
  readPage,
  recordingSchema,
  searchArgs,
  type EvidenceCode,
} from "./model.js";
import { summarize } from "./metrics.js";

type Code =
  | EvidenceCode
  | "CONTROL_ONLY_HIT"
  | "TARGET_NOT_OBSERVED"
  | "OBSERVED_ECHO_COLLISION";
const rules: Record<Code, [string, string, string]> = {
  COMMAND_MISSING: [
    "A required command is absent.",
    "inspect-command",
    "Locate the expected argv or collect a new recording.",
  ],
  COMMAND_FAILED: [
    "A recorded command failed.",
    "inspect-command",
    "Inspect its exit status and collect fresh evidence.",
  ],
  VERSION_INVALID: [
    "The client version could not be verified.",
    "check-version",
    "Verify the version command output.",
  ],
  VERSION_MISMATCH: [
    "The recorded version differs from the configured version.",
    "check-version",
    "Verify the pinned client before collecting new evidence.",
  ],
  SEARCH_SHAPE_INVALID: [
    "The search response has an incompatible shape.",
    "inspect-page",
    "Check the recorded page against the client format.",
  ],
  WINDOW_INVALID: [
    "The ranked window is inconsistent with the requested window.",
    "inspect-window",
    "Verify K, counts, unique card IDs and contiguous ranks.",
  ],
  QUERY_ECHO_MISMATCH: [
    "The echoed tokens differ from the expected ordered tokens.",
    "inspect-echo",
    "Compare the original argv and recorded echo.",
  ],
  QUERY_WORDS_DROPPED: [
    "Strict acceptance rejects a query with dropped words.",
    "confirm-query",
    "Confirm the intended task before testing a shorter expression on a separate baseline.",
  ],
  DETAIL_INVALID: [
    "The required card detail has an incompatible shape.",
    "inspect-card",
    "Verify the recorded card detail.",
  ],
  ROW_DETAIL_CONFLICT: [
    "The ranked row and card do not verify the same target.",
    "inspect-card",
    "Check the row and detail against the configured route.",
  ],
  CONTROL_ONLY_HIT: [
    "Only control evidence verifies the operation.",
    "compare-tasks",
    "Review the buyer task alongside the verified control.",
  ],
  TARGET_NOT_OBSERVED: [
    "All necessary windows completed without verifying the operation.",
    "check-target",
    "Check the configured route and intended catalog exposure.",
  ],
  OBSERVED_ECHO_COLLISION: [
    "Distinct commands recorded identical ordered words. This alone cannot establish task equivalence, identical results or ranking causes.",
    "review-independence",
    "Review each expression and its role using the original recording.",
  ],
};
type Role = "primary" | "control";
type Ref =
  | { argv: string[]; commandIndex: number; at: string; pointer: string }
  | { expectedArgv: string[] };
type Impact = {
  operation: string;
  role: Role;
  configPointer: string;
  primaryPointer: string;
  verdict: Status;
  impact: "blocking" | "auxiliary" | "context";
};
type Finding = {
  id: string;
  code: Code;
  scope: "command" | "query" | "recording";
  affected: Impact[];
  facts: object;
  evidenceRefs: Ref[];
  interpretation: string;
  hypotheses: string[];
  recommendedActions: { id: string; text: string }[];
};

function inspectEcho(
  command: Parameters<typeof readPage>[0],
  tokens: string[],
  top: number,
) {
  try {
    const page = readPage(command);
    if (!completeWindow(page, top)) return null;
    const expected = expectedWords(tokens),
      { words, dropped } = page.query;
    // Expose only tokens drawn from this public query. A malformed echo may carry unrelated data.
    if (![...words, ...dropped].every((w) => expected.includes(w))) return null;
    const ordered = (part: string[]) =>
      key(part) === key(expected.filter((w) => part.includes(w)));
    const eligible =
      words.length > 0 &&
      ordered(words) &&
      ordered(dropped) &&
      words.length + dropped.length === expected.length &&
      words.every((w) => !dropped.includes(w));
    return {
      expectedWords: expected,
      observedWords: words,
      dropped,
      matched: page.matched,
      shown: page.shown,
      collisionEligible: eligible,
    };
  } catch (e) {
    if (e instanceof EvidenceError) return null;
    throw e;
  }
}

type SearchObservation = {
  argv: string[];
  echo: ReturnType<typeof inspectEcho>;
  uses: Impact[];
};
export class InvalidRecording extends Error {}
export function diagnose(input: unknown) {
  const parsed = recordingSchema.safeParse(input);
  if (!parsed.success)
    throw new InvalidRecording(
      "Invalid recording at " +
        JSON.stringify(parsed.error.issues[0]?.path ?? []),
    );
  const recording = parsed.data,
    c = recording.config;
  const failures = new WeakMap<
    Observation,
    { argv: string[]; code: EvidenceCode }
  >();
  const report = evaluateRecording(recording, (o, argv, e) =>
    failures.set(o, { argv, code: e.code }),
  );
  const index = new Map(recording.commands.map((v, i) => [key(v.argv), i]));
  function ref(argv: string[], suffix = ""): Ref {
    const i = index.get(key(argv));
    return i === undefined
      ? { expectedArgv: argv }
      : {
          argv,
          commandIndex: i,
          at: recording.commands[i]!.at,
          pointer: "/commands/" + i + suffix,
        };
  }
  const groups = new Map<string, Finding>();
  function finding(
    identity: string,
    code: Code,
    scope: Finding["scope"],
    facts: object,
    refs: Ref[],
    effects: Impact[],
  ) {
    let f = groups.get(identity);
    if (!f) {
      const [interpretation, id, text] = rules[code];
      f = {
        id: "F" + (groups.size + 1),
        code,
        scope,
        facts,
        evidenceRefs: [],
        interpretation,
        hypotheses: [],
        recommendedActions: [{ id, text }],
        affected: [],
      };
      groups.set(identity, f);
    }
    for (const reference of refs) {
      if (
        !f.evidenceRefs.some(
          (r) => JSON.stringify(r) === JSON.stringify(reference),
        )
      )
        f.evidenceRefs.push(reference);
    }
    f.affected.push(...effects);
    return f.id;
  }
  const echoAnalysisSupported =
    report.actualVersion === "6.13.9" &&
    report.actualVersion === c.ksearchVersion;
  const searches = new Map<string, SearchObservation>();
  let cursor = 0;
  const operations = c.operations.map((op, i) => {
    const base = "/config/operations/" + i;
    const primaries = op.primary.map((_, j) => {
      const result = report.results[cursor++]!,
        primaryPointer = base + "/primary/" + j;
      const observations = [result.primary, ...result.controls];
      const effects: Impact[] = [];
      const queries = observations.map((o, k) => {
        const role = k === 0 ? "primary" : "control",
          pointer = k === 0 ? primaryPointer : base + "/controls/" + (k - 1);
        const failure = failures.get(o);
        const blocking =
          k === 0 || (!result.primary.error && result.status === "CHECK_ERROR");
        const effect: Impact = {
          operation: op.id,
          role,
          configPointer: pointer,
          primaryPointer,
          verdict: result.status,
          impact: failure ? (blocking ? "blocking" : "auxiliary") : "context",
        };
        effects.push(effect);
        const argv = searchArgs(o.query, c.topK),
          id = key(argv),
          idx = index.get(id);
        let search = searches.get(id);
        if (!search) {
          search = {
            argv,
            echo: echoAnalysisSupported
              ? inspectEcho(
                  idx === undefined ? undefined : recording.commands[idx],
                  o.query,
                  c.topK,
                )
              : null,
            uses: [],
          };
          searches.set(id, search);
        }
        search.uses.push(effect);
        const refs = o.refs.map((a) => ref(a));
        let errorFinding: string | null = null;
        if (failure) {
          const failed = ref(failure.argv);
          const command =
            "commandIndex" in failed
              ? recording.commands[failed.commandIndex]
              : undefined;
          const facts = command
            ? {
                exitCode: command.exitCode,
                ...(failure.code === "QUERY_WORDS_DROPPED" && search.echo
                  ? { dropped: search.echo.dropped }
                  : {}),
              }
            : {};
          const evidence =
            failure.code === "ROW_DETAIL_CONFLICT"
              ? [ref(argv), failed]
              : [failed];
          if (
            failure.code === "QUERY_WORDS_DROPPED" ||
            failure.code === "QUERY_ECHO_MISMATCH"
          ) {
            evidence.push(
              ref(argv, "/output/query/words"),
              ref(argv, "/output/query/dropped"),
            );
          }
          errorFinding = finding(
            key([failure.code, ...failure.argv]),
            failure.code,
            "command",
            facts,
            evidence,
            [effect],
          );
        }
        return {
          role,
          configPointer: pointer,
          rawQuery: o.query,
          echo: search.echo,
          evidenceRefs: refs,
          errorFinding,
          hit: o.hit
            ? {
                ...o.hit,
                withinTop1: o.hit.rank === 1,
                withinTop3: c.topK >= 3 ? o.hit.rank <= 3 : null,
                atWindowEdge: o.hit.rank === c.topK,
                rowRef: ref(argv, "/output/lines/" + (o.hit.rank - 1)),
              }
            : null,
        };
      });
      if (result.status === "QUERY_MISS" || result.status === "NOT_OBSERVED") {
        const code =
          result.status === "QUERY_MISS"
            ? "CONTROL_ONLY_HIT"
            : "TARGET_NOT_OBSERVED";
        const witnesses = queries.filter(
          (q, k) => k === 0 || code === "TARGET_NOT_OBSERVED" || q.hit,
        );
        finding(
          primaryPointer,
          code,
          "query",
          {
            verifiedControlHits: witnesses
              .filter((q) => q.role === "control" && q.hit)
              .map((q) => ({
                configPointer: q.configPointer,
                rank: q.hit!.rank,
                card: q.hit!.card,
              })),
          },
          witnesses.flatMap((q) => q.evidenceRefs),
          effects.filter((e) =>
            witnesses.some((q) => q.configPointer === e.configPointer),
          ),
        );
      }
      return { configPointer: primaryPointer, status: result.status, queries };
    });
    return {
      id: op.id,
      method: op.method,
      url: c.origin + op.path,
      configPointer: base,
      primaries,
    };
  });
  const collisions = new Map<string, SearchObservation[]>();
  for (const s of searches.values()) {
    if (!s.echo?.collisionEligible) continue;
    const id = key(s.echo.observedWords),
      group = collisions.get(id);
    if (group) group.push(s);
    else collisions.set(id, [s]);
  }
  for (const [id, g] of collisions)
    if (g.length > 1) {
      finding(
        id,
        "OBSERVED_ECHO_COLLISION",
        "recording",
        {
          members: g.map((s) => ({
            argv: s.argv,
            words: s.echo!.observedWords,
            dropped: s.echo!.dropped,
          })),
        },
        g.map((s) => ref(s.argv, "/output/query")),
        g.flatMap((s) =>
          s.uses.map((u) => ({ ...u, impact: "context" as const })),
        ),
      );
    }
  const findings = [...groups.values()];
  const affected = (role: Role) =>
    new Set(
      findings.flatMap((f) =>
        f.affected.filter((a) => a.role === role).map((a) => a.configPointer),
      ),
    ).size;
  const byPrimary = new Map<string, Set<string>>();
  for (const f of findings)
    for (const a of f.affected) {
      const ids = byPrimary.get(a.primaryPointer) ?? new Set<string>();
      ids.add(f.id);
      byPrimary.set(a.primaryPointer, ids);
    }
  const linkedOperations = operations.map((op) => ({
    ...op,
    primaries: op.primaries.map((p) => ({
      ...p,
      findingIds: [...(byPrimary.get(p.configPointer) ?? [])],
    })),
  }));
  return {
    schemaVersion: 1,
    recording: {
      kind: report.kind,
      at: report.at,
      expectedVersion: c.ksearchVersion,
      actualVersion: report.actualVersion,
      echoAnalysisSupported,
      topK: c.topK,
    },
    counts: {
      distinctSearchCommands: [...searches.keys()].filter((id) => index.has(id))
        .length,
      independentFindings: findings.length,
      affectedPrimaryVerdicts: byPrimary.size,
      affectedQueries: {
        primary: affected("primary"),
        control: affected("control"),
      },
      acceptanceStatus: summarize(report).overall.statusCounts,
    },
    operations: linkedOperations,
    findings,
  };
}
