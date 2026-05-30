"""
AMOS SEM 模拟数据生成脚本
模型：政策、媒介、应急 -> 心理、储备 -> 应急能力
样本量：632，量表：李克特 1-5 分
"""

import os
from pathlib import Path

import numpy as np
import pandas as pd
import pyreadstat


SEED = 20260530
SAMPLE_SIZE = 632

VALUE_LABELS = {
    1: "完全不符合",
    2: "不太符合",
    3: "一般",
    4: "比较符合",
    5: "完全符合",
}

LATENT_SPECS = {
    "ZF": ("政策", 5),
    "MX": ("媒介", 4),
    "PX": ("应急", 5),
    "XL": ("心理", 4),
    "CB": ("储备", 4),
    "YJ": ("应急能力", 5),
}

LOADINGS = {
    "ZF": [0.78, 0.75, 0.72, 0.70, 0.74],
    "MX": [0.76, 0.72, 0.70, 0.73],
    "PX": [0.79, 0.76, 0.74, 0.71, 0.73],
    "XL": [0.77, 0.74, 0.71, 0.75],
    "CB": [0.76, 0.73, 0.72, 0.74],
    "YJ": [0.80, 0.77, 0.75, 0.73, 0.76],
}

MEAN_OFFSETS = {
    "ZF": [0.08, -0.04, 0.00, 0.05, -0.02],
    "MX": [0.02, -0.06, 0.05, 0.00],
    "PX": [0.04, 0.00, -0.05, 0.06, -0.02],
    "XL": [0.03, -0.03, 0.05, 0.00],
    "CB": [0.04, -0.02, 0.00, 0.05],
    "YJ": [0.06, 0.00, -0.03, 0.04, -0.02],
}


def standardize(values: np.ndarray) -> np.ndarray:
    return (values - values.mean()) / values.std(ddof=0)


def make_disturbance(rng: np.random.Generator, explained: np.ndarray, residual_sd: float) -> np.ndarray:
    noise = rng.normal(size=SAMPLE_SIZE)
    noise = noise - explained * np.corrcoef(explained, noise)[0, 1]
    return standardize(noise) * residual_sd


def make_items(
    rng: np.random.Generator,
    latent: np.ndarray,
    loadings: list[float],
    mean_offsets: list[float],
) -> dict[str, np.ndarray]:
    items: dict[str, np.ndarray] = {}
    for index, (loading, offset) in enumerate(zip(loadings, mean_offsets), start=1):
        error = rng.normal(size=SAMPLE_SIZE) * np.sqrt(1 - loading**2)
        raw = loading * latent + error
        scaled = raw * 0.9 + 3.3 + offset
        items[str(index)] = np.clip(np.rint(scaled).astype(int), 1, 5)
    return items


def build_dataframe() -> pd.DataFrame:
    rng = np.random.default_rng(SEED)

    zf = standardize(rng.normal(size=SAMPLE_SIZE))
    mx = standardize(0.28 * zf + rng.normal(size=SAMPLE_SIZE) * np.sqrt(1 - 0.28**2))
    px = standardize(0.24 * zf + 0.30 * mx + rng.normal(size=SAMPLE_SIZE) * 0.92)

    xl_explained = standardize(0.36 * zf + 0.30 * mx + 0.34 * px)
    cb_explained = standardize(0.32 * zf + 0.27 * mx + 0.38 * px)
    xl = standardize(0.62 * xl_explained + make_disturbance(rng, xl_explained, np.sqrt(1 - 0.62**2)))
    cb = standardize(0.60 * cb_explained + make_disturbance(rng, cb_explained, np.sqrt(1 - 0.60**2)))

    yj_explained = standardize(0.48 * xl + 0.44 * cb)
    yj = standardize(0.68 * yj_explained + make_disturbance(rng, yj_explained, np.sqrt(1 - 0.68**2)))

    latent_values = {
        "ZF": zf,
        "MX": mx,
        "PX": px,
        "XL": xl,
        "CB": cb,
        "YJ": yj,
    }

    data: dict[str, np.ndarray] = {}
    for prefix, latent in latent_values.items():
        items = make_items(rng, latent, LOADINGS[prefix], MEAN_OFFSETS[prefix])
        for index, values in items.items():
            data[f"{prefix}{index}"] = values

    return pd.DataFrame(data)


def make_variable_labels(df: pd.DataFrame) -> dict[str, str]:
    labels: dict[str, str] = {}
    for prefix, (name, count) in LATENT_SPECS.items():
        for index in range(1, count + 1):
            labels[f"{prefix}{index}"] = f"{name}_题{index}"
    return {column: labels[column] for column in df.columns}


def main() -> None:
    df = build_dataframe()

    print("=" * 70)
    print(f"样本量: {len(df)}")
    print("\n各题描述统计：")
    print(df.describe().round(3))
    print("\n潜变量均分相关矩阵：")
    scale_scores = pd.DataFrame({
        prefix: df[[f"{prefix}{i}" for i in range(1, count + 1)]].mean(axis=1)
        for prefix, (_, count) in LATENT_SPECS.items()
    })
    print(scale_scores.corr().round(3))

    out_dir = Path(__file__).resolve().parent / "测试模型数据"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "模拟数据_632.sav"

    pyreadstat.write_sav(
        df,
        str(out_path),
        column_labels=make_variable_labels(df),
        variable_value_labels={column: VALUE_LABELS for column in df.columns},
    )

    print(f"\n文件已保存：{out_path}")
    print(f"文件大小：{os.path.getsize(out_path):,} 字节")
    print("=" * 70)


if __name__ == "__main__":
    main()
