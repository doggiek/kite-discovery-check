import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diagnose, InvalidRecording } from "../dist/diagnostics.js";
import { searchArgs } from "../dist/model.js";

function read(path) {
  return JSON.parse(
    readFileSync(new URL("../examples/" + path, import.meta.url)),
  );
}
const sample = () => read("diagnostics/auxiliary.synthetic.json");
const collisions = (r) =>
  diagnose(r).findings.filter((f) => f.code === "OBSERVED_ECHO_COLLISION");
function pair() {
  const r = sample(),
    op = r.config.operations[0];
  op.primary = [["venues"], ["venues", "for"]];
  r.commands[2].argv = searchArgs(op.primary[1], 3);
  r.commands[2].output.query = { words: ["venues"], dropped: ["for"], top: 3 };
  return r;
}
test("shared control failure and references, without leaking command payload", () => {
  const r = sample();
  r.commands[3].error = "SECRET_SENTINEL";
  r.commands[1].output.extra = "SECRET_SENTINEL";
  const before = structuredClone(r),
    a = diagnose(r);
  assert.deepEqual(r, before);
  assert.deepEqual(a, diagnose(r));
  assert.ok(!JSON.stringify(a).includes("SECRET_SENTINEL"));
  assert.deepEqual(a.counts.affectedQueries, { primary: 0, control: 1 });
  assert.equal(a.counts.acceptanceStatus.DISCOVERED, 2);
  assert.equal(a.counts.independentFindings, 1);
  assert.equal(a.counts.affectedPrimaryVerdicts, 2);
  const [f] = a.findings;
  assert.equal(f.code, "COMMAND_FAILED");
  assert.equal(f.affected.length, 2);
  assert.ok(f.affected.every((v) => v.impact === "auxiliary"));
  assert.equal(f.evidenceRefs[0].commandIndex, 3);
  for (const p of a.operations[0].primaries)
    assert.deepEqual(p.findingIds, [f.id]);
});
test("valid control outranks a separate control error on a primary miss", () => {
  const r = sample();
  const op = r.config.operations[0];
  op.primary = [["venues"]];
  op.controls.push(["locations"]);
  Object.assign(r.commands[1].output, { matched: 0, shown: 0, lines: [] });
  const a = diagnose(r);
  assert.equal(a.operations[0].primaries[0].status, "QUERY_MISS");
  assert.equal(
    a.findings.find((f) => f.code === "COMMAND_FAILED").affected[0].impact,
    "auxiliary",
  );
  const f = a.findings.find((f) => f.code === "CONTROL_ONLY_HIT");
  assert.equal(f.facts.verifiedControlHits[0].rank, 1);
  op.controls.pop();
  assert.equal(diagnose(r).findings[0].affected[0].impact, "blocking");
});
for (const [code, change] of Object.entries({
  COMMAND_MISSING: (r) => r.commands.shift(),
  COMMAND_FAILED: (r) => (r.commands[0].exitCode = 1),
  VERSION_INVALID: (r) => (r.commands[0].output = "invalid"),
  VERSION_MISMATCH: (r) => (r.config.ksearchVersion = "0.0.0"),
  SEARCH_SHAPE_INVALID: (r) => delete r.commands[1].output.query,
  WINDOW_INVALID: (r) => (r.commands[1].output.shown = 2),
  QUERY_ECHO_MISMATCH: (r) =>
    (r.commands[1].output.query.words = ["different"]),
  QUERY_WORDS_DROPPED: (r) => (r.commands[1].output.query.dropped = ["venues"]),
  DETAIL_INVALID: (r) => delete r.commands[4].output.method,
  ROW_DETAIL_CONFLICT: (r) => (r.commands[4].output.method = "POST"),
})) {
  test("evidence boundary: " + code, () => {
    const r = sample();
    change(r);
    const a = diagnose(r),
      p = a.operations[0].primaries[0],
      f = a.findings.find((f) => f.code === code);
    assert.ok(f);
    assert.equal(p.status, "CHECK_ERROR");
    assert.equal(p.queries[0].hit, null);
    assert.equal(p.queries[0].errorFinding, f.id);
    if (code === "COMMAND_MISSING")
      assert.deepEqual(f.evidenceRefs, [{ expectedArgv: ["--version"] }]);
  });
}
test("collision requires two recorded commands; diagnoses preserve both verdicts", () => {
  const r = pair();
  const a = diagnose(r);
  const [f] = collisions(r);
  assert.deepEqual(
    f.facts.members.map((m) => m.dropped),
    [[], ["for"]],
  );
  assert.equal(a.counts.acceptanceStatus.CHECK_ERROR, 1);
  assert.equal(a.counts.acceptanceStatus.DISCOVERED, 1);
  for (const keep of [0, 1]) {
    const single = structuredClone(r);
    single.config.operations[0].primary = [
      r.config.operations[0].primary[keep],
    ];
    single.config.operations.push({
      ...structuredClone(single.config.operations[0]),
      id: "other",
    });
    assert.deepEqual(collisions(single), []); // Unused commands, cross-recording state and shared argv cannot form a group.
  }
});
for (const [label, change] of Object.entries({
  unknown: (r) => {
    r.commands[0].output = "ksearch 7.0.0";
    r.config.ksearchVersion = "7.0.0";
  },
  missing: (r) => r.commands.splice(2, 1),
  incomplete: (r) => (r.commands[2].output.matched = 3),
  top: (r) => (r.commands[2].output.query.top = 2),
  empty: (r) => (r.commands[2].output.query.words = []),
  extra: (r) => (r.commands[2].output.query.dropped = ["SECRET_TOKEN"]),
  unreported: (r) => (r.commands[2].output.query.dropped = []),
  overlap: (r) => (r.commands[2].output.query.dropped = ["venues"]),
  duplicate: (r) => (r.commands[2].output.query.dropped = ["for", "for"]),
  reordered: (r) => {
    for (const i of [0, 1]) {
      const tokens = ["rooms", ...r.config.operations[0].primary[i]];
      r.config.operations[0].primary[i] = tokens;
      r.commands[i + 1].argv = searchArgs(tokens, 3);
      r.commands[i + 1].output.query.words = ["venues", "rooms"];
    }
  },
})) {
  test("exclude ineligible collision: " + label, () => {
    const r = pair();
    change(r);
    assert.deepEqual(collisions(r), []);
    assert.ok(!JSON.stringify(diagnose(r)).includes("SECRET_TOKEN"));
  });
}
test("unexpected exceptions propagate; malformed envelope fails separately", () => {
  assert.throws(() => diagnose({}), InvalidRecording);
  const r = sample();
  Object.defineProperty(r, "commands", {
    get() {
      throw new TypeError("unexpected");
    },
  });
  assert.throws(() => diagnose(r), TypeError);
});
for (const name of ["oblique", "agent402"])
  test("real historical windows: " + name, () => {
    const r = read("recordings/" + name + "-evaluation.json");
    const a = diagnose(r);
    assert.equal(a.counts.distinctSearchCommands, 9);
    assert.deepEqual(collisions(r), []);
    assert.equal(a.counts.acceptanceStatus.CHECK_ERROR, 1);
    assert.ok(a.findings.some((f) => f.code === "QUERY_WORDS_DROPPED"));
    if (name === "agent402")
      assert.ok(a.findings.some((f) => f.code === "TARGET_NOT_OBSERVED"));
  });

test("dropped words point to the recorded fields and command time", () => {
  const r = pair();
  const f = diagnose(r).findings.find((f) => f.code === "QUERY_WORDS_DROPPED");
  for (const field of ["words", "dropped"]) {
    const ref = f.evidenceRefs.find(
      (v) => v.pointer === "/commands/2/output/query/" + field,
    );
    assert.equal(ref?.at, r.commands[2].at);
    assert.deepEqual(ref.argv, r.commands[2].argv);
  }
});

test("text makes unavailable analysis and empty hypotheses explicit", async () => {
  const { diagnosticText } = await import("../dist/diagnostic-report.js");
  const r = pair();
  r.commands.shift();
  const text = diagnosticText(diagnose(r));
  assert.match(text, /expected 6\.13\.9/);
  assert.match(text, /echo analysis unavailable/);
  assert.match(text, /Hypotheses \[\]/);
});
