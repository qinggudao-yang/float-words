r"""
Zero-Node-dependency Python stamper for float-words-shell.html.
Takes 1 or more study-bundle / PassageDeck JSON files, validates schema fields &
grounding, whitelists public fields, fills optional defaults, and stamps a
standalone offline WebGL2 HTML gallery in ~1-3 ms.

Usage:
    python scripts/stamp-decks.py --decks-dir demo-decks --out dist/library.html [--shell dist/float-words-shell.html] [--overwrite]
"""

import argparse
import html
import json
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Sequence

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SHELL = ROOT / "dist" / "float-words-shell.html"
SHELL_PLACEHOLDER = "__FW_DECKS_JSON__"
SHELL_SCRIPT_PATTERN = re.compile(
    r'(<script\b[^>]*\bid=["\']fw-decks["\'][^>]*>)\s*__FW_DECKS_JSON__\s*(</script>)',
    flags=re.IGNORECASE,
)
VALID_KINDS = {"syllabus", "abstract", "polysemy", "beyond"}


def _infer_pos_group(pos: str, term: str) -> str:
    p = (pos or "").lower().strip()
    if any(k in p for k in ("phr", "idiom", "搭配", "短语")) or " " in term.strip():
        return "phrase"
    if re.search(r"\badv\b", p) or p.startswith("adv."):
        return "adv."
    if re.search(r"\badj\b", p) or p.startswith("adj."):
        return "adj."
    if re.search(r"\bv\.|\bvt\.|\bvi\.|\bverb\b", p) or p == "v":
        return "v."
    if re.search(r"\bn\.|\bnoun\b", p) or p == "n":
        return "n."
    return "other"


def _match_boundary(needle: str, haystack: str) -> bool:
    n = (needle or "").strip()
    if not n:
        return False
    esc = re.escape(n)
    pre = r"(?<![A-Za-z0-9])" if n[0].isalnum() else ""
    suf = r"(?![A-Za-z0-9])" if n[-1].isalnum() else ""
    return bool(re.search(f"{pre}{esc}{suf}", haystack or "", flags=re.IGNORECASE))


