"""
Schedula - NLP Quick Add Parser Demo
Reads existing weekly blocks and natural-language Quick Add sentences from
quickAddInput.txt (or a custom path passed as CLI arg) and runs the full
rule-based regex intent classifier, entity extractor, and conflict check.

Faithful Python port of frontend/scripts/quickAdd.js +
frontend/scripts/schedules.js conflict/cancellation handling.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import sys
from pathlib import Path

DAYS = [
    ("Monday", r"mon(?:day)?"),
    ("Tuesday", r"tue(?:s(?:day)?)?"),
    ("Wednesday", r"wed(?:nesday)?"),
    ("Thursday", r"thu(?:rs?(?:day)?)?"),
    ("Friday", r"fri(?:day)?"),
    ("Saturday", r"sat(?:urday)?"),
    ("Sunday", r"sun(?:day)?"),
]
DAY_PATTERN = "|".join(pattern for _, pattern in DAYS)
TOD_MAP = {
    "morning": "morning",
    "umaga": "morning",
    "afternoon": "afternoon",
    "hapon": "afternoon",
    "evening": "evening",
    "gabi": "evening",
}


def clean_text(text: str) -> str:
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"^[\s,;:/.-]+|[\s,;:/.-]+$", "", text)
    return text.strip()


def day_matches(text: str) -> list[str]:
    matches = re.findall(rf"\b(?:{DAY_PATTERN})\b", text, flags=re.IGNORECASE)
    seen: list[str] = []
    for m in matches:
        for canonical, pat in DAYS:
            if re.match(rf"^{pat}$", m, flags=re.IGNORECASE):
                if canonical not in seen:
                    seen.append(canonical)
                break
    return seen


def to_minutes(hour_text: str, minute_text: str | None, meridiem: str) -> int | None:
    hour = int(hour_text)
    minute = int(minute_text or 0)
    if minute > 59:
        return None
    if meridiem:
        if hour < 1 or hour > 12:
            return None
        if meridiem == "pm" and hour != 12:
            hour += 12
        if meridiem == "am" and hour == 12:
            hour = 0
    elif hour > 23:
        return None
    return hour * 60 + minute


def format_time(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def get_time_range(text: str) -> dict | None:
    m = re.search(
        r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b",
        text,
        flags=re.IGNORECASE,
    )
    if not m:
        return None
    start_mer = (m.group(3) or m.group(6) or "").lower()
    end_mer = (m.group(6) or m.group(3) or "").lower()
    start = to_minutes(m.group(1), m.group(2), start_mer)
    end = to_minutes(m.group(4), m.group(5), end_mer)
    if start is None or end is None or end <= start:
        return None
    return {"start": start, "end": end, "text": m.group(0), "index": m.start()}


def parse_duration(text: str) -> int | None:
    m = re.search(
        r"\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b",
        text,
        flags=re.IGNORECASE,
    )
    if not m:
        return None
    amount = float(m.group(1))
    minutes = amount * 60 if re.match(r"^(?:h|hr|hrs|hour|hours)$", m.group(2), re.I) else amount
    if minutes.is_integer() and 1 <= int(minutes) <= 1440:
        return int(minutes)
    return None


def next_weekday(day_name: str, today: dt.date) -> dt.date:
    target = next(i for i, (name, _) in enumerate(DAYS) if name == day_name)
    current = today.weekday()  # Monday=0 .. Sunday=6
    days_ahead = (target - current + 7) % 7 or 7
    return today + dt.timedelta(days=days_ahead)


def parse_cancel(text: str, days: list[str]) -> dict:
    if not days:
        raise ValueError("Say which weekday's class or block to cancel.")
    stripped = re.sub(r"^\s*(?:please\s+)?(?:cancel|remove|delete|drop)\s+", "", text, flags=re.I)
    stripped = re.sub(r"\b(?:my|class|block|course|on|for|the)\b", " ", stripped, flags=re.I)
    stripped = re.sub(rf"\b(?:{DAY_PATTERN})\b", " ", stripped, flags=re.I)
    return {"type": "delete", "weekdays": days, "title_filter": clean_text(stripped).lower()}


def parse_request(text: str, days: list[str], is_smart: bool) -> dict:
    duration = parse_duration(text)
    if not duration:
        raise ValueError("Add a request duration, for example '1 hr' or '90 min'.")

    today = dt.date.today()
    request: dict = {
        "request_type": "smart_schedule_request" if is_smart else "meeting_request",
        "title": "",
        "source_text": text,
        "duration_minutes": duration,
        "window_start": None,
        "window_end": None,
        "preferred_date": None,
        "preferred_start_time": None,
        "time_of_day": None,
        "weekdays": days,
    }

    if re.search(r"\b(?:tomorrow|bukas)\b", text, flags=re.I):
        request["preferred_date"] = (today + dt.timedelta(days=1)).isoformat()
    elif re.search(r"\btoday\b", text, flags=re.I):
        request["preferred_date"] = today.isoformat()
    elif days:
        request["preferred_date"] = next_weekday(days[0], today).isoformat()
    elif re.search(r"\bthis week\b", text, flags=re.I):
        end_of_week = today + dt.timedelta(days=(6 - today.weekday()))
        request["window_start"] = today.isoformat()
        request["window_end"] = end_of_week.isoformat()

    tod_match = re.search(r"\b(morning|afternoon|evening|umaga|hapon|gabi)\b", text, flags=re.I)
    if tod_match:
        request["time_of_day"] = TOD_MAP.get(tod_match.group(1).lower())

    pref_time = re.search(
        r"\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b", text, flags=re.I
    ) or re.search(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b", text, flags=re.I)
    if pref_time:
        mins = to_minutes(pref_time.group(1), pref_time.group(2), pref_time.group(3).lower())
        if mins is None:
            raise ValueError("The requested start time is not valid.")
        request["preferred_start_time"] = format_time(mins)

    if is_smart:
        title_text = re.sub(r"^.*?\b(?:find|look for)\s+(?:a\s+)?time\s+for\s+", "", text, flags=re.I)
        title_text = re.sub(r"^.*?\b(?:schedule|find)\s+(?:a\s+)?time\s+for\s+", "", title_text, flags=re.I)
        title_text = re.sub(
            r"\b(?:this week|next week|today|tomorrow|bukas|umaga|hapon|gabi|morning|afternoon|evening)\b",
            " ",
            title_text,
            flags=re.I,
        )
        title_text = re.sub(rf"\b(?:{DAY_PATTERN})\b", " ", title_text, flags=re.I)
        title_text = re.sub(
            r"\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b", " ", title_text, flags=re.I
        )
        title_text = re.sub(
            r"\b(?:at|@)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b", " ", title_text, flags=re.I
        )
        request["title"] = clean_text(title_text)
    else:
        topic = re.search(
            r"\bmeeting\s+(?:with|for)\s+(.+?)(?=\s+\b(?:tomorrow|bukas|today|this week|morning|afternoon|evening|umaga|hapon|gabi)\b|[,;]|$)",
            text,
            flags=re.I,
        )
        request["title"] = f"Meeting with {clean_text(topic.group(1))}" if topic else "Meeting"

    if not request["title"]:
        request["title"] = "Meeting"

    return {"type": request["request_type"], "request": request}


def parse_class(text: str, days: list[str], time_range: dict) -> dict:
    first_day = re.search(rf"\b(?:{DAY_PATTERN})\b", text, flags=re.I)
    assert first_day is not None
    title = re.sub(r"^(?:add|schedule|class)\s+", "", clean_text(text[: first_day.start()]), flags=re.I)
    if not title:
        raise ValueError("Include a class or block name before the weekday.")

    desc = re.sub(rf"\b(?:{DAY_PATTERN})\b", " ", text, flags=re.I)
    desc = desc.replace(time_range["text"], " ").replace(title, " ")
    desc = clean_text(re.sub(r"\b(?:on|at|every|and)\b", " ", desc, flags=re.I))
    desc = re.sub(r"\b(?:rm|room)\s*(\w+)", r"Room \1", desc, flags=re.I)
    modality = "online" if re.search(r"\b(?:online|zoom|google meet|teams)\b", text, flags=re.I) else "onsite"

    return {
        "type": "weekly_block",
        "block": {
            "title": title,
            "description": desc,
            "weekdays": days,
            "start_time": format_time(time_range["start"]),
            "end_time": format_time(time_range["end"]),
            "modality": modality,
        },
    }


def parse(raw_input: str) -> dict:
    text = clean_text(str(raw_input or ""))
    if not text:
        raise ValueError("Type a schedule sentence first.")
    days = day_matches(text)

    if re.match(r"^\s*(?:please\s+)?(?:cancel|remove|delete|drop)\b", text, flags=re.I):
        return parse_cancel(text, days)

    is_smart = bool(re.search(r"\b(?:find|look for)\s+(?:a\s+)?time\b|\bsmart schedule\b", text, flags=re.I))
    is_meeting = bool(re.search(r"\b(?:meeting|mtg|meet)\b", text, flags=re.I))
    if is_smart or is_meeting:
        return parse_request(text, days, is_smart)

    time_range = get_time_range(text)
    if days and time_range:
        return parse_class(text, days, time_range)

    raise ValueError(
        "Could not recognize that. Try a class with weekdays and a time range, "
        "a meeting request with a duration, or a weekday cancellation."
    )


def find_block_conflict(block: dict, existing_blocks: list[dict]) -> dict | None:
    for existing in existing_blocks:
        if any(day in existing["weekdays"] for day in block["weekdays"]):
            if block["start_time"] < existing["end_time"] and block["end_time"] > existing["start_time"]:
                return existing
    return None


def parse_input_file(path: Path) -> tuple[list[dict], list[str]]:
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {path}")

    section = None
    existing: list[dict] = []
    inputs: list[str] = []

    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            section = line[1:-1].strip().upper()
            continue

        if section == "EXISTING_SCHEDULE":
            parts = [p.strip() for p in line.split("|")]
            if len(parts) < 3 or "-" not in parts[1]:
                raise ValueError(f"Line {lineno}: expected 'Weekday | HH:MM-HH:MM | modality | Title'")
            s_time, e_time = (t.strip() for t in parts[1].split("-", 1))
            existing.append(
                {
                    "weekdays": [parts[0]],
                    "start_time": s_time,
                    "end_time": e_time,
                    "modality": parts[2].lower(),
                    "title": parts[3] if len(parts) > 3 else "Existing Block",
                }
            )
        elif section == "INPUTS":
            inputs.append(line)
        else:
            raise ValueError(f"Line {lineno}: unexpected content outside [EXISTING_SCHEDULE] / [INPUTS]")

    return existing, inputs


def main() -> None:
    default_input = Path(__file__).with_name("quickAddInput.txt")
    input_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_input

    print("=" * 72)
    print("SCHEDULA DEMO 3: NLP Quick Add Parser")
    print(f"Input file: {input_path}")
    print("=" * 72)

    existing, sentences = parse_input_file(input_path)
    print(f"\nLoaded {len(existing)} existing weekly block(s) and {len(sentences)} input sentence(s).\n")

    for idx, sentence in enumerate(sentences, start=1):
        print(f"[{idx}] Input: \"{sentence}\"")
        try:
            intent = parse(sentence)
            print(f"    Intent: {intent['type']}")
            if intent["type"] == "weekly_block":
                conflict = find_block_conflict(intent["block"], existing)
                if conflict:
                    print(
                        f"    [CONFLICT] Overlaps existing block '{conflict['title']}' "
                        f"({conflict['start_time']}-{conflict['end_time']})"
                    )
                else:
                    existing.append(intent["block"])
                    print("    [ADDED] No conflict; added to simulated schedule.")
                print("    Payload:", json.dumps(intent["block"], indent=6))
            elif intent["type"] == "delete":
                matches = [
                    b for b in existing
                    if any(d in b["weekdays"] for d in intent["weekdays"])
                    and (not intent["title_filter"] or intent["title_filter"] in b["title"].lower())
                ]
                print(f"    [MATCHED] {len(matches)} block(s) would be updated/cancelled.")
                print("    Payload:", json.dumps(intent, indent=6))
            else:
                print("    [SAVED REQUEST] Would POST to /api/scheduling-requests:")
                print("    Payload:", json.dumps(intent["request"], indent=6))
        except ValueError as err:
            print(f"    [REJECTED] {err}")
        print()


if __name__ == "__main__":
    main()
