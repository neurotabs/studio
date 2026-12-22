"""nt: tested helpers for health and biomedical tables, preloaded in the kernel as `nt`.

The LLM calls these instead of writing analysis code from scratch, so results follow
the same clinical-reporting conventions every time. Every helper returns aggregates
only, and counts from 1 to 4 are shown as "<5".
"""
from __future__ import annotations

import re
import warnings

import numpy as np
import pandas as pd

SMALL = 5

# ids of DataFrames produced by these helpers. They are aggregate-only by construction, so the
# app may show their text to a cloud model. Only code in this module can add to this set.
SAFE_IDS: set[int] = set()


def _safe(fn):
    import functools

    @functools.wraps(fn)
    def wrapper(*a, **k):
        out = fn(*a, **k)
        if isinstance(out, pd.DataFrame):
            SAFE_IDS.add(id(out))
        return out
    return wrapper

# Plausible ranges for common clinical columns (adult; units noted). Matched on column names.
RANGES: list[tuple[str, float, float, str]] = [
    (r"^age(_years)?$", 0, 120, "years"),
    (r"(^|_)(sbp|systolic)", 50, 270, "mmHg"),
    (r"(^|_)(dbp|diastolic)", 20, 160, "mmHg"),
    (r"(^|_)(hr|heart_?rate|pulse)($|_)", 20, 250, "bpm"),
    (r"(^|_)(rr|resp(iratory)?_?rate)($|_)", 4, 70, "/min"),
    (r"(^|_)(temp|temperature)($|_)", 30, 44, "°C"),
    (r"(^|_)(spo2|o2_?sat)", 50, 100, "%"),
    (r"(^|_)bmi($|_)", 10, 80, "kg/m²"),
    (r"(^|_)(weight|wt)($|_)", 1, 350, "kg"),
    (r"(^|_)(height|ht)($|_)", 40, 250, "cm"),
    (r"hba1c", 3, 20, "%"),
    (r"(^|_)(glucose|fbs|fpg)($|_)", 20, 1500, "mg/dL"),
    (r"(^|_)egfr($|_)", 0, 200, "mL/min/1.73m²"),
    (r"(^|_)(creatinine|scr|cr)($|_)", 0.1, 25, "mg/dL"),
    (r"(^|_)(ldl|hdl|cholesterol|tc)($|_)", 5, 1000, "mg/dL"),
    (r"(^|_)(triglycerides?|tg)($|_)", 10, 5000, "mg/dL"),
    (r"(^|_)(sodium|na)($|_)", 100, 180, "mmol/L"),
    (r"(^|_)(potassium|k)($|_)", 1.5, 10, "mmol/L"),
    (r"(^|_)(hb|hgb|hemoglobin|haemoglobin)($|_)", 2, 25, "g/dL"),
]

OUTCOME_HINT = re.compile(r"(outcome|death|died|mortality|readmi|event|label|target|status|diagnos|disease|case|y$)", re.I)


def _small(n) -> int | str:
    n = int(n)
    return "<5" if 0 < n < SMALL else n


def _key(c) -> str:
    return re.sub(r"\W+", "_", str(c).strip().lower())


def _is_binary(s: pd.Series) -> bool:
    return s.dropna().nunique() == 2


def _is_cat(s: pd.Series) -> bool:
    return (not pd.api.types.is_numeric_dtype(s)) or _is_binary(s) or s.dropna().nunique() <= 6


# ------------------------------------------------------------------ discovery

def outcome_candidates(df: pd.DataFrame) -> list[str]:
    """Binary columns that look like outcomes, best guess first."""
    bins = [c for c in df.columns if _is_binary(df[c])]
    return sorted(bins, key=lambda c: (not OUTCOME_HINT.search(str(c)), list(df.columns).index(c)))


def group_candidates(df: pd.DataFrame) -> list[str]:
    return [c for c in df.columns if 2 <= df[c].dropna().nunique() <= 6 and not OUTCOME_HINT.search(str(c))]


# ------------------------------------------------------------------ data quality

@_safe
def missing_report(df: pd.DataFrame) -> pd.DataFrame:
    """Missing values per column, with a hint whether missingness relates to other columns."""
    rows = []
    for c in df.columns:
        m = df[c].isna()
        if not m.any():
            continue
        related = []
        for o in df.columns:
            if o == c or not pd.api.types.is_numeric_dtype(df[o]) or df[o].isna().all():
                continue
            a, b = df.loc[m, o].dropna(), df.loc[~m, o].dropna()
            if len(a) >= SMALL and len(b) >= SMALL and df[o].std() > 0:
                d = (a.mean() - b.mean()) / df[o].std()
                if abs(d) >= 0.3:
                    related.append(f"{o} ({'higher' if d > 0 else 'lower'} when missing, d={d:.2f})")
        rows.append({"column": c, "missing": _small(m.sum()), "missing_%": round(100 * m.mean(), 1),
                     "possibly_not_random": "; ".join(related[:3]) or "no clear pattern"})
    out = pd.DataFrame(rows)
    if out.empty:
        print("No missing values.")
    return out


