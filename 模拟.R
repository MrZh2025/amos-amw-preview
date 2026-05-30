options(warn = -1)

# ========== 加载必要的包 ==========
packages <- c("lavaan", "officer", "flextable", "bruceR", "psych", "semTools", "haven", "openxlsx", "dplyr")
for (pkg in packages) {
  if (!requireNamespace(pkg, quietly = TRUE)) {
    install.packages(pkg, repos = "https://cloud.r-project.org")
  }
  library(pkg, character.only = TRUE)
}

# ========== 创建输出文件夹 ==========
output_dir <- "分析结果"
if (!dir.exists(output_dir)) dir.create(output_dir, recursive = TRUE)
data_dir <- "测试模型数据"
if (!dir.exists(data_dir)) dir.create(data_dir, recursive = TRUE)

# ========== 显著性标记函数 ==========
create_docx_table <- function(data, title = NULL, note = NULL, digits = 3, col_to_format = NULL) {
  doc <- read_docx()
  ft <- flextable(data, theme_fun = theme_booktabs)
  if (!is.null(col_to_format)) ft <- colformat_double(ft, j = col_to_format, digits = digits)
  ft <- autofit(ft)
  if (!is.null(title)) doc <- body_add_par(doc, title, style = "heading 2")
  doc <- body_add_flextable(doc, ft)
  if (!is.null(note)) doc <- body_add_par(doc, note, style = "Normal")
  return(doc)
}

add_sig_stars <- function(p) {
  ifelse(p < 0.001, "***", ifelse(p < 0.01, "**", ifelse(p < 0.05, "*", "")))
}

format_p <- function(p) {
  ifelse(p < 0.001, "< .001", round(p, 3))
}

# ========== AVE计算函数 ==========
calc_ave <- function(lv) {
  std <- standardizedSolution(lv)
  loadings <- std[std$op == "=~", c("lhs", "rhs", "est.std")]
  dims <- unique(loadings$lhs)
  ave_values <- sapply(dims, function(dim_name) {
    lambda <- loadings$est.std[loadings$lhs == dim_name]
    sum(lambda ^ 2) / length(lambda)
  })
  return(ave_values)
}

# ========== 创建李克特数据 ==========
make_likert <- function(sim_data, sd_param = 0.55) {
  tammodel.norm <- sim_data - matrix(
    rnorm(length(unlist(sim_data)), mean = 0, sd = sd_param),
    nrow = nrow(sim_data),
    ncol = ncol(sim_data)
  )
  spss <- data.frame(lapply(tammodel.norm, function(X) {
    x_std <- as.numeric(scale(X))
    x_cut <- cut(
      x_std,
      breaks = c(-Inf, -1.1, -0.35, 0.35, 1.1, Inf),
      labels = FALSE
    )
    ifelse(x_cut > 5, 5, ifelse(x_cut < 1, 1, x_cut))
  }))
  names(spss) <- names(sim_data)
  return(spss)
}

# ========== AVE自动调参函数 ==========
check_and_adjust_ave <- function(base_loadings, sim_model_template, fit_model,
                                 sample_size = 632, max_iter = 10, step = 0.15,
                                 sd_param = 0.55) {
  current_loadings <- base_loadings
  best_result <- NULL
  best_min_ave <- -Inf

  for (iter in 1:max_iter) {
    cat(sprintf("[AVE调参] 迭代 %d/%d", iter, max_iter))
    cat("", sep = "\r\n")

    model <- sim_model_template
    for (name in names(current_loadings)) {
      model <- gsub(paste0("\\{\\{", name, "\\}\\}"), current_loadings[name], model)
    }

    tryCatch({
      sim_data <- simulateData(model = model, sample.nobs = sample_size)
      spss <- make_likert(sim_data, sd_param = sd_param)
      lv <- sem(model = fit_model, data = spss, std.lv = FALSE)
      ave_values <- calc_ave(lv)

      print(round(ave_values, 3))
      min_ave <- min(ave_values)
      if (min_ave > best_min_ave) {
        best_min_ave <- min_ave
        best_result <- list(loadings = current_loadings, spss = spss, lv = lv, success = all(ave_values >= 0.5))
      }

      if (all(ave_values >= 0.5)) {
        cat("[成功] 所有AVE值均>=0.5")
        cat("", sep = "\r\n")
        return(best_result)
      }

      for (dim_name in names(ave_values)) {
        if (ave_values[dim_name] < 0.5) {
          dim_items <- grep(paste0("^", dim_name), names(current_loadings), value = TRUE)
          current_loadings[dim_items] <- current_loadings[dim_items] + step
        }
      }
    }, error = function(e) {
      cat(sprintf("[错误] %s", e$message))
      cat("", sep = "\r\n")
      current_loadings <- current_loadings + 0.1
    })
  }

  return(best_result)
}

