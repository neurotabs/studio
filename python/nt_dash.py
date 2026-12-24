"""Dashboard panels: one aggregate summary per panel, never rows.

`panel(df, ptype, spec)` turns a loaded table into the numbers a dashboard panel shows
(a count or mean, bars, a trend line, a histogram, a summary table). Rules that make a
dashboard safe to share:

- Only aggregates come out. There is no scatter plot and no row listing.
- A group, bin or cell with fewer than 5 rows is never shown: its value is None and it is
  flagged `suppressed`, so the chart writes "<5".
- Identifier-like and free-text columns are left out of summary tables.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

SMALL = 5
MAX_BARS = 12
MAX_SERIES = 5

_FMT = {"count": "int", "pct": "pct", "mean": "num", "median": "num", "sum": "num"}


def _g(x: float) -> str:
    """Compact number for labels."""
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return "–"
    if abs(x) >= 1000:
        return f"{x:,.0f}"
    return f"{x:.3g}"


def _col(df: pd.DataFrame, name: str | None, what: str) -> pd.Series:
    if not name:
        raise ValueError(f"Choose a column for {what}.")
    if name not in df.columns:
        raise KeyError(f"There is no column called '{name}'.")
    return df[name]


def _is_num(s: pd.Series) -> bool:
    return pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)


def _positive(s: pd.Series, eq: str | None) -> pd.Series:
    """True where the value counts as 'yes' (a rate)."""
    s = s.dropna()
    if eq not in (None, ""):
        return s.astype(str) == str(eq)
    if pd.api.types.is_bool_dtype(s):
        return s.astype(bool)
    if _is_num(s) and set(s.unique()) <= {0, 1}:
        return s == 1
    if s.nunique() == 2:
        return s == sorted(s.unique(), key=str)[-1]
    raise ValueError("A rate needs a yes/no column (or choose which value counts).")


def _bucket(s: pd.Series, bins: int, top: int):
    """Turn a column into display groups: (labels as strings, in display order, ordered?)."""
    s = s.copy()
    if pd.api.types.is_datetime64_any_dtype(s):
        span = (s.max() - s.min()).days if s.notna().any() else 0
        freq = "D" if span <= 60 else "M" if span <= 800 else "Q" if span <= 3000 else "Y"
        p = s.dt.to_period(freq)
        lab = p.astype(str).where(p.notna(), None)
        return lab, sorted(lab.dropna().unique()), True
    if _is_num(s) and not pd.api.types.is_bool_dtype(s):
        u = s.dropna().unique()
        if len(u) <= MAX_BARS:
            order = sorted(u)
            names = [_g(float(v)) for v in order]
            m = {v: n for v, n in zip(order, names)}
            return s.map(m), names, True
        cut = pd.cut(s, bins=max(2, bins), include_lowest=True)
        cats = list(cut.cat.categories)
        names = [f"{_g(c.left)}–{_g(c.right)}" for c in cats]
        m = {c: n for c, n in zip(cats, names)}
        return cut.map(m).astype(object).where(cut.notna(), None), names, True
    lab = s.astype(str).where(s.notna(), None)
    vc = lab.value_counts()
    keep = list(vc.index[:top])
    if len(vc) > top:
        lab = lab.where(lab.isin(keep) | lab.isna(), "Other")
        keep = keep + ["Other"]
    return lab, keep, False


def _measure(frame: pd.DataFrame, ycol: str | None, agg: str, eq: str | None):
    """(value, n) for one group. n is the number of rows behind the value."""
    if agg == "count" or not ycol:
        return float(len(frame)), len(frame)
    s = frame[ycol]
    if agg == "pct":
        pos = _positive(s, eq)
        return (100.0 * float(pos.mean()) if len(pos) else None), len(pos)
    num = pd.to_numeric(s, errors="coerce").dropna()
    if not len(num):
        return None, 0
    v = {"mean": num.mean, "median": num.median, "sum": num.sum}[agg]()
    return float(v), len(num)


def _title(agg: str, y: str | None, x: str | None, by: str | None, eq: str | None = None) -> str:
    what = {"count": "Rows" if not y else f"Count of {y}", "mean": f"Mean {y}", "median": f"Median {y}",
            "sum": f"Total {y}", "pct": f"% {y}{' = ' + str(eq) if eq not in (None, '') else ''}"}[agg]
    t = what + (f" by {x}" if x else "")
    return t + (f" and {by}" if by else "")


# ---------------------------------------------------------------- panels

def _number(df, spec):
    agg = spec.get("agg") or "count"
    y = spec.get("y")
    eq = spec.get("eq")
    if agg != "count" and not y:
        raise ValueError("Choose the column to summarise.")
    if agg == "count" and not y:
        value, n, label = float(len(df)), len(df), "rows"
    else:
        s = _col(df, y, "the value")
        if agg == "count":
            n = int(s.notna().sum())
            value, label = float(n), f"{y} (with a value)"
        elif agg == "pct":
            pos = _positive(s, eq)
            n = len(pos)
            value = 100.0 * float(pos.mean()) if n else None
            label = f"{y} = {eq}" if eq not in (None, "") else f"{y}"
        else:
            num = pd.to_numeric(s, errors="coerce").dropna()
            n = len(num)
            value = float({"mean": num.mean, "median": num.median, "sum": num.sum}[agg]()) if n else None
            label = {"mean": f"mean {y}", "median": f"median {y}", "sum": f"total {y}"}[agg]
    out = {"kind": "number", "value": value, "label": label, "format": _FMT[agg], "n": int(n)}
    if n < SMALL:
        out.update(value=None, suppressed=True)
    elif agg == "mean":
        sd = float(pd.to_numeric(df[y], errors="coerce").std())
        h = 1.96 * sd / math.sqrt(n)
        out["ci"] = [value - h, value + h]
    elif agg == "pct":
        p = value / 100.0
        z = 1.96
        den = 1 + z * z / n
        c = (p + z * z / (2 * n)) / den
        h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
        out["ci"] = [100 * max(0.0, c - h), 100 * min(1.0, c + h)]
    return {"data": out, "title": _title(agg, y, None, None, eq).replace("Rows", "Number of rows"),
            "subtitle": f"n = {n:,}" if n >= SMALL else "fewer than 5 rows"}


def _grouped(df, ptype, spec):
    agg = spec.get("agg") or "count"
    xcol, ycol, by = spec.get("x"), spec.get("y"), spec.get("by")
    eq = spec.get("eq")
    top = int(spec.get("top") or 10)
    bins = int(spec.get("bins") or 8)
    if agg != "count" and not ycol:
        raise ValueError("Choose the column to summarise (Y).")
    x = _col(df, xcol, "the X axis")
    if ycol:
        _col(df, ycol, "Y")
    xl, xorder, ordered = _bucket(x, bins, top)
    if ptype in ("line", "area") and not ordered:
        # A trend needs an order; categories keep their natural (alphabetical) order.
        xorder = sorted(xorder, key=str)
    frame = df.assign(__x=xl)
    frame = frame[frame["__x"].notna()]
    dropped = len(df) - len(frame)
    snames: list[str]
    if by and ptype != "donut":
        bl, border, _ = _bucket(_col(df, by, "the split"), 4, MAX_SERIES - 1)
        frame = frame.assign(__s=bl.reindex(frame.index))
        frame = frame[frame["__s"].notna()]
        snames = [str(b) for b in border][:MAX_SERIES]
    else:
        frame = frame.assign(__s="all")
        snames = ["all"]
    series, total_n = [], 0
    for sn in snames:
        vals, sup = [], []
        sub = frame[frame["__s"] == sn]
        grp = {k: g for k, g in sub.groupby("__x", sort=False)}
        for lab in xorder:
            g = grp.get(lab)
            if g is None:
                vals.append(None)
                sup.append(False)
                continue
            v, n = _measure(g, ycol, agg, eq)
            if n < SMALL:
                vals.append(None)
                sup.append(True)
            else:
                vals.append(v)
                sup.append(False)
                total_n += n
        series.append({"name": sn if sn != "all" else (_title(agg, ycol, None, None, eq)), "values": vals, "suppressed": sup})
    # Bars read best largest first when the groups have no natural order.
    if ptype in ("bar", "hbar", "donut") and not ordered:
        first = series[0]["values"]
        idx = sorted(range(len(xorder)), key=lambda i: (-(first[i] if first[i] is not None else -1e18)))
        idx = [i for i in idx if xorder[i] != "Other"] + [i for i in idx if xorder[i] == "Other"]
        xorder = [xorder[i] for i in idx]
        for s_ in series:
            s_["values"] = [s_["values"][i] for i in idx]
            s_["suppressed"] = [s_["suppressed"][i] for i in idx]
    note = None
    if dropped:
        note = f"{dropped:,} rows without a value for {xcol} are left out."
    if any(any(s_["suppressed"]) for s_ in series):
        note = (note + " " if note else "") + "Groups with fewer than 5 rows are hidden (<5)."
    ytitle = {"count": "Rows" if not ycol else f"Count of {ycol}", "pct": f"% {ycol}", "mean": f"Mean {ycol}",
              "median": f"Median {ycol}", "sum": f"Total {ycol}"}[agg]
    return {"data": {"kind": "series", "labels": [str(v) for v in xorder], "series": series, "xTitle": str(xcol),
                     "yTitle": ytitle, "format": _FMT[agg], **({"note": note} if note else {})},
            "title": _title(agg, ycol, xcol, by if ptype != "donut" else None, eq),
            "subtitle": f"{len(df):,} rows"}


def _hist(df, spec):
    xcol = spec.get("x")
    s = pd.to_numeric(_col(df, xcol, "the column"), errors="coerce").dropna()
    s = s[np.isfinite(s)]
    if len(s) < SMALL:
        raise ValueError("Fewer than 5 values: not enough to draw a histogram.")
    bins = max(4, min(40, int(spec.get("bins") or 20)))
    counts, edges = np.histogram(s, bins=bins)
    vals = [float(c) if c >= SMALL else None for c in counts]
    sup = [bool(0 < c < SMALL) for c in counts]
    labels = [f"{_g(edges[i])}–{_g(edges[i + 1])}" for i in range(len(counts))]
    note = "Bins with fewer than 5 rows are hidden (<5)." if any(sup) else None
    out = {"kind": "series", "labels": labels, "edges": [float(e) for e in edges],
           "series": [{"name": "Rows", "values": vals, "suppressed": sup}], "xTitle": str(xcol), "yTitle": "Rows", "format": "int"}
    if note:
        out["note"] = note
    return {"data": out, "title": f"Distribution of {xcol}",
            "subtitle": f"n = {len(s):,} · mean {_g(float(s.mean()))} · median {_g(float(s.median()))}"}


def _heat(df, spec):
    xcol, ycol = spec.get("x"), spec.get("y")
    x = _col(df, xcol, "the X axis")
    y = _col(df, ycol, "the Y axis")
    bins = int(spec.get("bins") or 8)
    top = int(spec.get("top") or 8)
    xl, xo, _ = _bucket(x, bins, top)
    yl, yo, _ = _bucket(y, bins, top)
    f = pd.DataFrame({"x": xl, "y": yl}).dropna()
    ct = pd.crosstab(f["y"], f["x"]).reindex(index=yo, columns=xo, fill_value=0)
    vals = [[(float(v) if v >= SMALL else None) for v in row] for row in ct.values]
    return {"data": {"kind": "heat", "xLabels": [str(v) for v in xo], "yLabels": [str(v) for v in yo], "values": vals,
                     "xTitle": str(xcol), "yTitle": str(ycol)},
            "title": f"{ycol} by {xcol}", "subtitle": f"{len(f):,} rows · cells under 5 are hidden"}


def _summarise(s: pd.Series) -> str:
    s2 = s.dropna()
    if not len(s2):
        return "–"
    if pd.api.types.is_bool_dtype(s2) or (_is_num(s2) and set(s2.unique()) <= {0, 1}):
        k = int((s2 == 1).sum())
        return f"{100 * k / len(s2):.0f}% yes" if len(s2) >= SMALL else "<5"
    if _is_num(s2):
        return f"{_g(float(s2.mean()))} ({_g(float(s2.std()) if len(s2) > 1 else 0.0)})"
    vc = s2.astype(str).value_counts(normalize=True)
    return " · ".join(f"{k} {100 * v:.0f}%" for k, v in vc.head(3).items())


def _eligible(df: pd.DataFrame, limit: int = 8) -> list[str]:
    out = []
    n = len(df)
    for c in df.columns:
        s = df[c]
        nun = s.nunique(dropna=True)
        if n >= 20 and nun >= 0.95 * n and not _is_num(s):
            continue  # looks like an identifier or free text
        if s.dtype == object and nun > 50:
            continue
        out.append(str(c))
    return out[:limit]


def _table(df, spec):
    cols = [c for c in (spec.get("cols") or []) if c in df.columns] or _eligible(df)
    by = spec.get("by")
    if by:
        b = _col(df, by, "the groups")
        lab, order, _ = _bucket(b, 4, 10)
        f = df.assign(__b=lab)
        f = f[f["__b"].notna()]
        rows, hidden = [], 0
        for g in order:
            sub = f[f["__b"] == g]
            if len(sub) < SMALL:
                hidden += 1
                continue
            rows.append([str(g), len(sub)] + [_summarise(sub[c]) for c in cols if c != by])
        if hidden:
            rows.append([f"{hidden} group{'s' if hidden > 1 else ''} with fewer than 5 rows", "<5"] + ["–"] * len([c for c in cols if c != by]))
        return {"data": {"kind": "table", "columns": [str(by), "n"] + [c for c in cols if c != by], "rows": rows},
                "title": f"Summary by {by}", "subtitle": f"{len(df):,} rows"}
    rows = []
    for c in cols:
        s = df[c]
        miss = 100 * float(s.isna().mean())
        rows.append([c, int(s.notna().sum()), _summarise(s), f"{miss:.0f}%"])
    return {"data": {"kind": "table", "columns": ["Variable", "n", "Summary", "Missing"], "rows": rows},
            "title": "Summary table", "subtitle": f"{len(df):,} rows · mean (SD), % yes or most common values"}


def panel(df: pd.DataFrame, ptype: str, spec: dict) -> dict:
    """Compute one panel. Returns {data, title, subtitle}. Raises ValueError/KeyError with a plain message."""
    if ptype == "number":
        return _number(df, spec)
    if ptype in ("bar", "hbar", "line", "area", "donut"):
        return _grouped(df, ptype, spec)
    if ptype == "hist":
        return _hist(df, spec)
    if ptype == "heat":
        return _heat(df, spec)
    if ptype == "table":
        return _table(df, spec)
    raise ValueError(f"'{ptype}' is not a chart that is computed from a table.")
