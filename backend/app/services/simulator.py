"""Branching Topic Simulation Engine across subjects (DAG layout + What-If BKT)."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from app.db.base import DatabaseRepository
from app.services.bkt import bkt_update, map_adaptive_difficulty
from app.services.graph import detect_cycles, get_unmet_prerequisites, topological_order

SIMULATOR_VERSION = "branch-sim-v1"

# Friendly branch track labels per topic for clear visual lanes
TOPIC_BRANCH_TRACKS: dict[str, str] = {
    # Computer Networks
    "topic_net_fundamentals": "Foundation",
    "topic_tcp_ip": "Transport Track",
    "topic_ip_subnetting": "Addressing Track",
    "topic_tcp_congestion": "Congestion Control",
    "topic_routing_algorithms": "Routing Track",
    "topic_net_security": "Security Track",
    "topic_cloud_sdn": "Cloud Convergence",
    # CS, AI & Deep Learning
    "topic_prog_fundamentals": "Foundation",
    "topic_data_structures": "Systems Track",
    "topic_prob_stats_ai": "Math & Bayes Track",
    "topic_algorithms": "Algorithms Track",
    "topic_machine_learning": "ML Convergence",
    "topic_deep_learning": "Neural Networks",
    "topic_rag_nlp": "NLP & RAG Track",
    # Database Systems
    "topic_db_relational": "Foundation",
    "topic_db_sql": "Query Track",
    "topic_db_normalization": "Schema Design Track",
    "topic_db_indexing": "Storage & B-Trees",
    "topic_db_transactions": "ACID Reliability",
    "topic_db_distributed": "Distributed Scale",
    # Math for AI
    "topic_math_vectors": "Foundation",
    "topic_math_eigen": "Linear Algebra Track",
    "topic_math_gradients": "Calculus Track",
    "topic_math_bayes": "Bayesian Track",
    "topic_math_opt": "Optimization Convergence",
    # Mobile Engineering
    "topic_rn_basics": "Foundation",
    "topic_rn_navigation": "UI & Router Track",
    "topic_rn_offline_sync": "Offline Sync Track",
    "topic_rn_telemetry": "Adaptive UX Capstone",
}

# Interactive branching decision scenarios per subject topic
SUBJECT_BRANCH_SCENARIOS: dict[str, list[dict[str, Any]]] = {
    "topic_tcp_ip": [
        {
            "scenarioId": "scn_tcp_handshake",
            "topicId": "topic_tcp_ip",
            "title": "Checkout API vs Live Audio Stream",
            "prompt": (
                "Your mobile app sends two streams: (1) quiz submission grades that cannot be lost, "
                "and (2) live voice tutor audio. Which transport choice works best?"
            ),
            "choices": [
                {
                    "choiceId": "c_tcp_udp_split",
                    "label": "Use TCP (3-way handshake + ACKs) for quiz submissions and UDP for low-latency audio",
                    "isOptimal": True,
                    "impactSummary": "Mastery rises and opens both Congestion Control and Network Security branches.",
                    "recommendedFollowUpTopicId": "topic_tcp_congestion",
                },
                {
                    "choiceId": "c_udp_only",
                    "label": "Send quiz grades over raw UDP with no retries to save handshake overhead",
                    "isOptimal": False,
                    "impactSummary": "Packet drops silently lose grades; downstream Congestion Control stays blocked.",
                    "recommendedFollowUpTopicId": "topic_net_fundamentals",
                },
            ],
        }
    ],
    "topic_ip_subnetting": [
        {
            "scenarioId": "scn_cidr_lab",
            "topicId": "topic_ip_subnetting",
            "title": "Campus Lab Subnet Allocation",
            "prompt": (
                "You need one IPv4 subnet supporting 55 student workstations with minimal wasted addresses "
                "inside 192.168.10.0/24. Which prefix do you allocate?"
            ),
            "choices": [
                {
                    "choiceId": "c_slash_26",
                    "label": "Allocate /26 (mask 255.255.255.192 -> 62 usable hosts)",
                    "isOptimal": True,
                    "impactSummary": "Exact fit! Unlocks Routing Algorithms branch for multi-subnet forwarding.",
                    "recommendedFollowUpTopicId": "topic_routing_algorithms",
                },
                {
                    "choiceId": "c_slash_27",
                    "label": "Allocate /27 (mask 255.255.255.224 -> 30 usable hosts)",
                    "isOptimal": False,
                    "impactSummary": "Address exhaustion after 30 hosts; practice CIDR host-bit math first.",
                    "recommendedFollowUpTopicId": "topic_ip_subnetting",
                },
            ],
        }
    ],
    "topic_tcp_congestion": [
        {
            "scenarioId": "scn_aimd_spike",
            "topicId": "topic_tcp_congestion",
            "title": "WAN Packet Loss Spike",
            "prompt": (
                "During Slow Start, the sender receives 3 duplicate ACKs indicating link congestion. "
                "How should cwnd respond?"
            ),
            "choices": [
                {
                    "choiceId": "c_aimd_halve",
                    "label": "Apply Multiplicative Decrease (halve cwnd) and enter Congestion Avoidance",
                    "isOptimal": True,
                    "impactSummary": "Stabilizes shared bottleneck queues and reinforces Transport mastery.",
                    "recommendedFollowUpTopicId": "topic_cloud_sdn",
                },
                {
                    "choiceId": "c_double_cwnd",
                    "label": "Keep doubling cwnd every RTT to push through the queue",
                    "isOptimal": False,
                    "impactSummary": "Triggers congestion collapse and flags TCP/IP transport review.",
                    "recommendedFollowUpTopicId": "topic_tcp_ip",
                },
            ],
        }
    ],
    "topic_data_structures": [
        {
            "scenarioId": "scn_idem_ds",
            "topicId": "topic_data_structures",
            "title": "Idempotency Key Deduplication",
            "prompt": (
                "The backend checks millions of incoming learning event idempotencyKeys per day. "
                "Which in-memory index structure keeps lookups O(1) average?"
            ),
            "choices": [
                {
                    "choiceId": "c_hashmap",
                    "label": "Hash Map keyed by (uid, idempotencyKey)",
                    "isOptimal": True,
                    "impactSummary": "Constant-time deduplication! Unlocks Graph & Optimization Algorithms.",
                    "recommendedFollowUpTopicId": "topic_algorithms",
                },
                {
                    "choiceId": "c_linked_list",
                    "label": "Unsorted Linked List scanned linearly on every retry",
                    "isOptimal": False,
                    "impactSummary": "O(N) latency bottleneck under burst retries; revisit complexity tradeoffs.",
                    "recommendedFollowUpTopicId": "topic_data_structures",
                },
            ],
        }
    ],
    "topic_machine_learning": [
        {
            "scenarioId": "scn_ml_leakage",
            "topicId": "topic_machine_learning",
            "title": "Evaluating Student Digital Twin BKT",
            "prompt": (
                "Your BKT model scores 96% accuracy when quiz clicks are randomly split, but drops "
                "to 64% on new students. What is the root cause?"
            ),
            "choices": [
                {
                    "choiceId": "c_student_split",
                    "label": "Response-level splitting leaked the same student across train/test; switch to student-level split",
                    "isOptimal": True,
                    "impactSummary": "Eliminates data leakage and unlocks Deep Learning & RAG specialization branches!",
                    "recommendedFollowUpTopicId": "topic_deep_learning",
                },
                {
                    "choiceId": "c_more_layers",
                    "label": "Keep random click splitting and train a larger model on test labels",
                    "isOptimal": False,
                    "impactSummary": "Worsens overfitting and fails evaluation validity.",
                    "recommendedFollowUpTopicId": "topic_prob_stats_ai",
                },
            ],
        }
    ],
    "topic_rag_nlp": [
        {
            "scenarioId": "scn_rag_acl",
            "topicId": "topic_rag_nlp",
            "title": "Private Study Notes Isolation",
            "prompt": (
                "Student A asks the AI Tutor about a topic covered in Student B's private uploaded PDF. "
                "Where must the RAG pipeline enforce ownership checks?"
            ),
            "choices": [
                {
                    "choiceId": "c_pre_retrieval",
                    "label": "Filter authorized chunks BEFORE similarity ranking and return insufficient evidence if empty",
                    "isOptimal": True,
                    "impactSummary": "Zero cross-tenant leak and faithful source citation.",
                    "recommendedFollowUpTopicId": "topic_rag_nlp",
                },
                {
                    "choiceId": "c_post_prompt",
                    "label": "Retrieve all chunks first and ask the LLM politely not to mention private ones",
                    "isOptimal": False,
                    "impactSummary": "Vulnerable to prompt-injection extraction and RAG privacy leaks!",
                    "recommendedFollowUpTopicId": "topic_machine_learning",
                },
            ],
        }
    ],
    "topic_db_sql": [
        {
            "scenarioId": "scn_db_left_join",
            "topicId": "topic_db_sql",
            "title": "Finding Inactive Learners",
            "prompt": (
                "You need a list of enrolled students who have 0 rows in assessment_attempts. "
                "Which SQL join pattern preserves those students?"
            ),
            "choices": [
                {
                    "choiceId": "c_left_null",
                    "label": "LEFT JOIN assessment_attempts ... WHERE attempt_id IS NULL",
                    "isOptimal": True,
                    "impactSummary": "Correctly surfaces zero-attempt learners and opens Indexing & ACID branches.",
                    "recommendedFollowUpTopicId": "topic_db_indexing",
                },
                {
                    "choiceId": "c_inner_join",
                    "label": "INNER JOIN assessment_attempts",
                    "isOptimal": False,
                    "impactSummary": "INNER JOIN drops every student with 0 attempts from the result set.",
                    "recommendedFollowUpTopicId": "topic_db_relational",
                },
            ],
        }
    ],
    "topic_db_indexing": [
        {
            "scenarioId": "scn_db_btree",
            "topicId": "topic_db_indexing",
            "title": "Composite Index Column Order",
            "prompt": (
                "90% of analytics queries filter `WHERE course_id = ? AND occurred_at >= ?`, while 10% "
                "filter only `WHERE course_id = ?`. Which B-Tree index serves both?"
            ),
            "choices": [
                {
                    "choiceId": "c_course_first",
                    "label": "Create composite index (course_id, occurred_at)",
                    "isOptimal": True,
                    "impactSummary": "Leftmost prefix handles both queries in O(log N) and unlocks Distributed Sharding.",
                    "recommendedFollowUpTopicId": "topic_db_distributed",
                },
                {
                    "choiceId": "c_time_first",
                    "label": "Create composite index (occurred_at, course_id)",
                    "isOptimal": False,
                    "impactSummary": "Queries filtering solely on course_id fall back to full table scan.",
                    "recommendedFollowUpTopicId": "topic_db_sql",
                },
            ],
        }
    ],
    "topic_math_vectors": [
        {
            "scenarioId": "scn_vec_cosine",
            "topicId": "topic_math_vectors",
            "title": "Semantic Chunk Ranking",
            "prompt": (
                "Two study note chunks discuss the same concept, but one is 3x longer. Which metric "
                "compares direction without penalizing vector magnitude?"
            ),
            "choices": [
                {
                    "choiceId": "c_cosine",
                    "label": "Cosine similarity (normalized dot product u·v / ||u|| ||v||)",
                    "isOptimal": True,
                    "impactSummary": "Scale-invariant alignment! Unlocks SVD, Gradients, and Bayesian branches.",
                    "recommendedFollowUpTopicId": "topic_math_eigen",
                },
                {
                    "choiceId": "c_raw_norm",
                    "label": "Raw Euclidean norm ||u|| only",
                    "isOptimal": False,
                    "impactSummary": "Ignores semantic angle between query and chunk vectors.",
                    "recommendedFollowUpTopicId": "topic_math_vectors",
                },
            ],
        }
    ],
    "topic_math_gradients": [
        {
            "scenarioId": "scn_grad_lr",
            "topicId": "topic_math_gradients",
            "title": "Diverging Loss Landscape",
            "prompt": (
                "During gradient descent, validation loss jumps from 0.4 -> 1.8 -> NaN after 5 steps. "
                "Which adjustment stabilizes convergence?"
            ),
            "choices": [
                {
                    "choiceId": "c_reduce_lr",
                    "label": "Reduce learning rate and apply momentum / gradient clipping",
                    "isOptimal": True,
                    "impactSummary": "Prevents step overshoot and unlocks Convex Optimization & SGD.",
                    "recommendedFollowUpTopicId": "topic_math_opt",
                },
                {
                    "choiceId": "c_increase_lr",
                    "label": "Increase learning rate 10x to jump past the valley",
                    "isOptimal": False,
                    "impactSummary": "Causes even faster divergence along steep Hessian directions.",
                    "recommendedFollowUpTopicId": "topic_math_gradients",
                },
            ],
        }
    ],
    "topic_rn_offline_sync": [
        {
            "scenarioId": "scn_rn_retry",
            "topicId": "topic_rn_offline_sync",
            "title": "Flaky Tunnel Sync Replay",
            "prompt": (
                "A learner submits a quiz on a train, loses signal before receiving HTTP 200, and the "
                "app retries 3 times on reconnect. How do you prevent triple-counting BKT mastery?"
            ),
            "choices": [
                {
                    "choiceId": "c_idem_key",
                    "label": "Attach a persistent client UUID idempotencyKey + clientOccurredAt to each queued event",
                    "isOptimal": True,
                    "impactSummary": "Server deduplicates retries cleanly and unlocks Adaptive UX Capstone!",
                    "recommendedFollowUpTopicId": "topic_rn_telemetry",
                },
                {
                    "choiceId": "c_new_uuid_retry",
                    "label": "Generate a brand new request ID on every retry attempt",
                    "isOptimal": False,
                    "impactSummary": "Server treats every retry as new evidence and inflates mastery artificially.",
                    "recommendedFollowUpTopicId": "topic_rn_basics",
                },
            ],
        }
    ],
}


def compute_branch_layers(
    topics: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> tuple[dict[str, int], dict[str, list[str]], dict[str, list[str]]]:
    """Compute DAG depth (layer), parent IDs, and child IDs for each topic."""
    ordered = topological_order(topics, edges)
    topic_ids = {t["topicId"] for t in topics}
    parents: dict[str, list[str]] = defaultdict(list)
    children: dict[str, list[str]] = defaultdict(list)

    for e in edges:
        if e.get("relationType", "prerequisite") != "prerequisite":
            continue
        u, v = e["fromTopicId"], e["toTopicId"]
        if u in topic_ids and v in topic_ids:
            parents[v].append(u)
            children[u].append(v)

    layers: dict[str, int] = {}
    for t in ordered:
        tid = t["topicId"]
        p_list = parents.get(tid, [])
        layers[tid] = (max(layers[p] for p in p_list) + 1) if p_list else 0

    return layers, dict(parents), dict(children)


def _baseline_mastery_map(
    topics: list[dict[str, Any]],
    repo: DatabaseRepository | None,
    uid: str | None,
    mode: str,
) -> dict[str, float]:
    live_map: dict[str, float] = {}
    if mode == "from_twin" and repo is not None and uid is not None:
        live_map = {
            r["topicId"]: float(r["masteryProbability"])
            for r in repo.list_mastery_records(uid)
        }
    result: dict[str, float] = {}
    for t in topics:
        tid = t["topicId"]
        prior = float(t.get("bkt", {}).get("prior", 0.25))
        result[tid] = round(live_map.get(tid, prior), 4)
    return result


def build_subject_branch_tree(
    repo: DatabaseRepository,
    uid: str,
    course_id: str,
    mode: str = "from_twin",
    simulated_mastery: dict[str, float] | None = None,
    baseline_mastery: dict[str, float] | None = None,
    simulated_evidence: dict[str, int] | None = None,
    default_prereq_threshold: float = 0.70,
) -> dict[str, Any]:
    """Build layered branching topic tree with mastery, status, and scenarios."""
    course = repo.get_course(course_id)
    if not course:
        raise KeyError(f"Course '{course_id}' not found.")

    topics = repo.list_topics(course_id)
    edges = repo.list_topic_edges(course_id)
    ordered = topological_order(topics, edges)
    layers_map, parents_map, children_map = compute_branch_layers(ordered, edges)
    cycles = detect_cycles(edges)

    base_map = baseline_mastery or _baseline_mastery_map(ordered, repo, uid, mode)
    active_map = simulated_mastery or dict(base_map)

    if simulated_evidence is not None:
        ev_map = simulated_evidence
    elif mode == "from_twin":
        ev_map = {r["topicId"]: int(r["evidenceCount"]) for r in repo.list_mastery_records(uid)}
    else:
        ev_map = {}

    nodes: list[dict[str, Any]] = []
    layers_grouped: dict[int, list[dict[str, Any]]] = defaultdict(list)
    status_counts = {"mastered": 0, "unlocked": 0, "needs_repair": 0, "blocked": 0}

    for topic in ordered:
        tid = topic["topicId"]
        mastery = round(float(active_map.get(tid, topic.get("bkt", {}).get("prior", 0.25))), 4)
        baseline = round(float(base_map.get(tid, mastery)), 4)
        delta = round(mastery - baseline, 4)
        threshold = float(topic.get("masteryThreshold", 0.75))
        unmet = get_unmet_prerequisites(
            tid, edges, active_map, default_threshold=default_prereq_threshold
        )
        evidence_count = int(ev_map.get(tid, 0))

        if unmet and (evidence_count > 0 or delta < 0):
            status = "needs_repair"
        elif unmet:
            status = "blocked"
        elif mastery >= threshold:
            status = "mastered"
        else:
            status = "unlocked"

        status_counts[status] += 1
        diff_band, diff_desc = map_adaptive_difficulty(mastery)
        layer_idx = layers_map.get(tid, 0)

        node = {
            "topicId": tid,
            "courseId": course_id,
            "title": topic["title"],
            "description": topic["description"],
            "layer": layer_idx,
            "branchTrack": TOPIC_BRANCH_TRACKS.get(tid, f"Branch {layer_idx}"),
            "masteryEstimate": mastery,
            "baselineMastery": baseline,
            "delta": delta,
            "threshold": threshold,
            "status": status,
            "suggestedDifficulty": diff_band,
            "difficultyDescription": diff_desc,
            "estimatedMinutes": int(topic.get("estimatedMinutes", 15)),
            "parentIds": parents_map.get(tid, []),
            "childIds": children_map.get(tid, []),
            "unmetPrerequisites": unmet,
            "scenarios": SUBJECT_BRANCH_SCENARIOS.get(tid, []),
        }
        nodes.append(node)
        layers_grouped[layer_idx].append(node)

    enriched_edges = []
    for e in edges:
        src_mastery = float(active_map.get(e["fromTopicId"], 0.0))
        req = float(e.get("minMasteryThreshold", default_prereq_threshold))
        enriched_edges.append(
            {
                **e,
                "sourceMastery": round(src_mastery, 4),
                "isSatisfied": src_mastery >= req,
            }
        )

    overall_mastery = (
        round(sum(n["masteryEstimate"] for n in nodes) / len(nodes), 4) if nodes else 0.0
    )

    ordered_layers = [
        {"layer": idx, "nodes": layers_grouped[idx]}
        for idx in sorted(layers_grouped.keys())
    ]

    return {
        "course": course,
        "mode": mode,
        "modelVersion": SIMULATOR_VERSION,
        "layers": ordered_layers,
        "nodes": nodes,
        "edges": enriched_edges,
        "summary": {
            "totalTopics": len(nodes),
            "masteredCount": status_counts["mastered"],
            "unlockedCount": status_counts["unlocked"],
            "needsRepairCount": status_counts["needs_repair"],
            "blockedCount": status_counts["blocked"],
            "overallMastery": overall_mastery,
            "cyclesDetected": len(cycles),
        },
        "disclaimer": (
            "Simulated branch states use probabilistic BKT estimates for exploration "
            "and do not alter your official grades or live Digital Twin."
        ),
    }


def _simulate_recommendation(
    course_id: str,
    topics: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    lessons_by_topic: dict[str, dict[str, Any]],
    mastery_map: dict[str, float],
    evidence_map: dict[str, int],
    default_prereq_threshold: float,
) -> dict[str, Any]:
    """Run deterministic adaptive recommendation policy over simulated mastery."""
    topics_by_id = {t["topicId"]: t for t in topics}
    candidates: list[tuple[float, dict[str, Any]]] = []

    for topic in topics:
        tid = topic["topicId"]
        threshold = float(topic.get("masteryThreshold", 0.75))
        mastery = float(mastery_map.get(tid, topic.get("bkt", {}).get("prior", 0.25)))
        evidence = int(evidence_map.get(tid, 0))
        lesson = lessons_by_topic.get(tid)
        est_mins = int(topic.get("estimatedMinutes", 15))
        unmet = get_unmet_prerequisites(
            tid, edges, mastery_map, default_threshold=default_prereq_threshold
        )

        if unmet and evidence > 0:
            prereq = unmet[0]
            prereq_topic = topics_by_id.get(prereq["topicId"], {})
            prereq_lesson = lessons_by_topic.get(prereq["topicId"])
            score = 90.0 + prereq["gap"] * 30.0
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"sim_prereq_{prereq['topicId']}",
                        "type": "prerequisite_review",
                        "topicId": prereq["topicId"],
                        "courseId": course_id,
                        "lessonId": prereq_lesson["lessonId"] if prereq_lesson else None,
                        "title": f"Review {prereq_topic.get('title', prereq['topicId'])}",
                        "estimatedMinutes": int(prereq_topic.get("estimatedMinutes", 12)),
                        "reason": (
                            f"Simulated struggle in {topic['title']} indicates a prerequisite gap "
                            f"in {prereq_topic.get('title', prereq['topicId'])}."
                        ),
                        "signals": {
                            "masteryEstimate": round(prereq["currentMastery"], 4),
                            "threshold": prereq["threshold"],
                            "dueReview": False,
                        },
                        "modelVersion": SIMULATOR_VERSION,
                    },
                )
            )
            continue

        if unmet and evidence == 0:
            continue

        if evidence > 0 and mastery < threshold:
            gap = threshold - mastery
            score = 75.0 + gap * 30.0
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"sim_prac_{tid}",
                        "type": "topic_practice",
                        "topicId": tid,
                        "courseId": course_id,
                        "lessonId": lesson["lessonId"] if lesson else None,
                        "title": f"Practice {topic['title']}",
                        "estimatedMinutes": est_mins,
                        "reason": f"Practice can raise {topic['title']} toward the {int(threshold * 100)}% mastery target.",
                        "signals": {
                            "masteryEstimate": round(mastery, 4),
                            "threshold": threshold,
                            "dueReview": False,
                        },
                        "modelVersion": SIMULATOR_VERSION,
                    },
                )
            )
        elif evidence == 0:
            score = 60.0 - float(topic.get("order", 0)) * 0.5
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"sim_lesson_{tid}",
                        "type": "new_lesson",
                        "topicId": tid,
                        "courseId": course_id,
                        "lessonId": lesson["lessonId"] if lesson else None,
                        "title": f"Start {topic['title']}",
                        "estimatedMinutes": est_mins,
                        "reason": f"All prerequisites are satisfied; {topic['title']} branch is ready to explore.",
                        "signals": {
                            "masteryEstimate": round(mastery, 4),
                            "threshold": threshold,
                            "dueReview": False,
                        },
                        "modelVersion": SIMULATOR_VERSION,
                    },
                )
            )
        elif mastery >= 0.85:
            score = 40.0
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"sim_chal_{tid}",
                        "type": "challenge",
                        "topicId": tid,
                        "courseId": course_id,
                        "lessonId": lesson["lessonId"] if lesson else None,
                        "title": f"Challenge: {topic['title']}",
                        "estimatedMinutes": 10,
                        "reason": f"Simulated mastery in {topic['title']} is strong; ready for application challenges.",
                        "signals": {
                            "masteryEstimate": round(mastery, 4),
                            "threshold": threshold,
                            "dueReview": False,
                        },
                        "modelVersion": SIMULATOR_VERSION,
                    },
                )
            )

    if not candidates:
        first_topic = topics[0] if topics else {"topicId": "root", "title": "Foundation"}
        return {
            "activityId": f"sim_start_{first_topic['topicId']}",
            "type": "new_lesson",
            "topicId": first_topic["topicId"],
            "courseId": course_id,
            "lessonId": None,
            "title": f"Start {first_topic['title']}",
            "estimatedMinutes": 15,
            "reason": "Begin at the subject foundation node.",
            "signals": {"masteryEstimate": 0.25, "threshold": 0.75, "dueReview": False},
            "modelVersion": SIMULATOR_VERSION,
        }

    ranked = sorted(candidates, key=lambda x: x[0], reverse=True)
    primary = dict(ranked[0][1])
    primary["alternatives"] = [item[1] for item in ranked[1:4]]
    return primary


def run_branch_simulation(
    repo: DatabaseRepository,
    uid: str,
    course_id: str,
    mode: str = "from_twin",
    actions: list[dict[str, Any]] | None = None,
    default_prereq_threshold: float = 0.70,
) -> dict[str, Any]:
    """Run non-destructive What-If BKT + Branch Propagation Simulation."""
    course = repo.get_course(course_id)
    if not course:
        raise KeyError(f"Course '{course_id}' not found.")

    topics = topological_order(repo.list_topics(course_id), repo.list_topic_edges(course_id))
    edges = repo.list_topic_edges(course_id)
    topics_by_id = {t["topicId"]: t for t in topics}
    lessons_by_topic = {l["topicId"]: l for l in repo.list_lessons(course_id)}

    baseline_map = _baseline_mastery_map(topics, repo, uid, mode)
    sim_map = dict(baseline_map)
    if mode == "from_twin":
        sim_evidence = {
            r["topicId"]: int(r["evidenceCount"])
            for r in repo.list_mastery_records(uid)
            if r["courseId"] == course_id
        }
    else:
        sim_evidence = {}

    before_tree = build_subject_branch_tree(
        repo=repo,
        uid=uid,
        course_id=course_id,
        mode=mode,
        simulated_mastery=baseline_map,
        baseline_mastery=baseline_map,
        simulated_evidence=dict(sim_evidence),
        default_prereq_threshold=default_prereq_threshold,
    )
    before_status = {n["topicId"]: n["status"] for n in before_tree["nodes"]}

    action_log: list[dict[str, Any]] = []
    scenario_outcomes: list[dict[str, Any]] = []

    for step_idx, act in enumerate(actions or []):
        tid = act["topicId"]
        if tid not in topics_by_id:
            continue
        topic = topics_by_id[tid]
        bkt_cfg = topic.get("bkt", {})
        transit = float(bkt_cfg.get("transit", 0.18))
        guess = float(bkt_cfg.get("guess", 0.20))
        slip = float(bkt_cfg.get("slip", 0.10))

        prev_m = sim_map[tid]
        action_type = act["actionType"]

        if action_type == "pass_quiz":
            sim_map[tid] = bkt_update(prev_m, True, transit=transit, guess=guess, slip=slip)
            sim_evidence[tid] = sim_evidence.get(tid, 0) + 1
            summary_txt = f"Passed practice question in {topic['title']}"
        elif action_type == "fail_quiz":
            sim_map[tid] = bkt_update(prev_m, False, transit=transit, guess=guess, slip=slip)
            sim_evidence[tid] = sim_evidence.get(tid, 0) + 1
            summary_txt = f"Struggled on question in {topic['title']}"
        elif action_type == "master_topic":
            sim_map[tid] = round(max(prev_m, 0.88), 4)
            sim_evidence[tid] = max(sim_evidence.get(tid, 0), 3)
            summary_txt = f"Simulated full mastery in {topic['title']}"
        elif action_type == "reset_topic":
            sim_map[tid] = baseline_map[tid]
            sim_evidence[tid] = 0
            summary_txt = f"Reset {topic['title']} to baseline"
        elif action_type == "scenario_choice":
            scn_id = act.get("scenarioId")
            choice_id = act.get("choiceId")
            scenarios = SUBJECT_BRANCH_SCENARIOS.get(tid, [])
            matched_scn = next((s for s in scenarios if s["scenarioId"] == scn_id), None)
            matched_choice = (
                next((c for c in matched_scn["choices"] if c["choiceId"] == choice_id), None)
                if matched_scn
                else None
            )
            if matched_scn and matched_choice:
                is_opt = bool(matched_choice["isOptimal"])
                m1 = bkt_update(prev_m, is_opt, transit=transit, guess=guess, slip=slip)
                # Optimal scenario decisions give a strong 2-step applied understanding boost
                sim_map[tid] = (
                    bkt_update(m1, True, transit=transit, guess=guess, slip=slip)
                    if is_opt
                    else m1
                )
                sim_evidence[tid] = sim_evidence.get(tid, 0) + 1
                summary_txt = f"Scenario '{matched_scn['title']}': {matched_choice['label']}"
                scenario_outcomes.append(
                    {
                        "scenarioId": matched_scn["scenarioId"],
                        "topicId": tid,
                        "title": matched_scn["title"],
                        "choiceId": matched_choice["choiceId"],
                        "choiceLabel": matched_choice["label"],
                        "isOptimal": is_opt,
                        "impactSummary": matched_choice["impactSummary"],
                        "recommendedFollowUpTopicId": matched_choice.get("recommendedFollowUpTopicId"),
                        "beforeMastery": round(prev_m, 4),
                        "afterMastery": sim_map[tid],
                    }
                )
            else:
                summary_txt = f"Scenario choice applied on {topic['title']}"
        else:
            continue

        action_log.append(
            {
                "step": step_idx + 1,
                "topicId": tid,
                "topicTitle": topic["title"],
                "actionType": action_type,
                "beforeMastery": round(prev_m, 4),
                "afterMastery": round(sim_map[tid], 4),
                "delta": round(sim_map[tid] - prev_m, 4),
                "summary": summary_txt,
            }
        )

    after_tree = build_subject_branch_tree(
        repo=repo,
        uid=uid,
        course_id=course_id,
        mode=mode,
        simulated_mastery=sim_map,
        baseline_mastery=baseline_map,
        simulated_evidence=sim_evidence,
        default_prereq_threshold=default_prereq_threshold,
    )
    after_status = {n["topicId"]: n["status"] for n in after_tree["nodes"]}

    newly_unlocked = [
        n["title"]
        for n in after_tree["nodes"]
        if before_status.get(n["topicId"]) in ("blocked", "needs_repair")
        and after_status.get(n["topicId"]) in ("unlocked", "mastered")
    ]
    newly_blocked = [
        n["title"]
        for n in after_tree["nodes"]
        if before_status.get(n["topicId"]) in ("unlocked", "mastered")
        and after_status.get(n["topicId"]) in ("blocked", "needs_repair")
    ]
    newly_mastered = [
        n["title"]
        for n in after_tree["nodes"]
        if before_status.get(n["topicId"]) != "mastered"
        and after_status.get(n["topicId"]) == "mastered"
    ]

    simulated_rec = _simulate_recommendation(
        course_id=course_id,
        topics=topics,
        edges=edges,
        lessons_by_topic=lessons_by_topic,
        mastery_map=sim_map,
        evidence_map=sim_evidence,
        default_prereq_threshold=default_prereq_threshold,
    )

    return {
        "tree": after_tree,
        "recommendedNext": simulated_rec,
        "branchImpacts": {
            "newlyUnlocked": newly_unlocked,
            "newlyBlocked": newly_blocked,
            "newlyMastered": newly_mastered,
        },
        "actionLog": action_log,
        "scenarioOutcomes": scenario_outcomes,
    }


def list_simulation_subjects(
    repo: DatabaseRepository,
    uid: str,
    default_prereq_threshold: float = 0.70,
) -> list[dict[str, Any]]:
    """List accessible subjects with branch summary stats for the simulator switcher."""
    enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(uid)}
    all_courses = repo.list_courses()
    visible = [
        c
        for c in all_courses
        if c.get("isPublished", True) or c["courseId"] in enrolled_ids
    ]

    subjects: list[dict[str, Any]] = []
    for c in visible:
        tree = build_subject_branch_tree(
            repo=repo,
            uid=uid,
            course_id=c["courseId"],
            mode="from_twin",
            default_prereq_threshold=default_prereq_threshold,
        )
        scenario_count = sum(len(n["scenarios"]) for n in tree["nodes"])
        subjects.append(
            {
                "courseId": c["courseId"],
                "title": c["title"],
                "subject": c["subject"],
                "difficulty": c["difficulty"],
                "description": c["description"],
                "layerCount": len(tree["layers"]),
                "scenarioCount": scenario_count,
                "summary": tree["summary"],
            }
        )
    return subjects