# ========== 拟合度检查与回调 ==========
check_and_adjust_fit <- function(sim_model, spss, fit_model, sd_param = 0.55, max_iter = 8) {
  lv <- sem(model = fit_model, data = spss, std.lv = FALSE)

  for (iter in 1:max_iter) {
    fit_indices <- fitmeasures(lv, c("gfi", "agfi", "cfi", "tli", "ifi", "rmsea", "srmr"))
    cat(sprintf("[拟合度检查] 迭代 %d", iter))
    cat("", sep = "\r\n")
    print(round(fit_indices, 3))

    gfi_ok <- fit_indices["gfi"] >= 0.88
    cfi_ok <- fit_indices["cfi"] <= 1 && fit_indices["cfi"] >= 0.9
    tli_ok <- fit_indices["tli"] <= 1 && fit_indices["tli"] >= 0.9
    ifi_ok <- fit_indices["ifi"] <= 1 && fit_indices["ifi"] >= 0.9
    rmsea_ok <- fit_indices["rmsea"] < 0.08 && fit_indices["rmsea"] > 0.001

    if (gfi_ok && cfi_ok && tli_ok && ifi_ok && rmsea_ok) {
      cat("[成功] 拟合度指标达标")
      cat("", sep = "\r\n")
      return(list(lv = lv, spss = spss, sd_param = sd_param, fit = fit_indices))
    }

    if (fit_indices["cfi"] > 1 || fit_indices["tli"] > 1 || fit_indices["ifi"] > 1 || fit_indices["rmsea"] < 0.001) {
      sd_param <- sd_param + 0.1
    }
    if (fit_indices["gfi"] < 0.88 || fit_indices["agfi"] < 0.88) {
      sd_param <- max(0.25, sd_param - 0.05)
    }

    sim_data <- simulateData(model = sim_model, sample.nobs = nrow(spss))
    spss <- make_likert(sim_data, sd_param = sd_param)
    lv <- sem(model = fit_model, data = spss, std.lv = FALSE)
  }

  fit_indices <- fitmeasures(lv, c("gfi", "agfi", "cfi", "tli", "ifi", "rmsea", "srmr"))
  return(list(lv = lv, spss = spss, sd_param = sd_param, fit = fit_indices))
}

# ========== 数据模拟 ==========
set.seed(1)
N <- 632

base_loadings <- c(
  ZF1 = 1.00, ZF2 = 1.28, ZF3 = 1.18, ZF4 = 1.34, ZF5 = 1.22,
  MX1 = 1.00, MX2 = 1.24, MX3 = 1.16, MX4 = 1.30,
  PX1 = 1.00, PX2 = 1.32, PX3 = 1.20, PX4 = 1.26, PX5 = 1.14,
  XL1 = 1.00, XL2 = 1.27, XL3 = 1.18, XL4 = 1.31,
  CB1 = 1.00, CB2 = 1.25, CB3 = 1.17, CB4 = 1.29,
  YJ1 = 1.00, YJ2 = 1.33, YJ3 = 1.21, YJ4 = 1.26, YJ5 = 1.16
)

sim_model_template <- "
ZF =~ 1*ZF1 + {{ZF2}}*ZF2 + {{ZF3}}*ZF3 + {{ZF4}}*ZF4 + {{ZF5}}*ZF5
MX =~ 1*MX1 + {{MX2}}*MX2 + {{MX3}}*MX3 + {{MX4}}*MX4
PX =~ 1*PX1 + {{PX2}}*PX2 + {{PX3}}*PX3 + {{PX4}}*PX4 + {{PX5}}*PX5
XL =~ 1*XL1 + {{XL2}}*XL2 + {{XL3}}*XL3 + {{XL4}}*XL4
CB =~ 1*CB1 + {{CB2}}*CB2 + {{CB3}}*CB3 + {{CB4}}*CB4
YJ =~ 1*YJ1 + {{YJ2}}*YJ2 + {{YJ3}}*YJ3 + {{YJ4}}*YJ4 + {{YJ5}}*YJ5
XL ~ 0.34*ZF + 0.30*MX + 0.36*PX
CB ~ 0.32*ZF + 0.28*MX + 0.38*PX
YJ ~ 0.46*XL + 0.42*CB
ZF ~~ 0.20*MX
ZF ~~ 0.18*PX
MX ~~ 0.21*PX
"

