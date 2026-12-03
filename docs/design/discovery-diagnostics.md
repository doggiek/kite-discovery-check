# Offline discovery diagnostics

A diagnostic report explains which recorded evidence supports a verdict and what the reader can check next. The input is a complete v1 recording, including a minimized observation or a labelled synthetic fixture. The independent output schema is version 1.

## Findings and provenance

Each operation lists its primary verdicts, their primary and control observations, and finding IDs. Config pointers identify the query roles. Command references use the exact argv, command index, recorded command time (`at`) and JSON Pointer into the input. For absent commands only the expected argv is known. A verified target hit carries its card, rank, cutoff facts and ranked-row reference. A search echo is an observation about client output, including on a dropped-word error.

Each finding has a code, scope, affected roles and verdicts, facts, interpretation, evidenceRefs, hypotheses and recommendedActions. Hypotheses start empty. A command failure is shared across uses. Each affected entry identifies its role pointer and the primary verdict it relates to. Blocking errors prevent that verdict; auxiliary errors remain visible when another observation decides it. Context entries explain positive controls, complete windows or echo membership.

| Codes                                    | Boundary or observation                                                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| COMMAND_MISSING, COMMAND_FAILED          | Missing entry, recorded failure or unsuccessful exit. Free-form recorded error strings may contain unrelated data and are omitted. |
| VERSION_INVALID, VERSION_MISMATCH        | Invalid version output or unexpected client.                                                                                       |
| SEARCH_SHAPE_INVALID, WINDOW_INVALID     | Incompatible page or inconsistent window.                                                                                          |
| QUERY_ECHO_MISMATCH, QUERY_WORDS_DROPPED | Unexpected ordered words or explicit dropped tokens.                                                                               |
| DETAIL_INVALID, ROW_DETAIL_CONFLICT      | Unusable card detail or a contradiction involving the target.                                                                      |
| CONTROL_ONLY_HIT, TARGET_NOT_OBSERVED    | Existing acceptance verdict explained by the verified control or completed windows.                                                |
| OBSERVED_ECHO_COLLISION                  | Independent commands in this recording have the same ordered, nonempty echoed words.                                               |
| INPUT_INVALID, REPORT_FAILED             | CLI-level input/argument failure or unexpected report-generation failure.                                                          |

Counts distinguish unique findings, distinct recorded configured search commands, distinct affected configuration slots by role, distinct linked primary verdicts, and existing primary acceptance status counts. An auxiliary control reused by two primaries can produce one finding, one affected control slot and two affected verdict references.

## Echo analysis

Inspect configured search argv from one recording, its exact verified client (6.13.9) and the configured K. Validate command success, page shape, matching top, counts, contiguous ranks and distinct IDs. The expected sequence lowercases and deduplicates argv tokens in first-occurrence order. To group echoes, retained and dropped sequences must be disjoint, duplicate-free ordered subsequences partitioning the expected sequence. The retained sequence must be nonempty. Unrelated payload fields and unexpected echoed tokens are withheld. Missing or unusable observations yield null. Each distinct command enters at most one collision group, regardless of how many operations use it.

A collision records words and dropped tokens per member. Identical echoed words alone do not establish equivalent buyer tasks, identical search results or ranking causes. Strict acceptance still rejects dropped words. New task expressions belong in a separate configuration and baseline. Unknown versions retain their original acceptance verdicts and skip this observation rule.

Review reports before sharing. Configured targets, query words and card IDs can identify the merchant or task. The input recording is unsigned.
