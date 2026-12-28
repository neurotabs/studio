"""Agent tools for NeuroTabs Studio: the `ag` helper the project agents call from Python.

Agents never write to a file directly. Every write helper only STAGES a change: it checks it,
builds a small before/after preview and keeps the full change in memory. The app shows the preview,
the user approves or rejects it, and only then does `apply` write the file (after taking a snapshot
of the original). Nothing here touches the network.
"""
from __future__ import annotations

import csv
import datetime as _dt
import math
import os
import re
import shutil
import uuid
import zipfile

import numpy as np
import pandas as pd

NS: dict = {}
PROJECT: dict = {"tables": {}, "outDir": None}
STAGED: dict[str, dict] = {}  # proposal id -> full change (summary + operations)
PREVIEW_ROWS = 10
ENCODINGS = ("utf-8-sig", "cp874", "latin-1")


# ---------------------------------------------------------------- setup and info

def setup(tables: dict, out_dir: str | None) -> None:
    PROJECT["tables"] = dict(tables or {})
    PROJECT["outDir"] = out_dir
    STAGED.clear()


def _table(name: str) -> tuple[pd.DataFrame, dict]:
    meta = PROJECT["tables"].get(name)
    df = NS.get(name)
    if meta is None or not isinstance(df, pd.DataFrame):
        have = ", ".join(PROJECT["tables"]) or "none"
        raise ValueError(f"'{name}' is not a table of this project. Tables: {have}.")
    return df, meta


def _kind(path: str) -> str:
    ext = os.path.splitext(path)[1].lower()
    return "xlsx" if ext in (".xlsx", ".xlsm") else "csv" if ext in (".csv", ".tsv", ".txt") else "other"


def _letter(i: int) -> str:
    from openpyxl.utils import get_column_letter

    return get_column_letter(i + 1)


def _risky(path: str) -> list[str]:
    """Things openpyxl may lose when it saves an .xlsx, found by reading the package listing only."""
    out: list[str] = []
    ext = os.path.splitext(path)[1].lower()
    if ext == ".xlsm":
        out.append("macros")
    if ext == ".xls":
        out.append("old .xls format")
    if ext in (".xlsx", ".xlsm"):
        try:
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
        except Exception:  # noqa: BLE001
            return out
        if any(n.startswith("xl/charts/") for n in names):
            out.append("charts")
        if any(n.startswith("xl/media/") for n in names):
            out.append("pictures")
        if any(n.startswith("xl/pivotTables/") for n in names):
            out.append("pivot tables")
        if any(n.startswith("xl/slicers/") or n.startswith("xl/timelines/") for n in names):
            out.append("slicers")
        if "xl/vbaProject.bin" in names and "macros" not in out:
            out.append("macros")
        if any(n.startswith("xl/externalLinks/") for n in names):
            out.append("links to other workbooks")
    return out


def _sheet_facts(path: str, sheet: str | None, df: pd.DataFrame) -> tuple[bool, int, list[str]]:
    """headerOk, used data rows, extra notes (merged cells, existing formulas) for an Excel sheet."""
    notes: list[str] = []
    try:
        if os.path.getsize(path) > 40 * 1024 * 1024:
            return True, len(df), ["large file"]
        from openpyxl import load_workbook

        wb = load_workbook(path, read_only=False, data_only=False)
        ws = wb[sheet] if sheet and sheet in wb.sheetnames else wb.worksheets[0]
        header = [ws.cell(row=1, column=c + 1).value for c in range(len(df.columns))]
        ok = all(h is not None and re.sub(r"\.\d+$", "", str(h)).strip() == re.sub(r"\.\d+$", "", str(c)).strip() for h, c in zip(header, df.columns))
        last = 1
        for r in range(ws.max_row, 1, -1):
            if any(ws.cell(row=r, column=c).value not in (None, "") for c in range(1, ws.max_column + 1)):
                last = r
                break
        if ws.merged_cells.ranges:
            notes.append("merged cells")
        nform = 0
        for row in ws.iter_rows(min_row=2, max_row=min(ws.max_row, 400)):
            for cell in row:
                if isinstance(cell.value, str) and cell.value.startswith("="):
                    nform += 1
        if nform:
            notes.append("existing formulas")
        wb.close()
        return ok, last - 1, notes
    except Exception:  # noqa: BLE001
        return False, len(df), notes


