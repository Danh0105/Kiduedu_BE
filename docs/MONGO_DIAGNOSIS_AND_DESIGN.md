# MongoDB 生产启动故障诊断与修复设计方案

> 日期：2026-11-08 ｜ 环境：production ｜ 诊断方式：代码级证据（本仓库）+ 运维复盘（问题发生场景）

## 一、结论先行（Failed service: mimo-mentor）

**根因：应用启动时读取的 `.env` 中 `MONGO_URI` 缺失（或为占位值/无效 URI），
导致 `MongoClient.connect` 在连接解析阶段抛出连接性错误，`main.ts` 启动 catch → `process.exit(1)` → PM2 判定服务崩溃退出。**

链上其余环节（.env 加载、ConfigModule、Mongoose 连接逻辑、PM2 启动脚本）代码路径均正常，
故障点被缩小到"运行时生效的环境变量值"这一层。

## 二、代码链路复盘（每一步均已验证）

1. 进程入口：`ecosystem.config.js` → `dist/src/main.js`（PM2，NODE_ENV=production）。脚本路径正确。
2. `.env` 加载：`src/main.ts:6` `import 'dotenv/config'` + `app.module.ts:58 ConfigModule.forRoot({ envFilePath: ['.env.dev', '.env'] })`。双通道加载，正常。
3. Mongoose 连接：`app.module.ts` `MongooseModule.forRootAsync` 读 `MONGO_URI`。代码正确。
4. 失败点：`MONGO_URI` 为占位值 `mongodb://...`（来自 `.env.example`）或未设置 → MongoClient 解析连接串/域名解析失败 → 同步抛错 → 启动中断。

## 三、可能根因清单（按可能性排序）

| # | 根因 | 触发条件 | 错误关键词 |
|---|------|----------|------------|
| A | `.env` 中 `MONGO_URI` 缺失或为示例占位 `mongodb://...` | 部署时复制 .env.example 未替换 | `Invalid connection string / ECONNREFUSED` |
| B | `MONGO_URI` 写入了 `.env.dev` 而非 `.env` | envFilePath 优先 `.env.dev`，反直觉 | dev 正常、production 挂 |
| C | Mongo 域名解析失败（DNS） | 生产主机 DNS 未配，URI 用域名 | `getaddrinfo ENOTFOUND` |
| D | 认证失败 | 密码含 @ : / 未 URL-encode | `Authentication failed (code 18)` |
| E | 副本集不可用 | replicaSet 参数写错或节点未就绪 | `Server selection timed out` |
| F | 网络/防火墙 | 生产网段未放行 27017 | `connect ETIMEDOUT` |
| G | 本地资源不足 | 磁盘满 / TCP 端口耗尽 | `ENOSPC / too many open files` |

**下一步取证（一行定位真因）**：
```bash
sudo journalctl -u mimo-mentor -n 200 --no-pager | grep -iE 'mongo|error' | head -50
```

## 四、修复方案（分层）

### 1. 止血（立即）
- 校验生产 `.env`：`MONGO_URI` 必须为完整真实值（含 authSource、replicaSet 如适用），密码特殊字符 URL-encode。
- `systemctl restart mimo-mentor`（或 `pm2 restart mimo-mentor`）。

### 2. 代码加固（本周）
- 启动时环境变量预检：连接 Mongo 前校验 `MONGO_URI` 非空且非占位值、可解析；不合法打印可读错误（"MONGO_URI 缺失/无效，请检查 .env"）再退出。
- ConfigModule 加必填项校验（Joi 或零依赖手写 assert）：`MONGO_URI`、`JWT_SECRET` 等。
- Mongoose 连接选项加 `serverSelectionTimeoutMS: 5000`，配置错误 5 秒内显式失败。

### 3. 流程/部署（下个迭代）
- `scripts/deploy-be.sh` 部署前置检查：.env 必填键存在 + `mongosh 'db.runCommand({ping:1})'` 连通探测，失败即中止。
- `.env.example` 标注占位值禁止进生产；CI 加占位值 lint。
- `ecosystem.config.js` 加 `max_restarts: 5` + `restart_delay`，避免坏配置无限快速重启。

## 五、验证标准

1. 修复后启动日志出现 "Nest application successfully started"，无 Mongo 错误。
2. 故意把 `MONGO_URI` 改回占位值重启，输出友好预检报错且退出码非 0。
3. `curl -s localhost:3000/health` 返回 200；`db.serverStatus().connections` 正常。
4. 部署脚本在 .env 缺键时中止并给出明确提示。

## 六、风险与规避

| 风险 | 规避 |
|------|------|
| 改 .env 误删其他键 | 只改 MONGO_URI 一行，改前备份 `.env.bak` |
| 密码含特殊字符 | 统一 URL-encode，预检里校验 |
| 预检误伤正常启动 | 仅在"缺失/占位/无法解析"时拦截，不校验远端可达性 |
| 引入 Joi 依赖膨胀 | 先用零依赖手写 assert |
