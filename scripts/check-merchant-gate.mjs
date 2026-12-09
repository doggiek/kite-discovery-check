import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";

export function checkMerchantGate(app) {
  const packageRoot = join(app, "node_modules/kite-discovery-check");
  const fixture = (path) =>
    JSON.parse(readFileSync(join(packageRoot, "examples", path)));
  const script = join(packageRoot, "examples/merchant-ci/gate.mjs");
  const ordinary = fixture("diagnostics/auxiliary.synthetic.json");
  const policy = fixture("evaluation/policy.json");
  const historical = fixture("recordings/oblique.json");
  const incomplete = fixture("recordings/oblique-evaluation.json");
  function ranked(first, second) {
    const copy = structuredClone(ordinary);
    for (const [index, rank] of [
      [1, first],
      [2, second],
    ]) {
      const output = copy.commands[index].output;
      const hit = output.lines[0];
      const earlier = Array.from({ length: rank - 1 }, (_, i) => ({
        ...hit,
        id: (i ? "c" : "b").repeat(24),
        rank: i + 1,
        host: "other.example",
      }));
      output.lines = [...earlier, { ...hit, rank }];
      output.shown = output.matched = rank;
    }
    return copy;
  }
  // The runner and its CLI children inherit the network guard and empty search path.
  const guard = join(app, "offline.cjs");
  writeFileSync(
    guard,
    "const deny=()=>{throw Error('network disabled')};global.fetch=deny;require('node:net').Socket.prototype.connect=deny;require('node:dns').lookup=deny;",
  );
  // Inject contradictory reports only in the selected CLI child.
  const inject = () => {
    const fault = JSON.parse(process.env.GATE_TEST_FAULT);
    if (!fault) return;
    if (fault.timeout && process.argv[1]?.endsWith("gate.mjs")) {
      const cp = require("node:child_process");
      const spawn = cp.spawnSync;
      cp.spawnSync = (bin, args, options) => {
        if (args[1] === fault.stage && options.timeout === 30_000)
          return spawn(bin, ["-e", "setInterval(() => {}, 1000)"], {
            ...options,
            timeout: 100,
          });
        return spawn(bin, args, options);
      };
      require("node:module").syncBuiltinESMExports();
    } else if (process.argv[2] === fault.stage && !fault.timeout) {
      console.log(fault.output);
      process.exit(fault.exit);
    }
  };
  writeFileSync(guard, "\n(" + inject.toString() + ")();", { flag: "a" });
  function scenario(
    name,
    baseline,
    candidate,
    threshold,
    expected,
    reason,
    broken = false,
    fault = null,
  ) {
    const cwd = join(app, name);
    mkdirSync(cwd);
    const bytes = JSON.stringify(baseline);
    writeFileSync(join(cwd, "baseline.json"), bytes);
    if (candidate !== undefined)
      writeFileSync(
        join(cwd, "candidate.json"),
        typeof candidate === "string" ? candidate : JSON.stringify(candidate),
      );
    writeFileSync(join(cwd, "policy.json"), JSON.stringify(threshold));
    // Each case is an independent consumer layout sharing the installed tarball.
    if (!broken)
      symlinkSync(
        join(app, "node_modules"),
        join(cwd, "node_modules"),
        "junction",
      );
    const run = () =>
      spawnSync(process.execPath, [script, "evidence"], {
        cwd,
        env: {
          ...process.env,
          PATH: "",
          NODE_OPTIONS: "--require " + JSON.stringify(guard),
          GATE_TEST_FAULT: JSON.stringify(fault),
        },
        encoding: "utf8",
      });
    const result = run();
    assert.equal(result.status, expected, name + " " + result.stderr);
    const report = (file) =>
      JSON.parse(readFileSync(join(cwd, "evidence", file + ".json")));
    const summary = report("manifest");
    assert.equal(summary.exit, expected);
    assert.ok(
      reason ? summary.reasons.includes(reason) : summary.reasons.length === 0,
      name + " " + summary.reasons,
    );
    assert.equal(readFileSync(join(cwd, "baseline.json"), "utf8"), bytes);
    assert.ok(existsSync(join(cwd, "evidence/summary.md")));
    const snapshot = readFileSync(join(cwd, "evidence/manifest.json"));
    assert.equal(run().status, 2);
    assert.deepEqual(
      readFileSync(join(cwd, "evidence/manifest.json")),
      snapshot,
    );
    console.log(
      name,
      JSON.stringify(summary.stages),
      summary.reasons,
      expected,
    );
    return report;
  }
  scenario("pass", ordinary, ordinary, policy, 0);
  const failed = scenario(
    "policy-failure",
    historical,
    historical,
    policy,
    1,
    "policy-failure",
  );
  assert.equal(failed("evaluate").policy.verdict, "fail");
  const reg = scenario(
    "regression",
    ranked(3, 1),
    ranked(1, 2),
    policy,
    1,
    "regression",
  )("compare");
  assert.ok(
    reg.metrics.current.overall.mrrAtK > reg.metrics.baseline.overall.mrrAtK,
  );
  assert.deepEqual(
    reg.changes.filter((x) => x.trend === "regressed").map((x) => x.query),
    [["locations"]],
  );
  const error = scenario(
    "incomplete",
    incomplete,
    incomplete,
    policy,
    2,
    "incomplete",
  );
  assert.ok(error("evaluate").overall.provisional);
  assert.ok(
    error("diagnose").findings.some((f) => f.code === "QUERY_WORDS_DROPPED"),
  );
  const mismatch = scenario(
    "incompatible",
    ordinary,
    historical,
    policy,
    2,
    "incompatible",
  )("compare");
  assert.equal(mismatch.comparable, false);
  assert.equal(mismatch.changes.length, 0);
  scenario(
    "invalid-policy",
    ordinary,
    ordinary,
    {},
    2,
    "input-or-report-error",
  );
  scenario("corrupt", ordinary, "{", policy, 2, "input-or-report-error");
  scenario("missing", ordinary, undefined, policy, 2, "input-error");
  scenario(
    "uninstalled",
    ordinary,
    ordinary,
    policy,
    2,
    "execution-error",
    true,
  );

  const faults = [
    [
      "false-pass",
      "evaluate",
      { overall: { provisional: false }, policy: { verdict: "fail" } },
      0,
    ],
    [
      "provisional-pass",
      "evaluate",
      { overall: { provisional: true }, policy: { verdict: "pass" } },
      0,
    ],
    [
      "missed-regression",
      "compare",
      { comparable: true, changes: [{ trend: "regressed" }] },
      0,
    ],
    ["false-incompatible", "compare", { comparable: false, changes: [] }, 0],
    [
      "unknown-trend",
      "compare",
      { comparable: true, changes: [{ trend: "unknown" }] },
      0,
    ],
    ["missing-fields", "diagnose", { findings: [] }, 0],
    ["invalid-json", "evaluate", null, 0],
    [
      "diagnose-exit",
      "diagnose",
      JSON.parse(readFileSync(join(app, "pass/evidence/diagnose.json"))),
      1,
    ],
  ];
  for (const [name, stage, report, exit] of faults) {
    scenario(name, ordinary, ordinary, policy, 2, "execution-error", false, {
      stage,
      output: report ? JSON.stringify(report) : "{",
      exit,
    });
  }
  const timed = scenario(
    "timeout",
    ordinary,
    ordinary,
    policy,
    2,
    "execution-error",
    false,
    { stage: "evaluate", timeout: true },
  );
  assert.equal(timed("manifest").stages.evaluate.error, "ETIMEDOUT");
  assert.equal(timed("manifest").stages.evaluate.signal, "SIGKILL");
  assert.equal(timed("manifest").stages.diagnose.exit, 0);
}
