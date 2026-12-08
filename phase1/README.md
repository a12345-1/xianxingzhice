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
| 时段配额 | 上午固定 1 个景点，下午 + 晚间合计 1—2 个；餐饮不占名额；违规自动回炉重排 |
| 餐饮规则 | 午饭 11:30—14:00、晚饭 17:30—20:00、夜市只排 19:00 以后 |
| 住宿规则 | 按晚补齐（3 天 2 晚就有 2 晚住宿）、离市区 35 公里内、无报价时按档次估价 |
| 出行地图 | 高德 JS 地图，只显示当天点位 + 真实道路折线；点标记看详情；切天自动飞行 |
| 行程编辑 | 拖拽排序、替换地点、跨天调换、改开始时间、改交通方式（步行/骑行/公交/地铁/打车/自驾） |
| 多人同行 | 一个人录完所有成员的口味/运动量/想看/忌口，按「节奏取最慢、忌口取并集、口味取多数」合并 |
| 偏好记忆 | 六维偏好 + 忌口存后端，生成时自动套用；可关闭、可清空；能从历史行程推断 |
| 行程手册 | 每天一页 + 当天路线图，可打印 A4 / 存 PDF / 导出 2× 高清长图 |
| 预算核算 | 按人数计价：门票餐饮 × 人、住宿 × ⌈人/2⌉ 间、打车 × ⌈人/4⌉ 车 |

## 二、目录结构

```
phase1/
├── server/                   后端
│   ├── main.py               路由入口（含错误契约、同行组、偏好、地图配置）
│   ├── service.py            生成链路 / 编辑 / 地图 / 路线 / 保存
│   ├── spec.py               规格化输出（预算、天气、交通、贴士）
│   ├── groups.py             同行组合并与组码
│   ├── errors.py             统一错误码表（message/hint/field/retryable）
│   ├── db.py                 SQLite（trips / items / profile / groups / poi）
│   ├── seed_demo.py          启动时预置 2 条示例行程
│   ├── agents/               六个分工模块：parse / plan / validate / budget / tips / command
│   └── seed/poi_curated.csv  地点库（370 条，8 城）
├── web/                      前端（原生 HTML + ES 模块，无打包）
│   ├── index.html            官网首页
│   ├── app.html              工作台（单人 / 多人）
│   ├── plan.html             行程详情（时间轴 + 地图 + 预算）
│   ├── handbook.html         行程手册（打印用）
│   ├── saved.html            我的行程
│   └── css/ js/
├── scripts/                  自检与数据脚本
└── requirements.txt
```

## 三、本地运行

环境：**Python 3.12**（Windows / macOS / Linux 均可）

```powershell
cd cxcy\phase1

# 1. 建虚拟环境并装依赖
python -m venv ..\.venv
..\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 2. 启动（有 .env 会自动读）
..\.venv\Scripts\python.exe -m uvicorn server.main:app --host 127.0.0.1 --port 8001
```

打开 http://127.0.0.1:8001 ；接口文档 http://127.0.0.1:8001/docs 。

> 没有 Key 也能跑：不配 `LLM_API_KEY` 时自动走本地规则排程，只是没有真实天气和联网地点。

## 四、环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `LLM_API_KEY` | 否 | DeepSeek Key，没有就走本地规则 |
| `LLM_BASE_URL` / `LLM_MODEL` | 否 | 默认 `https://api.deepseek.com/v1` / `deepseek-chat` |
| `AMAP_KEY` | 否 | 高德 Web 服务 Key（联网地点 + 静态图 + 路径规划） |
| `AMAP_JS_KEY` / `AMAP_JS_SECRET` | 否 | 高德 JS API（可缩放交互地图），需配域名白名单 |
| `QWEATHER_KEY` / `QWEATHER_HOST` | 否 | 和风天气，没有就用模板天气 |
| `MOCK_MODE` | 否 | `auto`（默认）/ `1` 强制本地 |

### 4.1 用到了哪些第三方 API

| 服务 | 具体接口 | 用途 | 触发位置 |
|---|---|---|---|
| **DeepSeek** | `POST https://api.deepseek.com/v1/chat/completions` | 需求解析、地点提议、贴士文案、一句话改写指令 | `server/llm.py`（`agents/parse.py`、`propose.py`、`tips.py`、`command.py` 调用） |
| **高德 · Web 服务** | `GET /v3/place/text` | 地点搜索（补数据、替换弹窗的候选搜索） | `server/amap.py` |
| | `GET /v3/staticmap` | 静态地图（JS 地图不可用时的降级图、手册底图） | `server/amap.py`、`server/spec.py` |
| | `GET /v3/direction/walking`、`/v3/direction/driving` | 真实路线折线（步行 / 驾车） | `server/amap.py` `direction()` |
| | `GET /v3/direction/transit/integrated`、`/v4/direction/bicycling` | 公交地铁 / 骑行路线 | `server/amap.py` |
| **高德 · JS API** | `https://webapi.amap.com/maps?v=2.0&key=…` | 页面里可缩放拖动的交互地图 | `web/js/map.js`（key 由后端下发，不在前端硬编码） |
| **和风天气** | `GET <host>/v7/weather/7d` | 行程当天的真实天气 | `server/agents/qweather.py` |
| | `GET <host>/geo/v2/city/lookup`（老账号 `geoapi.qweather.com/v2/city/lookup`） | 城市名 → 城市 ID | 同上 |