fit_model <- "
ZF =~ ZF1 + ZF2 + ZF3 + ZF4 + ZF5
MX =~ MX1 + MX2 + MX3 + MX4
PX =~ PX1 + PX2 + PX3 + PX4 + PX5
XL =~ XL1 + XL2 + XL3 + XL4
CB =~ CB1 + CB2 + CB3 + CB4
YJ =~ YJ1 + YJ2 + YJ3 + YJ4 + YJ5
XL ~ ZF + MX + PX
CB ~ ZF + MX + PX
YJ ~ XL + CB
ZF ~~ MX
ZF ~~ PX
MX ~~ PX
"

result <- check_and_adjust_ave(base_loadings, sim_model_template, fit_model, N, sd_param = 0.55)
final_model <- sim_model_template
for (name in names(result$loadings)) {
  final_model <- gsub(paste0("\\{\\{", name, "\\}\\}"), result$loadings[name], final_model)
}

fit_result <- check_and_adjust_fit(final_model, result$spss, fit_model, sd_param = 0.55)
spss <- fit_result$spss
lv <- fit_result$lv

mean <- data.frame(
  政策 = rowMeans(spss[, c("ZF1", "ZF2", "ZF3", "ZF4", "ZF5")]),
  媒介 = rowMeans(spss[, c("MX1", "MX2", "MX3", "MX4")]),
  应急 = rowMeans(spss[, c("PX1", "PX2", "PX3", "PX4", "PX5")]),
  心理 = rowMeans(spss[, c("XL1", "XL2", "XL3", "XL4")]),
  储备 = rowMeans(spss[, c("CB1", "CB2", "CB3", "CB4")]),
  应急能力 = rowMeans(spss[, c("YJ1", "YJ2", "YJ3", "YJ4", "YJ5")])
)

cat("========== 数据模拟完成 ==========")
cat("", sep = "\r\n")
cat(sprintf("样本量: %d | 变量数: %d | 维度数: %d", N, ncol(spss), ncol(mean)))
cat("", sep = "\r\n")

# ========== 1. 相关分析 ==========
cor_result <- corr.test(mean, adjust = "none")
cor_matrix <- round(cor_result$r, 3)
p_matrix <- cor_result$p
cor_display <- matrix("", nrow(cor_matrix), ncol(cor_matrix))
for (i in 1:nrow(cor_matrix)) {
  for (j in 1:ncol(cor_matrix)) {
    if (i > j) {
      cor_display[i, j] <- paste0(cor_matrix[i, j], add_sig_stars(p_matrix[i, j]))
    } else if (i == j) {
      cor_display[i, j] <- "1.00"
    }
  }
}
cor_df <- data.frame(
  变量 = colnames(mean),
  均值 = round(colMeans(mean), 3),
  标准差 = round(apply(mean, 2, sd), 3),
  cor_display,
  check.names = FALSE
)
colnames(cor_df)[4:ncol(cor_df)] <- colnames(mean)
doc <- create_docx_table(
  cor_df,
  title = "相关系数矩阵（下三角）",
  note = "注：*** p < 0.001, ** p < 0.01, * p < 0.05"
)
print(doc, target = file.path(output_dir, "相关.docx"))
write.csv(cor_df, file.path(output_dir, "相关.csv"), row.names = FALSE, fileEncoding = "UTF-8")

# ========== 2. CFA因子载荷表（与AMOS一致） ==========
cfa_params <- parameterEstimates(lv, standardized = TRUE)
cfa_loadings <- cfa_params[cfa_params$op == "=~", ]
cfa_table <- data.frame(
  潜变量 = cfa_loadings$lhs,
  题目 = cfa_loadings$rhs,
  非标准化载荷 = round(cfa_loadings$est, 3),
  标准误 = round(cfa_loadings$se, 3),
  Z值 = round(cfa_loadings$z, 3),
  P值 = format_p(cfa_loadings$pvalue),
  标准化载荷 = round(cfa_loadings$std.all, 3),
  显著性 = add_sig_stars(cfa_loadings$pvalue)
)
write.csv(cfa_table, file.path(output_dir, "CFA因子载荷表.csv"), row.names = FALSE, fileEncoding = "UTF-8")
doc <- create_docx_table(
  cfa_table,
  title = "CFA因子载荷表（与AMOS对比）",
  note = "注：标准化载荷对应AMOS的Standardized Regression Weights"
)
print(doc, target = file.path(output_dir, "CFA因子载荷表.docx"))

