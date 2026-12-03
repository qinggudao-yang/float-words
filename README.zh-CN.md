# 浮词小世界 · Float Words

[English](README.md) | 简体中文

把英文阅读材料中的词汇做成可缩放、可漫游的离线画廊。点开词语可以回看原句和注解，也可以按来源、难度、词性、生僻程度或标签筛选。画廊优先使用 WebGL2，浏览器不支持时使用 Canvas 2D。

| 来源书架与词汇画廊 | 来源与词汇筛选 |
| --- | --- |
| ![书架按来源类型组织演示篇目。](docs/assets/bookshelf.png) | ![筛选面板可按来源、难度等条件缩小词汇范围。](docs/assets/filter_drawer.png) |

## 本地运行

使用 Node.js 22 LTS 或 24 LTS，在仓库根目录执行：

```bash
npm ci
npm run dev
```

打开 Vite 输出的地址即可预览。运行测试并生成发布文件：

```bash
npm test
npm run build
```

| 构建文件 | 用途 |
| --- | --- |
| `dist/float-words-demo.html` | 双击离线打开，内置四篇演示材料。 |
| `dist/float-words-shell.html` | 可复用模板，用来生成自己的离线词汇画廊。 |
| `dist/index.html` | 静态站点入口，可用 `npm run preview` 在本地查看。 |

跨篇出现的同一词元在画廊中合并显示，每条出处仍保留自己的原句与词性。每屏最多显示 80 个词，测试套件用 100 篇合成材料验证分页和筛选。

按 `F` 切换全景和主视，按 `+` 或 `-` 缩放，按 `0` 回到主视。在词条详情中，`←` 和 `→` 切换词条。按 `Esc` 关闭打开的菜单或详情页。

## 从词包生成画廊

构建出 HTML 模板后，用 Python 3.10 或更新版本导入一个或多个词包。生成的 HTML 可离线打开。

```bash
python scripts/stamp-decks.py --decks-dir demo-decks --out dist/my-library.html
```

用 `--deck path/to/passage.bundle.json` 选择单篇，重复传入 `--deck` 可选多篇。更新已有文件时加 `--overwrite`。词包遵循 [study-bundle 数据规范](schema/study-bundle.v1.schema.json)，配套项目 `handwritten-study-pdf` 可用同一份 JSON 生成精读 PDF。

## 浏览器验收

```bash
python -m pip install playwright
python -m playwright install chromium
python scripts/qa_float_html.py dist/float-words-demo.html --out-dir tmp/qa_pngs --expect-decks 4
```

## GitHub Pages

推送到 `main` 会运行构建和测试。要发布在线演示，先在 **Settings → Pages → Source** 选择 **GitHub Actions**，再到 Actions 标签页手动为 `main` 运行 **CI & GitHub Pages**。

## 许可证与演示材料

项目采用 [MIT](LICENSE) 许可证。演示节选自梭罗《瓦尔登湖》（1854）和培根《论读书》（1625），两篇英文原文均已进入公版。另两篇为演示编写。 [《瓦尔登湖》](https://www.gutenberg.org/ebooks/205) · [《培根随笔》](https://www.gutenberg.org/ebooks/575)
