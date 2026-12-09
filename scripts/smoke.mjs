import { checkMerchantGate } from "./check-merchant-gate.mjs";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "kite-package-"));
function run(bin, args, cwd, expected = 0, env = {}) {
  const result = spawnSync(bin, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
      npm_config_cache: join(dir, "cache"),
      npm_config_offline: "true",
      npm_config_loglevel: "error",
    },
  });
  assert.equal(
    result.status,
    expected,
    result.error?.message ?? result.stderr + result.stdout,
  );
  if (args[0] === "diagnose" && expected === 2) {
    assert.equal(result.stdout, "");
    assert.equal(JSON.parse(result.stderr).code, "INPUT_INVALID");
  }
  return result.stdout;
}
try {
  const [packed] = JSON.parse(
    run("npm", ["pack", "--json", "--pack-destination", dir], process.cwd()),
  );
  assert.ok(packed.files.every((f) => !f.path.startsWith("local-recordings/")));
  const app = join(dir, "consumer");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), '{"private":true}');
  run(
    "npm",
    [
      "install",
      "--offline",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      join(dir, packed.filename),
    ],
    app,
  );
  const bin = join(app, "node_modules/.bin/kite-discovery-check");
  assert.match(run(bin, ["--help"], app), /diagnose RECORDING/);
  const fixture =
    "node_modules/kite-discovery-check/examples/recordings/oblique.json";
  const report = JSON.parse(run(bin, ["replay", fixture, "--json"], app, 1));
  assert.deepEqual(
    report.results.map((v) => v.status),
    ["DISCOVERED", "QUERY_MISS"],
  );
  assert.equal(
    JSON.parse(run(bin, ["compare", fixture, fixture, "--json"], app))
      .comparable,
    true,
  );
  const evaluation = JSON.parse(run(bin, ["evaluate", fixture, "--json"], app));
  assert.equal(evaluation.overall.hitRateAtK, 0.5);
  const policy =
    "node_modules/kite-discovery-check/examples/evaluation/policy.json";
  run(bin, ["evaluate", fixture, "--policy", policy], app, 1);
  run(
    bin,
    ["evaluate", fixture.replace("oblique.json", "oblique-evaluation.json")],
    app,
    2,
  );
  const synthetic =
    "node_modules/kite-discovery-check/examples/diagnostics/auxiliary.synthetic.json";
  const diagnostic = JSON.parse(
    run(bin, ["diagnose", synthetic, "--json"], app),
  );
  assert.equal(diagnostic.counts.independentFindings, 1);
  assert.match(run(bin, ["diagnose", synthetic], app), /does not block/);
  run(bin, ["diagnose", "absent", "--json"], app, 2);
  const archive = join(app, "capture.json");
  run(
    process.execPath,
    [
      bin,
      "capture",
      "node_modules/kite-discovery-check/examples/agent402.json",
      archive,
    ],
    app,
    2,
    { PATH: dir },
  );
  run(bin, ["diagnose", archive], app);
  checkMerchantGate(app);
  if (process.argv[2]) {
    for (const name of ["pass", "policy-failure", "incomplete"]) {
      const target = join(process.argv[2], name);
      mkdirSync(target, { recursive: true });
      for (const file of ["manifest.json", "summary.md"])
        copyFileSync(join(app, name, "evidence", file), join(target, file));
    }
  }
  console.log(
    "Packed CLI installed with an empty offline npm cache; help, replay, evaluate, compare, diagnose and bounded capture passed.",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
