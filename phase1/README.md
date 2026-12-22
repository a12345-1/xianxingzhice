# 闲行智策 · AI 智能体赋能的短途旅行规划

面向短途出行的 AI 行程规划助手：说一句话（去哪、几天、多少钱），自动排出**可执行**的日程、预算和交通。

- **线上地址**：https://xianxing-zhice.onrender.com
- **团队**：湖南大学《AI 智能体赋能的创新创业实践》第 2 组
- **技术栈**：FastAPI + SQLite + 原生 H5（无构建）；高德地图 / 和风天气；DeepSeek 用于语言理解

---

## 一、核心功能

| 模块 | 说明 |
|---|---|
| 一句话生成行程 | 自然语言 → 需求解析 → 地点提议 → 代码校验 → 排程 → 预算 → 贴士 |
| 智能体协作 | 模型负责理解与提议，代码负责去重、距离校验、时段与预算；返回「修正 N 处」与决策轨迹（decision_log）；模型不可用时自动退回本地规则 |
| 时段配额 | 上午固定 1 个景点，下午 + 晚间合计 1—2 个；餐饮不占名额；违规自动回炉重排 |
| 餐饮规则 | 午饭 11:30—14:00、晚饭 17:30—20:00、夜市只排 19:00 以后 |
| 住宿规则 | 按晚补齐（3 天 2 晚就有 2 晚住宿）、离景点太远会换近的、无报价时按档次估价 |
| 出行地图 | 高德 JS 地图，只显示当天点位 + 真实道路折线；点标记看详情；切天自动飞行；无 Key 退回本地矢量沙盘 |
| 实景图 | 行程卡片显示景点/餐饮/住宿缩略图（855 张本地 240px WebP，未命中回退高德） |
| 行程编辑 | 拖拽排序、替换地点、跨天调换、改开始时间、改交通方式、跨天移动留空位（可补可删） |
| AI 改行程 | 行程编辑智能体：工具白名单 move_day / move_time / replace / insert / delete / search，最多 3 步；不能改预算、人数、天数、重新生成；越权直接拒绝 |
| 偏好与反馈 | 六维偏好 + 忌口存后端，本次输入优先；「不感兴趣」降权；顶栏/设置/行程页反馈与 1—10 评分，导出手册后自动弹评分 |
| 多人同行 | 一个人录完所有成员的口味/运动量/想看/忌口，按「节奏取最慢、忌口取并集、口味取多数」合并 |
| 行程手册 | 每天一页 + 当天路线图，可打印 A4 / 存 PDF / 导出 2× 高清长图 |
| 预算核算 | 按人数计价：门票餐饮 × 人、住宿 × ⌈人/2⌉ 间、打车 × ⌈人/4⌉ 车 |

## 二、目录结构

```
phase1/（05 提交包内为 src/）
├── server/                   后端
│   ├── main.py               路由入口（含错误契约、同行组、偏好、地图配置、反馈数据）
│   ├── service.py            生成链路 / 编辑 / 智能体指令 / 地图 / 路线 / 保存
│   ├── spec.py               规格化输出（预算、天气、交通、贴士、决策轨迹）
│   ├── groups.py             同行组合并与组码
│   ├── errors.py             统一错误码表（message/hint/field/retryable）
│   ├── db.py                 SQLite（trips / items / profile / groups / poi / dislikes）
│   ├── images.py             本地图片表读取（server/seed/poi_images.csv）
│   ├── amap.py               高德 Web 服务（搜索 / 路线 / 取图）
│   ├── seed_demo.py          启动时预置 2 条示例行程
│   ├── agents/               分工模块：parse / plan / validate / budget / tips / command / trip_agent
│   └── seed/
│       ├── poi_curated.csv   地点库（857 条，49 城）
│       ├── poi_images.csv     本地图片表（855 条，全部 /img/poi/*.webp）
│       └── single_travel_national.csv  队友提供的全国景点原表（167 条）
├── web/                      前端（原生 HTML + ES 模块，无打包）
│   ├── index.html            官网首页
│   ├── app.html              工作台（单人 / 多人）
│   ├── plan.html             行程详情（时间轴 + 地图 + 预算）
│   ├── handbook.html         行程手册（打印用）
│   ├── saved.html            我的行程
│   ├── img/poi/              855 张本地实景缩略图（WebP）
│   └── css/ js/
├── scripts/                  自检与数据脚本
└── requirements.txt
```

## 三、本地运行

环境：**Python 3.12**（Windows / macOS / Linux 均可）

```powershell
# 在 phase1\（05 提交包内是 src\）目录里
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt

# 启动（有 .env 会自动读）
.venv\Scripts\python.exe -m uvicorn server.main:app --host 127.0.0.1 --port 8001
```

打开 http://127.0.0.1:8001 ；接口文档 http://127.0.0.1:8001/docs 。
Windows 也可以直接双击 `start_phase1.bat`。