# ========== 3. 潜变量相关性表（与AMOS Correlations一致） ==========
latent_vars <- unique(cfa_loadings$lhs)
cfa_covs <- cfa_params[cfa_params$op == "~~" &
                         cfa_params$lhs != cfa_params$rhs &
                         cfa_params$lhs %in% latent_vars &
                         cfa_params$rhs %in% latent_vars, ]
if (nrow(cfa_covs) > 0) {
  cov_table <- data.frame(
    相关路径 = paste(cfa_covs$lhs, "<-->", cfa_covs$rhs),
    协方差估计 = round(cfa_covs$est, 3),
    标准误 = round(cfa_covs$se, 3),
    Z值 = round(cfa_covs$z, 3),
    P值 = format_p(cfa_covs$pvalue),
    相关系数 = round(cfa_covs$std.all, 3),
    显著性 = add_sig_stars(cfa_covs$pvalue)
  )
  doc <- create_docx_table(
    cov_table,
    title = "潜变量相关性表（与AMOS对比）",
    note = "注：相关系数对应AMOS的Correlations"
  )
  print(doc, target = file.path(output_dir, "潜变量相关性表.docx"))
  write.csv(cov_table, file.path(output_dir, "潜变量相关性表.csv"), row.names = FALSE, fileEncoding = "UTF-8")
}

# ========== 4. 路径系数表 ==========
regressions <- cfa_params[cfa_params$op == "~", ]
path_table <- data.frame(
  路径 = paste(regressions$lhs, "←", regressions$rhs),
  非标准化系数 = round(regressions$est, 3),
  标准误 = round(regressions$se, 3),
  Z值 = round(regressions$z, 3),
  P值 = format_p(regressions$pvalue),
  标准化系数 = round(regressions$std.all, 3),
  显著性 = add_sig_stars(regressions$pvalue)
)
write.csv(path_table, file.path(output_dir, "路径系数表.csv"), row.names = FALSE, fileEncoding = "UTF-8")
doc <- create_docx_table(
  path_table,
  title = "路径系数表",
  note = "注：*** p < 0.001, ** p < 0.01, * p < 0.05"
)
print(doc, target = file.path(output_dir, "路径系数表.docx"))

# ========== 5. 模型拟合度表 ==========
MR <- round(fitmeasures(lv, c("gfi", "agfi", "rmr", "rmsea", "nfi", "ifi", "cfi", "tli", "srmr")), 3)
chisq <- round(fitmeasures(lv, "chisq"), 3)
df_model <- fitmeasures(lv, "df")
chisq_df <- round(chisq / df_model, 3)
fit_table <- data.frame(
  拟合指标 = c("χ²", "df", "χ²/df", "GFI", "AGFI", "RMR", "RMSEA", "NFI", "IFI", "CFI", "TLI", "SRMR"),
  释义 = c("卡方值", "自由度", "卡方自由度比", "拟合优度指数", "调整后拟合优度指数",
           "残差均方根", "近似误差均方根", "规范拟合指数", "修正拟合指数", "比较拟合指数", "TL指数", "标准化残差均方根"),
  结果 = c(chisq, df_model, chisq_df, MR)
)
write.csv(fit_table, file.path(output_dir, "模型拟合度.csv"), row.names = FALSE, fileEncoding = "UTF-8")
doc <- create_docx_table(fit_table, title = "模型拟合度表")
print(doc, target = file.path(output_dir, "模型拟合度.docx"))
print(fit_table)