@_safe
def plausibility(df: pd.DataFrame) -> pd.DataFrame:
    """Range checks for recognised clinical columns, plus systolic > diastolic."""
    rows = []
    for c in df.columns:
        if not pd.api.types.is_numeric_dtype(df[c]):
            continue
        k = _key(c)
        for pat, lo, hi, unit in RANGES:
            if re.search(pat, k):
                s = df[c].dropna()
                bad = ((s < lo) | (s > hi)).sum()
                rows.append({"check": f"{c} in {lo}–{hi} {unit}", "violations": _small(bad),
                             "observed_range": f"{s.min():g}–{s.max():g}" if len(s) else "–"})
                break
    sbp = next((c for c in df.columns if re.search(r"(^|_)(sbp|systolic)", _key(c))), None)
    dbp = next((c for c in df.columns if re.search(r"(^|_)(dbp|diastolic)", _key(c))), None)
    if sbp and dbp:
        bad = (df[dbp] >= df[sbp]).sum()
        rows.append({"check": f"{dbp} < {sbp}", "violations": _small(bad), "observed_range": "–"})
    dup = df.duplicated().sum()
    rows.append({"check": "no duplicate rows", "violations": _small(dup), "observed_range": "–"})
    return pd.DataFrame(rows)


# ------------------------------------------------------------------ Table 1

def _fmt_num(s: pd.Series, skewed: bool | None = None) -> tuple[str, str]:
    s = s.dropna()
    if len(s) < 3:
        return "–", ""
    if skewed is None:
        skewed = abs(s.skew()) > 1
    if skewed:
        return f"{s.median():.1f} [{s.quantile(.25):.1f}–{s.quantile(.75):.1f}]", "median [IQR]"
    return f"{s.mean():.1f} ({s.std():.1f})", "mean (SD)"


@_safe
def table1(df: pd.DataFrame, group: str | None = None, vars: list[str] | None = None) -> pd.DataFrame:
    """Baseline characteristics table (Table 1), optionally by group, with p-values."""
    from scipy import stats

    vars = [v for v in (vars or list(df.columns)) if v != group]
    vars = [v for v in vars if not (df[v].dtype == object and df[v].nunique() > 0.5 * len(df))]  # skip IDs/free text
    groups = list(df[group].dropna().unique()) if group else []
    try:
        groups = sorted(groups)
    except TypeError:
        pass
    cols = ["Overall"] + [f"{group}={g}" for g in groups]
    rows = []
    header = {"variable": "n", "Overall": _small(len(df))}
    for g in groups:
        header[f"{group}={g}"] = _small((df[group] == g).sum())
    rows.append(header)
    for v in vars:
        s = df[v]
        hdr = len(rows)
        if _is_cat(s):
            levels = s.dropna().unique()
            try:
                levels = sorted(levels)
            except TypeError:
                pass
            p = ""
            if group:
                tab = pd.crosstab(s, df[group])
                if tab.shape[0] > 1 and tab.shape[1] > 1:
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore")
                        p = stats.chi2_contingency(tab)[1] if (tab.values >= 5).all() else (
                            stats.fisher_exact(tab)[1] if tab.shape == (2, 2) else stats.chi2_contingency(tab)[1])
            rows.append({"variable": f"{v}, n (%)", "p": _p(p)})
            for lv in levels:
                r = {"variable": f"   {lv}"}
                for col, mask in [("Overall", s.notna())] + [(f"{group}={g}", (df[group] == g) & s.notna()) for g in groups]:
                    n, d = ((s == lv) & mask).sum(), mask.sum()
                    r[col] = f"{_small(n)} ({100 * n / d:.1f}%)" if d and n >= SMALL else (f"<5" if n else "0")
                rows.append(r)
        else:
            txt, kind = _fmt_num(s)
            sk = kind.startswith("median")
            r = {"variable": f"{v}, {kind}", "Overall": txt}
            samples = []
            for g in groups:
                sub = s[df[group] == g]
                r[f"{group}={g}"] = _fmt_num(sub, sk)[0]
                samples.append(sub.dropna())
            if group and all(len(x) >= 3 for x in samples) and len(samples) >= 2:
                skewed = kind.startswith("median")
                if len(samples) == 2:
                    p = (stats.mannwhitneyu(*samples)[1] if skewed else stats.ttest_ind(*samples, equal_var=False)[1])
                else:
                    p = (stats.kruskal(*samples)[1] if skewed else stats.f_oneway(*samples)[1])
                r["p"] = _p(p)
            rows.append(r)
        miss = s.isna().sum()
        if miss:
            rows[hdr]["missing"] = f"{_small(miss)} ({100 * miss / len(s):.1f}%)"
    out = pd.DataFrame(rows).fillna("")
    order = ["variable"] + cols + (["p"] if group else []) + (["missing"] if "missing" in out else [])
    return out.reindex(columns=[c for c in order if c in out.columns]).set_index("variable")


