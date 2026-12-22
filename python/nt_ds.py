"""nt data science helpers: careful machine learning on one table, for Data Science mode.

These are called as nt.ds_check, nt.ds_compare, nt.ds_explain, nt.ds_subgroups, nt.ds_cluster and
nt.ds_report. They follow one fixed recipe so every analysis is done the same careful way:

  - the data is split first, and every preprocessing step is fitted on the training part only;
  - rows of the same person stay on one side of the split when a group column is given;
  - a simple baseline is always included, and the best model is chosen by cross-validation on the
    training part, never by looking at the test set;
  - the test set is scored once, with a bootstrap 95% confidence interval;
  - every helper returns aggregates only (counts from 1 to 4 are shown as "<5"). Per-row predictions
    stay inside this process.
"""
from __future__ import annotations

import re
import time
import warnings

import numpy as np
import pandas as pd

from nt_health import SMALL, _safe, _small

warnings.filterwarnings("ignore")

MAX_ROWS = 100_000      # larger tables are sampled for model comparison, and the output says so
MAX_CATEGORIES = 50     # text columns with more distinct values are treated as identifiers or free text
ID_NAME = re.compile(r"(^|_)(id|uuid|guid|mrn|hn|an|patient_?no|record_?no|index)($|_)|_id$|^id", re.I)
AFTER_WORDS = re.compile(r"(discharge|death|died|mortality|outcome|readmi|complication|follow_?up|after|post_?op|result|label|target|status)", re.I)

# What the last ds_compare produced, so ds_explain, ds_subgroups and ds_report can use it.
_STATE: dict = {}


def _row(check: str, status: str, detail: str) -> dict:
    return {"check": check, "status": status, "detail": detail}


def _key(c) -> str:
    return re.sub(r"\W+", "_", str(c).strip().lower())


def _task_of(y: pd.Series, task: str | None) -> str:
    if task in ("classification", "regression"):
        return task
    s = y.dropna()
    if not pd.api.types.is_numeric_dtype(s) or pd.api.types.is_bool_dtype(s):
        return "classification"
    return "classification" if s.nunique() <= 10 else "regression"


def _pick_features(d: pd.DataFrame, outcome: str, features, group) -> tuple[list[str], dict[str, str]]:
    """The columns a model may use, and why each of the others was left out."""
    left: dict[str, str] = {}
    cols = list(features) if features else [c for c in d.columns if c != outcome]
    keep: list[str] = []
    for c in cols:
        if c == outcome or c not in d.columns:
            continue
        if group is not None and c == group:
            left[c] = "used to keep a person's rows together, not as a predictor"
            continue
        s = d[c]
        n = len(s)
        nun = s.nunique(dropna=True)
        if nun <= 1:
            left[c] = "constant"
        elif pd.api.types.is_datetime64_any_dtype(s):
            left[c] = "date (not used directly)"
        elif ID_NAME.search(str(c)) and nun > 0.5 * n:
            left[c] = "looks like an identifier"
        elif not pd.api.types.is_numeric_dtype(s) and nun > MAX_CATEGORIES:
            left[c] = f"{nun} distinct text values (identifier or free text)"
        elif nun == n and not pd.api.types.is_float_dtype(s):
            left[c] = "every row is different (identifier)"
        else:
            keep.append(c)
    return keep, left


def _prep(d: pd.DataFrame, feats: list[str]):
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler

    num = [c for c in feats if pd.api.types.is_numeric_dtype(d[c]) and not pd.api.types.is_bool_dtype(d[c])]
    cat = [c for c in feats if c not in num]
    parts = []
    if num:
        parts.append(("num", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), num))
    if cat:
        parts.append(("cat", make_pipeline(SimpleImputer(strategy="most_frequent"), OneHotEncoder(handle_unknown="ignore")), cat))
    return ColumnTransformer(parts), num, cat


def _prep_X(d: pd.DataFrame, feats: list[str]) -> pd.DataFrame:
    """Booleans become text so they are one-hot encoded; everything else is left to the pipeline."""
    X = d[feats].copy()
    for c in X.columns:
        if pd.api.types.is_bool_dtype(X[c]):
            X[c] = X[c].astype(str)
    return X


# ------------------------------------------------------------------ 1. check