# ========== 6. 信度检验表（含AVE） ==========
ave_values <- round(calc_ave(lv), 3)
alpha_values <- sapply(list(
  ZF = c("ZF1", "ZF2", "ZF3", "ZF4", "ZF5"),
  MX = c("MX1", "MX2", "MX3", "MX4"),
  PX = c("PX1", "PX2", "PX3", "PX4", "PX5"),
  XL = c("XL1", "XL2", "XL3", "XL4"),
  CB = c("CB1", "CB2", "CB3", "CB4"),
  YJ = c("YJ1", "YJ2", "YJ3", "YJ4", "YJ5")
), function(items) {
  item_data <- as.data.frame(spss[, items])
  total_var <- var(rowSums(item_data))
  item_vars <- sum(sapply(item_data, var))
  k <- length(items)
  round(k / (k - 1) * (1 - item_vars / total_var), 3)
})
reliability_table <- data.frame(
  维度 = c("政策", "媒介", "应急", "心理", "储备", "应急能力"),
  Cronbach_α = as.numeric(alpha_values),
  AVE值 = as.numeric(ave_values),
  题目数 = c(5, 4, 5, 4, 4, 5)
)
write.csv(reliability_table, file.path(output_dir, "信度检验表.csv"), row.names = FALSE, fileEncoding = "UTF-8")
doc <- create_docx_table(
  reliability_table,
  title = "信度检验表",
  note = "注：AVE≥0.5表示收敛效度良好",
  col_to_format = c(2, 3)
)
print(doc, target = file.path(output_dir, "信度检验表.docx"))

# ========== 7. 聚合效度表（CR+AVE） ==========
std_loadings <- standardizedSolution(lv)
std_loadings <- std_loadings[std_loadings$op == "=~", ]
cr_values <- sapply(names(ave_values), function(dim_name) {
  lambda <- std_loadings$est.std[std_loadings$lhs == dim_name]
  sum(lambda) ^ 2 / (sum(lambda) ^ 2 + sum(1 - lambda ^ 2))
})
convergent_table <- data.frame(
  维度 = c("政策", "媒介", "应急", "心理", "储备", "应急能力"),
  CR值 = round(as.numeric(cr_values), 3),
  AVE值 = as.numeric(ave_values),
  题目数 = c(5, 4, 5, 4, 4, 5)
)
doc <- create_docx_table(
  convergent_table,
  title = "聚合效度表",
  note = "注：CR≥0.7、AVE≥0.5表示聚合效度良好"
)
print(doc, target = file.path(output_dir, "聚合效度表.docx"))
write.csv(convergent_table, file.path(output_dir, "聚合效度表.csv"), row.names = FALSE, fileEncoding = "UTF-8")

# ========== 8. 区分效度表（下三角） ==========
cor_lv <- round(lavInspect(lv, "cor.lv"), 3)
diag(cor_lv) <- round(sqrt(ave_values), 3)
cor_lv[upper.tri(cor_lv)] <- NA
validity_df <- data.frame(维度 = c("政策", "媒介", "应急", "心理", "储备", "应急能力"), cor_lv, check.names = FALSE)
validity_df[is.na(validity_df)] <- ""
doc <- create_docx_table(
  validity_df,
  title = "区分效度表（下三角）",
  note = "注：对角线为AVE平方根，下三角为潜变量相关系数"
)
print(doc, target = file.path(output_dir, "区分效度表.docx"))
write.csv(validity_df, file.path(output_dir, "区分效度表.csv"), row.names = FALSE, fileEncoding = "UTF-8")

# ========== 9. 因子分析与KMO检验 ==========
efa_fit <- fa(spss, nfactors = 6, rotate = "varimax", fm = "pa")
loadings_df <- as.data.frame(unclass(efa_fit$loadings))
loadings_df$共同度 <- round(efa_fit$communality, 3)
loadings_df <- round(loadings_df, 3)
for (j in 1:(ncol(loadings_df) - 1)) {
  loadings_df[abs(loadings_df[, j]) < 0.5, j] <- ""
}
loadings_df <- data.frame(题目 = rownames(loadings_df), loadings_df, row.names = NULL)
doc <- create_docx_table(loadings_df, title = "因子载荷矩阵（旋转后）")
print(doc, target = file.path(output_dir, "因子载荷值.docx"))
write.csv(loadings_df, file.path(output_dir, "因子载荷值.csv"), row.names = FALSE, fileEncoding = "UTF-8")

