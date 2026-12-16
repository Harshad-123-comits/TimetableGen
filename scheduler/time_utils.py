import datetime
from typing import List, Tuple


def time_to_minutes(time_str: str) -> int:
    if not time_str or ":" not in time_str:
        return 0
    parts = time_str.split(":")
    return int(parts[0]) * 60 + int(parts[1])


def get_weekday(date_str: str) -> str:
    try:
        dt = datetime.datetime.strptime(date_str, "%Y-%m-%d")
        return dt.strftime("%A")
    except ValueError:
        return ""


def gap_crosses_break(curr_end_min: int, next_start_min: int, breaks_min: List[Tuple[int, int]]) -> bool:
    if curr_end_min >= next_start_min:
        return False
    for b_start, b_end in breaks_min:
        if b_start < next_start_min and b_end > curr_end_min:
            return True
    return False
