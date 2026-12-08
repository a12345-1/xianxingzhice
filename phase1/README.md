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