_FACTS: dict = {}


def _facts(path: str, sheet, df: pd.DataFrame) -> tuple[list[str], bool, int, list[str]]:
    """Risky parts, header check, used rows and notes for a file. Reading a workbook is slow, so it is remembered until the file changes."""
    try:
        st = os.stat(path)
        key = (path, sheet, st.st_mtime_ns, st.st_size, len(df), len(df.columns))
    except OSError:
        key = None
    if key is not None and key in _FACTS:
        return _FACTS[key]
    kind = _kind(path)
    risky = _risky(path)
    header_ok, used, notes = (True, len(df), [])
    if kind == "xlsx":
        header_ok, used, notes = _sheet_facts(path, sheet, df)
    res = (risky, header_ok, used, notes)
    if key is not None:
        _FACTS[key] = res
    return res


def info() -> list[dict]:
    out = []
    for name, meta in PROJECT["tables"].items():
        path = meta["path"]
        df = NS.get(name)
        if not os.path.exists(path):
            out.append({"table": name, "file": path, "sheet": meta.get("sheet"), "kind": _kind(path), "rows": 0, "letters": [], "headerOk": False, "risky": [], "missing": True})
            continue
        if not isinstance(df, pd.DataFrame):
            continue
        kind = _kind(path)
        risky, header_ok, used, notes = _facts(path, meta.get("sheet"), df)
        out.append({
            "table": name, "file": path, "sheet": meta.get("sheet"), "kind": kind, "rows": int(len(df)),
            "letters": [{"col": _letter(i), "name": str(c)} for i, c in enumerate(df.columns)],
            "headerOk": bool(header_ok) and (kind != "xlsx" or used == len(df)),
            "risky": risky + notes,
        })
    return out


def sheets(path: str) -> list[str]:
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xlsm", ".xls"):
        return [str(s) for s in pd.ExcelFile(path).sheet_names]
    return []


# ---------------------------------------------------------------- formula check

_FUNCS = {"SUM", "AVERAGE", "MIN", "MAX", "ROUND", "ABS", "IF", "AND", "OR", "COUNT"}


class _Unsupported(Exception):
    pass


def _ref_to_rc(ref: str) -> tuple[int, int]:
    m = re.fullmatch(r"\$?([A-Za-z]{1,3})\$?(\d+)", ref)
    if not m:
        raise _Unsupported(ref)
    col = 0
    for ch in m.group(1).upper():
        col = col * 26 + (ord(ch) - 64)
    return int(m.group(2)), col  # Excel row (1-based), Excel column (1-based)


def _cell_value(df: pd.DataFrame, ref: str):
    r, c = _ref_to_rc(ref)
    if r == 1 or r - 2 >= len(df) or c - 1 >= len(df.columns):
        raise _Unsupported(ref)
    v = df.iat[r - 2, c - 1]
    if v is None or (isinstance(v, float) and math.isnan(v)) or v is pd.NaT:
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return float(v)
    return v


def _nums(args) -> list[float]:
    out: list[float] = []
    for a in args:
        for x in (a if isinstance(a, list) else [a]):
            x = x.v if isinstance(x, _C) else x
            if isinstance(x, bool):
                out.append(float(x))
            elif isinstance(x, (int, float)):
                out.append(float(x))
    return out


def _excel_round(x, n=0):
    n = int(n)
    q = 10 ** n
    return math.floor(abs(x) * q + 0.5) / q * (1 if x >= 0 else -1)