> 没有 Key 也能跑：不配 `LLM_API_KEY` 时自动走本地规则排程；地点库与图片都在仓库里，离线可用（只少实时天气与真实路网）。

## 四、环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `LLM_API_KEY` | 否 | DeepSeek Key，没有就走本地规则 |
| `LLM_BASE_URL` / `LLM_MODEL` | 否 | 默认 `https://api.deepseek.com/v1` / `deepseek-chat` |
| `AMAP_KEY` | 否 | 高德 Web 服务 Key（联网地点 + 静态图 + 路径规划 + 取图） |
| `AMAP_JS_KEY` / `AMAP_JS_SECRET` | 否 | 高德 JS API（可缩放交互地图），需配域名白名单 |
| `QWEATHER_KEY` / `QWEATHER_HOST` | 否 | 和风天气，没有就用模板天气 |
| `MOCK_MODE` | 否 | `auto`（默认）/ `1` 强制本地 |

### 4.1 用到了哪些第三方 API

| 服务 | 具体接口 | 用途 | 触发位置 |
|---|---|---|---|
| **DeepSeek** | `POST https://api.deepseek.com/v1/chat/completions` | 需求解析、地点提议、贴士文案、一句话改写指令（智能体） | `server/llm.py`（`agents/parse.py`、`propose.py`、`tips.py`、`command.py`、`trip_agent.py` 调用） |
| **高德 · Web 服务** | `GET /v3/place/text` | 地点搜索（补数据、候选搜索、实景图） | `server/amap.py` |
| | `GET /v3/staticmap` | 静态地图（JS 地图不可用时的降级图、手册底图） | `server/amap.py`、`server/spec.py` |
| | `GET /v3/direction/walking`、`/v3/direction/driving` | 真实路线折线（步行 / 驾车） | `server/amap.py` `direction()` |
| | `GET /v3/direction/transit/integrated`、`/v4/direction/bicycling` | 公交地铁 / 骑行路线 | `server/amap.py` |
| **高德 · JS API** | `https://webapi.amap.com/maps?v=2.0&key=…` | 页面里可缩放拖动的交互地图 | `web/js/map.js`（key 由后端下发，不在前端硬编码） |
| **和风天气** | `GET <host>/v7/weather/7d` | 行程当天的真实天气 | `server/agents/qweather.py` |
| | `GET <host>/geo/v2/city/lookup` | 城市名 → 城市 ID | 同上 |

> 高德「Web 服务」Key 和「Web 端(JS API)」Key 是**两类不同的 Key**，不能混用。

### 4.2 Key 写在哪

**本地开发**：复制模板，填 `phase1/.env`（05 提交包里没有真实 Key，需要自己建）

```powershell
copy .env.example .env      # 然后编辑 .env
```

`.env` 内容（只填有的，没有就留空）：

```ini
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=sk-你的DeepSeekKey
LLM_MODEL=deepseek-chat
MOCK_MODE=auto

AMAP_KEY=你的高德Web服务Key
AMAP_JS_KEY=你的高德JSAPI_Key
AMAP_JS_SECRET=你的高德安全密钥

QWEATHER_KEY=你的和风Key
QWEATHER_HOST=你的专属host.re.qweatherapi.com
```

代码在哪读这些值：**`server/config.py`**（`load_dotenv(ROOT/".env")` + `os.getenv`）。只有这一个入口。

**线上（Render）**：在服务的 **Environment** 里加同名变量，`render.yaml` 已用 `sync: false` 声明。

### 4.3 没有 Key 会怎样（都能跑）

| 缺哪个 | 降级表现 |
|---|---|
| `LLM_API_KEY` | 走本地规则排程（`MOCK_MODE=auto`），行程仍能生成，文案略简单 |
| `AMAP_KEY` | 用内置 857 条地点库 + 855 张本地图；地图与真实路线不可用（`/api/map` 返回 `NO_AMAP_KEY`） |
| `AMAP_JS_KEY` | 退回静态地图或本地矢量沙盘，地图不可拖动缩放 |
| `QWEATHER_KEY` | 用模板天气，接口里 `source=template` |

> 密钥安全：`.env` 在 `.gitignore` 里，从未提交；第 05 项提交包里也已排除 `.env` 与数据库文件。

看当前装了哪些能力：

```
GET /api/health
→ {"poi":857, "keys":{"llm":true,"amap":true,"qweather":true,"amap_js":true}, "commit":"..."}
```

## 五、主要操作步骤

1. **打开首页** `/` → 选「单人出行」或「多人同游」
2. **单人**：输入「去杭州两天，两个人，预算 2000」→ 点「生成行程」
   - 信息不全时会反问（人数、天数必填）
   - 预算不够会给出「加预算 / 减天数 / 换目的地」的建议，也可强制生成
