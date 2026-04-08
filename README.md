# FactoryBI — 工厂设备状态监控 BI 系统

实时监控工厂设备运行状态，按岛屿（产线/工位组）分组展示设备运行、待机、报警情况，提供 OEE 趋势、工单统计、参数趋势等 BI 分析能力。

## 技术栈

| 层级 | 技术 |
|------|------|
| **后端** | Python 3.12 · FastAPI · aioodbc · SQL Server |
| **前端** | React 18 · TypeScript · Vite · TanStack React Query · Zustand |
| **数据库** | Microsoft SQL Server（QDAS_DATA） |

## 项目结构

```
├── factory-bi-api/          # 后端 API 服务
│   ├── app/
│   │   ├── main.py          # FastAPI 入口，路由注册、CORS、生命周期
│   │   ├── config.py        # 配置管理（数据库连接、环境变量）
│   │   ├── database.py      # 异步连接池（aioodbc），支持热重载
│   │   ├── models/          # Pydantic 数据模型
│   │   │   ├── device.py    # 设备、时间线、参数、KPI 模型
│   │   │   ├── production.py # 生产计划模型
│   │   │   ├── settings.py  # 系统配置模型
│   │   │   └── machine_catalog.py
│   │   ├── routers/         # API 路由
│   │   │   ├── devices.py   # /api/devices — 设备查询、时间线、参数趋势、OEE
│   │   │   ├── islands.py   # /api/islands — 岛屿分组查询
│   │   │   ├── stats.py     # /api/stats  — 总览统计、KPI 聚合
│   │   │   ├── settings.py  # /api/settings — 系统配置管理
│   │   │   ├── production.py # /api/production — 生产计划
│   │   │   └── machine_catalog.py
│   │   ├── services/        # 业务逻辑层
│   │   │   ├── device_service.py      # 核心服务：设备状态、时间线、OEE 计算
│   │   │   ├── production_service.py  # 生产计划服务
│   │   │   ├── settings_service.py    # 系统配置服务
│   │   │   └── machine_catalog_service.py
│   │   └── utils/           # 工具函数
│   ├── requirements.txt
│   ├── start.ps1 / start.sh # 启动脚本
│   └── Dockerfile
│
├── factory-bi-web/          # 前端 Web 应用
│   ├── src/
│   │   ├── App.tsx          # 应用入口，路由切换、工作时间同步、全屏控制
│   │   ├── main.tsx         # React 挂载点
│   │   ├── components/      # UI 组件
│   │   │   ├── MonitorDashboard.tsx  # 新版监控面板（深/浅色主题）
│   │   │   ├── IslandsPage.tsx       # 经典视图（卡片/表格）
│   │   │   ├── SettingsPage.tsx      # 系统配置页面
│   │   │   ├── DeviceCard.tsx / DeviceCardV2.tsx / DeviceRowItem.tsx
│   │   │   ├── DeviceStatusModal.tsx # 设备详情弹窗
│   │   │   ├── IslandConfiguration.tsx / IslandEditor.tsx
│   │   │   └── ...
│   │   ├── hooks/useDevices.ts   # React Query 数据请求 hooks
│   │   ├── services/api.ts      # Axios API 客户端
│   │   ├── store/useStore.ts    # Zustand 全局状态管理
│   │   ├── types/index.ts       # TypeScript 类型定义
│   │   ├── utils/island.ts      # 岛屿分组工具
│   │   └── styles/              # CSS 样式
│   ├── package.json
│   ├── vite.config.ts
│   └── tsconfig.json
│
└── README.md
```

## 核心功能

- **设备实时监控**：四种状态（运行 running / 待机 waiting / 报警 alarm / 无数据 no_data）
- **岛屿分组管理**：设备按产线/工位组分组，支持排序、启停、增删改
- **双视图模式**：经典视图（卡片/表格）+ 新版监控面板（支持深浅色主题、全屏轮播）
- **工作时间窗口**：根据配置的上下班时间自动管理数据查询范围和自动刷新
- **OEE 趋势分析**：设备 OEE 历史趋势展示
- **工单统计**：按设备统计工单完成情况
- **参数趋势**：设备参数实时趋势图（含上下限、合格率）
- **状态时间线**：设备状态历史时间线可视化
- **运行状态分布日历**：多设备多日期状态热力图
- **生产计划管理**：按岛屿按日管理计划产量
- **数据库热切换**：支持运行时更换数据库连接，无需重启

## 快速开始

### 后端

```bash
cd factory-bi-api

# 创建虚拟环境
python -m venv .venv
.venv\Scripts\activate        # Windows
# source .venv/bin/activate   # Linux/macOS

# 安装依赖
pip install -r requirements.txt

# 配置数据库（创建 App_Data/database.json）
mkdir App_Data
echo '{"Server":"localhost","Database":"QDAS_DATA","TrustedConnection":true}' > App_Data/database.json

# 启动
uvicorn app.main:app --host 0.0.0.0 --port 5000 --reload
```

### 前端

```bash
cd factory-bi-web

# 安装依赖
npm install

# 开发模式
npm run dev

# 构建生产版本
npm run build
```

### 部署

构建后的前端静态文件放入后端的 `wwwroot/` 目录，FastAPI 会自动挂载并提供服务。

## API 概览

| 端点 | 说明 |
|------|------|
| `GET /api/health` | 健康检查 |
| `GET /api/devices` | 查询设备列表（支持筛选） |
| `GET /api/devices/{id}/timeline` | 设备状态时间线 |
| `GET /api/devices/{id}/params/{name}/trend` | 参数趋势数据 |
| `GET /api/devices/{id}/oee-trend` | OEE 历史趋势 |
| `GET /api/devices/status-calendar` | 状态分布日历 |
| `GET /api/stats/overview` | 总览统计 KPI |
| `GET /api/islands` | 岛屿列表 |
| `GET/PUT /api/settings/worktime` | 工作时间配置 |
| `GET/PUT/POST/DELETE /api/settings/islands` | 岛屿配置管理 |
| `GET/POST /api/production` | 生产计划管理 |

## 环境要求

- Python ≥ 3.12
- Node.js ≥ 18
- SQL Server + ODBC Driver 17 for SQL Server
- Windows / Linux
