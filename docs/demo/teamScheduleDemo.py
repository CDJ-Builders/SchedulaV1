"""
Schedula - Team Smart Scheduling Demo
Reads simulated team members' shared schedules, team events, requester
preferences, and optional proposal checks from teamScheduleInput.txt
(or a custom path passed as CLI arg).

Demonstrates:
  1. buildConsolidatedTeamContext() -> union 6 x 15 occupancy grid
  2. Common free slot ranking (SchedulaML L3 if installed, or rule fallback)
  3. Interval overlap conflict checks (getTeamProposalConflicts / server check)
"""

from __future__ import annotations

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


def parse_block_line(line: str, lineno: int) -> dict:
    parts = [p.strip() for p in line.split("|")]
    if len(parts) < 3:
        raise ValueError(f"Line {lineno}: expected 'Weekday | HH:MM-HH:MM | modality | Title'")
    weekday, time_range, modality = parts[0], parts[1], parts[2].lower()
    title = parts[3] if len(parts) > 3 else "Scheduled Block"
    if "-" not in time_range:
        raise ValueError(f"Line {lineno}: time range must be HH:MM-HH:MM")
    start_s, end_s = (t.strip() for t in time_range.split("-", 1))
    return {
        "weekdays": [weekday],
        "start_time": start_s,
        "end_time": end_s,
        "modality": modality,
        "title": title,
    }


def parse_input_file(path: Path) -> dict:
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")

    section = None
    current_member = None
    meeting: dict[str, str] = {}
    prefs_raw: dict[str, str] = {}
    team_events: list[dict] = []
    members: dict[str, list[dict]] = {}
    proposal_checks: list[dict] = []

    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            header = line[1:-1].strip()
            upper = header.upper()
            if upper.startswith("MEMBER:"):
                section = "MEMBER"
                current_member = header.split(":", 1)[1].strip()
                members.setdefault(current_member, [])
            else:
                section = upper
                current_member = None
            continue

        if section in ("MEETING", "PREFERENCES"):
            if "=" not in line:
                raise ValueError(f"Line {lineno}: expected 'key = value' in [{section}]")
            k, v = (part.strip() for part in line.split("=", 1))
            if section == "MEETING":
                meeting[k] = v
            else:
                prefs_raw[k] = v
        elif section == "TEAM_EVENTS":
            team_events.append(parse_block_line(line, lineno))
        elif section == "MEMBER" and current_member:
            members[current_member].append(parse_block_line(line, lineno))
        elif section == "PROPOSAL_CHECK":
            parts = [p.strip() for p in line.split("|")]
            if len(parts) < 2 or "-" not in parts[1]:
                raise ValueError(f"Line {lineno}: expected 'Weekday | HH:MM-HH:MM | Title'")
            s_time, e_time = (t.strip() for t in parts[1].split("-", 1))
            proposal_checks.append(
                {
                    "weekday": parts[0],
                    "start_time": s_time,
                    "end_time": e_time,
                    "title": parts[2] if len(parts) > 2 else "Proposed Meeting",
                }
            )
        else:
            raise ValueError(f"Line {lineno}: unexpected line outside valid [SECTION]")

    duration = int(meeting.get("duration_minutes", 60))
    modality = meeting.get("modality", "onsite").lower()
    mtype = meeting.get("type", "project").lower()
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
        "team_events": team_events,
        "members": members,
        "proposal_checks": proposal_checks,
    }