3. **多人**：选城市、填天数与全组预算 → 每人填口味/运动量/想看/忌口 →「生成大家的行程」
4. **行程页**：左侧时间轴，右侧地图；可拖拽排序、换地点、改交通方式、改时间
   - 卡片左侧有实景缩略图与编号配色（景点绿 / 餐饮橙 / 住宿紫）
   - 「编辑」里可跨天移动，原位置会留空位（点「＋」按同类型补一个，点「×」去掉）
   - 「展开思路」可看智能体的决策轨迹
5. **AI 改行程**：右下角「AI 改行程」，例如「把文殊院挪到第 2 天」「把下午的景点换成宽窄巷子」
   - 只能移动、搜索、替换、删除，不能改预算/人数/天数/重新生成
6. **手册页**：右上「导出高清长图」或「打印 / 存为 PDF」（打印选 100% 比例）；导出后自动弹 1—10 评分
7. **偏好与反馈**：`/app.html#prefs` 或 设置 →「我的偏好」；顶栏「问题反馈」/ 设置 →「反馈与评分」
8. **不感兴趣**：卡片展开「编辑」里有「不感兴趣」，后续生成不再推荐该地点

## 六、自检脚本

```powershell
.venv\Scripts\python.exe scripts\check_spec.py       # 规格自检
.venv\Scripts\python.exe scripts\check_contract.py   # 前后端契约自检（24 项）
.venv\Scripts\python.exe scripts\check_poi_columns.py  # 数据列检查
```

两个主自检都通过再提交，团队约定。

## 七、数据维护

地点库是 `server/seed/poi_curated.csv`（857 条、49 城），启动时按文件指纹重新灌库。

| 脚本 | 用途 |
|---|---|
| `scripts/merge_national.py` | 并入队友的全国景点表（新城市景点 + 高德补餐饮/住宿） |
| `scripts/merge_national2.py` | 补 7 个高德没匹配到的景点（别名 / 人工坐标） |
| `scripts/rebalance_hotels.py` | 新城市住宿按离景点最近重选 |
| `scripts/fill_missing_images.py` | 缺图景点用高德别名补图 |
| `scripts/download_poi_images.py` | 外链图片下载为 240px WebP，写到 `web/img/poi/` |
| `scripts/import_images_docx.py` | 解析队友的图片链接 docx |
| `scripts/import_jd_docx.py` | 把景点.docx 的门票/时间/标签/备注并入主库 |
| `scripts/warm_poi_images.py` | 批量取图（断点续跑） |
| `scripts/enrich_poi.py` / `enrich_poi2.py` / `enrich_hotel.py` | 高德补点评/评分/住宿 |
| `scripts/dedupe_poi.py` / `clean_hotel.py` | 去重与清洗 |
| `scripts/import_poi_docx.py` / `merge_poi_docx.py` | 早期 poi.docx 解析与合并 |

图片：`server/seed/poi_images.csv` 记录 城市 + 名称 → 本地路径 `/img/poi/xxx.webp`；接口 `/api/poi/photo` 依次查 本地表 → 库缓存 → 高德 API。

## 八、部署（Render）

仓库根目录 `render.yaml` 已声明：`rootDir: phase1`、`pip install -r requirements.txt`、`uvicorn server.main:app --port $PORT`。

> **注意**：免费实例的构建缓存偶尔不更新。改了代码后如果线上没变化，用 **Manual Deploy → Clear build cache & deploy**，并核对 `GET /api/health` 的 `commit` 字段。

## 九、已知限制

| 限制 | 说明 |
|---|---|
| 数据规模 | 49 城、857 条地点（167 个景点 + 餐饮/住宿由高德补全）；部分小城景点只有 1—3 个，行程天数多时会出现景点不足（页面会标注） |
| 数据质量 | 新增 41 个城市的餐饮/住宿为高德自动筛选（评分 ≥ 4.2），不如 8 个核心城市精细 |
| 图片 | 景点全部有图（本地 240px WebP）；7 个餐饮/住宿高德本身无图，前端自动隐藏图片位 |
| 天气 | 和风免费版约 7 天预报，超出回退模板天气（`source=template`） |
| 交通费用 | 按距离与方式估算，非实时票价 |
| 住宿价格 | 高德多数不给报价，按档次估价并标注 |
| 多人 | 成员建议 ≤ 6 人；未做个人预算分摊 |
| 部署 | Render 免费版 15 分钟无访问会休眠，每次部署清空 SQLite（启动会补 2 条示例行程） |

## 十、团队分工

| 成员 | 负责 |
|---|---|
| 郭博参 | 产品设计：页面结构、规则说明、手册版式 |
| 张兆伟 | 前端：官网、工作台、行程页、手册视觉与交互、反馈组件 |
| 马佳杰 | 测试与验收：走查记录、问题跟踪、景点数据整理 |
| 夏镇宽 | 技术开发：后端六个模块 + 行程编辑智能体、数据与图片库、部署、接口契约 |