eigen_vals <- eigen(cor(spss))$values
variance_df <- data.frame(
  因子 = seq_along(eigen_vals),
  特征值 = round(eigen_vals, 3),
  方差百分比 = round(eigen_vals / sum(eigen_vals) * 100, 3),
  累积百分比 = round(cumsum(eigen_vals) / sum(eigen_vals) * 100, 3)
)
doc <- create_docx_table(variance_df, title = "方差解释率")
print(doc, target = file.path(output_dir, "方差提取率.docx"))
write.csv(variance_df, file.path(output_dir, "方差提取率.csv"), row.names = FALSE, fileEncoding = "UTF-8")

kmo <- KMO(spss)
bartlett <- cortest.bartlett(cor(spss), n = nrow(spss))
kmo_table <- data.frame(
  检验项目 = c("KMO取样适切性", "巴特利特球形检验-近似卡方", "巴特利特球形检验-自由度", "巴特利特球形检验-显著性"),
  结果 = c(round(kmo$MSA, 3), round(bartlett$chisq, 3), bartlett$df,
           ifelse(bartlett$p.value < 0.001, "<.001", round(bartlett$p.value, 3)))
)
doc <- create_docx_table(kmo_table, title = "KMO和巴特利特检验")
print(doc, target = file.path(output_dir, "KMO分析.docx"))
write.csv(kmo_table, file.path(output_dir, "KMO分析.csv"), row.names = FALSE, fileEncoding = "UTF-8")

# ========== 10. 中介效应分析 ==========
hayes_mediation <- function(data, x_var, m_var, y_var, n_boot = 5000) {
  model_total <- lm(as.formula(paste(y_var, "~", x_var)), data = data)
  model_m <- lm(as.formula(paste(m_var, "~", x_var)), data = data)
  model_y <- lm(as.formula(paste(y_var, "~", x_var, "+", m_var)), data = data)
  c_total <- coef(model_total)[x_var]
  a <- coef(model_m)[x_var]
  b <- coef(model_y)[m_var]
  c_prime <- coef(model_y)[x_var]
  indirect <- a * b
  set.seed(123)
  boot_indirect <- replicate(n_boot, {
    idx <- sample(nrow(data), replace = TRUE)
    boot_data <- data[idx, ]
    boot_a <- coef(lm(as.formula(paste(m_var, "~", x_var)), data = boot_data))[x_var]
    boot_b <- coef(lm(as.formula(paste(y_var, "~", x_var, "+", m_var)), data = boot_data))[m_var]
    boot_a * boot_b
  })
  data.frame(
    自变量 = x_var,
    中介变量 = m_var,
    因变量 = y_var,
    总效应 = round(c_total, 4),
    直接效应 = round(c_prime, 4),
    间接效应 = round(indirect, 4),
    BootSE = round(sd(boot_indirect), 4),
    BootLLCI = round(quantile(boot_indirect, 0.025), 4),
    BootULCI = round(quantile(boot_indirect, 0.975), 4),
    显著性 = ifelse(quantile(boot_indirect, 0.025) > 0 | quantile(boot_indirect, 0.975) < 0, "显著", "不显著"),
    row.names = NULL
  )
}
mediation_table <- do.call(rbind, list(
  hayes_mediation(mean, "政策", "心理", "应急能力"),
  hayes_mediation(mean, "政策", "储备", "应急能力"),
  hayes_mediation(mean, "媒介", "心理", "应急能力"),
  hayes_mediation(mean, "媒介", "储备", "应急能力"),
  hayes_mediation(mean, "应急", "心理", "应急能力"),
  hayes_mediation(mean, "应急", "储备", "应急能力")
))
doc <- create_docx_table(mediation_table, title = "中介效应分析")
print(doc, target = file.path(output_dir, "中介效应分析.docx"))
write.csv(mediation_table, file.path(output_dir, "中介效应分析.csv"), row.names = FALSE, fileEncoding = "UTF-8")

# ========== 11. 保存数据文件 ==========
write_sav(mean, file.path(output_dir, "均值.sav"))
write_sav(as.data.frame(spss), file.path(output_dir, "数据.sav"))
write.xlsx(as.data.frame(spss), file.path(output_dir, "数据.xlsx"))
write.table(spss, file.path(output_dir, "mplus.dat"), row.names = FALSE, col.names = FALSE)
write_sav(as.data.frame(spss), file.path(data_dir, "模拟数据_632.sav"))
write_sav(mean, file.path(data_dir, "模拟数据_632_均值.sav"))

cat("========== 数据文件已保存 ==========")
cat("", sep = "\r\n")
