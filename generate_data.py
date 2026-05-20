"""
AMOS SEM 模拟数据生成脚本
模型：自我效能 (x1,x2,x3) --> 学业成绩 (y1,y2,y3)
样本量：312，量表：李克特 1-5 分
"""

import numpy as np
import pandas as pd
import pyreadstat
import os

# ─── 随机种子（保证可复现） ───────────────────────────────────────────
np.random.seed(42)
N = 312

# ─── 1. 生成潜变量 ────────────────────────────────────────────────────
# 自我效能 (xi)：标准正态
xi = np.random.randn(N)

# 结构路径系数 beta = 0.45
beta = 0.45
zeta = np.random.randn(N) * np.sqrt(1 - beta**2)   # 残差，保持方差=1
eta = beta * xi + zeta                               # 学业成绩潜变量

# ─── 2. 生成可观测指标 ────────────────────────────────────────────────
# 因子载荷（自我效能）
lx = [0.75, 0.70, 0.68]
# 因子载荷（学业成绩）
ly = [0.72, 0.76, 0.65]

def make_items(latent, loadings, mean_offsets, n):
    """由潜变量 + 扰动生成李克特题目"""
    items = []
    for lam, offset in zip(loadings, mean_offsets):
        var_error = 1 - lam**2          # 保证指标方差≈1（标准化）
        error = np.random.randn(n) * np.sqrt(var_error)
        raw = lam * latent + error
        # 线性变换到均值~3.3，标准差~0.9，再截断到[1,5]
        scaled = raw * 0.9 + (3.3 + offset)
        item = np.clip(np.round(scaled).astype(int), 1, 5)
        items.append(item)
    return items

# 自变量题目（自我效能）
x_offsets = [0.1, -0.1, 0.0]
x1, x2, x3 = make_items(xi, lx, x_offsets, N)

# 因变量题目（学业成绩）
y_offsets = [0.0, 0.1, -0.1]
y1, y2, y3 = make_items(eta, ly, y_offsets, N)

# ─── 3. 组建 DataFrame ────────────────────────────────────────────────
df = pd.DataFrame({
    'x1': x1, 'x2': x2, 'x3': x3,
    'y1': y1, 'y2': y2, 'y3': y3,
})

# ─── 4. 打印基本统计（验证用） ────────────────────────────────────────
print("=" * 50)
print(f"样本量: {len(df)}")
print("\n各题描述统计：")
print(df.describe().round(3))
print("\n相关矩阵：")
print(df.corr().round(3))

# ─── 5. 保存为 SPSS .sav ──────────────────────────────────────────────
out_dir = r"F:\2026年\梦见2026年\amos-amw-preview\测试模型数据"
os.makedirs(out_dir, exist_ok=True)
out_path = os.path.join(out_dir, "模拟数据_312.sav")

# 变量标签
var_labels = {
    'x1': '自我效能_题1',
    'x2': '自我效能_题2',
    'x3': '自我效能_题3',
    'y1': '学业成绩_题1',
    'y2': '学业成绩_题2',
    'y3': '学业成绩_题3',
}

# 值标签（1-5分含义）
val_labels = {col: {1:'完全不符合', 2:'不太符合', 3:'一般', 4:'比较符合', 5:'完全符合'}
              for col in df.columns}

pyreadstat.write_sav(
    df,
    out_path,
    column_labels=var_labels,
    variable_value_labels=val_labels,
)

print(f"\n文件已保存：{out_path}")
print(f"文件大小：{os.path.getsize(out_path):,} 字节")
print("=" * 50)
