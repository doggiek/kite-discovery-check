# Discovery diagnostics

## Background and scope

Local implementation on November 27, 2026. Core code review passed on December 3. Week 2 recordings each had one dropped-token evidence error. A merchant needs to locate that evidence and understand which primary verdicts it affects.

## Implementation and validation

The offline report joins the existing acceptance decisions to typed errors, original command references and verified ranks. A synthetic sample demonstrates two primary hits sharing one auxiliary control failure. Tests also cover decisive control hits, incomplete evidence, unknown versions and contradictory echoes.

## Merchant experiments

The original full Agent402 and Oblique recordings each contained nine distinct configured search commands and zero echo collisions. For each merchant a new configuration appended one short primary expression, preserving every original query and control. Both fresh 6.13.9 captures used Top 10 and contained ten distinct search commands.

| Target                | Original primary             | Appended primary          | Observed result                                                                                                                                                              |
| --------------------- | ---------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent402 Demand Radar | unmet demand for services    | unmet demand services     | Both echoed unmet / demand / services. The long expression dropped for and yielded CHECK_ERROR. The short expression dropped nothing and yielded NOT_OBSERVED.               |
| Oblique Category Heat | payments by service category | payments service category | Both echoed payments / service / category. The long expression dropped by and yielded CHECK_ERROR. The short expression dropped nothing and verified the GET card at rank 3. |

Each new recording has one observed collision. Different query sets require separate baselines. Merchant confirmation of buyer-task meaning is outstanding. Only the experiment configurations and the labelled synthetic example are included; full experimental responses are retained locally.

## December 3 review preparation

Reused the November 27 captures offline. Command references now preserve the recorded time. Echo errors point directly to both token arrays. Text reports show the expected version, echo analysis availability, verified row references and hypotheses. The installed CLI smoke checks the diagnostic help entry and JSON input error on stderr. Capture still handles expected evidence errors through its existing path. Unexpected internal errors propagate. Compatibility checks cover the verified legacy scenarios.
