"""Prerequisite Knowledge Graph utilities (cycle detection & readiness checks)."""

from __future__ import annotations

from collections import defaultdict, deque
from typing import Any


def detect_cycles(edges: list[dict[str, Any]]) -> list[list[str]]:
    """Detect directed prerequisite cycles using 3-color DFS (Section 12)."""
    adj: dict[str, list[str]] = defaultdict(list)
    nodes: set[str] = set()
    for e in edges:
        if e.get("relationType", "prerequisite") != "prerequisite":
            continue
        u, v = e["fromTopicId"], e["toTopicId"]
        adj[u].append(v)
        nodes.add(u)
        nodes.add(v)

    color: dict[str, int] = {n: 0 for n in nodes}  # 0=unvisited, 1=visiting, 2=done
    parent: dict[str, str | None] = {}
    cycles: list[list[str]] = []

    def dfs(u: str) -> None:
        color[u] = 1
        for v in adj.get(u, []):
            if color[v] == 1:
                cycle = [v, u]
                cur = parent.get(u)
                while cur is not None and cur != v:
                    cycle.append(cur)
                    cur = parent.get(cur)
                cycle.append(v)
                cycle.reverse()
                cycles.append(cycle)
            elif color[v] == 0:
                parent[v] = u
                dfs(v)
        color[u] = 2

    for node in sorted(nodes):
        if color[node] == 0:
            parent[node] = None
            dfs(node)

    return cycles


def topological_order(
    topics: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Return topics sorted by prerequisite DAG order (Kahn's algorithm)."""
    topic_map = {t["topicId"]: t for t in topics}
    in_degree: dict[str, int] = {t["topicId"]: 0 for t in topics}
    adj: dict[str, list[str]] = defaultdict(list)

    for e in edges:
        if e.get("relationType", "prerequisite") != "prerequisite":
            continue
        u, v = e["fromTopicId"], e["toTopicId"]
        if u in topic_map and v in topic_map:
            adj[u].append(v)
            in_degree[v] += 1

    queue = deque(
        sorted(
            [tid for tid, deg in in_degree.items() if deg == 0],
            key=lambda tid: topic_map[tid].get("order", 0),
        )
    )
    ordered: list[dict[str, Any]] = []
    while queue:
        tid = queue.popleft()
        ordered.append(topic_map[tid])
        for nxt in adj.get(tid, []):
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    # Append any remaining nodes if graph has an external edge or cycle
    seen = {t["topicId"] for t in ordered}
    for t in topics:
        if t["topicId"] not in seen:
            ordered.append(t)
    return ordered


def get_unmet_prerequisites(
    topic_id: str,
    edges: list[dict[str, Any]],
    mastery_by_topic: dict[str, float],
    default_threshold: float = 0.70,
) -> list[dict[str, Any]]:
    """Return prerequisite edges into topic_id whose mastery is below threshold."""
    unmet: list[dict[str, Any]] = []
    for e in edges:
        if e.get("relationType", "prerequisite") != "prerequisite":
            continue
        if e["toTopicId"] != topic_id:
            continue
        prereq_id = e["fromTopicId"]
        threshold = float(e.get("minMasteryThreshold", default_threshold))
        current = float(mastery_by_topic.get(prereq_id, 0.0))
        if current < threshold:
            unmet.append(
                {
                    "topicId": prereq_id,
                    "currentMastery": current,
                    "threshold": threshold,
                    "gap": round(threshold - current, 4),
                }
            )
    unmet.sort(key=lambda x: x["gap"], reverse=True)
    return unmet
