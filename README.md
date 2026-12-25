# AI 教学应用导航（AInetwork）

---

## 一、站点清单

首页按四类组织，共 **19 张站点卡片**（另有 1 个同目录子站点直通入口，合计 20 个页面入口）：

### 手势互动（需要摄像头）

| 站点 | 入口 | 说明 |
|---|---|---|
| 从「会用」到「善用」· 开场演示 | `gesture/gesture-open/index.html` | 教师培训开场：同一只手连用四次（看得见 → 数得清 → 代表得了吗 → 说得准吗），用"一个人比出 10 票"讲"数据≠证据"，当场把 AI 结论逐条打回并改写成研究问题，双手合拢揭题。模型本地化，**离线可跑**，支持 `?demo=1` 彩排 |
| 空中画函数 · 手势演示 | `gesture/gesture-demo/index.html` | 隔空画抛物线，AI 拟合解析式与 R²；双手对碰揭题。模型已本地化，**不联网也能跑** |
| AI 手势课堂反馈 · 数学 | `gesture/gesture-edu/index.html` | 学生用手指比选项号（1~4 指 = A~D），实时统计全班答案分布，可定格 / 公布答案看正确率。内置 8 道小学数学题，支持 `?demo=1` 无摄像头彩排 |
| AI 手势数独（多关卡版） | `gesture/gesture-shudu/shudu.html` | 食指移动光标、捏合选格与挑数字，把 1–9 填进九宫格，共 2 关。**依赖 jsDelivr CDN** |
| 隔空过桥 · 移项解方程 | `gesture/gesture-bridge/index.html` | 隔空"搬项"过等号：握拳抓住、拖过桥、张开手放下，过桥变号并实时校验等式两边仍相等。引导 / 挑战两种模式，支持彩排、自检与记录导出。模型本地化，**离线可跑** |

`gesture/gesture-shudu/` 下还有一套独立子站点，首页卡片里有直通按钮：

| 子站点 | 入口 |
|---|---|
| 💠 AI 巨型全息（120 碎片版） | `gesture/gesture-shudu/index.html` |

### 课堂工具

| 站点 | 入口 | 说明 |
|---|---|---|
| 课堂点名系统 | `dianming/index.html` | 随机/顺序点名、考勤记录、CSV 名单导入与考勤导出 |
| 10 以内加减法小游戏 | `math_game/math_game.html` | 限时口算练习 |
| 量水游戏 | `water-measure-game/index.html` | 倒水量杯闯关，训练逻辑推理 |
| 启点 · DeepSeek 学习诊所 | `http://127.0.0.1:5188` | 拍题识题 + 启发式追问辅导 + 一元一次方程本地诊断与错题本。**自带 Node 服务端，不是纯静态页**：先在 `qidian/` 里 `npm run dev` 再访问；DeepSeek Key 存本机 `qidian/.env`，不入库 |
| 只问不答 · 课堂 AI 助教 | `ask-only-tutor/index.html` | 不直接给答案的苏格拉底式课堂助教：4 个内置学科场景、6 轮上限、教师指标面板、学生复述与迁移检测，记录可导出 Markdown / CSV；**纯静态、离线可用**，也可接入 OpenAI 兼容大模型 |
| 茶温实验台 · 建模数据采集 | `tealab/index.html` | 《茶水的最佳饮用时间》题目级数据采集：录数据、选模型、拖参数看偏差、四图同屏、逐组评语。**演示版纯前端**（两个窗口即教师端+学生端），真实课堂用本机局域网版 |
| 错题工作台 · 本地优先 | `cuoti/index.html` | 收题（手记 / 拍照 / 试卷 PDF 选页）→ 按 1/3/7/14/30 天到期复习（先写思路再自评）→ 举一反三做变式 → 组卷打印、导出月报。**单文件、纯静态**，数据存本机 IndexedDB，可导入导出 JSON / CSV；AI 识别与出题需自填 Key（不填也能用全部本地功能）。首次打开点「载入 4 道示例题」可直接体验 |
| MathAI 智练 · 多学科 AI 刷题 | `mathai-zhilian/index.html` | 数学分析 / 常微分方程 / 概率论 / 高等代数 / 高等数学 / 线性代数 6 科共 120 题，按「数学院学生 / 非数学院学生」分区：单选、数值填空、解答自评，提交即判题并给分步解析；错题复习册、收藏、学习报告。**GitHub Pages 纯静态版（最新六学科 120 题）**：题目与判题在浏览器本地运行，学习记录存 localStorage；AI 教练由用户自备 DeepSeek API Key，浏览器直连 api.deepseek.com（无 Key 也能用全部刷题功能）。原版中需要登录 / 后端的个人笔记、错题与进度、交互课本工坊未包含在静态站内 |

