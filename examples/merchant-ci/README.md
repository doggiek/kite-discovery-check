# Merchant discovery gate

Use this example in a consumer repository running Node 22+. It reads three files in the working directory and invokes the locally installed CLI. The two recordings carry their own origin, operation, method, path, query roles, Top K and client version. The policy sets absolute thresholds. Comparison also checks every primary against the approved baseline.

## First offline run

Start in a new directory with Git, Node 22+ and npm. The commands select the first main commit that introduced the 0.4.0 package version. Record the printed SHA for subsequent builds. Building the source uses the network. The consumer installs the local archive offline.

```sh
git clone https://github.com/doggiek/kite-discovery-check.git tool-source
revision=$(git -C tool-source log --first-parent --reverse --format=%H -S'"version": "0.4.0"' origin/main -- package.json | head -n 1)
git -C tool-source checkout --detach "$revision"
git -C tool-source rev-parse HEAD
mkdir -p merchant/vendor
(cd tool-source && npm ci && npm pack --pack-destination ../merchant/vendor)
cd merchant
npm init -y
npm install --offline --ignore-scripts --no-audit --no-fund ./vendor/kite-discovery-check-0.4.0.tgz
cp node_modules/kite-discovery-check/examples/merchant-ci/gate.mjs .
cp node_modules/kite-discovery-check/examples/merchant-ci/workflow.yml .
cp node_modules/kite-discovery-check/examples/diagnostics/auxiliary.synthetic.json baseline.json
cp baseline.json candidate.json
cp node_modules/kite-discovery-check/examples/evaluation/policy.json policy.json
node gate.mjs first-run
cat first-run/summary.md
```

The historical 0.3.0 compatibility baseline is commit `28988fbb498f966b783b052c7e4a4c2e412de5d0`. The gate and workflow ship in 0.4.0.

The demonstration uses an explicitly synthetic recording with two discovered primaries and one failed auxiliary control. Gate exit 0 is expected. Its diagnostic finding remains available. Include the archive, package manifest, lockfile, gate script and three reviewed input files in the consumer repository. Keep tool-source, node_modules and evidence directories outside version control. Install the supplied workflow as follows.

```sh
mkdir -p .github/workflows
cp workflow.yml .github/workflows/discovery.yml
```

## Use your service

Copy an installed examples/evaluation config and edit origin, method, path, stable operation ID, primary buyer tokens, control queries, exact ksearchVersion and topK. Choose the policy thresholds before capture. For fresh observations install the matching official Passport ksearch client through its documented distribution or reuse your existing installation. Confirm its version. Capture requires only public search and card details.

```sh
cp node_modules/kite-discovery-check/examples/evaluation/agent402.json target.json
ksearch --version
./node_modules/.bin/kite-discovery-check capture target.json observed.json --json
```

Capture creates a new file. A nonzero exit can still leave a recording with valid evidence of a miss or an error. Inspect replay and diagnose before choosing your first baseline. In a reviewed change explicitly approve a recording as baseline.json with its source and capture date. Supply a separately captured candidate.json for the same config. Keep policy.json under review. Run the gate with a fresh output directory every time. For a deliberate new query set, collect and approve a separate baseline.

## Read and share a run

Exit 0 passes both policy and individual comparison. Exit 1 means a failed threshold or a regressed primary. Exit 2 takes precedence for incompatible inputs, incomplete evidence, invalid inputs or execution problems. A successful diagnose stage means the report was generated. In compare.json inspect changes by operation ID and query. In evaluate.json inspect policy checks and provisional metrics. Open diagnose.json for findings, evidence references, affected query roles and actions. If only the baseline is incomplete, run diagnose on baseline.json too.

The manifest includes wall-clock time, installed package version, input SHA-256 hashes, stage exits and signals. The comparison stamps record the two capture times, client versions and recording kinds. The evidence directory contains exact input snapshots, JSON reports, emitted stderr and a Markdown verdict. A missing input is omitted and results in gate failure. A CLI parsing or report-generation diagnostic that lacks a specific code is retained as input-or-report-error. Inspect the stage stderr before assigning a cause. An unexpected exit, signal, missing executable or unreadable report is an execution error.

CI uploads the manifest and summary even after the gate fails. The failing step keeps the job red. Full reports and inputs may identify services, queries or card IDs and contain merchant-controlled content. Review them locally before sharing via an approved channel. Minimized observations still identify services. Mark captures, historical replay, and modified synthetic fixtures with their provenance. Review stdout and stderr for sensitive data and local paths. Never include account or payment material.

Baseline approval is a separate human decision. Inspect the evidence, review the proposed recording and config, document the intended change, and approve a new baseline through normal repository review. The gate only reads the three inputs and creates a new output directory. An existing destination is rejected. Local replay establishes client catalog visibility for the recorded window. Merchant intent, future ranking and settlement require separate evidence.

Each offline stage has a 30-second timeout and a 64 MiB output limit per stream. This allows headroom for parsing bounded recordings while keeping three stalled local processes within the CI job budget. A timeout kills that CLI child, records ETIMEDOUT and the signal, and still allows later stages to run. The bound covers individual CLI processes, excluding filesystem operations in the parent. Contradictory verdicts, trends or report exits fail the gate with exit 2.