def evaluate(formula: str, df: pd.DataFrame):
    """Compute a simple Excel formula from the table's current values. Raises _Unsupported when it cannot."""
    f = formula.strip()
    if not f.startswith("="):
        raise _Unsupported("not a formula")
    f = f[1:]
    strings: list[str] = []

    def keep(m):
        strings.append(m.group(1).replace('""', '"'))
        return f"_s{len(strings) - 1}_"

    f = re.sub(r'"((?:[^"]|"")*)"', keep, f)
    if "&" in f or "%" in f or "!" in f or "[" in f:
        raise _Unsupported("operator")
    f = re.sub(r"(\$?[A-Za-z]{1,3}\$?\d+):(\$?[A-Za-z]{1,3}\$?\d+)", lambda m: f"_rng('{m.group(1)}','{m.group(2)}')", f)
    f = re.sub(r"(?<![\w'])(\$?[A-Za-z]{1,3}\$?\d+)(?![\w(']|_)", lambda m: f"_c('{m.group(1)}')", f)
    f = f.replace("<>", "!=").replace("^", "**")
    f = re.sub(r"(?<![<>!=])=(?!=)", "==", f)
    f = re.sub(r"\bTRUE\b", "True", f, flags=re.I)
    f = re.sub(r"\bFALSE\b", "False", f, flags=re.I)
    for name in _FUNCS:
        f = re.sub(rf"\b{name}\s*\(", f"_{name}(", f, flags=re.I)
    ids = set(re.findall(r"[A-Za-z_]\w*", re.sub(r"'[^']*'", "", f)))
    allowed = {f"_{n}" for n in _FUNCS} | {"_c", "_rng", "True", "False"}
    if any(i not in allowed and not re.fullmatch(r"_s\d+_", i) for i in ids):
        raise _Unsupported("function")

    def _c(ref):
        v = _cell_value(df, ref)
        return v

    def _rng(a, b):
        r1, c1 = _ref_to_rc(a)
        r2, c2 = _ref_to_rc(b)
        vals = []
        for r in range(min(r1, r2), max(r1, r2) + 1):
            for c in range(min(c1, c2), max(c1, c2) + 1):
                vals.append(_cell_value(df, f"{_letter(c - 1)}{r}"))
        return vals

    def _num(x):
        x = x.v if isinstance(x, _C) else x
        if x is None:
            return 0.0
        if isinstance(x, bool):
            return float(x)
        if isinstance(x, (int, float)):
            return x
        raise _Unsupported("text in arithmetic")

    def _IF(c, a=True, b=False):
        return a if c else b

    env = {
        "__builtins__": {}, "_c": lambda r: _C(_c(r)), "_rng": _rng,
        "_SUM": lambda *a: sum(_nums(a)), "_AVERAGE": lambda *a: sum(_nums(a)) / len(_nums(a)),
        "_MIN": lambda *a: min(_nums(a)), "_MAX": lambda *a: max(_nums(a)), "_COUNT": lambda *a: len(_nums(a)),
        "_ROUND": lambda x, n=0: _excel_round(_num(x), n), "_ABS": lambda x: abs(_num(x)),
        "_IF": _IF, "_AND": lambda *a: all(a), "_OR": lambda *a: any(a),
    }
    for i, s in enumerate(strings):
        env[f"_s{i}_"] = s
    try:
        return eval(f, env)  # noqa: S307 - names are whitelisted above
    except _Unsupported:
        raise
    except Exception as e:  # noqa: BLE001
        raise _Unsupported(str(e))


