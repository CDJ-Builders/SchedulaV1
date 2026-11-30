"""
Schedula - Individual Smart Scheduling Demo
Reads simulated user meeting, preferences, and weekly schedule from
smartScheduleInput.txt (or a custom path passed as CLI arg) and runs
the SchedulaML pipeline (grid mapping -> candidate generation ->
feature engineering -> L3/rule scoring -> ranked recommendations).
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
from pathlib import Path

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
DAY_CODES = ["mon", "tue", "wed", "thu", "fri", "sat"]
DAY_NAMES = dict(zip(DAY_CODES, DAYS))
TIME_BINS = [
    (7, 8, "0708"),
    (8, 10, "0810"),
    (10, 12, "1012"),
    (12, 14, "1214"),
    (14, 16, "1416"),
    (16, 18, "1618"),
    (18, 20, "1820"),
    (20, 22, "2022"),
    (22, 24, "2224"),
]
VALID_BIN_LABELS = {b[2] for b in TIME_BINS}


def parse_clock(value: str) -> int | None:
    if not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", value.strip()):
        return None
    hh, mm = map(int, value.strip().split(":"))
    return hh * 60 + mm


def parse_input_file(path: Path) -> dict:
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")

    section = None
    meeting: dict[str, str] = {}
    prefs_raw: dict[str, str] = {}
    blocks: list[dict] = []

    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            section = line[1:-1].strip().upper()
            continue

        if section in ("MEETING", "PREFERENCES"):
            if "=" not in line:
                raise ValueError(f"Line {lineno}: expected 'key = value' in [{section}]")
            k, v = (part.strip() for part in line.split("=", 1))
            if section == "MEETING":
                meeting[k] = v
            else:
                prefs_raw[k] = v
        elif section == "SCHEDULE":
            parts = [p.strip() for p in line.split("|")]
            if len(parts) < 3:
                raise ValueError(
                    f"Line {lineno}: expected 'Weekday | HH:MM-HH:MM | modality | Title'"
                )
            weekday, time_range, modality = parts[0], parts[1], parts[2].lower()
            title = parts[3] if len(parts) > 3 else "Scheduled Block"
            if "-" not in time_range:
                raise ValueError(f"Line {lineno}: time range must be HH:MM-HH:MM")
            start_s, end_s = (t.strip() for t in time_range.split("-", 1))
            blocks.append(
                {
                    "weekdays": [weekday],
                    "start_time": start_s,
                    "end_time": end_s,
                    "modality": modality,
                    "title": title,
                }
            )
        else:
            raise ValueError(f"Line {lineno}: unexpected content outside a [SECTION]")

    duration = int(meeting.get("duration_minutes", 60))
    if duration < 60 or duration > 900 or duration % 60 != 0:
        raise ValueError("duration_minutes must be a multiple of 60 between 60 and 900")
    modality = meeting.get("modality", "onsite").lower()
    if modality not in ("onsite", "online"):
        raise ValueError("meeting modality must be 'onsite' or 'online'")
    mtype = meeting.get("type", "meeting").lower()
    if mtype not in ("project", "event", "meeting"):
        raise ValueError("meeting type must be 'project', 'event', or 'meeting'")
    limit = int(meeting.get("limit", 5))

    def csv_set(val: str) -> set[str]:
        return {item.strip().lower() for item in val.split(",") if item.strip()}

    pref_days = csv_set(prefs_raw.get("preferred_days", ""))
    avoid_days = csv_set(prefs_raw.get("avoided_days", ""))
    pref_bins = csv_set(prefs_raw.get("preferred_time_bins", "")) & VALID_BIN_LABELS
    avoid_bins = csv_set(prefs_raw.get("avoided_time_bins", "")) & VALID_BIN_LABELS

    preferences = {
        "commute_minutes": float(prefs_raw.get("commute_minutes", 0)),
        "preferred_break_minutes": float(prefs_raw.get("preferred_break_minutes", 60)),
        "back_to_back_tolerance": float(prefs_raw.get("back_to_back_tolerance", 2)),
        "preferred_modality": prefs_raw.get("preferred_modality", "No Preference"),
        "preferred_days": {d: (d in pref_days) for d in DAY_CODES},
        "avoided_days": {d: (d in avoid_days) for d in DAY_CODES},
        "preferred_time_bins": {b: (b in pref_bins) for b in VALID_BIN_LABELS},
        "avoided_time_bins": {b: (b in avoid_bins) for b in VALID_BIN_LABELS},
    }

    return {
        "meeting": {"duration_minutes": duration, "modality": modality, "type": mtype},
        "limit": limit,
        "preferences": preferences,
        "blocks": blocks,
    }


def mark_weekly_block(grid: dict[str, list[str]], block: dict, warnings: list[str]) -> None:
    """Matches backend/services/recommendationService.js markWeeklyBlock()."""
    start = parse_clock(block.get("start_time", ""))
    end = parse_clock(block.get("end_time", ""))
    if start is None or end is None or end <= start:
        warnings.append(f"Skipped invalid block: {block.get('title', 'Untitled')}")
        return
    if start % 60 or end % 60:
        warnings.append(
            f"Partial-hour block '{block.get('title', '')}' rounded to occupied hours."
        )
    mod = block.get("modality", "onsite").lower()
    if mod == "online":
        cell = "OL"
    elif mod in ("onsite", "in_person"):
        cell = "ON"
    else:
        raise ValueError(f"Unsupported modality '{mod}' in block '{block.get('title')}'")

    for weekday in block.get("weekdays", []):
        if weekday not in DAYS:
            warnings.append(f"Weekday '{weekday}' is outside Monday-Saturday and excluded.")
            continue
        day_code = DAY_CODES[DAYS.index(weekday)]
        clipped_start = max(start, 7 * 60)
        clipped_end = min(end, 22 * 60)
        for hour in range(clipped_start // 60, math.ceil(clipped_end / 60)):
            if 7 <= hour < 22:
                offset = hour - 7
                if grid[day_code][offset] == "OF" or cell == "ON":
                    grid[day_code][offset] = cell


def to_model_inputs(grid: dict[str, list[str]], preferences: dict, meeting: dict) -> tuple[dict, dict]:
    """Matches schedulaml/app/adapter.py to_model_inputs()."""
    response: dict = {}
    for day in DAY_CODES:
        for offset, cell in enumerate(grid[day]):
            response[f"sched_{day}_{offset + 7:02d}00"] = cell
    for day in DAY_CODES:
        suffix = "Thurs" if day == "thu" else day.capitalize()
        response[f"Pref{suffix}"] = int(preferences["preferred_days"][day])
        response[f"Avoid{suffix}"] = int(preferences["avoided_days"][day])
    for _, _, bin_lbl in TIME_BINS:
        response[f"pref_time_{bin_lbl}"] = int(preferences["preferred_time_bins"][bin_lbl])
        response[f"avoid_time_{bin_lbl}"] = int(preferences["avoided_time_bins"][bin_lbl])

    commute = preferences["commute_minutes"]
    response["Commute"] = commute / 60 if commute <= 240 else commute
    response["Preferred Break"] = preferences["preferred_break_minutes"]
    response["Back-To-Back Tolerance"] = preferences["back_to_back_tolerance"]
    response["Preferred Modality"] = preferences["preferred_modality"]

    model_meeting = {
        "meeting_length_min": meeting["duration_minutes"],
        "meeting_modality": "Onsite" if meeting["modality"] == "onsite" else "Online",
        "meeting_type": {"project": "Project", "event": "Event", "meeting": "Meeting"}[
            meeting["type"]
        ],
    }
    return response, model_meeting


def build_candidates_and_features(response: dict, meeting: dict) -> list[dict]:
    """Pure-Python equivalent of schedulaml/artifacts/1.1.0/features.py."""
    length_h = int(meeting["meeting_length_min"]) // 60
    candidates = []
    for day in DAY_CODES:
        for s in range(7, 22 - length_h + 1):
            if all(response.get(f"sched_{day}_{h:02d}00") == "OF" for h in range(s, s + length_h)):
                candidates.append({"day": day, "start_hour": s, "end_hour": s + length_h})

    if not candidates:
        return []

    weekly_hours = [
        sum(1 for h in range(7, 22) if response.get(f"sched_{d}_{h:02d}00") in ("ON", "OL"))
        for d in DAY_CODES
    ]
    max_weekly_hours = max(weekly_hours)

    rows = []
    for cand in candidates:
        day = cand["day"]
        s, e = cand["start_hour"], cand["end_hour"]
        class_hours = [
            h for h in range(7, 22) if response.get(f"sched_{day}_{h:02d}00") in ("ON", "OL")
        ]
        class_types = [response.get(f"sched_{day}_{h:02d}00") for h in class_hours]

        before = [ch for ch in class_hours if ch < s]
        after = [ch for ch in class_hours if ch >= e]
        gap_before = min(6.0, s - max(before) - 1) if before else 6.0
        gap_after = min(6.0, min(after) - e) if after else 6.0
        min_gap = min(gap_before, gap_after)
        back_to_back = 1.0 if (gap_before == 0 or gap_after == 0) else 0.0

        day_class_hours = float(len(class_hours))
        day_onsite_hours = float(sum(1 for ct in class_types if ct == "ON"))

        suffix = "Thurs" if day == "thu" else day.capitalize()
        pref_day = float(response.get(f"Pref{suffix}", 0))
        avoid_day = float(response.get(f"Avoid{suffix}", 0))

        pref_time_share = 0.0
        avoid_time_share = 0.0
        for b_start, b_end, b_lbl in TIME_BINS:
            overlap = max(0.0, min(e, b_end) - max(s, b_start))
            if overlap > 0:
                pref_time_share += (overlap / length_h) * float(response.get(f"pref_time_{b_lbl}", 0))
                avoid_time_share += (overlap / length_h) * float(response.get(f"avoid_time_{b_lbl}", 0))

        pref_break = float(response.get("Preferred Break", 0))
        break_shortfall = max(0.0, (pref_break / 60.0) - min_gap) if day_class_hours > 0 else 0.0
        b2b_tol = float(response.get("Back-To-Back Tolerance", 0))
        b2b_x_tol = back_to_back * (6.0 - b2b_tol)

        meeting_mod = meeting["meeting_modality"]
        modality_match = 1.0 if response["Preferred Modality"] == meeting_mod else 0.0
        commute_val = response["Commute"]
        commute_min = float(commute_val * 60 if commute_val <= 4 else commute_val)
        extra_trip_cost = commute_min if (meeting_mod == "Onsite" and day_onsite_hours == 0) else 0.0
        overlaps_lunch = 1.0 if (s < 13 and e > 12) else 0.0
        is_saturday = 1.0 if day == "sat" else 0.0

        # Exact pred_rule baseline + soft avoidance penalty from predict_layered.py
        rule_score = (
            2.0 * pref_day
            - 2.0 * avoid_day
            + 2.0 * pref_time_share
            - 2.0 * avoid_time_share
            - 1.5 * break_shortfall
            - 0.5 * b2b_x_tol * back_to_back
            + 1.0 * modality_match
            - extra_trip_cost / 60.0
            - 0.5 * overlaps_lunch
            - 0.5 * is_saturday
        )
        if avoid_day == 1.0 or avoid_time_share > 0.5:
            rule_score -= 0.5

        rows.append(
            {
                **cand,
                "score": round(rule_score, 4),
                "pref_day": bool(pref_day),
                "avoid_day": bool(avoid_day),
                "pref_time_share": round(pref_time_share, 2),
                "avoid_time_share": round(avoid_time_share, 2),
                "break_shortfall_hrs": round(break_shortfall, 2),
                "back_to_back": bool(back_to_back),
                "extra_trip_min": int(extra_trip_cost),
                "overlaps_lunch": bool(overlaps_lunch),
                "day_is_busiest": (day_class_hours == max_weekly_hours and day_class_hours > 0),
            }
        )
    return rows


def try_schedulaml_predict(response: dict, model_meeting: dict, limit: int) -> tuple[list[dict], str] | None:
    """Attempts to run the real SchedulaML 1.1.0 layered model if dependencies are installed."""
    repo_root = Path(__file__).resolve().parents[2]
    artifact_dir = repo_root / "schedulaml" / "artifacts" / "1.1.0"
    if not artifact_dir.exists():
        return None
    old_cwd = os.getcwd()
    try:
        sys.path.insert(0, str(artifact_dir))
        os.chdir(artifact_dir)
        import predict_layered  # type: ignore

        rows = predict_layered.predict_layered(response, model_meeting, top_k=limit)
        return rows, "SchedulaML L3 Layered Ensemble (artifacts/1.1.0)"
    except Exception:
        return None
    finally:
        os.chdir(old_cwd)


def print_grid(grid: dict[str, list[str]]) -> None:
    print("\n--- 6 x 15 Occupancy Grid (OF=Free, ON=Onsite, OL=Online) ---")
    header = "Hour  | " + " | ".join(d.upper() for d in DAY_CODES)
    print(header)
    print("-" * len(header))
    for offset in range(15):
        hour = offset + 7
        cells = " | ".join(f"{grid[d][offset]:^3}" for d in DAY_CODES)
        print(f"{hour:02d}:00 | {cells}")


def main() -> None:
    default_input = Path(__file__).with_name("smartScheduleInput.txt")
    input_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_input

    print("=" * 72)
    print("SCHEDULA DEMO 1: Individual Smart Scheduling")
    print(f"Input file: {input_path}")
    print("=" * 72)

    data = parse_input_file(input_path)
    grid = {d: ["OF"] * 15 for d in DAY_CODES}
    warnings: list[str] = []
    for block in data["blocks"]:
        mark_weekly_block(grid, block, warnings)

    print_grid(grid)
    if warnings:
        print("\nWarnings:")
        for w in dict.fromkeys(warnings):
            print(f"  - {w}")

    response, model_meeting = to_model_inputs(grid, data["preferences"], data["meeting"])
    ml_result = try_schedulaml_predict(response, model_meeting, data["limit"])

    if ml_result is not None:
        ranked, engine_label = ml_result
    else:
        candidates = build_candidates_and_features(response, model_meeting)
        ranked = sorted(
            candidates, key=lambda r: (-r["score"], DAY_CODES.index(r["day"]), r["start_hour"])
        )[: data["limit"]]
        engine_label = "SchedulaML Rule Baseline Fallback (pred_rule)"

    print(f"\nEngine: {engine_label}")
    print(
        f"Request: {data['meeting']['duration_minutes']} min | "
        f"{data['meeting']['modality']} | {data['meeting']['type']} | top {data['limit']}"
    )

    if not ranked:
        print("\nNo feasible meeting slots available on the 07:00-22:00 grid.")
        return

    print("\n--- Top Recommendations ---")
    for idx, item in enumerate(ranked, start=1):
        day_name = DAY_NAMES[item["day"]]
        start_s = f"{int(item['start_hour']):02d}:00"
        end_s = f"{int(item['end_hour']):02d}:00"
        score = item.get("score")
        score_str = f"{score:.4f}" if isinstance(score, (int, float)) else "N/A"
        print(f"  #{idx}  {day_name:<9} {start_s}-{end_s}  | score = {score_str}")


if __name__ == "__main__":
    main()