@_safe
def ds_check(df: pd.DataFrame, outcome: str, features: list[str] | None = None, group: str | None = None, task: str | None = None) -> pd.DataFrame:
    """Is this table ready for a model? Sample size, class balance, identifiers, missing data and possible leakage.

    Leakage means a column that gives the answer away (for example one recorded after the outcome). A model
    that uses it looks excellent and is useless. Run this before ds_compare.
    """
    rows: list[dict] = []
    if outcome not in df.columns:
        return pd.DataFrame([_row("outcome", "stop", f"There is no column named {outcome!r}.")])
    d = df.copy()
    miss = int(d[outcome].isna().sum())
    d = d.dropna(subset=[outcome])
    kind = _task_of(d[outcome], task)
    n = len(d)
    feats, left = _pick_features(d, outcome, features, group)
    rows.append(_row("task", "ok", f"{kind} on {outcome!r}; {n} rows with a known outcome" + (f" ({miss} rows without an outcome are left out)" if miss else "")))

    if kind == "classification":
        vc = d[outcome].value_counts()
        parts = ", ".join(f"{k}: {_small(v)}" for k, v in vc.items())
        rows.append(_row("outcome balance", "ok", parts))
        minority = int(vc.min())
        if len(vc) > 12:
            rows.append(_row("outcome classes", "warn", f"{len(vc)} classes; consider grouping them or treating this as a regression"))
        if minority < 30:
            rows.append(_row("rare outcome", "warn", f"the smaller class has only {_small(minority)} rows, too few for a reliable test; treat any result as exploratory"))
        elif minority / n < 0.1:
            rows.append(_row("imbalance", "note", f"the smaller class is {100 * minority / n:.1f}% of rows; judge models by AUPRC and calibration, not accuracy"))
        epv = minority / max(len(feats), 1)
        if epv < 10:
            rows.append(_row("events per feature", "warn", f"{epv:.1f} per feature (fewer than 10 is unstable); use fewer features or more data"))
    else:
        s = pd.to_numeric(d[outcome], errors="coerce")
        rows.append(_row("outcome spread", "ok", f"mean {s.mean():.3g}, SD {s.std():.3g}, skew {s.skew():.2f}" + ("; strongly skewed, consider a log transform" if abs(s.skew()) > 2 else "")))
        if n < 10 * len(feats):
            rows.append(_row("sample size", "warn", f"{n} rows for {len(feats)} features (aim for at least 10 rows per feature)"))

    if n < 100:
        rows.append(_row("sample size", "warn", f"only {n} rows; a hold-out test set this small gives very wide uncertainty"))
    rows.append(_row("features", "ok", f"{len(feats)} usable columns"))
    for c, why in left.items():
        rows.append(_row(f"left out: {c}", "note", why))

    heavy = [(c, d[c].isna().mean()) for c in feats if d[c].isna().mean() > 0.4]
    for c, f in heavy[:6]:
        rows.append(_row(f"missing: {c}", "warn", f"{100 * f:.0f}% missing; imputed with the training median or most common value, so treat it with care"))
    dup = int(d.drop(columns=[c for c in d.columns if d[c].dtype == object and d[c].nunique() == n], errors="ignore").duplicated().sum())
    if dup:
        rows.append(_row("duplicate rows", "warn", f"{_small(dup)} identical rows; they can appear in both train and test and inflate the score"))

    if group is not None:
        if group in d.columns:
            g = d[group].nunique()
            rows.append(_row("grouping", "ok", f"{g} groups ({group}); rows of one group never appear in both train and test"))
        else:
            rows.append(_row("grouping", "stop", f"There is no column named {group!r}."))
    elif any(ID_NAME.search(str(c)) for c in d.columns if c != outcome):
        rows.append(_row("repeated people?", "note", "an id column exists; if one person has several rows, pass group=<that column> so they stay together"))

    # Possible leakage: a column that predicts the outcome almost perfectly on its own, or whose name suggests it comes after it.
    ok_key = _key(outcome)
    y = d[outcome]
    for c in feats:
        s = d[c]
        k = _key(c)
        flagged = ""
        if len(ok_key) >= 3 and (ok_key in k or k in ok_key) and len(k) >= 3:
            flagged = "its name is close to the outcome's name"
        try:
            if kind == "classification" and y.nunique() == 2 and pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s):
                from sklearn.metrics import roc_auc_score

                yy = (y == sorted(y.unique())[-1]).astype(int)
                a = roc_auc_score(yy, s.fillna(s.median()))
                a = max(a, 1 - a)
                if a >= 0.97:
                    flagged = (flagged + "; " if flagged else "") + f"on its own it separates the outcome with AUROC {a:.3f}"
            elif kind == "regression" and pd.api.types.is_numeric_dtype(s):
                r = abs(pd.to_numeric(y, errors="coerce").corr(s))
                if r >= 0.97:
                    flagged = (flagged + "; " if flagged else "") + f"correlation with the outcome is {r:.3f}"
            elif kind == "classification" and not pd.api.types.is_numeric_dtype(s) and s.nunique() < max(n / 5, 3):
                pure = d.groupby(c, observed=True)[outcome].agg(lambda v: v.value_counts().iloc[0]).sum() / n
                base = y.value_counts(normalize=True).iloc[0]
                if pure >= 0.98 and pure - base >= 0.05:
                    flagged = (flagged + "; " if flagged else "") + f"its categories almost fix the outcome ({100 * pure:.1f}% agree)"
        except Exception:
            pass
        if not flagged and AFTER_WORDS.search(str(c)) and c != outcome:
            flagged = "the name suggests it may be recorded after the outcome"
            rows.append(_row(f"check timing: {c}", "note", flagged))
            continue
        if flagged:
            rows.append(_row(f"possible leakage: {c}", "warn", flagged + ". Remove it unless it is known before the outcome happens."))
    if not any(r["check"].startswith("possible leakage") for r in rows):
        rows.append(_row("leakage scan", "ok", "no column gives the outcome away on its own (this cannot catch every kind of leakage; confirm when each column is recorded)"))

    out = pd.DataFrame(rows)
    _STATE["check"] = {"warn": int((out.status == "warn").sum()), "stop": int((out.status == "stop").sum()), "outcome": outcome}
    return out


