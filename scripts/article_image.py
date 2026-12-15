"""Cover images for articles: 1200x630 JPEGs in the site's own look.

    .venv/bin/python scripts/article_image.py <slug> [<slug> ...]
    .venv/bin/python scripts/article_image.py --all

Lays the article's kicker and short title over the psyconnect paper
texture (sites/psyconnect/bg.jpg) with the wordmark, screenshots it in
headless Google Chrome and converts it with sips (macOS). Writes
sites/psyconnect/articles/<image>. Each article's cover words come from
its "cover" entry in scripts/articles.py, falling back to its title.

Chrome won't start inside Claude Code's sandbox; run this outside it.
"""

from __future__ import annotations

import html
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from articles import ARTICLES  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "sites/psyconnect"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

TEMPLATE = """<!doctype html>
<html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Bricolage; font-weight: 300 800;
  src: url("{fonts}/bricolage-grotesque-latin.woff2") format("woff2"); }}
@font-face {{ font-family: Inter; font-weight: 100 900;
  src: url("{fonts}/inter-latin.woff2") format("woff2"); }}
html, body {{ margin: 0; width: 1200px; height: 630px; overflow: hidden; }}
body {{
  background: #f3e8d8 url("{bg}") center / cover no-repeat;
  display: grid; place-items: center;
}}
.panel {{
  width: 980px; padding: 56px 64px 52px; box-sizing: border-box;
  background: rgba(250, 244, 234, 0.88);
  border-radius: 28px;
  box-shadow: 0 10px 40px rgba(90, 60, 40, 0.18);
  display: grid; gap: 22px;
}}
.kicker {{
  font: 600 22px/1 Inter, sans-serif; letter-spacing: 0.16em;
  text-transform: uppercase; color: #8a5f14;
}}
h1 {{
  margin: 0; font: 600 76px/1.04 Bricolage, sans-serif;
  letter-spacing: -0.025em; color: #4a2b40; text-wrap: balance;
}}
.foot {{ display: flex; justify-content: space-between; align-items: center; }}
.foot img {{ height: 34px; }}
.foot span {{ font: 500 22px/1 Inter, sans-serif; color: #6b5443; }}
</style></head><body>
<div class="panel">
  <div class="kicker">{kicker}</div>
  <h1>{title}</h1>
  <div class="foot"><img src="{logo}" alt=""><span>psyconnect.london</span></div>
</div>
</body></html>
"""


def render(article: dict) -> Path:
    out = SITE / "articles" / article["image"]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / "cover.html"
        page.write_text(TEMPLATE.format(
            fonts=(ROOT / "web/fonts").as_uri(),
            bg=(SITE / "bg.jpg").as_uri(),
            logo=(SITE / "logo.png").as_uri(),
            kicker=html.escape(article["kicker"]),
            title=html.escape(article.get("cover") or article["title"]),
        ))
        png = Path(tmp) / "cover.png"
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
             "--allow-file-access-from-files", "--force-device-scale-factor=1",
             "--window-size=1200,630", "--virtual-time-budget=3000",
             f"--user-data-dir={tmp}/profile", f"--screenshot={png}", page.as_uri()],
            check=True, capture_output=True,
        )
        subprocess.run(
            ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82",
             str(png), "--out", str(out)],
            check=True, capture_output=True,
        )
    return out


def main() -> None:
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    wanted = [a for a in ARTICLES if "--all" in args or a["slug"] in args]
    unknown = set(args) - {"--all"} - {a["slug"] for a in ARTICLES}
    if unknown:
        sys.exit(f"No such article: {', '.join(sorted(unknown))}")
    for a in wanted:
        print(render(a))


if __name__ == "__main__":
    main()
