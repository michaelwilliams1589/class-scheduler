"""Build an offline HTML edition from the GitHub Pages source."""

import argparse
import base64
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def read_asset(path):
    return (ROOT / path.split("?", 1)[0]).read_text(encoding="utf-8")


def build():
    page = read_asset("index.html")
    icon_path = ROOT / "assets/favicon.svg"
    icon = base64.b64encode(icon_path.read_bytes()).decode("ascii")
    page = page.replace('href="assets/favicon.svg"', f'href="data:image/svg+xml;base64,{icon}"')
    page = re.sub(
        r'<link rel="stylesheet" href="([^"]+)">',
        lambda match: "<style>\n" + read_asset(match[1]) + "\n</style>",
        page,
    )

    def inline_script(match):
        source = read_asset(match[1])
        if re.search(r"</script[\s/>]", source, re.IGNORECASE):
            raise ValueError(f"Cannot safely inline {match[1]}")
        return "<script>\n" + source + "\n</script>"

    return re.sub(r'<script src="([^"]+)"></script>', inline_script, page)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Output path for the standalone HTML file")
    args = parser.parse_args()
    args.output.write_text(build(), encoding="utf-8")
