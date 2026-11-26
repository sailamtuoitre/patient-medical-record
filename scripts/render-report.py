"""Render the Markdown report to a four-section A4 PDF."""

from pathlib import Path

from markdown_it import MarkdownIt
from playwright.sync_api import sync_playwright


DOCS = Path(__file__).resolve().parents[1] / "docs"
STYLE = """
@page { size: A4; margin: 22mm 19mm 19mm; }
* { box-sizing: border-box; }
body { color: #203834; font: 12.1pt/1.49 Arial, sans-serif; margin: 0; }
.page { break-after: page; border-top: 4pt solid #1c6457; padding-top: 12mm; }
.page:last-child { break-after: auto; }
.eyebrow { color: #2c665a; font-size: 9pt; letter-spacing: .18em; font-weight: bold; margin: 0 0 7mm; }
h1, h2, h3 { line-height: 1.15; break-after: avoid; }
h1 { font-family: Georgia, serif; font-size: 39pt; margin: 0 0 2mm; }
h2 { font-size: 22pt; margin: 0 0 6mm; }
h3 { font-size: 14pt; margin: 6mm 0 2mm; color: #215c50; }
p { margin: 0 0 4mm; }
table { width: 100%; border-collapse: collapse; margin: 0 0 5mm; font-size: 11pt; }
th, td { border-bottom: 1px solid #d9e3dc; padding: 2.4mm 3mm; text-align: left; vertical-align: top; }
th { background: #e9f0eb; color: #204e44; }
tr { break-inside: avoid; }
th:first-child { width: 34%; }
ol, ul { margin: 0 0 5mm; padding-left: 6mm; }
li { padding-left: 1mm; margin-bottom: 2mm; }
code { font: 10pt Consolas, monospace; overflow-wrap: anywhere; }
"""

FOOTER = """
<div style="width:100%; margin:0 19mm; padding-top:2mm; border-top:1px solid #c9d8d1;
 font:9px Arial,sans-serif; color:#416358; display:flex; justify-content:space-between">
 <span>CARE LEDGER · LOCAL MVP</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>
"""


def render():
    parser = MarkdownIt("commonmark").enable("table")
    chapters = (DOCS / "report.md").read_text(encoding="utf-8").split("<!-- pagebreak -->")
    sections = "".join(
        f'<section class="page"><p class="eyebrow">CARE LEDGER / {index:02}</p>'
        f'{parser.render(markdown.strip())}</section>'
        for index, markdown in enumerate(chapters, start=1)
    )
    html = f'<html lang="vi"><meta charset="utf-8"><style>{STYLE}</style><body>{sections}</body></html>'
    with sync_playwright() as playwright, playwright.chromium.launch(headless=True) as browser:
        page = browser.new_page()
        page.set_content(html)
        page.pdf(path=DOCS / "report.pdf", prefer_css_page_size=True, print_background=True,
                 display_header_footer=True, header_template="<span></span>", footer_template=FOOTER)


if __name__ == "__main__":
    render()