class _C:
    """A cell value that behaves like Excel in arithmetic: blank = 0, text is an error."""

    def __init__(self, v):
        self.v = v

    def _n(self, o):
        x = o.v if isinstance(o, _C) else o
        if x is None:
            return 0.0
        if isinstance(x, bool):
            return float(x)
        if isinstance(x, (int, float)):
            return x
        raise _Unsupported("text in arithmetic")

    def __add__(self, o): return _C(self._n(self) + self._n(o))
    def __radd__(self, o): return _C(self._n(o) + self._n(self))
    def __sub__(self, o): return _C(self._n(self) - self._n(o))
    def __rsub__(self, o): return _C(self._n(o) - self._n(self))
    def __mul__(self, o): return _C(self._n(self) * self._n(o))
    def __rmul__(self, o): return _C(self._n(o) * self._n(self))
    def __truediv__(self, o): return _C(self._n(self) / self._n(o))
    def __rtruediv__(self, o): return _C(self._n(o) / self._n(self))
    def __pow__(self, o): return _C(self._n(self) ** self._n(o))
    def __neg__(self): return _C(-self._n(self))
    def __float__(self): return float(self._n(self))
    def __abs__(self): return abs(self._n(self))
    def __lt__(self, o): return self._cmp(o, lambda a, b: a < b)
    def __le__(self, o): return self._cmp(o, lambda a, b: a <= b)
    def __gt__(self, o): return self._cmp(o, lambda a, b: a > b)
    def __ge__(self, o): return self._cmp(o, lambda a, b: a >= b)
    def __eq__(self, o): return self._cmp(o, lambda a, b: a == b)
    def __ne__(self, o): return self._cmp(o, lambda a, b: a != b)
    def __bool__(self): return bool(self.v)
    __hash__ = None  # type: ignore[assignment]

    def _cmp(self, o, fn):
        a = self.v
        b = o.v if isinstance(o, _C) else o
        if a is None:
            a = 0 if isinstance(b, (int, float)) else ""
        return fn(a, b)


def _plain(x):
    return x.v if isinstance(x, _C) else x


