# Mplus Runner 发布信息

## 插件信息

| 项目     | 内容                    |
| -------- | ----------------------- |
| 插件名称 | Mplus Runner            |
| 发布者ID | tianya1573              |
| 插件ID   | tianya1573.mplus-runner |
| 当前版本 | 0.2.3                   |

## 链接

- **插件地址**: https://marketplace.visualstudio.com/items?itemName=tianya1573.mplus-runner
- **管理页面**: https://marketplace.visualstudio.com/manage/publishers/tianya1573/extensions/mplus-runner/hub

## 发布新版本步骤

1. 更新 `package.json` 中的 `version` 字段
2. 执行发布命令：
   ```powershell
   cmd /c "npx vsce publish -p <你的PAT_TOKEN>"
   ```

## 获取 PAT Token

1. 访问 https://dev.azure.com
2. 点击右上角头像 → Personal access tokens
3. 点击 "+ New Token"
4. 设置：
   - Organization: All accessible organizations
   - Scopes: Marketplace → 勾选 Manage
5. 创建并复制 Token（只显示一次）

## 快速发布命令（替换TOKEN）

```powershell
cmd /c "npx vsce publish -p YOUR_PAT_TOKEN_HERE"
```
