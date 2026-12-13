"""Unit tests for BKT, SM-2, adaptive difficulty, confidence, and prerequisite graph."""

from datetime import datetime, timezone

from app.services.bkt import (
    bkt_update,
    classify_confidence_calibration,
    map_adaptive_difficulty,
)
from app.services.graph import detect_cycles, get_unmet_prerequisites, topological_order
from app.services.simulator import compute_branch_layers
from app.services.spaced_repetition import (
    classify_recall_performance,
    compute_memory_stability,
    compute_next_sm2_state,
    estimate_retention,
)


def test_bkt_correct_and_incorrect_updates():
    prior = 0.30
    # Hand-verified:
    # P(L|correct) = 0.3*0.9 / (0.3*0.9 + 0.7*0.2) = 0.27 / 0.41 = 0.6585365...
    # P(L_next) = 0.6585365 + (1 - 0.6585365)*0.18 = 0.7200
    after_correct = bkt_update(prior, is_correct=True, transit=0.18, guess=0.20, slip=0.10)
    assert abs(after_correct - 0.7200) < 0.001

    after_incorrect = bkt_update(prior, is_correct=False, transit=0.18, guess=0.20, slip=0.10)
    assert after_incorrect < after_correct
    assert 0.001 <= after_incorrect <= 0.999


def test_adaptive_difficulty_bands():
    assert map_adaptive_difficulty(0.20)[0] == "beginner"
    assert map_adaptive_difficulty(0.40)[0] == "basic"
    assert map_adaptive_difficulty(0.60)[0] == "intermediate"
    assert map_adaptive_difficulty(0.80)[0] == "advanced"
    assert map_adaptive_difficulty(0.92)[0] == "challenge"


def test_confidence_calibration_avoids_small_sample_diagnosis():
    small_sample = [
        {"confidence": 5, "isCorrect": False},
        {"confidence": 5, "isCorrect": False},
    ]
    res = classify_confidence_calibration(small_sample)
    assert res["status"] == "insufficient_data"

    overconfident_sample = [
        {"confidence": 5, "isCorrect": False},
        {"confidence": 4, "isCorrect": False},
        {"confidence": 4, "isCorrect": False},
    ]
    res2 = classify_confidence_calibration(overconfident_sample)
    assert res2["status"] == "overconfident"


def test_sm2_interval_progression_and_reset():
    now = datetime(2026, 12, 9, 10, 0, tzinfo=timezone.utc)
    r1 = compute_next_sm2_state(0, 0, 2.5, "Good", now=now)
    assert r1["intervalDays"] == 1
    assert r1["repetitionCount"] == 1

    r2 = compute_next_sm2_state(r1["repetitionCount"], r1["intervalDays"], r1["easeFactor"], "Good", now=now)
    assert r2["intervalDays"] == 6
    assert r2["repetitionCount"] == 2

    r_easy = compute_next_sm2_state(r2["repetitionCount"], r2["intervalDays"], r2["easeFactor"], "Easy", now=now)
    assert r_easy["intervalDays"] > r2["intervalDays"]

    r_again = compute_next_sm2_state(r2["repetitionCount"], r2["intervalDays"], r2["easeFactor"], "Again", now=now)
    assert r_again["repetitionCount"] == 0
    assert r_again["intervalDays"] == 1


def test_prerequisite_graph_cycle_detection_and_topological_order():
    acyclic_edges = [
        {"fromTopicId": "t1", "toTopicId": "t2", "relationType": "prerequisite", "minMasteryThreshold": 0.70},
        {"fromTopicId": "t2", "toTopicId": "t3", "relationType": "prerequisite", "minMasteryThreshold": 0.70},
    ]
    assert detect_cycles(acyclic_edges) == []

    cyclic_edges = acyclic_edges + [
        {"fromTopicId": "t3", "toTopicId": "t1", "relationType": "prerequisite", "minMasteryThreshold": 0.70},
    ]
    cycles = detect_cycles(cyclic_edges)
    assert len(cycles) >= 1

    topics = [{"topicId": "t3", "order": 3}, {"topicId": "t1", "order": 1}, {"topicId": "t2", "order": 2}]
    ordered = topological_order(topics, acyclic_edges)
    assert [t["topicId"] for t in ordered] == ["t1", "t2", "t3"]

    unmet = get_unmet_prerequisites("t2", acyclic_edges, {"t1": 0.45})
    assert len(unmet) == 1
    assert unmet[0]["topicId"] == "t1"


def test_branch_dag_layering_for_diverging_and_converging_topics():
    topics = [
        {"topicId": "root", "order": 1},
        {"topicId": "branch_a", "order": 2},
        {"topicId": "branch_b", "order": 3},
        {"topicId": "converge", "order": 4},
    ]
    edges = [
        {"fromTopicId": "root", "toTopicId": "branch_a", "relationType": "prerequisite"},
        {"fromTopicId": "root", "toTopicId": "branch_b", "relationType": "prerequisite"},
        {"fromTopicId": "branch_a", "toTopicId": "converge", "relationType": "prerequisite"},
        {"fromTopicId": "branch_b", "toTopicId": "converge", "relationType": "prerequisite"},
    ]
    layers, parents, children = compute_branch_layers(topics, edges)
    assert layers == {"root": 0, "branch_a": 1, "branch_b": 1, "converge": 2}
    assert set(children["root"]) == {"branch_a", "branch_b"}
    assert set(parents["converge"]) == {"branch_a", "branch_b"}


def test_ebbinghaus_memory_decay_and_performance_tiers():
    s_poor = compute_memory_stability(1, 2.30, 0, "Again")
    s_excellent = compute_memory_stability(7, 2.65, 3, "Easy")
    assert s_excellent > s_poor

    r_day1_poor = estimate_retention(1.0, s_poor)
    r_day7_poor = estimate_retention(7.0, s_poor)
    r_day7_excellent = estimate_retention(7.0, s_excellent)
    assert r_day1_poor > r_day7_poor
    assert r_day7_excellent > r_day7_poor

    assert classify_recall_performance("Easy", 7, 2.65) == "Excellent"
    assert classify_recall_performance("Good", 4, 2.50) == "Good"
    assert classify_recall_performance("Hard", 2, 2.36) == "Average"
    assert classify_recall_performance("Again", 1, 2.30) == "Poor"
