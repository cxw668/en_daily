# English Daily / 英语每日练习指南

职场英语学习网站 — 基于 VitePress 2.0 构建，部署于 GitHub Pages。

## 🌐 在线访问

**GitHub Pages**: `https://<your-username>.github.io/en_daily/` (启用 Pages 后自动生成)

## 🚀 本地开发

```bash
# 安装依赖
npm install

# 启动开发服务器 (热重载)
npm run docs:dev

# 构建生产版本
npm run docs:build

# 预览构建结果
npm run docs:preview

# 同步 01/ 目录下的 markdown 到 docs/
npm run sync:md
```

## 📁 项目结构

```
en_daily/
├── 01/                    # 源 Markdown 文件 (内容编辑在这里)
│   ├── AbsencePhrases.md
│   ├── DelayPhrases.md
│   ├── MeetingPhrases.md
│   └── ... (共 17 个 .md 文件)
├── docs/                  # VitePress 站点源码
│   ├── .vitepress/        # VitePress 配置
│   │   └── config.ts
│   ├── public/            # 静态资源
│   │   ├── logo.svg
│   │   └── favicon.svg
│   ├── index.md           # 首页
│   └── *.md               # 同步自 01/ 的内容页面
├── scripts/
│   └── sync-markdown.js   # 同步脚本
├── .github/workflows/
│   └── deploy.yml         # GitHub Pages 自动部署
├── package.json
└── README.md
```

## 🔄 内容更新流程

1. **编辑内容**: 在 `01/` 目录下修改 `.md` 文件
2. **同步**: 运行 `npm run sync:md` 将更改复制到 `docs/`
3. **预览**: 运行 `npm run docs:dev` 本地预览
4. **提交**: 推送到 GitHub，GitHub Actions 自动构建部署

## 🌍 部署配置

### GitHub Pages (推荐)

1. 仓库 Settings → Pages → Source: "GitHub Actions"
2. 推送到 main 分支触发自动部署
3. 访问 `https://<username>.github.io/en_daily/`

### Vercel / Netlify / Cloudflare Pages

- 构建命令: `npm run docs:build`
- 输出目录: `docs/.vitepress/dist`
- 安装命令: `npm install`

## ⚙️ VitePress 配置要点

- **版本**: VitePress 2.0 (alpha) - 兼容 Node 25+
- **基础路径**: `/en_daily/` (GitHub Pages 子路径部署)
- **主题**: 默认主题 + 自定义导航/侧边栏
- **搜索**: 本地搜索 (中文支持)
- **代码高亮**: GitHub Light/Dark 主题

## 📝 Markdown 编写规范

- 使用标准 Markdown 语法
- 表格、代码块、容器 (tip/warning/danger) 均支持
- 前置元数据可选 (如需自定义标题/描述)
- 图片放在 `docs/public/` 或使用相对路径

## 🤝 贡献指南

1. 所有内容编辑在 `01/` 目录进行
2. 运行 `npm run sync:md` 同步到 `docs/`
3. 本地 `npm run docs:dev` 验证
4. 提交 PR 或直接推送 main 分支

---

**技术栈**: VitePress 2.0 + Vue 3 + Vite 8 + Rolldown