def mark_weekly_block(grid: dict[str, list[str]], block: dict, warnings: list[str]) -> None:
    start = parse_clock(block.get("start_time", ""))
    end = parse_clock(block.get("end_time", ""))
    if start is None or end is None or end <= start:
        warnings.append(f"Skipped invalid block: {block.get('title', 'Untitled')}")
        return
    mod = block.get("modality", "onsite").lower()
    cell = "OL" if mod == "online" else "ON"

    for weekday in block.get("weekdays", []):
        if weekday not in DAYS:
            warnings.append(f"Weekday '{weekday}' excluded (supported: Mon-Sat).")
            continue
        day_code = DAY_CODES[DAYS.index(weekday)]
        clipped_start = max(start, 7 * 60)
        clipped_end = min(end, 22 * 60)
        for hour in range(clipped_start // 60, math.ceil(clipped_end / 60)):
            if 7 <= hour < 22:
                offset = hour - 7
                if grid[day_code][offset] == "OF" or cell == "ON":
                    grid[day_code][offset] = cell


def build_consolidated_team_context(members: dict[str, list[dict]], team_events: list[dict]) -> tuple[dict, list[str]]:
    """Matches backend/services/recommendationService.js buildConsolidatedTeamContext()."""
    union_grid = {d: ["OF"] * 15 for d in DAY_CODES}
    warnings: list[str] = []
    for member_name, blocks in members.items():
        if not blocks:
            warnings.append(f"Member '{member_name}' has no shared schedule blocks.")
        for block in blocks:
            mark_weekly_block(union_grid, block, warnings)
    for event in team_events:
        mark_weekly_block(union_grid, event, warnings)
    return union_grid, list(dict.fromkeys(warnings))


def check_proposal_conflicts(proposal: dict, members: dict[str, list[dict]], team_events: list[dict]) -> list[str]:
    """Matches frontend/scripts/teams.js & teamsServiceCore.js half-open interval overlap check."""
    p_day = proposal["weekday"]
    p_start = parse_clock(proposal["start_time"])
    p_end = parse_clock(proposal["end_time"])
    if p_start is None or p_end is None or p_end <= p_start:
        return ["Invalid proposal time range"]

    conflicts: list[str] = []
    for member_name, blocks in members.items():
        for block in blocks:
            if p_day not in block["weekdays"]:
                continue
            b_start = parse_clock(block["start_time"])
            b_end = parse_clock(block["end_time"])
            if b_start is not None and b_end is not None and p_start < b_end and p_end > b_start:
                conflicts.append(
                    f"{member_name} ({block['title']} {block['start_time']}-{block['end_time']})"
                )
    for ev in team_events:
        if p_day not in ev["weekdays"]:
            continue
        e_start = parse_clock(ev["start_time"])
        e_end = parse_clock(ev["end_time"])
        if e_start is not None and e_end is not None and p_start < e_end and p_end > e_start:
            conflicts.append(f"Team Event: {ev['title']} ({ev['start_time']}-{ev['end_time']})")
    return conflicts


def main() -> None:
    # Reuse the scoring helpers from smartScheduleDemo.py in the same folder
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import smartScheduleDemo as ssd  # type: ignore

    default_input = Path(__file__).with_name("teamScheduleInput.txt")
    input_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_input

    print("=" * 72)
    print("SCHEDULA DEMO 2: Team Smart Scheduling")
    print(f"Input file: {input_path}")
    print("=" * 72)

    data = parse_input_file(input_path)
    print(f"\nMembers loaded ({len(data['members'])}): {', '.join(data['members'].keys())}")
    print(f"Shared team events: {len(data['team_events'])}")

    union_grid, warnings = build_consolidated_team_context(data["members"], data["team_events"])
    print("\n--- Consolidated Union Occupancy Grid (OF = ALL members free) ---")
    header = "Hour  | " + " | ".join(d.upper() for d in DAY_CODES)
    print(header)
    print("-" * len(header))
    for offset in range(15):
        hour = offset + 7
        cells = " | ".join(f"{union_grid[d][offset]:^3}" for d in DAY_CODES)
        print(f"{hour:02d}:00 | {cells}")

    if warnings:
        print("\nWarnings:")
        for w in warnings:
            print(f"  - {w}")

    response, model_meeting = ssd.to_model_inputs(union_grid, data["preferences"], data["meeting"])
    ml_result = ssd.try_schedulaml_predict(response, model_meeting, data["limit"])
    if ml_result is not None:
        ranked, engine_label = ml_result
    else:
        candidates = ssd.build_candidates_and_features(response, model_meeting)
        ranked = sorted(
            candidates, key=lambda r: (-r["score"], DAY_CODES.index(r["day"]), r["start_hour"])
        )[: data["limit"]]
        engine_label = "SchedulaML Rule Baseline Fallback (pred_rule on union grid)"

    print(f"\nEngine: {engine_label}")
    print(
        f"Team Request: {data['meeting']['duration_minutes']} min | "
        f"{data['meeting']['modality']} | {data['meeting']['type']} | top {data['limit']}"
    )

    if ranked:
        print("\n--- Top Common Meeting Recommendations ---")
        for idx, item in enumerate(ranked, start=1):
            day_name = DAY_NAMES[item["day"]]
            start_s = f"{int(item['start_hour']):02d}:00"
            end_s = f"{int(item['end_hour']):02d}:00"
            score = item.get("score")
            score_str = f"{score:.4f}" if isinstance(score, (int, float)) else "N/A"
            print(f"  #{idx}  {day_name:<9} {start_s}-{end_s}  | score = {score_str}")
    else:
        print("\nNo common free slot available across all team members.")

    if data["proposal_checks"]:
        print("\n--- Proposal Conflict Checks ---")
        for prop in data["proposal_checks"]:
            conflicts = check_proposal_conflicts(prop, data["members"], data["team_events"])
            label = f"{prop['title']} ({prop['weekday']} {prop['start_time']}-{prop['end_time']})"
            if not conflicts:
                print(f"  [OK]       {label} -> No conflicts; safe to propose!")
            else:
                print(f"  [CONFLICT] {label} -> Clashes with: {', '.join(conflicts)}")


if __name__ == "__main__":
    main()