def _sample_rows(n: int) -> list[int]:
    return sorted({i for i in (0, 1, n // 2, n - 2, n - 1) if 0 <= i < n})


def _fmt(v, limit: int = 40) -> str:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return ""
    if isinstance(v, (float, np.floating)):
        v = float(v)
        s = f"{v:.6g}"
    elif isinstance(v, (pd.Timestamp, _dt.datetime, _dt.date)):
        s = str(v)[:19].replace(" 00:00:00", "")
    else:
        s = str(v)
    return s if len(s) <= limit else s[: limit - 1] + "…"


def _py(v):
    """A value that openpyxl and csv can write."""
    if v is None:
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        v = float(v)
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if isinstance(v, pd.Timestamp):
        return None if v is pd.NaT else v.to_pydatetime()
    if v is pd.NaT:
        return None
    if isinstance(v, np.bool_):
        return bool(v)
    return v


def _is_formula(v) -> bool:
    return isinstance(v, str) and v.startswith("=") and len(v) > 1


# ---------------------------------------------------------------- staging

def _plan_target(df: pd.DataFrame, meta: dict, ops_have_formulas: bool) -> tuple[bool, str | None]:
    """Edit the original, or save a copy instead? Returns (as_copy, reason)."""
    path = meta["path"]
    kind = _kind(path)
    risky = _risky(path)
    if meta.get("readonly"):
        return True, "this file is in a read-only folder, so the result is saved as a copy in the project's output folder"
    if kind == "csv" and ops_have_formulas:
        return True, "a CSV file cannot hold formulas, so the result is saved as an Excel copy"
    if kind == "other":
        return True, "this file type cannot be edited in place, so the result is saved as an Excel copy"
    lost = [r for r in risky if r in ("macros", "charts", "pictures", "pivot tables", "slicers", "old .xls format", "links to other workbooks")]
    if lost:
        return True, "the original has " + ", ".join(lost) + " that could be lost when saving, so the result is saved as a copy"
    return False, None


def _check_rows(name: str, df: pd.DataFrame, meta: dict) -> None:
    if _kind(meta["path"]) != "xlsx":
        return
    ok, used, _ = _sheet_facts(meta["path"], meta.get("sheet"), df)
    if not ok:
        raise ValueError(f"The header of '{name}' is not in row 1 of its sheet, so cell addresses cannot be trusted. Do not write formulas; save a new table with ag.save_table instead.")
    if used != len(df):
        raise ValueError(f"The sheet of '{name}' has {used} data rows but the table has {len(df)}: some rows do not line up. Do not write cells; save a new table with ag.save_table instead.")


def _stage(p: dict) -> str:
    pid = "c" + uuid.uuid4().hex[:6]
    p["id"] = pid
    p["status"] = "proposed"
    p["at"] = _dt.datetime.now().isoformat(timespec="seconds")
    STAGED[pid] = p
    where = os.path.basename(p["file"])
    note = f" It will be saved as a copy: {p['copyReason']}." if p.get("copyReason") else ""
    chk = ""
    if p.get("check"):
        c = p["check"]
        chk = f" Formula check: {c['matched']} of {c['checked']} sampled rows agree ({c['note']})."
    return f"Staged change {pid}: {p['summary']} ({where}).{note}{chk} It is NOT applied yet: the user must approve it. Do not repeat it."


def _checked_ops(df: pd.DataFrame, ops: list[dict], expected: dict | None) -> tuple[dict | None, list[dict], list[str]]:
    """Recompute sampled formulas. Returns (check summary, per-cell results, problems the agent should fix)."""
    formulas = [o for o in ops if _is_formula(o["value"])]
    if not formulas:
        return None, [], []
    n = len(formulas)
    idx = sorted(set(range(min(PREVIEW_ROWS, n))) | set(_sample_rows(n)))
    checked = matched = 0
    problems: list[str] = []
    results = []
    unsupported = 0
    for i in idx:
        o = formulas[i]
        try:
            got = _plain(evaluate(o["value"], df))
        except _Unsupported:
            unsupported += 1
            continue
        except Exception:  # noqa: BLE001
            unsupported += 1
            continue
        exp = None
        if expected is not None and o["cell"] in expected:
            exp = expected[o["cell"]]
        checked += 1
        ok = True
        if exp is not None:
            ok = _same(got, exp)
        results.append({"cell": o["cell"], "got": got, "exp": exp, "ok": ok})
        if ok:
            matched += 1
        else:
            problems.append(f"{o['cell']}: formula {o['value']} gives {_fmt(got)}, pandas gives {_fmt(exp)}")
    if checked == 0:
        return {"checked": 0, "matched": 0, "note": "this formula could not be recomputed here, so Excel will be the first to calculate it"}, [], []
    second = expected is not None
    note = "recomputed from the sheet and compared with pandas" if second else "recomputed from the sheet; no second source given to compare"
    return {"checked": checked, "matched": matched, "note": note}, results, problems


def _same(a, b) -> bool:
    a = _py(a)
    b = _py(b)
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return math.isclose(float(a), float(b), rel_tol=1e-9, abs_tol=1e-9)
    return str(a) == str(b)


def _preview(df: pd.DataFrame, ops: list[dict], results: list[dict], new_col: set[int] | None = None) -> list[dict]:
    by_cell = {r["cell"]: r for r in results}
    out = []
    for o in ops[:PREVIEW_ROWS]:
        try:
            before = _cell_value(df, o["cell"])
        except Exception:  # noqa: BLE001
            before = None
        row = {"cell": o["cell"], "before": _fmt(before), "after": _fmt(o["value"], 60)}
        r = by_cell.get(o["cell"])
        if r is not None:
            row["expected"] = _fmt(r["got"])
            row["ok"] = bool(r["ok"])
        out.append(row)
    return out


def _finish(name: str, df: pd.DataFrame, meta: dict, kind: str, title: str, summary: str, ops: list[dict], expected, note: str, extra: dict | None = None) -> str:
    has_formulas = any(_is_formula(o["value"]) for o in ops)
    as_copy, why = _plan_target(df, meta, has_formulas)
    check, results, problems = _checked_ops(df, ops, expected)
    if problems:
        raise ValueError("Formula check failed, nothing was staged. " + "; ".join(problems[:3]) + ". Fix the formula (or the expected values) and try again.")
    warnings: list[str] = []
    if note:
        warnings.append(note)
    if has_formulas:
        warnings.append("New formulas show their values after the file is opened in Excel. Until then a table read from the file shows them as empty.")
    p = {
        "kind": kind, "title": title, "summary": summary, "file": meta["path"], "sheet": meta.get("sheet"), "table": name,
        "original": True, "copyReason": why, "asCopy": as_copy, "count": len(ops), "ops": ops,
        "preview": _preview(df, ops, results), "check": check, "warnings": warnings,
    }
    if extra:
        p.update(extra)
    return _stage(p)


def set_cells(table: str, cells: dict, expected: dict | None = None, note: str = "") -> str:
    """Stage values or formulas for named cells, e.g. ag.set_cells('sales', {'F2': '=B2*C2'}). A string that starts with = is a formula."""
    df, meta = _table(table)
    _check_rows(table, df, meta)
    ops = [{"cell": str(k).upper().replace("$", ""), "value": _py(v)} for k, v in cells.items()]
    if not ops:
        raise ValueError("No cells given.")
    for o in ops:
        _ref_to_rc(o["cell"])
    exp = {str(k).upper().replace("$", ""): v for k, v in (expected or {}).items()}
    n = len(ops)
    return _finish(table, df, meta, "cells", f"Set {n} cell{'s' if n != 1 else ''}", f"Write {n} cell{'s' if n != 1 else ''} ({', '.join(o['cell'] for o in ops[:4])}{'…' if n > 4 else ''}) in {table}", ops, exp, note)


def set_cell(table: str, cell: str, value, expected=None, note: str = "") -> str:
    """Stage one cell. ag.set_cell('sales', 'F102', '=SUM(F2:F101)', expected=df['total'].sum())"""
    return set_cells(table, {cell: value}, {cell: expected} if expected is not None else None, note)


def add_column(table: str, header: str, formula: str | None = None, values=None, expected=None, note: str = "") -> str:
    """Stage a new column after the last one. formula is written per row with {r} for the row number, e.g. '=B{r}*C{r}'. Or give values (a list or Series). expected = pandas Series with the values the formula should give."""
    df, meta = _table(table)
    _check_rows(table, df, meta)
    if header in [str(c) for c in df.columns]:
        raise ValueError(f"'{header}' already exists. Use ag.update_column to change it, or pick another header.")
    if (formula is None) == (values is None):
        raise ValueError("Give either formula= or values=.")
    n = len(df)
    col = _letter(len(df.columns))
    if formula is not None:
        if not formula.startswith("="):
            raise ValueError("A formula starts with =.")
        vals = [formula.replace("{r}", str(r)) for r in range(2, n + 2)]
    else:
        vals = list(values)
        if len(vals) != n:
            raise ValueError(f"values has {len(vals)} items but the table has {n} rows.")
        vals = [_py(v) for v in vals]
    ops = [{"cell": f"{col}1", "value": str(header)}] + [{"cell": f"{col}{r}", "value": v} for r, v in zip(range(2, n + 2), vals)]
    exp = None
    if expected is not None and formula is not None:
        ev = list(expected)
        if len(ev) != n:
            raise ValueError(f"expected has {len(ev)} items but the table has {n} rows.")
        exp = {f"{col}{r}": v for r, v in zip(range(2, n + 2), ev)}
    # The header cell is not a formula, so only data cells are checked and previewed.
    has_formulas = formula is not None
    as_copy, why = _plan_target(df, meta, has_formulas)
    data_ops = ops[1:]
    check, results, problems = _checked_ops(df, data_ops, exp)
    if problems:
        raise ValueError("Formula check failed, nothing was staged. " + "; ".join(problems[:3]) + ". Fix the formula (or the expected values) and try again.")
    warnings = [note] if note else []
    if has_formulas:
        warnings.append("New formulas show their values after the file is opened in Excel. Until then a table read from the file shows them as empty.")
    prev = [{"cell": f"{col}1", "before": "", "after": str(header)}] + _preview(df, data_ops, results)[: PREVIEW_ROWS - 1]
    p = {
        "kind": "column", "title": f"New column '{header}'", "summary": f"Add a column '{header}' ({col}) with {n} {'formulas' if formula else 'values'} to {table}",
        "file": meta["path"], "sheet": meta.get("sheet"), "table": table, "original": True, "copyReason": why, "asCopy": as_copy,
        "count": n, "ops": ops, "preview": prev, "check": check, "warnings": warnings,
    }
    return _stage(p)


def update_column(table: str, header: str, values, note: str = "") -> str:
    """Stage new values for an existing column (cleaning). Only cells that change are written. values = list or Series, one per row."""
    df, meta = _table(table)
    _check_rows(table, df, meta)
    cols = [str(c) for c in df.columns]
    if header not in cols:
        raise ValueError(f"'{header}' is not a column of {table}. Columns: {', '.join(cols[:30])}.")
    j = cols.index(header)
    col = _letter(j)
    vals = list(values)
    if len(vals) != len(df):
        raise ValueError(f"values has {len(vals)} items but the table has {len(df)} rows.")
    ops = []
    for i, v in enumerate(vals):
        old = df.iat[i, j]
        new = _py(v)
        same = (new is None and (old is None or (isinstance(old, float) and math.isnan(old)) or old is pd.NaT)) or (new is not None and not (old is None) and _same(old, new))
        if not same:
            ops.append({"cell": f"{col}{i + 2}", "value": new})
    if not ops:
        return "Nothing to change: the column already has these values."
    n = len(ops)
    as_copy, why = _plan_target(df, meta, any(_is_formula(o["value"]) for o in ops))
    p = {
        "kind": "update", "title": f"Clean '{header}'", "summary": f"Change {n} value{'s' if n != 1 else ''} in column '{header}' ({col}) of {table}",
        "file": meta["path"], "sheet": meta.get("sheet"), "table": table, "original": True, "copyReason": why, "asCopy": as_copy,
        "count": n, "ops": ops, "preview": _preview(df, ops, []), "check": None, "warnings": [note] if note else [],
    }
    return _stage(p)


def save_table(df: pd.DataFrame, name: str, note: str = "") -> str:
    """Stage a NEW file with this table (a summary, a filtered or cleaned copy). Use .xlsx or .csv in the name; default .xlsx."""
    if not isinstance(df, pd.DataFrame):
        raise ValueError("save_table needs a DataFrame.")
    out_dir = PROJECT.get("outDir")
    if not out_dir:
        raise ValueError("This project has no folder to save into.")
    safe = re.sub(r'[<>:"/\\|?*]+', "_", str(name)).strip() or "result"
    stem, ext = os.path.splitext(safe)
    if ext.lower() not in (".xlsx", ".csv"):
        stem, ext = safe, ".xlsx"
    path = os.path.join(out_dir, stem + ext.lower())
    i = 1
    while os.path.exists(path) or any(p.get("newPath") == path for p in STAGED.values()):
        i += 1
        path = os.path.join(out_dir, f"{stem} ({i}){ext.lower()}")
    n, m = df.shape
    head = [{"cell": f"{_letter(j)}{r + 2}", "before": "", "after": _fmt(df.iat[r, j], 60)} for r in range(min(2, n)) for j in range(min(4, m))]
    p = {
        "kind": "newfile", "title": f"New file {os.path.basename(path)}", "summary": f"Create {os.path.basename(path)} with {n:,} rows and {m} columns", "file": path, "sheet": None, "table": None,
        "original": False, "copyReason": None, "asCopy": False, "count": n, "ops": [], "newPath": path, "frame": df.copy(), "preview": head[:PREVIEW_ROWS], "check": None,
        "warnings": ([note] if note else []) + ["A new file is created next to your data. Nothing you attached is changed."],
    }
    return _stage(p)


def files() -> pd.DataFrame:
    """The tables of this project: name, file, sheet, rows, columns."""
    rows = []
    for name, meta in PROJECT["tables"].items():
        df = NS.get(name)
        rows.append({"table": name, "file": os.path.basename(meta["path"]), "sheet": meta.get("sheet") or "", "rows": len(df) if isinstance(df, pd.DataFrame) else 0, "columns": len(df.columns) if isinstance(df, pd.DataFrame) else 0})
    return pd.DataFrame(rows)


def letters(table: str) -> pd.DataFrame:
    """Column letters and names of a table, so formulas can use the right letters."""
    df, _ = _table(table)
    return pd.DataFrame({"column": [_letter(i) for i in range(len(df.columns))], "name": [str(c) for c in df.columns]})


# ---------------------------------------------------------------- collecting, applying

def collect() -> list[dict]:
    """The proposals staged since the last call, without the heavy parts."""
    out = []
    for pid, p in list(STAGED.items()):
        if p.get("collected"):
            continue
        p["collected"] = True
        out.append({k: v for k, v in p.items() if k not in ("ops", "frame", "collected", "asCopy", "newPath")})
    return out


def discard(ids: list[str]) -> None:
    for i in ids:
        STAGED.pop(i, None)


def _copy_path(original: str, to_dir: str | None = None) -> str:
    base, _ext = os.path.splitext(original)
    if to_dir:
        os.makedirs(to_dir, exist_ok=True)
        base = os.path.join(to_dir, os.path.basename(base))
    path = f"{base} (agent copy).xlsx"
    i = 1
    while os.path.exists(path):
        i += 1
        path = f"{base} (agent copy {i}).xlsx"
    return path


def _write_csv_like(path: str, df: pd.DataFrame, src: str | None) -> None:
    sep, enc = ",", "utf-8-sig"
    if src and os.path.exists(src):
        with open(src, "rb") as f:
            raw = f.read(65536)
        for e in ENCODINGS:
            try:
                sample = raw.decode(e)
                enc = e
                break
            except UnicodeDecodeError:
                continue
        try:
            sep = csv.Sniffer().sniff(sample[:20000], delimiters=",;\t|").delimiter
        except Exception:  # noqa: BLE001
            sep = "\t" if src.lower().endswith(".tsv") else ","
    df.to_csv(path, index=False, sep=sep, encoding=enc)


def apply(pid: str, snapshot_dir: str | None) -> dict:
    p = STAGED.get(pid)
    if p is None:
        raise ValueError("That change is no longer available. Ask the agent to make it again.")
    if p["kind"] == "newfile":
        path = p["newPath"]
        os.makedirs(os.path.dirname(path), exist_ok=True)
        df = p["frame"]
        if path.lower().endswith(".csv"):
            _write_csv_like(path, df, None)
        else:
            df.to_excel(path, index=False)
        STAGED.pop(pid, None)
        return {"ok": True, "resultPath": path, "snapshot": None, "copy": False}

    src = p["file"]
    if not os.path.exists(src):
        raise ValueError("The file is not there any more: " + src)
    snapshot = None
    if p["asCopy"]:
        target = _copy_path(src, PROJECT.get("outDir") if PROJECT["tables"].get(p["table"], {}).get("readonly") else None)
    else:
        target = src
        if snapshot_dir:
            os.makedirs(snapshot_dir, exist_ok=True)
            snapshot = os.path.join(snapshot_dir, f"{pid}-{os.path.basename(src)}")
            shutil.copy2(src, snapshot)
    kind = _kind(src)
    if p["asCopy"] or kind == "xlsx":
        from openpyxl import load_workbook

        if p["asCopy"]:
            if kind == "xlsx" and src.lower().endswith(".xlsx"):
                shutil.copy2(src, target)
            else:
                # A format openpyxl cannot edit (csv with formulas, .xls, .xlsm, parquet): rebuild the sheet from the table.
                df0 = NS.get(p["table"])
                df0.to_excel(target, index=False, sheet_name=(p.get("sheet") or "Sheet1")[:31])
        wb = load_workbook(target)
        ws = wb[p["sheet"]] if p.get("sheet") and p["sheet"] in wb.sheetnames else wb.worksheets[0]
        for o in p["ops"]:
            ws[o["cell"]] = o["value"]
        try:
            wb.save(target)
        except PermissionError:
            raise ValueError("The file is open in another program (Excel?). Close it and approve again.")
        finally:
            wb.close()
    else:
        # A CSV edited in place (values only).
        df = NS.get(p["table"]).copy()
        for o in p["ops"]:
            r, c = _ref_to_rc(o["cell"])
            if r == 1:
                df[str(o["value"])] = None
                continue
            col = df.columns[c - 1] if c - 1 < len(df.columns) else df.columns[-1]
            df.at[df.index[r - 2], col] = o["value"]
        try:
            _write_csv_like(target, df, src)
        except PermissionError:
            raise ValueError("The file is open in another program. Close it and approve again.")
    STAGED.pop(pid, None)
    return {"ok": True, "resultPath": target, "snapshot": snapshot, "copy": bool(p["asCopy"])}
