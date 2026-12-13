"""Fold the preview build (dist-demo) into one self-contained HTML file: dist-demo/dune-edu-preview.html."""
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent / "dist-demo"
html = (root / "index.html").read_text()

def css(m):
    return "<style>" + (root / m.group(1)).read_text() + "</style>"

html = re.sub(r'<link rel="stylesheet" crossorigin href="\./([^"]+)">', css, html)
m = re.search(r'<script type="module" crossorigin src="\./([^"]+)"></script>', html)
code = (root / m.group(1)).read_text().replace("</script", "<\\/script")
html = html.replace(m.group(0), "")
html = html.replace("</body>", f'<script type="module">{code}</script>\n  </body>')
out = root / "dune-edu-preview.html"
out.write_text(html)
print(out, out.stat().st_size // 1024, "KB")