> 高德「Web 服务」Key 和「Web 端(JS API)」Key 是**两类不同的 Key**，不能混用：
> 前者给后端调接口，后者给浏览器加载地图，且必须配安全密钥与域名白名单。

### 4.2 Key 写在哪

**本地开发**：复制模板，填 `phase1/.env`

```powershell
cd cxcy\phase1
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

代码在哪读这些值：**`server/config.py`**（`load_dotenv(ROOT/".env")` + `os.getenv`）。只有这一个入口，改 Key 不用动别处。

**线上（Render）**：在服务的 **Environment** 里加同名变量，`render.yaml` 已用 `sync: false` 声明这些变量，值不会进仓库。

### 4.3 没有 Key 会怎样（都能跑）

| 缺哪个 | 降级表现 |
|---|---|
| `LLM_API_KEY` | 走本地规则排程（`MOCK_MODE=auto`），行程仍能生成，文案略简单 |
| `AMAP_KEY` | 用内置 370 条地点库；地图与真实路线不可用（`/api/map` 返回 `NO_AMAP_KEY`） |
| `AMAP_JS_KEY` | 退回静态地图图片，地图不可拖动缩放 |
| `QWEATHER_KEY` | 用模板天气，接口里 `source=template` |

> 密钥安全：`.env` 在 `.gitignore` 里，从未提交；第 05 项提交包里也已排除 `.env` 与数据库文件。

看当前装了哪些能力：

```
GET /api/health
→ {"poi":370, "keys":{"llm":true,"amap":true,"qweather":true,"amap_js":true}, "commit":"..."}
```

## 五、主要操作步骤

1. **打开首页** `/` → 选「单人出行」或「多人同游」
2. **单人**：输入「去杭州两天，两个人，预算 2000」→ 点「生成行程」
   - 信息不全时会反问（人数、天数必填）
   - 预算不够会给出「加预算 / 减天数 / 换目的地」的建议，也可强制生成
3. **多人**：选城市、填天数与全组预算 → 每人填口味/运动量/想看/忌口 →「生成大家的行程」
4. **行程页**：左侧时间轴，右侧地图；可拖拽排序、换地点、改交通方式、改时间
5. **手册页**：右上「导出高清长图」或「打印 / 存为 PDF」（打印选 100% 比例）
6. **偏好**：`/app.html#prefs` 或 设置 →「我的偏好」

## 六、自检脚本

```powershell
..\.venv\Scripts\python.exe scripts\check_spec.py       # 规格自检
..\.venv\Scripts\python.exe scripts\check_contract.py   # 前后端契约自检（24 项）
```

两个都通过再提交，团队约定。

## 七、数据维护

地点库是 `server/seed/poi_curated.csv`，启动时按文件哈希重新灌库。

| 脚本 | 用途 |
|---|---|
| `scripts/enrich_poi.py` | 用高德补景点/餐饮（评分 ≥ 4.2） |
| `scripts/enrich_poi2.py` | 二轮扩充（评分 ≥ 4.5，关键词更宽） |
| `scripts/enrich_hotel.py` | 补住宿（排除公寓/求职/远郊） |
| `scripts/dedupe_poi.py` | 去重（几乎同名的合并） |
| `scripts/clean_hotel.py` | 清住宿脏数据 |
| `scripts/import_poi_docx.py` | 从 `poi.docx` 解析备用点位 |
| `scripts/merge_poi_docx.py` | 把解析结果合并进主库 |

## 八、部署（Render）

仓库根目录 `render.yaml` 已声明：`rootDir: phase1`、`pip install -r requirements.txt`、`uvicorn server.main:app --port $PORT`。

> **注意**：免费实例的构建缓存偶尔不更新。改了代码后如果线上没变化，用 **Manual Deploy → Clear build cache & deploy**，并核对 `GET /api/health` 的 `commit` 字段。

## 九、已知限制

| 限制 | 说明 |
|---|---|
| 数据规模 | 8 城、370 条地点；单城支持 3—4 天，更多天会出现景点不足（页面会标注） |
| 天气 | 和风免费版约 7 天预报，超出回退模板天气（`source=template`） |
| 交通费用 | 按距离与方式估算，非实时票价 |
| 住宿价格 | 高德多数不给报价，按档次估价并标注 |
| 多人 | 成员建议 ≤ 6 人；未做个人预算分摊 |
| 部署 | Render 免费版 15 分钟无访问会休眠，每次部署清空 SQLite（启动会补 2 条示例行程） |

## 十、团队分工

| 成员 | 负责 |
|---|---|
| 郭博参 | 产品设计：页面结构、规则说明、手册版式 |
| 张兆伟 | 前端：官网、工作台、行程页、手册视觉与交互 |
| 马佳杰 | 测试与验收：走查记录、问题跟踪 |
| 夏镇宽 | 技术开发：后端六个模块、数据、部署、接口契约 |
