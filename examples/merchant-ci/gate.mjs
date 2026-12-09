// Run from the consumer project with the package installed locally.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Validate only fields that explain the public CLI exit.
function expectedExit(name, report) {
  if (name === "diagnose") {
    if (
      report.schemaVersion === 1 &&
      Array.isArray(report.operations) &&
      report.operations.length &&
      Array.isArray(report.findings) &&
      report.counts?.independentFindings === report.findings.length
    )
      return 0;
  } else if (name === "evaluate") {
    const verdict = report.policy?.verdict;
    if (report.overall?.provisional === true && verdict === "indeterminate")
      return 2;
    if (report.overall?.provisional === false) {
      if (verdict === "pass") return 0;
      if (verdict === "fail") return 1;
    }
  } else if (Array.isArray(report.changes)) {
    if (report.comparable === false && report.changes.length === 0) return 2;
    const trends = report.changes.map((change) => change.trend);
    const known = [
      "unchanged",
      "control-visibility-changed",
      "improved",
      "regressed",
      "indeterminate",
    ];
    if (
      report.comparable === true &&
      trends.length &&
      trends.every((trend) => known.includes(trend))
    ) {
      if (trends.includes("indeterminate")) return 2;
      return trends.includes("regressed") ? 1 : 0;
    }
  }
  throw new Error("Invalid gate report");
}

function gate(out) {
  mkdirSync(out, { mode: 0o700 }); // Exclusive directory for this run.
  const flags = new Set();
  const stages = {};
  const inputs = {};
  const save = (name, content) => writeFileSync(join(out, name), content);
  for (const name of ["baseline.json", "candidate.json", "policy.json"]) {
    try {
      const stat = statSync(name);
      if (
        !stat.isFile() ||
        stat.size > (name === "policy.json" ? 65536 : 32 * 1024 * 1024)
      )
        throw new Error();
      const bytes = readFileSync(name);
      inputs[name] = createHash("sha256").update(bytes).digest("hex");
      save(name, bytes);
    } catch {
      flags.add("input-error");
    }
  }
  const pkg = resolve("node_modules/kite-discovery-check");
  let version = null;
  try {
    version = JSON.parse(
      readFileSync(join(pkg, "package.json"), "utf8"),
    ).version;
  } catch {
    flags.add("execution-error");
  }
  function stage(name, args) {
    const child = spawnSync(
      process.execPath,
      [join(pkg, "dist/cli.js"), name, ...args, "--json"],
      {
        cwd: out,
        encoding: "utf8",
        timeout: 30_000,
        killSignal: "SIGKILL",
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const result = { exit: child.status, signal: child.signal };
    if (child.error) result.error = child.error.code;
    stages[name] = result;
    if (child.stderr) save(name + ".stderr.txt", child.stderr);
    if (child.stdout) save(name + ".json", child.stdout);
    try {
      if (child.error || child.signal || ![0, 1, 2].includes(child.status))
        throw new Error();
      if (!child.stdout) {
        const err = JSON.parse(child.stderr);
        if (
          child.status !== 2 ||
          err.status !== "CHECK_ERROR" ||
          err.code === "REPORT_FAILED"
        )
          throw new Error();
        flags.add("input-or-report-error");
        return;
      }
      const report = JSON.parse(child.stdout);
      if (child.status !== expectedExit(name, report)) throw new Error();
      if (name === "compare" && !report.comparable) flags.add("incompatible");
      else if (child.status === 2) flags.add("incomplete");
      else if (child.status === 1)
        flags.add(name === "compare" ? "regression" : "policy-failure");
    } catch {
      flags.add("execution-error");
    }
  }
  stage("evaluate", ["candidate.json", "--policy", "policy.json"]);
  stage("compare", ["baseline.json", "candidate.json"]);
  stage("diagnose", ["candidate.json"]);
  const exit = [
    "input-error",
    "execution-error",
    "input-or-report-error",
    "incompatible",
    "incomplete",
  ].some((k) => flags.has(k))
    ? 2
    : flags.size
      ? 1
      : 0;
  const manifest = {
    schemaVersion: 1,
    at: new Date().toISOString(),
    toolVersion: version,
    inputs,
    stages,
    reasons: [...flags],
    exit,
  };
  save("manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  save(
    "summary.md",
    [
      "# Discovery gate",
      "",
      "Result: " + ([...flags].join(", ") || "pass"),
      "",
      ...Object.entries(stages).map(
        ([k, v]) => "- " + k + ": " + (v.exit ?? v.signal ?? "failed to start"),
      ),
      "",
    ].join("\n"),
  );
  return exit;
}
try {
  if (process.argv.length !== 3) throw new Error();
  process.exitCode = gate(process.argv[2]);
} catch {
  console.error(
    "Gate could not create or finish its evidence directory. Supply a new directory with an existing parent.",
  );
  process.exitCode = 2;
}
