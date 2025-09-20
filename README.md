
# cc-audit (Claude Code Audit Pipeline, no sourcemap)

最小可运行包：对单文件 `cli.js`（已混淆/打包）执行：**美化 → 分块 → 指纹剔除三方 → first-party 合成 → 模块图构建 → 版本对比 → 报告**。

## 1. 安装依赖
```bash
cd cc-audit
npm install
```

## 2. 准备输入
把需要分析的 `cli.js` 放到本目录（或修改命令中的路径）。

## 3. 一键跑
```bash
# 第一次跑完后，会在 versions/<timestamp>/ 下产出报告；并在 work/ 下有中间结果
npm run pipeline
```

如需指定上一版本基线用于对比，请将上次运行完成的 `work/graph.json` 和（可选）`work/cli-help` 复制到：
```
baselines/last/graph.json
baselines/last/cli-help/...
```
之后再次执行 `npm run pipeline` 即可做差异。

## 4. 核心产物
- `work/report.md`：人类可读报告
- `work/report.json`：机器可读差异
- `work/graph.json`：当前版本模块图
- `work/manifest.json`：分块与三方/自研分类
- `work/clean/`：净化后的 first-party 代码与合成 bundle

## 5. 法律提醒
仅用于内部安全审计与互操作研究；请勿分发还原代码。
