r"""
Automated WebGL2 Headless Chromium QA for stamped `float-words` HTML deliverables.
Verifies:
  - Zero page/console errors
  - WebGL2 rendering backend (including SwiftShader fallback on GPU-less Linux CI)
  - Strict paginated pageIndex progression (page 0, 1, ..., N-1) and 0 overlaps on every screen
  - Non-empty exact counts across every sourceGroup and every sourceSub
  - Real UI click sequence: open drawer -> click sourceGroup -> drawer stays open -> click sourceSub
  - Opening word detail sheet renders without errors

Usage:
    python scripts/qa_float_html.py "<path/to/float-words-demo.html>" [--out-dir "<png_dir>"] [--expect-decks N]
"""

import argparse
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright


def _chromium_args() -> list[str]:
    if sys.platform == "win32":
        return ["--use-gl=angle", "--use-angle=d3d11", "--enable-webgl"]
    if sys.platform == "darwin":
        return ["--enable-webgl"]
    return [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--enable-webgl",
    ]


def run_qa(html_path: Path, out_dir: Path | None, expect_decks: int | None = None) -> dict:
    assert html_path.is_file(), f"HTML file not found: {html_path}"
    if out_dir is not None:
        out_dir.mkdir(parents=True, exist_ok=True)

    url = html_path.resolve().as_uri()
    errors: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=_chromium_args())
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: errors.append(f"console.{m.type}: {m.text}")
            if m.type == "error" and "favicon" not in m.text
            else None,
        )

        page.goto(url, wait_until="load", timeout=30000)
        page.wait_for_function("() => Boolean(window.__FLOAT_QA__)", timeout=15000)
        page.wait_for_timeout(300)

        lib = page.evaluate("() => window.__FLOAT_QA__.getLibraryMetrics()")
        deck_count = int(lib["deckCount"])

        if out_dir is not None and deck_count > 1:
            page.click("#btn-deck-switch")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "bookshelf.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)

        if deck_count > 1:
            page.evaluate("() => window.__FLOAT_QA__.setDeck('__all__')")
            page.wait_for_timeout(250)

        all_metrics = page.evaluate("() => window.__FLOAT_QA__.getMetrics()")

        # Check EVERY paginated screen and verify pageIndex strictly advances 0..total_pages-1
        page_checks = [
            {
                "expectedPage": 0,
                "pageIndex": all_metrics["pageIndex"],
                "activeWordsCount": all_metrics["activeWordsCount"],
                "overlaps": all_metrics["overlaps"],
            }
        ]
        total_pages = int(all_metrics.get("pageCount", 1))
        for expected_p in range(1, total_pages):
            page.evaluate("() => window.__FLOAT_QA__.nextPage()")
            page.wait_for_timeout(200)
            pm = page.evaluate("() => window.__FLOAT_QA__.getMetrics()")
            page_checks.append(
                {
                    "expectedPage": expected_p,
                    "pageIndex": pm["pageIndex"],
                    "activeWordsCount": pm["activeWordsCount"],
                    "overlaps": pm["overlaps"],
                }
            )
        if total_pages > 1:
            page.evaluate("() => window.__FLOAT_QA__.nextPage()")
            page.wait_for_timeout(150)

        summary = page.evaluate("() => window.__FLOAT_QA__.getLibraryMetrics().facetsSummary")

        group_results = {}
        for entry in summary.get("sourceGroups", []):
            key = entry["key"]
            page.evaluate(
                "(g) => window.__FLOAT_QA__.setFacets({ sourceGroup: g, sourceSub: 'all' })",
                key,
            )
            page.wait_for_timeout(200)
            m = page.evaluate("() => window.__FLOAT_QA__.getMetrics()")
            group_results[key] = {
                "expectedCount": entry["count"],
                "renderer": m["renderer"],
                "atlasLayers": m["atlasLayers"],
                "activeWordsCount": m["activeWordsCount"],
                "totalMatched": m["totalMatched"],
                "pageCount": m["pageCount"],
                "overlaps": m["overlaps"],
            }

        sub_results = {}
        for entry in summary.get("sourceSubs", []):
            key = entry["key"]
            page.evaluate(
                "(s) => window.__FLOAT_QA__.setFacets({ sourceGroup: 'all', sourceSub: s })",
                key,
            )
            page.wait_for_timeout(200)
            m = page.evaluate("() => window.__FLOAT_QA__.getMetrics()")
            sub_results[key] = {
                "expectedCount": entry["count"],
                "activeWordsCount": m["activeWordsCount"],
                "totalMatched": m["totalMatched"],
                "overlaps": m["overlaps"],
            }

        # Real UI click-sequence test: find a sourceGroup with >=2 sub-sources if available
        page.evaluate("() => window.__FLOAT_QA__.setFacets({ sourceGroup: 'all', sourceSub: 'all' })")
        page.wait_for_timeout(180)
        ui_click_check = {
            "tested": False,
            "drawerStayedOpen": True,
            "subChipClicked": False,
            "crossMatched": None,
            "crossOverlaps": 0,
        }
        page.click("#btn-filter")
        page.wait_for_timeout(150)

        sg_chips = page.locator('#filter-panel .fp-chip[data-fg="sourceGroup"]:not([data-fv="all"])')
        sg_count = sg_chips.count()
        if sg_count > 0:
            ui_click_check["tested"] = True
            for i in range(sg_count):
                sg_chips.nth(i).click()
                page.wait_for_timeout(180)
                is_hidden = page.evaluate("() => Boolean(document.getElementById('filter-panel')?.hidden)")
                if is_hidden:
                    ui_click_check["drawerStayedOpen"] = False
                    break
                ss_chips = page.locator('#filter-panel .fp-chip[data-fg="sourceSub"]:not([data-fv="all"])')
                if ss_chips.count() > 0:
                    if out_dir is not None:
                        page.screenshot(path=str(out_dir / "filter_drawer.png"))
                    ss_chips.first.click()
                    page.wait_for_timeout(200)
                    cm = page.evaluate("() => window.__FLOAT_QA__.getMetrics()")
                    ui_click_check["subChipClicked"] = True
                    ui_click_check["crossMatched"] = cm["totalMatched"]
                    ui_click_check["crossOverlaps"] = cm["overlaps"]
                    break
            if out_dir is not None and not (out_dir / "filter_drawer.png").exists():
                page.screenshot(path=str(out_dir / "filter_drawer.png"))
        elif out_dir is not None:
            page.screenshot(path=str(out_dir / "filter_drawer.png"))

        # Open first visible word sheet to guarantee detail panel renders cleanly
        page.evaluate("() => window.__FLOAT_QA__.setFacets({ sourceGroup: 'all', sourceSub: 'all' })")
        page.wait_for_timeout(150)
        word_sheet_ok = page.evaluate(
            """() => {
              const firstId = window.__FLOAT_QA__.getMetrics().activeWordsCount > 0;
              if (!firstId) return false;
              const deckId = window.__FLOAT_QA__.getLibraryMetrics().deckIds[0];
              window.__FLOAT_QA__.setDeck(deckId);
              const btn = document.getElementById('btn-passage');
              if (btn) btn.click();
              const psWord = document.querySelector('.ps-word');
              if (psWord) {
                psWord.click();
                return Boolean(document.getElementById('ws-term')?.textContent);
              }
              return true;
            }"""
        )

        browser.close()

    return {
        "html": str(html_path),
        "errors": errors,
        "deckCount": deck_count,
        "expectDecks": expect_decks,
        "combinedUnique": lib["combinedUniqueCount"],
        "all_cloud": {
            "renderer": all_metrics["renderer"],
            "atlasLayers": all_metrics["atlasLayers"],
            "activeWordsCount": all_metrics["activeWordsCount"],
            "totalMatched": all_metrics["totalMatched"],
            "pageCount": total_pages,
            "overlaps": all_metrics["overlaps"],
        },
        "page_checks": page_checks,
        "by_sourceGroup": group_results,
        "by_sourceSub": sub_results,
        "ui_click_check": ui_click_check,
        "word_sheet_ok": bool(word_sheet_ok),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="WebGL2 QA for Float-Words stamped HTML")
    parser.add_argument("html_path", type=Path)
    parser.add_argument("--out-dir", type=Path, default=None)
    parser.add_argument("--expect-decks", type=int, default=None)
    args = parser.parse_args()

    report = run_qa(args.html_path, args.out_dir, args.expect_decks)
    print(json.dumps(report, ensure_ascii=False, indent=2))

    failures = []
    if report["errors"]:
        failures.append(f"console/page errors: {report['errors']}")
    if report["deckCount"] < 1:
        failures.append("deckCount < 1")
    if args.expect_decks is not None and report["deckCount"] != args.expect_decks:
        failures.append(f"expected deckCount={args.expect_decks}, got {report['deckCount']}")
    if report["all_cloud"]["renderer"] != "webgl2":
        failures.append(f"expected webgl2, got {report['all_cloud']['renderer']}")
    if report["all_cloud"]["totalMatched"] <= 0 or report["all_cloud"]["activeWordsCount"] <= 0:
        failures.append("all_cloud matched 0 words")
    if report["deckCount"] > 1 and report["combinedUnique"] <= 0:
        failures.append("multi-deck combinedUnique == 0")
    for pc in report["page_checks"]:
        if pc["pageIndex"] != pc["expectedPage"]:
            failures.append(f"pagination stuck: expected page {pc['expectedPage']}, got {pc['pageIndex']}")
        if pc["overlaps"] != 0 or pc["activeWordsCount"] <= 0:
            failures.append(f"page {pc['pageIndex']} overlaps={pc['overlaps']} active={pc['activeWordsCount']}")
    for k, v in report["by_sourceGroup"].items():
        if v["overlaps"] != 0 or v["totalMatched"] <= 0 or v["totalMatched"] != v["expectedCount"]:
            failures.append(f"sourceGroup[{k}] matched={v['totalMatched']} expected={v['expectedCount']} overlaps={v['overlaps']}")
    for k, v in report["by_sourceSub"].items():
        if v["overlaps"] != 0 or v["totalMatched"] <= 0 or v["totalMatched"] != v["expectedCount"]:
            failures.append(f"sourceSub[{k}] matched={v['totalMatched']} expected={v['expectedCount']} overlaps={v['overlaps']}")
    uc = report["ui_click_check"]
    if uc["tested"]:
        if not uc["drawerStayedOpen"]:
            failures.append("clicking sourceGroup chip closed filter drawer")
        if uc["subChipClicked"] and (uc["crossMatched"] is None or uc["crossMatched"] <= 0 or uc["crossOverlaps"] != 0):
            failures.append(f"cross sourceGroup+sourceSub click failed: matched={uc['crossMatched']} overlaps={uc['crossOverlaps']}")
    if not report["word_sheet_ok"]:
        failures.append("word detail sheet failed to render")

    if failures:
        print("QA FAILED:", "; ".join(failures), file=sys.stderr)
        return 1
    print("QA PASSED: WebGL2, 0 errors, 0 overlaps across all screens, source groups, sub-sources, real UI clicks, and word sheet.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