# ------------------------------------------------------------------ 2. compare

def _bootstrap(metric, y, pred, groups, reps: int, rng) -> tuple[float, float]:
    """95% interval of a metric over the test rows (whole groups are resampled when there are groups)."""
    vals = []
    n = len(y)
    if groups is not None:
        idx = [np.where(groups == g)[0] for g in np.unique(groups)]
    for _ in range(reps):
        if groups is not None:
            pick = rng.integers(0, len(idx), len(idx))
            i = np.concatenate([idx[j] for j in pick])
        else:
            i = rng.integers(0, n, n)
        try:
            v = metric(y[i], pred[i])
        except Exception:
            continue
        if v == v:
            vals.append(v)
    if len(vals) < reps * 0.5:
        return float("nan"), float("nan")
    lo, hi = np.percentile(vals, [2.5, 97.5])
    return float(lo), float(hi)


@_safe
def ds_compare(df: pd.DataFrame, outcome: str, features: list[str] | None = None, group: str | None = None,
               task: str | None = None, seed: int = 42, test_size: float = 0.25, time_budget: int = 120, plot: bool = True) -> pd.DataFrame:
    """Compare a baseline and three models fairly, then score the test set once.

    Classification: majority baseline, logistic regression, random forest, gradient boosting.
    Regression: mean baseline, ridge regression, random forest, gradient boosting.
    The model marked "selected" has the best cross-validation score on the training rows.
    """
    from sklearn.dummy import DummyClassifier, DummyRegressor
    from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor
    from sklearn.linear_model import LogisticRegression, Ridge
    from sklearn.metrics import (average_precision_score, balanced_accuracy_score, brier_score_loss, mean_absolute_error,
                                 mean_squared_error, r2_score, roc_auc_score)
    from sklearn.model_selection import GroupKFold, GroupShuffleSplit, KFold, StratifiedGroupKFold, StratifiedKFold, cross_val_score, train_test_split
    from sklearn.base import clone
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import LabelEncoder

    t0 = time.time()
    if outcome not in df.columns:
        raise ValueError(f"There is no column named {outcome!r}.")
    d = df.dropna(subset=[outcome]).reset_index(drop=True)
    kind = _task_of(d[outcome], task)
    feats, left = _pick_features(d, outcome, features, group)
    if not feats:
        raise ValueError("No usable feature columns are left (identifiers and constants are excluded).")
    notes: list[str] = []
    if len(d) > MAX_ROWS:
        d = d.sample(MAX_ROWS, random_state=seed).reset_index(drop=True)
        notes.append(f"the table was sampled to {MAX_ROWS:,} rows to keep this fast")
    X = _prep_X(d, feats)
    pre0, num, cat = _prep(d, feats)
    groups = d[group].to_numpy() if group is not None and group in d.columns else None

    if kind == "classification":
        enc = LabelEncoder().fit(d[outcome].astype(str))
        y = enc.transform(d[outcome].astype(str))
        classes = list(enc.classes_)
        binary = len(classes) == 2
        pos = classes[-1] if binary else None
        counts = np.bincount(y)
        if counts.min() < 2:
            raise ValueError("A class has fewer than 2 rows, so it cannot be split into train and test. Group or drop rare classes first.")
    else:
        y = pd.to_numeric(d[outcome], errors="coerce").to_numpy(dtype=float)
        classes, binary, pos = [], False, None

    # 1) split first
    idx = np.arange(len(d))
    if groups is not None:
        tr, te = next(GroupShuffleSplit(1, test_size=test_size, random_state=seed).split(idx, y, groups))
        split_desc = f"{int(100 * (1 - test_size))}/{int(100 * test_size)} train/test, whole {group} groups kept together"
    else:
        tr, te = train_test_split(idx, test_size=test_size, random_state=seed, stratify=y if kind == "classification" else None)
        split_desc = f"{int(100 * (1 - test_size))}/{int(100 * test_size)} train/test" + (", stratified by outcome" if kind == "classification" else "")
    Xtr, Xte, ytr, yte = X.iloc[tr], X.iloc[te], y[tr], y[te]
    gtr = groups[tr] if groups is not None else None
    gte = groups[te] if groups is not None else None
    if kind == "classification" and len(np.unique(yte)) < len(classes):
        notes.append("the test set misses at least one class, so some scores are not available")

    # 2) cross-validation scheme on the training rows
    k = 5
    if kind == "classification":
        k = int(max(2, min(5, np.bincount(ytr).min())))
    if gtr is not None:
        k = int(max(2, min(k, len(np.unique(gtr)))))
        cv = StratifiedGroupKFold(k, shuffle=True, random_state=seed) if kind == "classification" else GroupKFold(k)
    else:
        cv = StratifiedKFold(k, shuffle=True, random_state=seed) if kind == "classification" else KFold(k, shuffle=True, random_state=seed)
    cv_desc = f"{k}-fold cross-validation on the training rows" + (" (grouped)" if gtr is not None else "")

    if kind == "classification":
        models = {
            "Baseline (most common class)": make_pipeline(clone(pre0), DummyClassifier(strategy="prior")),
            "Logistic regression": make_pipeline(clone(pre0), LogisticRegression(max_iter=3000, class_weight="balanced")),
            "Random forest": make_pipeline(clone(pre0), RandomForestClassifier(n_estimators=200, min_samples_leaf=3, class_weight="balanced_subsample", n_jobs=2, random_state=seed)),
            "Gradient boosting": make_pipeline(clone(pre0), HistGradientBoostingClassifier(class_weight="balanced", random_state=seed)),
        }
        cv_scoring = "roc_auc" if binary else "roc_auc_ovr"
    else:
        models = {
            "Baseline (mean)": make_pipeline(clone(pre0), DummyRegressor()),
            "Ridge regression": make_pipeline(clone(pre0), Ridge(alpha=1.0)),
            "Random forest": make_pipeline(clone(pre0), RandomForestRegressor(n_estimators=200, min_samples_leaf=3, n_jobs=2, random_state=seed)),
            "Gradient boosting": make_pipeline(clone(pre0), HistGradientBoostingRegressor(random_state=seed)),
        }
        cv_scoring = "neg_root_mean_squared_error"

    rng = np.random.default_rng(seed)
    reps = 500
    rows, fitted, preds = [], {}, {}
    skipped = []
    for name, m in models.items():
        if time.time() - t0 > time_budget and not name.startswith("Baseline"):
            skipped.append(name)
            continue
        try:
            cvs = cross_val_score(m, Xtr, ytr, cv=cv, scoring=cv_scoring, groups=gtr)
            cv_val = float(cvs.mean()) if kind == "classification" else float(-cvs.mean())
            cv_txt = f"{cv_val:.3f} ± {cvs.std():.3f}"
        except Exception:
            cv_val, cv_txt = float("nan"), "n/a"
        m.fit(Xtr, ytr)
        fitted[name] = m
        if kind == "classification":
            p = m.predict_proba(Xte)
            preds[name] = p
            if binary:
                s = p[:, 1]
                auc = roc_auc_score(yte, s) if len(np.unique(yte)) == 2 else float("nan")
                lo, hi = _bootstrap(roc_auc_score, yte, s, gte, reps, rng)
                rows.append({"model": name, "cv_AUROC": cv_txt, "test_AUROC": round(auc, 3), "AUROC_95%CI": f"{lo:.3f}–{hi:.3f}",
                             "AUPRC": round(average_precision_score(yte, s), 3) if len(np.unique(yte)) == 2 else float("nan"),
                             "Brier": round(brier_score_loss(yte, s), 3), "_cv": cv_val, "_lo": lo, "_hi": hi, "_pt": auc})
            else:
                try:
                    auc = roc_auc_score(yte, p, multi_class="ovr", average="macro")
                except Exception:
                    auc = float("nan")
                lab = p.argmax(1)
                lo, hi = _bootstrap(lambda a, b: balanced_accuracy_score(a, b), yte, lab, gte, reps, rng)
                rows.append({"model": name, "cv_AUROC": cv_txt, "test_AUROC": round(auc, 3),
                             "balanced_accuracy": round(balanced_accuracy_score(yte, lab), 3), "bal_acc_95%CI": f"{lo:.3f}–{hi:.3f}",
                             "_cv": cv_val, "_lo": lo, "_hi": hi, "_pt": auc})
        else:
            p = m.predict(Xte)
            preds[name] = p
            rmse = float(np.sqrt(mean_squared_error(yte, p)))
            lo, hi = _bootstrap(lambda a, b: float(np.sqrt(mean_squared_error(a, b))), yte, p, gte, reps, rng)
            rows.append({"model": name, "cv_RMSE": cv_txt, "test_RMSE": round(rmse, 4), "RMSE_95%CI": f"{lo:.4f}–{hi:.4f}",
                         "MAE": round(float(mean_absolute_error(yte, p)), 4), "R2": round(float(r2_score(yte, p)), 3),
                         "_cv": cv_val, "_lo": lo, "_hi": hi, "_pt": rmse})
    if skipped:
        notes.append("skipped because the time budget was used: " + ", ".join(skipped))

    res = pd.DataFrame(rows)
    real = res[~res.model.str.startswith("Baseline")]
    if real.empty:
        raise RuntimeError("No model could be fitted within the time budget.")
    if real._cv.isna().all():
        raise RuntimeError("Cross-validation failed for every model, so no model can be selected fairly. Check the outcome and features.")
    best = real.loc[real._cv.idxmax() if kind == "classification" else real._cv.idxmin(), "model"]
    base = res[res.model.str.startswith("Baseline")]
    base_pt = float(base._pt.iloc[0]) if len(base) else (0.5 if kind == "classification" else float("nan"))
    if kind == "classification":
        res["clearly_better_than_baseline"] = [("yes" if lo > max(base_pt, 0.5) else "no") if not m.startswith("Baseline") and lo == lo else "" for m, lo in zip(res.model, res._lo)]
    else:
        res["clearly_better_than_baseline"] = [("yes" if hi < base_pt else "no") if not m.startswith("Baseline") and hi == hi else "" for m, hi in zip(res.model, res._hi)]
    res["selected"] = ["★ (best CV)" if m == best else "" for m in res.model]
    best_row = res[res.model == best].iloc[0]

    # Honest warnings that change how the result should be read.
    ntest = len(yte)
    if ntest < 100:
        notes.append(f"the test set has only {ntest} rows, so the intervals are wide")
    if kind == "classification" and binary and int(yte.sum()) < 20:
        notes.append(f"the test set has only {_small(int(yte.sum()))} events of the positive class")
    if best_row["clearly_better_than_baseline"] == "no":
        notes.append("the selected model is not clearly better than the baseline; do not trust it for decisions")
    if not _STATE.get("check") or _STATE["check"].get("outcome") != outcome:
        notes.append("ds_check was not run for this outcome, so leakage has not been checked")
    elif _STATE["check"]["warn"]:
        notes.append(f"ds_check raised {_STATE['check']['warn']} warning(s); review them before trusting the scores")

    for stale in ("explain", "cluster"):
        _STATE.pop(stale, None)  # these belonged to an earlier run
    _STATE.update({
        "task": kind, "binary": binary, "outcome": outcome, "positive": pos, "classes": classes, "features": feats, "left": left,
        "group": group, "split": split_desc, "cv": cv_desc, "seed": seed, "models": fitted, "best": best,
        "Xte": Xte, "yte": yte, "gte": gte, "full_te": d.iloc[te].reset_index(drop=True), "preds": preds,
        "ntrain": len(tr), "ntest": ntest, "table": res.drop(columns=[c for c in res.columns if c.startswith("_")]), "notes": notes,
        "best_row": best_row.to_dict(), "elapsed": round(time.time() - t0, 1),
    })

    head = f"{kind.capitalize()} of {outcome!r}" + (f" (positive class: {pos})" if pos is not None else "")
    print(f"{head}. {len(tr)} train rows, {ntest} test rows; {len(feats)} features. Split: {split_desc}. {cv_desc}. Seed {seed}.")
    if left:
        print("Left out: " + "; ".join(f"{c} ({w})" for c, w in list(left.items())[:6]) + (" …" if len(left) > 6 else ""))
    print(f"Selected by cross-validation on the training rows: {best}. The test set was scored once.")
    for n_ in notes:
        print("Note: " + n_)

    if plot:
        import matplotlib.pyplot as plt

        if kind == "classification" and binary:
            from sklearn.metrics import roc_curve

            fig, ax = plt.subplots(1, 2, figsize=(10, 4.2))
            for name, p in preds.items():
                if name.startswith("Baseline"):
                    continue
                s = p[:, 1]
                fpr, tpr, _ = roc_curve(yte, s)
                ax[0].plot(fpr, tpr, label=name, lw=2.4 if name == best else 1.2)
                q = pd.qcut(pd.Series(s).rank(method="first"), q=min(10, max(2, int(yte.sum()) // 2)), duplicates="drop")
                cal = pd.DataFrame({"p": s, "y": yte, "q": q}).groupby("q", observed=True).mean()
                ax[1].plot(cal["p"], cal["y"], "o-", label=name, lw=2.4 if name == best else 1.2)
            ax[0].plot([0, 1], [0, 1], ":", color="grey")
            ax[0].set(xlabel="1 − specificity", ylabel="Sensitivity", title="ROC (test set)")
            ax[1].plot([0, 1], [0, 1], ":", color="grey")
            ax[1].set(xlabel="Predicted risk", ylabel="Observed rate", title="Calibration (test set)")
            ax[0].legend(); ax[1].legend()
            fig.tight_layout()
        elif kind == "regression":
            p = preds[best]
            fig, ax = plt.subplots(1, 2, figsize=(10, 4.2))
            ax[0].scatter(yte, p, s=14, alpha=0.5)
            lim = [min(yte.min(), p.min()), max(yte.max(), p.max())]
            ax[0].plot(lim, lim, ":", color="grey")
            ax[0].set(xlabel="Observed", ylabel="Predicted", title=f"{best}: predicted vs observed (test set)")
            ax[1].hist(yte - p, bins=25)
            ax[1].set(xlabel="Observed − predicted", ylabel="Rows", title="Residuals (test set)")
            fig.tight_layout()
    return res.drop(columns=[c for c in res.columns if c.startswith("_")]).set_index("model")


# ------------------------------------------------------------------ 3. explain

@_safe
def ds_explain(top: int = 10, repeats: int = 20, plot: bool = True) -> pd.DataFrame:
    """Which columns does the selected model rely on? Permutation importance on the test rows.

    Shows what the model uses, not what causes the outcome. Columns that are correlated share credit.
    """
    from sklearn.inspection import permutation_importance

    if "models" not in _STATE:
        raise RuntimeError("Run nt.ds_compare(...) first.")
    m = _STATE["models"][_STATE["best"]]
    kind = _STATE["task"]
    scoring = ("roc_auc" if _STATE["binary"] else "roc_auc_ovr") if kind == "classification" else "neg_root_mean_squared_error"
    r = permutation_importance(m, _STATE["Xte"], _STATE["yte"], scoring=scoring, n_repeats=repeats, random_state=_STATE["seed"], n_jobs=1)
    out = pd.DataFrame({"feature": _STATE["Xte"].columns, "importance": r.importances_mean, "sd": r.importances_std})
    out["clearly_above_zero"] = np.where(out.importance - 2 * out.sd > 0, "yes", "no")
    out = out.sort_values("importance", ascending=False).head(top).reset_index(drop=True)
    out["importance"] = out.importance.round(4)
    out["sd"] = out.sd.round(4)
    unit = "drop in AUROC" if kind == "classification" else "increase in RMSE"
    print(f"Importance = {unit} when the column is shuffled, on the {_STATE['ntest']} test rows, model: {_STATE['best']}. It shows what the model uses, not what causes the outcome.")
    _STATE["explain"] = out
    if plot and len(out):
        import matplotlib.pyplot as plt

        fig, ax = plt.subplots(figsize=(8, max(2.5, 0.4 * len(out) + 1)))
        o = out.iloc[::-1]
        ax.barh(o.feature.astype(str), o.importance, xerr=2 * o.sd)
        ax.set(xlabel=f"{unit} (bars: ±2 SD)", title="What the model relies on (test set)")
        fig.tight_layout()
    return out.set_index("feature")


# ------------------------------------------------------------------ 4. subgroups

@_safe
def ds_subgroups(by: str, bins: int = 4) -> pd.DataFrame:
    """How does the selected model do in each subgroup (for example by sex or age band)? Uses the test rows."""
    from sklearn.metrics import mean_squared_error, roc_auc_score

    if "models" not in _STATE:
        raise RuntimeError("Run nt.ds_compare(...) first.")
    te = _STATE["full_te"]
    if by not in te.columns:
        raise ValueError(f"There is no column named {by!r}.")
    s = te[by]
    if pd.api.types.is_numeric_dtype(s) and s.nunique() > 6:
        s = pd.qcut(s, q=bins, duplicates="drop").astype(str)
    if s.nunique() > 20:
        raise ValueError(f"{by!r} has {s.nunique()} different groups. Pick a column with fewer groups (or bin it first), so groups stay large enough to be meaningful and not identify anyone.")
    p = _STATE["preds"][_STATE["best"]]
    y = _STATE["yte"]
    rows = []
    for g, ix in s.groupby(s.fillna("(missing)"), observed=True).groups.items():
        ix = np.asarray(list(ix), dtype=int)
        n = len(ix)
        row = {by: g, "n": _small(n)}
        if n < SMALL:
            rows.append(row)
            continue
        if _STATE["task"] == "classification" and _STATE["binary"]:
            yy, ss = y[ix], p[ix, 1]
            row["event_rate_%"] = round(100 * float(yy.mean()), 1)
            row["AUROC"] = round(roc_auc_score(yy, ss), 3) if n >= 30 and 5 <= yy.sum() <= n - 5 else "n/a (too few)"
            row["mean_predicted_risk_%"] = round(100 * float(ss.mean()), 1)
        elif _STATE["task"] == "classification":
            row["accuracy_%"] = round(100 * float((p[ix].argmax(1) == y[ix]).mean()), 1)
        else:
            row["RMSE"] = round(float(np.sqrt(mean_squared_error(y[ix], p[ix]))), 4)
            row["mean_error"] = round(float((p[ix] - y[ix]).mean()), 4)
        rows.append(row)
    out = pd.DataFrame(rows)
    print(f"Test-set performance of {_STATE['best']} by {by}. Groups under {SMALL} rows are not described; scores need at least 30 rows. A weaker group means the model should not be trusted for those rows.")
    return out


# ------------------------------------------------------------------ 5. cluster

@_safe
def ds_cluster(df: pd.DataFrame, features: list[str] | None = None, k: int | None = None, seed: int = 42, plot: bool = True) -> pd.DataFrame:
    """Find groups of similar rows (k-means) and describe each group. No outcome is needed.

    Picks k from 2 to 8 by silhouette score unless k is given. A low silhouette means the groups are not
    clearly separated and should not be read as real subtypes.
    """
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score

    feats, left = _pick_features(df, "__none__", features, None)
    if not feats:
        raise ValueError("No usable columns to cluster on.")
    X = _prep_X(df, feats)
    pre, num, cat = _prep(df, feats)
    Z = pre.fit_transform(X)
    Z = Z.toarray() if hasattr(Z, "toarray") else np.asarray(Z)
    n = len(Z)
    sub = np.random.default_rng(seed).choice(n, min(n, 4000), replace=False)
    scores = {}
    if k is None:
        for kk in range(2, min(9, n // 5 + 1)):
            lab = KMeans(kk, n_init=5, random_state=seed).fit_predict(Z)
            if len(np.unique(lab[sub])) > 1:
                scores[kk] = float(silhouette_score(Z[sub], lab[sub]))
        if not scores:
            raise ValueError("Too few rows to cluster.")
        top = max(scores.values())
        k = min(kk for kk, v in scores.items() if v >= top - 0.02)  # the fewest groups that are about as good as the best
    km = KMeans(k, n_init=10, random_state=seed).fit(Z)
    lab = km.labels_
    sil = float(silhouette_score(Z[sub], lab[sub])) if len(np.unique(lab[sub])) > 1 else float("nan")
    if scores:
        print("Silhouette by k: " + ", ".join(f"{a}: {b:.2f}" for a, b in scores.items()) + f". Chosen k = {k}.")
    verdict = "clear" if sil >= 0.5 else "moderate" if sil >= 0.25 else "weak"
    print(f"Silhouette {sil:.2f} ({verdict} separation)." + (" The groups overlap a lot, so do not read them as real subtypes." if verdict == "weak" else ""))
    prof = pd.DataFrame({"cluster": lab})
    vcnt = prof.cluster.value_counts().sort_index()
    out = pd.DataFrame({"cluster": vcnt.index + 1, "n": [_small(v) for v in vcnt.values], "share_%": (100 * vcnt.values / n).round(1)})
    if num:
        mu = df[num].groupby(lab).mean()
        spread = (mu - mu.mean()).abs().div(df[num].std().replace(0, np.nan)).max().sort_values(ascending=False)
        for c in list(spread.index[:8]):
            out[c] = [round(float(mu.loc[i, c]), 3) if vcnt[i] >= SMALL else "" for i in vcnt.index]
    for c in cat[:3]:
        top = df[c].groupby(lab).agg(lambda v: v.value_counts().index[0] if v.notna().any() else "")
        out[f"{c} (most common)"] = [top.loc[i] if vcnt[i] >= SMALL else "" for i in vcnt.index]
    _STATE["cluster"] = {"k": int(k), "silhouette": round(sil, 3), "features": feats}
    if plot and Z.shape[1] >= 2:
        import matplotlib.pyplot as plt
        from sklearn.decomposition import PCA

        pc = PCA(2, random_state=seed).fit_transform(Z[sub])
        fig, ax = plt.subplots(figsize=(6.5, 5))
        sc = ax.scatter(pc[:, 0], pc[:, 1], c=lab[sub], s=12, alpha=0.6, cmap="tab10")
        ax.set(xlabel="PC 1", ylabel="PC 2", title=f"{k} clusters (first two principal components)")
        ax.legend(*sc.legend_elements(), title="cluster", loc="best")
        fig.tight_layout()
    return out.set_index("cluster")


# ------------------------------------------------------------------ 6. report

@_safe
def ds_report() -> pd.DataFrame:
    """A summary of the whole modelling run: data, split, models, result, limits and versions. For the write-up."""
    import sklearn

    if "models" not in _STATE:
        raise RuntimeError("Run nt.ds_compare(...) first.")
    S = _STATE
    b = S["best_row"]
    metric = "test AUROC" if S["task"] == "classification" else "test RMSE"
    val = b.get("test_AUROC") if S["task"] == "classification" else b.get("test_RMSE")
    ci = b.get("AUROC_95%CI") if S["task"] == "classification" and S["binary"] else b.get("RMSE_95%CI", b.get("bal_acc_95%CI"))
    base = S["table"][S["table"].model.str.startswith("Baseline")]
    base_val = (base["test_AUROC"] if S["task"] == "classification" else base["test_RMSE"]).iloc[0] if len(base) else ""
    items = [
        ("Task", f"{S['task']} of {S['outcome']!r}" + (f", positive class {S['positive']}" if S["positive"] is not None else "")),
        ("Rows", f"{S['ntrain']} train, {S['ntest']} test"),
        ("Features", f"{len(S['features'])} used; " + (f"{len(S['left'])} left out ({', '.join(list(S['left'])[:5])})" if S["left"] else "none left out")),
        ("Split", S["split"]),
        ("Model choice", f"{S['cv']}; the best cross-validation score picked the model, the test set was scored once"),
        ("Preprocessing", "median or most-common imputation, scaling and one-hot encoding, fitted on the training rows only"),
        ("Selected model", S["best"]),
        (metric, f"{val} (95% CI {ci})"),
        ("Baseline " + metric, base_val),
        ("Seed", S["seed"]),
        ("Versions", f"scikit-learn {sklearn.__version__}, numpy {np.__version__}, pandas {pd.__version__}"),
    ]
    if "explain" in S and len(S["explain"]):
        items.append(("Top columns the model uses", ", ".join(S["explain"].feature.astype(str).head(5))))
    if "cluster" in S:
        items.append(("Clustering", f"k = {S['cluster']['k']}, silhouette {S['cluster']['silhouette']}"))
    for n_ in S["notes"]:
        items.append(("Limit", n_))
    items.append(("Reading this result", "It shows how well the model predicts on held-out rows of this table. It does not show cause and effect, and it is not clinical evidence. Check it on new data before relying on it."))
    return pd.DataFrame(items, columns=["item", "value"]).set_index("item")