def _safe_inline_json(obj: Any) -> str:
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return (
        raw.replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def normalize_deck(raw: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("Deck JSON must be an object.")
    if not raw.get("id") or not raw.get("title") or not raw.get("words"):
        raise ValueError("Deck JSON requires non-empty 'id', 'title', and 'words'.")

    paras_out = []
    para_map: Dict[int, str] = {}
    for p in raw.get("paragraphs", []):
        p_idx = int(p["index"])
        sents = [{"en": str(s["en"]), "zh": str(s["zh"])} for s in p.get("sentences", [])]
        para_map[p_idx] = " ".join(s["en"] for s in sents)
        paras_out.append(
            {
                "index": p_idx,
                "label": str(p.get("label") or f"P{p_idx}"),
                "theme": str(p.get("theme") or ""),
                "sentences": sents,
            }
        )

    seen_word_ids = set()
    words_out = []
    for w in raw["words"]:
        wid = str(w["id"])
        if wid in seen_word_ids:
            raise ValueError(f"Duplicate word id {wid!r} in deck {raw['id']!r}")
        seen_word_ids.add(wid)

        term = str(w["term"])
        match = str(w.get("matchInText") or term)
        sent = str(w.get("sentence") or "")
        trans = str(w.get("translation") or "")
        p_idx = int(w.get("paragraph", 0))
        if p_idx > 0 and para_map:
            if p_idx not in para_map:
                raise ValueError(f"Word {wid!r}: paragraph {p_idx} not found in paragraphs {sorted(para_map)}")
            if not _match_boundary(match, para_map[p_idx]):
                raise ValueError(f"Word {wid!r}: matchInText {match!r} not grounded in paragraph {p_idx}")

        raw_kind = str(w.get("kind") or "syllabus")
        kind = raw_kind if raw_kind in VALID_KINDS else "syllabus"
        try:
            tier_val = int(w.get("tier", 2))
        except (TypeError, ValueError):
            tier_val = 2
        tier = tier_val if tier_val in (1, 2, 3) else 2
        pos = str(w.get("pos") or "")
        gloss = str(w.get("gloss") or "")

        # Whitelist supported public fields only (never leak arbitrary extra keys)
        entry: Dict[str, Any] = {
            "id": wid,
            "term": term,
            "matchInText": match,
            "phonetic": str(w.get("phonetic") or ""),
            "pos": pos,
            "gloss": gloss,
            "meaning": str(w.get("meaning") or gloss),
            "paragraph": p_idx,
            "kind": kind,
            "ledger": bool(w.get("ledger", True)),
            "tier": tier,
            "sentence": sent,
            "translation": trans,
            "level": str(w.get("level") or ("beyond" if kind == "beyond" else "cet6")),
            "posGroup": str(w.get("posGroup") or _infer_pos_group(pos, term)),
            "rarity": str(w.get("rarity") or ("rare" if kind == "beyond" else ("common" if tier == 3 else "academic"))),
            "tags": [str(t) for t in (w.get("tags") or [])],
        }
        for opt in ("twist", "root", "confusable", "paraphrase", "note"):
            if w.get(opt):
                entry[opt] = str(w[opt])
        words_out.append(entry)

    return {
        "id": str(raw["id"]),
        "title": str(raw["title"]),
        "subtitle": str(raw.get("subtitle") or ""),
        "source": str(raw.get("source") or raw.get("subtitle") or ""),
        **({k: str(raw[k]) for k in ("sourceGroup", "sourceSub") if raw.get(k)}),
        "paragraphs": paras_out,
        "words": words_out,
    }


def _validate_shell(shell_path: Path) -> str:
    if not shell_path.is_file():
        raise FileNotFoundError(f"Missing shell template: {shell_path}. Run 'npm run build' first.")
    shell = shell_path.read_text(encoding="utf-8")
    matches = list(SHELL_SCRIPT_PATTERN.finditer(shell))
    if len(matches) != 1:
        raise ValueError(
            f"Invalid shell template {shell_path}: expected exactly one "
            f'<script id="fw-decks" ...>{SHELL_PLACEHOLDER}</script> node (found {len(matches)}). '
            f"Do not pass an already-stamped HTML file as --shell."
        )
    return shell


def stamp(decks: Sequence[Dict[str, Any]], out_html: Path, shell_path: Path = DEFAULT_SHELL) -> float:
    t0 = time.perf_counter()
    shell = _validate_shell(shell_path)
    payload = _safe_inline_json(list(decks))
    title_raw = decks[0]["title"] if len(decks) == 1 else f"Library ({len(decks)} decks)"
    safe_title = html.escape(title_raw, quote=True)
    rendered = SHELL_SCRIPT_PATTERN.sub(
        lambda m: f"{m.group(1)}{payload}{m.group(2)}",
        shell,
        count=1,
    )
    rendered = re.sub(
        r"<title>.*?</title>",
        lambda _m: f"<title>Float Words · {safe_title}</title>",
        rendered,
        count=1,
        flags=re.DOTALL,
    )
    out_html.parent.mkdir(parents=True, exist_ok=True)
    out_html.write_text(rendered, encoding="utf-8")
    return (time.perf_counter() - t0) * 1000.0


def main() -> int:
    parser = argparse.ArgumentParser(description="Stamp study-bundle JSON files into float-words-shell.html")
    parser.add_argument("--decks-dir", type=Path, help="Directory containing *.json / *.bundle.json decks")
    parser.add_argument("--deck", type=Path, action="append", default=[], help="Single deck JSON file (repeatable)")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--shell", type=Path, default=DEFAULT_SHELL)
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args()

    try:
        if args.out.exists() and not args.overwrite:
            raise FileExistsError(f"Refusing to overwrite {args.out} without --overwrite")

        paths: List[Path] = list(args.deck)
        if args.decks_dir is not None:
            if not args.decks_dir.is_dir():
                raise FileNotFoundError(f"--decks-dir not found: {args.decks_dir}")
            paths.extend(sorted(args.decks_dir.glob("*.json")))
        if not paths:
            raise ValueError("Provide at least one --deck or --decks-dir containing JSON files.")
        output_path = args.out.resolve()
        if any(output_path == input_path.resolve() for input_path in [args.shell, *paths]):
            raise ValueError("Choose an output file other than the shell or input decks.")

        seen_deck_ids = set()
        decks = []
        for p in paths:
            d = normalize_deck(json.loads(p.read_text(encoding="utf-8-sig")))
            if d["id"] in seen_deck_ids:
                raise ValueError(f"Duplicate deck id {d['id']!r} ({p})")
            seen_deck_ids.add(d["id"])
            decks.append(d)

        ms = stamp(decks, args.out, args.shell)
        print(f"Stamped {len(decks)} deck(s) -> {args.out} ({args.out.stat().st_size / 1024:.1f} KB, {ms:.1f} ms)")
        return 0
    except (OSError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