### 学科演示

| 站点 | 入口 | 说明 |
|---|---|---|
| 京杭大运河数字展厅 | `grand_canal_project/index.html` | 含世界遗产 / 古城镇 / 非物质遗产三个子页面 |
| 红军长征路线图 | `long-march/long-march.html` | 沿路线逐点推进的动画演示，**途经城市自动切换历史影像**，含背景音乐 |
| 太阳系三维动画演示 | `solar-system-3d/index.html` | Three.js 太阳系，可拖动旋转 |
| 一席江苏 · 十三城风味长廊 | `jiangsu-flavors/index.html` | 滚轮穿行南京到徐州十三座城市，每城一道代表菜：点击画作看风味、做法与来历，含「席间一问」小测验。**单文件纯静态**，图片 / 字体 / 音频全部内嵌，离线可跑 |

### 培训课件

| 站点 | 入口 | 说明 |
|---|---|---|
| WorkBuddy 实战课 · 从一句话到可验收的成果 | `workbuddy/index.html` | 8 个模块、35 页讲师版互动课件：认知 → 上手 → 办公 → 扩展 → 创造 → 落地。含讲师备注（N）、课程总览（O）、计时器（T）、演示模式（F），以及任务简报改写器、三种工作模式、验收清单、5 题小测 4 个现场互动。**单文件纯静态**，样式 / 脚本 / 截图全部内嵌，离线可跑 |
| DeepSeek Harness 桌面端从入门到上手 | `deepseek-harness/index.html` | 20 页讲师版互动课件：界面地图、加号菜单、权限与计划、插件生态、模型接入、Token 用量与 30 分钟随堂实操。含讲师稿 / 提词台、一页纸战报，可下载 PPTX / 可编辑项目。**单文件纯静态**，离线可跑 |

---

## 二、目录结构

```
AInetwork/
├── index.html                  # ★ 导航首页（重新设计过）
├── server.py                   # 本地静态服务器
├── 启动导航页.command            # 双击即启动
├── GitHub-Pages-部署指南.md      # 部署到 GitHub Pages + 自有域名的教程
├── previews/                   # 首页 19 张卡片的站点截图
├── tools/
│   ├── verify.sh               # 一键自检（逻辑 + 断链 + HTTP + 运行时）
│   ├── test-logic.js           # 首页筛选 / 出题算法 的逻辑测试（node，无需浏览器）
│   ├── test-sticky.js          # 真实滚动测量工具条吸附（node + CDP，需先起服务器）
│   ├── make-cdp-cover.js       # 用 CDP 控制浏览器后截图（数独棋盘 / 课堂反馈票数）
│   ├── check-links.py          # 全站断链扫描
│   └── make-previews.sh        # 重新生成 previews/ 截图（内部会调用上面那个脚本）
├── ask-only-tutor/             # 只问不答 · 课堂 AI 助教（纯静态单页）
├── cuoti/                      # 错题工作台 · 本地优先（单文件纯静态）
├── deepseek-harness/           # DeepSeek Harness 桌面端从入门到上手（讲师版 HTML 课件 + PPTX / JSON）
├── dianming/                   # 课堂点名
├── gesture/
│   ├── gesture-open/           # 从「会用」到「善用」· 开场演示（培训）
│   ├── gesture-demo/           # 空中画函数
│   ├── gesture-bridge/         # 隔空过桥 · 移项解方程
│   └── gesture-shudu/          # 手势数独（主）+ 巨型全息（子站点）
├── grand_canal_project/        # 大运河数字展厅
├── jiangsu-flavors/            # 一席江苏 · 十三城风味长廊（单文件纯静态）
├── long-march/                 # 红军长征路线图（images/ 为途经城市历史影像，授权见 CREDITS.md）
├── math_game/                  # 10 以内加减法
├── mathai-zhilian/             # MathAI 智练 · 多学科 AI 刷题（GitHub Pages 静态版，6 科 120 题）
├── qidian/                     # 启点 · DeepSeek 学习诊所（自带 Node 服务，见 README）
├── solar-system-3d/            # 太阳系三维
├── water-measure-game/         # 量水游戏
└── workbuddy/                  # WorkBuddy 实战课 · 从一句话到可验收的成果（讲师版单文件 HTML 课件）
```