def _p(p) -> str:
    if p == "" or p is None or (isinstance(p, float) and np.isnan(p)):
        return ""
    return "<0.001" if p < 0.001 else f"{p:.3f}"


# ------------------------------------------------------------------ prediction

@_safe
def predict(df: pd.DataFrame, outcome: str, features: list[str] | None = None, seed: int = 42, plot: bool = True) -> pd.DataFrame:
    """Binary outcome: logistic regression vs gradient boosting, stratified hold-out + 5-fold CV.

    Reports AUROC (bootstrap 95% CI on the test set), AUPRC, Brier score, and plots ROC and calibration.
    """
    from sklearn.compose import ColumnTransformer
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score, roc_curve
    from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler

    d = df.dropna(subset=[outcome])
    y_raw = d[outcome]
    pos = sorted(y_raw.unique())[-1]
    y = (y_raw == pos).astype(int).values
    feats = features or [c for c in d.columns if c != outcome and not (d[c].dtype == object and d[c].nunique() > 0.5 * len(d))]
    X = d[feats]
    num = [c for c in feats if pd.api.types.is_numeric_dtype(X[c])]
    cat = [c for c in feats if c not in num]
    pre = ColumnTransformer([
        ("num", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), num),
        ("cat", make_pipeline(SimpleImputer(strategy="most_frequent"), OneHotEncoder(handle_unknown="ignore")), cat),
    ])
    models = {
        "Logistic regression": make_pipeline(pre, LogisticRegression(max_iter=2000, class_weight="balanced")),
        "Gradient boosting": make_pipeline(pre, HistGradientBoostingClassifier(random_state=seed, class_weight="balanced")),
    }
    events = int(y.sum())
    print(f"Outcome {outcome}={pos}: {_small(events)} events of {len(y)} ({100 * y.mean():.1f}%). "
          f"{len(feats)} features, events per feature ≈ {events / max(len(feats), 1):.1f}.")
    if events < 10 * len(feats):
        print("Caution: fewer than 10 events per feature, so estimates are unstable and may be optimistic.")
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.25, stratify=y, random_state=seed)
    rng = np.random.default_rng(seed)
    cv = StratifiedKFold(5, shuffle=True, random_state=seed)
    rows, curves = [], {}
    for name, m in models.items():
        cv_auc = cross_val_score(m, Xtr, ytr, cv=cv, scoring="roc_auc")
        m.fit(Xtr, ytr)
        p = m.predict_proba(Xte)[:, 1]
        boots = []
        for _ in range(500):
            i = rng.integers(0, len(yte), len(yte))
            if yte[i].min() != yte[i].max():
                boots.append(roc_auc_score(yte[i], p[i]))
        lo, hi = np.percentile(boots, [2.5, 97.5])
        rows.append({"model": name, "test_AUROC": round(roc_auc_score(yte, p), 3), "AUROC_95%CI": f"{lo:.3f}–{hi:.3f}",
                     "cv_AUROC": f"{cv_auc.mean():.3f} ± {cv_auc.std():.3f}",
                     "AUPRC": round(average_precision_score(yte, p), 3), "prevalence": round(yte.mean(), 3),
                     "Brier": round(brier_score_loss(yte, p), 3)})
        curves[name] = (roc_curve(yte, p), p)
    if plot:
        import matplotlib.pyplot as plt
        fig, ax = plt.subplots(1, 2, figsize=(10, 4.2))
        for name, ((fpr, tpr, _), p) in curves.items():
            ax[0].plot(fpr, tpr, label=name)
            q = pd.qcut(p, q=min(10, max(2, int(yte.sum()))), duplicates="drop")
            cal = pd.DataFrame({"p": p, "y": yte, "q": q}).groupby("q", observed=True).mean()
            ax[1].plot(cal["p"], cal["y"], "o-", label=name)
        ax[0].plot([0, 1], [0, 1], ":", color="grey"); ax[0].set(xlabel="1 − specificity", ylabel="Sensitivity", title="ROC (test set)")
        ax[1].plot([0, 1], [0, 1], ":", color="grey"); ax[1].set(xlabel="Predicted risk", ylabel="Observed rate", title="Calibration (test set)")
        ax[0].legend(); ax[1].legend()
        fig.tight_layout()
    return pd.DataFrame(rows).set_index("model")


def help() -> str:  # noqa: A001
    return ("nt.table1(df, group=None, vars=None) · nt.missing_report(df) · nt.plausibility(df) · "
            "nt.predict(df, outcome, features=None) · nt.outcome_candidates(df) · nt.group_candidates(df) · "
            "Data Science mode: nt.ds_check · nt.ds_compare · nt.ds_explain · nt.ds_subgroups · nt.ds_cluster · nt.ds_report")
