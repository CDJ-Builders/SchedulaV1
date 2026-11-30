"""Compatibility launcher for the JavaScript Quick Add parser demo.

The parser source of truth is frontend/scripts/quickAddParser.js. Run this
wrapper with Python as before, or invoke quickAdd.js directly with Node.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path


def main() -> int:
    script = Path(__file__).with_suffix(".js")
    completed = subprocess.run(["node", str(script), *sys.argv[1:]], check=False)
    return completed.returncode


if __name__ == "__main__":
    raise SystemExit(main())
