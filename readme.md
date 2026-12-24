# CodePilot

**中文 | [English](readme.en.md)**

面向 C 语言初学者的编程助教。学生用自然语言描述卡住的地方，系统按入口给出**结构化、篇幅克制、带追问**的回答，并把每一次交互落库，用于后续分析。

它不是"代码生成器"：刻意不直接给完整可运行程序，而是给位置、思路、片段和方向，让学生自己动手补完。

---

## 1. 三个入口

界面上是三个并列入口，对应学生三种不同的卡点。

| 入口 | 学生什么状态 | 输入 | 输出 |
| --- | --- | --- | --- |
| **概念问答** | 某个知识点没弄懂 | 一句自然语言问题 | 一段解释 + 一个生活化类比 + 片段代码 |
| **代码理解** | 有代码，但读不懂 | 一段 C 代码 + 想问的点 | 整体说明 + 分块讲解 + 该行为什么这么写 + 逐行注释 |
| **错误诊断** | 代码能跑但结果不对 / 直接崩溃 | 一段 C 代码 + 现象描述 | 可能的问题位置 + 错误类型 + 修正方向（不给改好的完整代码） |

三个入口的回答都支持**卡内追问**：追问与主问题收在同一个折叠窗口里，只有顶部重新提问才会开新一轮。

### 交互与历史

- 生成过程中可以点「停止生成」（会中止后端模型请求）；失败或停止的那一轮可以点「重试一下」，用同样的提问和代码重新发起
- 代码卡片、伪代码卡片、提问时的代码都支持一键**复制**；代码理解 / 错误诊断里的「用法小样例」可以直接**填入编辑器**
- 代码编辑使用按需加载的轻量 **CodeMirror**（C 语法高亮、行号、括号匹配），首屏不加载编辑器包
- 历史记录支持**关键词搜索**（问题、回答、代码、逐行说明都能命中）、**加载更早的记录**（游标分页）、每轮**导出 Markdown**、每轮**删除**（连同该轮追问）
- 管理员或教师登录后右上角进入**教学看板**（`/dashboard`）：`/dashboard` 左侧功能列按「总览 / 教学分析 / 预警 / 教学报告 / 系统设置」分组，点击即切换右侧单面板（默认总览聚合 KPI、使用趋势、活跃用户与回答类型分布、高分与低分回答与高频提问知识点、敏感提问预警，管理员另见教师与班级；面板配置集中在 `dashboard-nav.ts`，便于扩展；班级管理与教师与班级仅管理员可见）。各面板包括活跃用户、回答类型分布、**高分与低分回答**（4–5 星与 1–2 星各展示最多 3 条，可按时间范围与班级筛选、一键导出全部）、**高频提问知识点**（默认最近 7 天，可切每月或自选起止日期，也可按班级筛选；AI 清洗学生提问后提炼知识点，通常 3 个左右、随数据浮动，不展示原提问）、敏感提问预警处理与 CSV 导出；管理员还可在「系统设置」里管理班级（新建 / 改名 / 删除）并给教师账号分配任课班级。看板还提供按天使用趋势（含较上期对比）、学生明细下钻、一键生成教学周报（可视化精选预览 + 完整 Markdown 导出）、高频知识点编辑（重命名 / 置顶 / 删除 / 合并 / 手动添加）、预警级别筛选与按类型统计、高分低分回答的回复正文展示与教师批注
- 右上角有**退出登录**：清掉本地登录态、断开 socket 并回到登录页，服务端同时注销该设备的刷新令牌
- 键盘可达（Enter / 空格可展开轮次、切换入口、填写推荐追问，星级评分是按钮）并做了移动端响应式适配

### 账号与角色（学生 / 教师 / 管理员）

- 登录 / 注册页顶部可切换**学生**或**教师**入口；入口与账号角色不匹配时不会登录成功，会提示切到正确的入口（`RoleMismatch`），且校验放在密码通过之后，避免向猜密码的人暴露角色
- 学生注册需选择**班级**：下拉列出已有班级（由管理员「系统设置 → 班级管理」面板维护或学生注册自动建档），也可选「其他班级」手动填写（必填，最多 50 字）；教师注册不填班级，初始没有任课班级，由管理员在「系统设置 → 教师与班级」面板里分配（可分配多个，逗号 / 分号 / 换行分隔，最多 20 个）
- **个人大模型 API Key**：教师与管理员可在「系统设置 → 个人大模型 API Key」面板配置自己的 DeepSeek Key（AES-256-GCM 加密存储、只回显掩码、支持连通性测试与清除），其发起的生成与知识点提炼优先使用个人 Key，否则回退平台 Key
- **学生端**：工作区左侧有「我的学习档案」（累计回答、活跃天数、评分、常问类型与最近 7 天趋势）与「我的收藏」（回答下方 ☆ 收藏）；输入问题时对过短、偏题或敏感内容给出温和提示（不阻止提交）
- 看板数据按角色收窄：管理员默认看全校，可切换某个班级；教师只能看到自己被分配班级的学生数据（活跃用户、类型分布、高分/低分回答、高频提问知识点、敏感预警），请求未分配的班级会被直接拒绝（403）
- 管理员账号不开放自助注册（注册接口只接受 `student` / `teacher`）：先注册一个学生或教师账号，再在库里把它的 `role` 改成 `admin`（或由已有管理员调用 `POST /api/admin/update-user-role` 提升）
- 老的 `user` 角色继续可用：登录时视为学生入口，看板统计里按学生口径处理

### 界面语言（中文 / English）

登录页和登录后的主界面都带 `中文 | EN` 切换，两处共用同一个状态：

- 选择存在 `localStorage` 的 `codepilot-lang` 里，刷新、重新登录都保持；第一次进入按浏览器语言判断（`zh` 开头用中文，其余用英文）
- 切换会同时改变**界面文案**和**模型输出语言**：前端在 `codex` 事件里带 `lang`，服务端据此选择中文或英文的规则、示例与推荐追问，英文界面看到的正文、分段小标题、错误徽章、代码注释、追问都是英文
- 标记（`[answer]:`、`[section]:`、`[STOP-…-STOP]` 等）在任何语言下都不变，解析器和前端渲染不受影响
- 落库的 `alerts` 归类说明仍用中文写入，方便教师阅读；学生自己的提问原话按原样保存，不翻译

---

## 2. 一条回答长什么样

回答不是一段纯文本，而是按固定结构渲染：

- **正文**：约 150–280 个汉字，按问题难度浮动，口语化，少术语
- **分段**：`问题一 · 第 7 行` 这类小标题，配错误类型徽章（如"运行时错误 · 未定义行为"）
- **补充说明**：概念问答叫「举个例子」，代码理解叫「顺带一提」，错误诊断叫「再深一层」——固定补一个相关知识点，帮学生把概念连起来
- **代码**：只读语法高亮（关键字 / 字符串 / 数字 / 函数名 / 预处理指令）+ 行号，诊断过的行有淡红底纹
- **关键词**：函数名、变量名、运算符以行内代码胶囊显示，方便一眼定位
- **用法小样例**：回答涉及 `return 0`、`break`、`scanf` 这类具体要素时才出现，给 2–5 行带注释的短代码；不相关就不出现
- **伪代码**：学生直接要完整代码时，降级成「思路 + 伪代码」，步骤式、无分号、不产可运行代码
- **追问建议**：每条回答附 3 个可点的后续问题，全部锚定在 C 编程上，点了自动带进输入框
- **评分**：每轮可打 1–5 星；星星下面还有一个单行输入框，可以留下自己的一句文字评价（可选）
- **敏感话题**：涉及心理困扰、校园关系、伦理时换成安抚式回答，并留一条记录给教师端

---

## 3. 工作流程

```
浏览器（React）
   │  ① POST /api/responses/init-response   建一条空记录，拿到 responseId
   │  ② socket.emit("codex", { type, id, data })
   ▼
Socket.IO handler（Express）
   │  ③ 旁路分类 question-guard：这句是课程内 / 普通跑题 / 敏感话题
   │     命中敏感才写 alerts 提醒老师，不阻塞下面的生成
   │  ④ 拼提示词 → OpenAI SDK（baseURL = DeepSeek）
   │  ⑤ 流式增量文本 → 标记解析器 parsers.ts
   │  ⑥ 每解析出一段就 emit("response")，结束时 emit("done")
   ▼
浏览器  ⑦ 按 responseId 分发到对应那一轮，增量渲染
```

要点：

- **解析是流式的**：模型边生成，前端边出字；解析器按标记切字段，不是等全文再解析。
- **分类是旁路**：`question-guard` 有 6 秒超时，失败退回关键词、再退回"按正常提问处理"，不会让一次分类失败毁掉回答。
- **分段之间不互相覆盖**：流式补丁只覆盖本次真正带来的字段，避免后一段把前一段冲掉。
- **失败只影响这一轮**：handler 全部 `await` + `try/catch`，出错时回 `{type:"error"}` 再 `done`，服务进程不会被一次生成异常带走。

### 实测响应时间与篇幅

本机（`localhost`）、真实 `deepseek-flash`、无头 Chrome 端到端计时（含建记录、流式返回、前端渲染），每入口多轮取平均：

| 入口 | 首字出现 | 整轮完成 | 正文篇幅 |
| --- | --- | --- | --- |
| 概念问答（中文） | 0.76 s（0.53–1.08） | 2.44 s（2.16–2.67） | 正文 104–186 字，连举例 128–221 字 |
| 概念问答（英文） | 0.43 s | 2.46 s | 133 words（100–150 档） |
| 卡内追问 | 0.98 s | 2.27 s | 90–150 字档 |
| 代码理解 | 约 0.65 s | 2.97 s（2.26–4.09） | 总述 75–78 字，含分段合计 292–302 字 |
| 错误诊断 | 2.11 s（1.51–2.65） | 3.66 s（2.80–4.11） | 总述 50–53 字，含分段合计 203–267 字 |

两点说明：

- **诊断的首字偏晚是流程决定的**：它先让模型生成修好的代码（这一段没有可见文字），再生成总述与分段，所以真正出字要等到第二段。
- **篇幅是区间不是定值**：简单概念 150–200 字，需要讲原因、步骤或对比的 200–280 字（上限 300）；英文 100–150 / 150–210 words；代码理解与诊断的总述更短，细节放在分段里。上表数字随网络和模型负载浮动，不是硬指标。

---

## 4. 技术栈与目录

| 层 | 选型 |
| --- | --- |
| 前端 | Vite + React + TypeScript，Socket.IO client |
| 后端 | Express + Socket.IO + TypeScript |
| 数据库 | MongoDB（Mongoose） |
| 大模型 | OpenAI Node SDK，`baseURL` 指向 DeepSeek，模型 `deepseek-flash` |
| 数据看板 | 管理员 / 教师 `/dashboard`：左侧功能列分组（总览 / 教学分析 / 预警 / 教学报告 / 系统设置）与单面板视图，活跃用户、类型分布、高分与低分回答（按时间/班级筛选、可导出）、高频提问知识点（DeepSeek 清洗提炼，10 分钟缓存）、周报可视化预览与 Markdown 导出、预警处理、CSV 导出、教师班级分配 |
| 代码格式化 | clang-format（不可用时自动降级） |
| 代码编辑器 | CodeMirror 6（按需加载，C 语法高亮 / 行号） |
| 测试 | Node 内置 `node:test` + ts-node（不依赖额外测试框架） |
| 界面语言 | 自建 i18n（`src/i18n`，字典 + Context），不引第三方库 |
| 工程 | Lerna + npm workspaces（monorepo，锁文件为 `package-lock.json`） |

```
CodePilot/
├── packages/
│   ├── client/
│   │   └── src/
│   │       ├── components/codepilot-assistant.tsx   # 三入口主界面（导航含看板入口与退出登录）
│   │       ├── components/navigation.tsx            # 布局页导航（看板入口、退出登录）
│   │       ├── components/admin-dashboard.tsx       # 教学看板（高分/低分回答、高频提问、教师班级）
│   │       ├── components/dashboard-utils.ts        # 看板纯数据整理、CSV 与日期范围工具
│   │       ├── components/dashboard-nav.ts          # 看板左侧功能列分组与角色过滤
│   │       ├── components/lang-switch.tsx           # 中英文切换
│   │       ├── i18n/{dictionary.ts,index.tsx}       # 双语字典与语言 Context
│   │       ├── routes/login-page.tsx                # 登录 / 注册（学生 / 教师入口）
│   │       ├── routes/dashboard-page.tsx            # /dashboard 页面（管理员与教师）
│   │       ├── styles/codepilot.css                 # 界面样式
│   │       ├── styles/dashboard.css                 # 看板独立浅色主题（作用域 .dash-root）
│   │       └── api/api.ts                           # REST + socket 封装
│   └── server/
│       ├── server.ts                                # 入口、路由挂载、进程级兜底
│       ├── sockets/socket-handler.ts                # 各生成流程 + 流式回传
│       ├── sockets/question-guard.ts                # 提问分类：课程内 / 跑题 / 敏感 + 留痕
│       ├── services/frequent-topics.ts              # 高频提问清洗、DeepSeek 提炼与缓存
│       ├── utils/frequent-topics.ts                 # 日期范围、提问清洗与结果解析（纯函数）
│       ├── utils/accounts.ts                        # 角色、班级字段与登录入口校验（纯函数）
│       ├── utils/class-scope.ts                     # 看板班级范围解析与缓存键（纯函数）
│       ├── codex-prompts/                           # 提示词与解析器
│       │   ├── ask-question-prompt.ts
│       │   ├── explain-code-prompt.ts
│       │   ├── fix-code-prompt.ts
│       │   └── shared/{parsers,agents,language}.ts   # language.ts 负责中英文输出规则
│       ├── routes/                                  # auth / codex / responses / admin
│       └── models/{response,user,alert}.ts
├── .githooks/pre-commit                             # 提交前拦截 .env 与密钥
└── readme.md
```

---

## 5. 本地运行

这一节是按"从零 clone 到能提问"的顺序写的，每一步都在 Windows + Node 22 上实测过。

### 前置

- **Node.js 18+**（实测 v22.23.4；低于 18 会缺 `fetch` 等能力）
- **MongoDB**，本机 `27017` 即可，默认不需要账号密码
  - 必须先启动：后端连不上库时只会打一行 `[Terminating] Error connecting to MongoDB`，进程不退出、端口也不会监听，看起来就像"启动没反应"
  - 检查：`mongosh --eval "db.runCommand({ping:1})"`，或用 `netstat -ano | findstr :27017`
- **clang-format**（可选）：代码理解 / 错误诊断会先用它格式化 C 代码，没装会自动降级用原始代码，不影响功能

```bash
npm i -g clang-format          # 或 winget install LLVM.LLVM / brew install clang-format
```

### 安装依赖（用 npm）

```bash
git clone https://github.com/mu-mutong/CodePilot.git
cd CodePilot
npm ci                # 按 package-lock.json 精确安装，实测 58 秒 / 1983 个包
```

几点说明：

- **请用 `npm ci`，不要用 `npm install --workspaces`**。后者只装两个子包、不装根依赖，`lerna` 会缺失，`npm run dev` 直接报找不到命令。
- 这个仓库**不使用 yarn**：`package-lock.json` 是唯一锁文件，`lerna.json` 的 `npmClient` 也是 `npm`。不要执行 `yarn install`，它没有锁可依，会自己重新解析一套版本。
- 需要新增依赖时按 workspace 指定，避免写到根上：`npm install <包名> -w packages/server`。

### 配置环境变量

```bash
cp packages/server/.env.example packages/server/.env
cp packages/client/.env.example packages/client/.env
```

两个文件都要有，少了任何一个都会在启动时报错：

| 文件 | 必须确认的项 | 缺失时的表现 |
| --- | --- | --- |
| `packages/server/.env` | `OPENAI_API_KEY` 填自己的 DeepSeek key；`OPENAI_ORG_ID` 留空但**不能删这一行**；`JWT_SECRET` 至少 16 位且不能与 `SESSION_EXPIRY` 相同 | 缺必填项启动即抛 `… not set in .env`；`JWT_SECRET` 过短或等于 `SESSION_EXPIRY` 也会拒绝启动；key 错则提问时报鉴权失败 |
| `packages/client/.env` | `VITE_DEV_API_URL=http://localhost:30001` | 前端启动即抛 `VITE_DEV_API_URL not set in .env`，页面白屏 |

其余变量（会话、令牌、CORS 白名单、端口）按模板默认值即可跑起来；每一项的含义见第 6 节。

### 启动

```bash
npm run dev           # 用 lerna 并行拉起前后端
```

成功时日志里会出现这两行，缺一不可：

```
client:   vite v2.9.10 dev server running at:  http://localhost:3000/
server:   Express server listening at http://localhost:30001
```

也可以分开起（调试单侧时更方便，各开一个终端）：

```bash
cd packages/server && ../../node_modules/.bin/ts-node -T server.ts      # 后端 → http://localhost:30001
cd packages/client && ../../node_modules/.bin/vite --port 3000          # 前端 → http://localhost:3000
```

> 注意要先 `cd` 进各自目录：前端靠 `packages/client/.env` 取接口地址，后端靠 `packages/server/.env` 取配置。后端现在也支持从仓库根目录直接 `ts-node -T packages/server/server.ts`（会自己按文件位置找 `.env`），但前端从根目录起会找不到 `index.html`，不建议那样跑。

> **端口是字符串拼接，不是加法**：代码里写的是 `PORT_PREFIX + NODE_APP_INSTANCE`，默认 `"3000" + "1"` 得到 `30001`。把 `NODE_APP_INSTANCE` 改成 `2` 会得到 `30002`，而不是 3001。

**从旧版本升级**：响应记录现在带 `userId` 归属字段、历史查询走复合索引，账号表新增 `className`（学生班级）与 `classes`（教师任课班级）；升级后先执行一次迁移（可重复执行，只处理还没归属的旧记录）：

```bash
cd packages/server
npm run migrate
```

迁移除了补 `userId` 与索引，还会把老版本里写在学生 `lastName` 上的班级备注回填到 `className`（输出里的 `classBackfilled` 是回填条数）；老账号的角色保持原值（`user` 按学生处理），需要教师账号时注册时选教师入口即可。

**健康检查**：`curl http://localhost:30001/healthz` 返回 `{"status":"ok","db":"up"}` 才表示进程和 MongoDB 都正常；部署时可直接把这个地址配给探针。

### 建第一个账号

账号需要先在库里存在，用注册接口自建（`firstName` 必填、用户名唯一；`role` 可选 `student` / `teacher`，缺省为 `student`）。学生必须带 `className`：

```bash
# 学生账号
curl -X POST http://localhost:30001/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"stu2023001","password":"StudentPass123","firstName":"小明","role":"student","className":"2023 级 1 班"}'

# 教师账号（班级由管理员在看板里分配）
curl -X POST http://localhost:30001/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"teacher1","password":"TeacherPass123","firstName":"王老师","role":"teacher"}'
```

成功返回 `{"success":true,"token":"…","user":{…}}`；重复用户名返回 `SignupError`，学生缺班级返回 `ClassError`，`role` 不是 `student` / `teacher` 返回 `RoleError`。然后打开 <http://localhost:3000/login>，在对应入口登录。

**管理员账号不开放注册**：先按上面建一个学生或教师账号，再在数据库里把它的 `role` 改成 `admin`：

```bash
mongosh "mongodb://localhost:27017/CodePilot" --eval 'db.users.updateOne({username:"你的用户名"},{$set:{role:"admin"}})'
```

之后也可以用已有管理员调用 `POST /api/admin/update-user-role`（`{userId, role}`）把账号提升为 `admin` 或改回 `student` / `teacher`。

### 跑通自检（四步）

1. `curl -i http://localhost:30001` 能拿到响应（404 也算，说明端口在监听）→ 后端起来了
2. 打开 `http://localhost:3000/login`，能用刚注册的账号登进去 → 前端 + 跨域配置正常
3. 概念问答里随便问一句（例如"`printf` 里的 `%d` 是什么意思？"）→ 10 秒内出现正文、推荐追问、评分条
4. 页面右上角能看到自己的名字和「退出登录」按钮 → 登录态与 socket 连接正常

### 常见启动失败

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 后端日志只有 `[Terminating] Error connecting to MongoDB`，30001 无监听 | MongoDB 没启动 | 启动 mongod / 确认 `MONGODB_URI` 指向的实例在跑 |
| `npm run dev` 报 `lerna: command not found` | 用了 `npm install --workspaces` | 改用 `npm ci` |
| 前端白屏，控制台 `VITE_DEV_API_URL not set in .env` | `packages/client/.env` 缺失 | 复制模板并填 `http://localhost:30001` |
| 后端启动即抛 `… not set in .env` | `.env` 缺必填项（常见是 `OPENAI_ORG_ID` 被删掉） | 补齐模板里的全部键 |
| 登录点了没反应 / 请求被 CORS 拦 | 前端不在白名单里 | `WHITELISTED_DOMAINS` 要包含 `http://localhost:3000` |
| 提问一直转圈 | 后端没监听，或 key 无效 | 看 30001 是否在线、看后端日志的鉴权错误 |

---

## 6. 环境变量

`packages/server/.env`：

| 变量 | 说明 |
| --- | --- |
| `MONGODB_URI` | MongoDB 连接串，默认 `mongodb://localhost:27017/CodePilot` |
| `OPENAI_API_KEY` | DeepSeek API Key，**只放这里，不要写进代码** |
| `OPENAI_ORG_ID` | DeepSeek 用不到，但代码会检查它是否存在，**模板里留空即可，不要删行** |
| `JWT_SECRET` | 独立的 JWT 签名密钥，**至少 16 位且不能与 `SESSION_EXPIRY` 相同**；缺失或不合规启动直接失败 |
| `CODEX_FIRST_TOKEN_TIMEOUT_MS` / `CODEX_TOTAL_TIMEOUT_MS` | 模型流式调用首字超时 / 总超时（毫秒，可选，默认 20000 / 45000） |
| `BASE_URL` | 模型接口地址，默认 `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | 平台默认模型型号（默认 `deepseek-flash`），换型号只改这一项 |
| `MODEL_KEY_SECRET` | 个人 API Key 加密主密钥（可选；留空回退 `JWT_SECRET`，配置后不要随意更换） |
| `METRICS_TOKEN` | `/metrics` 访问令牌（可选；配置后需带 `Authorization: Bearer <token>`） |
| `RATE_LIMIT_SHARED` | 设为 `1` 时把限流计数存 MongoDB（`rate_limits`）以支持多实例，默认内存限流 |
| `SESSION_EXPIRY` | 会话有效期（秒） |
| `REFRESH_TOKEN_EXPIRY` | 刷新令牌有效期（秒） |
| `REFRESH_TOKEN_SECRET` / `COOKIE_SECRET` | 刷新令牌 / Cookie 签名密钥，请自行改成随机串 |
| `PORT_PREFIX` + `NODE_APP_INSTANCE` | 后端端口 = 两者**字符串拼接**，如 `"3000" + "1"` = `30001` |
| `WHITELISTED_DOMAINS` | 允许跨域的前端地址，逗号分隔 |
| `CLANG_FORMAT_PATH` | clang-format 绝对路径；留空则从 PATH 查找 |
| `VITE_DEV_API_URL` | 后端地址（供前端开发环境使用；服务端模板里也有这一行，但实际由前端 `.env` 生效） |

`packages/client/.env`：

| 变量 | 说明 |
| --- | --- |
| `VITE_DEV_API_URL` | 开发环境后端地址 |
| `VITE_PROD_API_URL` | 生产环境后端地址 |

---

## 7. 回答标记协议

模型输出的是**带标记的文本**，后端按标记切字段，前端按字段渲染。这些标记是前后端契约，改提示词时不能改标记名，也不能因为界面切到英文就把标记翻译掉。

界面语言通过 `codex` 事件的 `lang` 字段下传（`"zh"` / `"en"`，缺省 `zh`）；服务端只在提示词里追加"用哪种语言写正文"的要求，标记集合与解析逻辑都不变，所以同一套 `parsers.ts` 能同时吃中英文回答。

**概念问答**

| 标记 | 含义 |
| --- | --- |
| `[answer]:` | 正文 |
| `[example]:` | 举个例子 |
| `[code]:` … `[end-code]` | 用法小样例，`[code-title]:` 是它的标题 |
| `[pseudo]:` … `[end-pseudo]` | 伪代码（要代码时的降级产物），`[pseudo-title]:` 是它的标题 |
| `[c-library-functions]:` | 涉及的标准库函数，逗号分隔 |
| `[STOP-end-question-answer-STOP]` | 结束 |

**代码理解**

| 标记 | 含义 |
| --- | --- |
| `[question]:` | 请求输入：学生这次问的那句话，随代码一起发给模型，让「你问的这一行」对准真问题；同一句落库 `data.question`，历史卡头与提问气泡显示原提问 |
| `[explanation]:` | 整体说明（第一句先回应 `[question]:`） |
| `[section]:` / `[section-text]:` | 分段：分块看 / 你问的这一行 |
| `[annotated-code]:` … `[end-annotated-code]` | 逐行注释，格式为 `代码 // 注释` |
| `[example]:` / `[code]:` … `[end-code]` | 用法小样例（`[code-title]:` 为标题） |
| `[pseudo]:` … `[end-pseudo]` | 追问要代码时给的伪代码 |
| `[aside]:` | 顺带一提 |
| `[STOP-end-explain-code-STOP]` | 结束 |

**错误诊断**

| 标记 | 含义 |
| --- | --- |
| `[high-level-explanation-of-changes]:` | 总述（先回扣 `[intended-behavior]:` 里学生描述的现象与问题） |
| `[section]:` / `[section-badge]:` / `[section-text]:` | 分段标题 / 错误类型徽章 / 段落正文 |
| `[explained-original-code]:` … | 逐行说明要改哪里 |
| `[aside]:` | 再深一层 |
| `[STOP-end-diff-fixed-code-STOP]` | 结束 |

---

## 8. 教学策略（五条硬规则）

写在提示词里，是这套系统的设计底线：

1. **控制篇幅**：正文按难度浮动（约 150–280 汉字，简单概念可更短）。回答越长，学生越不想读，认知负担越重；反过来也不要为凑字数注水。
2. **内容锚定**：只答 C 编程与计算机基础。跑题时用一句话说明超出范围，随即引回一个相关概念，**绝不展开原话题**；推荐的 3 个追问也必须是 C 编程问题。
3. **降级不代写**：学生要"完整代码 / 源码 / 帮我写一个"时，给 3–4 步思路 + `[pseudo]` 伪代码块，不产出整段可运行代码。伪代码块必须有 5–10 行实际内容。
4. **敏感话题分层**：先判断这句话属于哪一类，两类走完全不同的处理——
   - **普通跑题**（游戏、影视、明星、如何入侵网站）：说明与课堂无关，拒绝提供有害做法，引回 C 编程；**不通知老师**，学生可以随便问。
   - **敏感话题**（心理困扰、自伤、霸凌、家庭暴力、伦理）：不拒答、不说教，先真诚安抚、不追问细节，明确告知"这条留言会同步给任课老师"，再轻轻引回课堂；同时在后台留一条 `alerts` 记录。
5. **不纠缠**：遇到争议性社会议题，只回应情绪、不评价立场，把话题带回课堂。

---

## 9. 数据与评分

每次提问在 `responses` 集合里落一条文档：

```
{
  time, type, userId,                     // 如 ask-question-v2；userId 为归属学生
  data: { question, code, originalCode, lang, parentId?, response },  // response 是解析后的结构化回答
  followUps: [ { id, time, question, response, feedback, finished } ],
  feedback: { rating, reason, time },
  analysis / analysis2 / analysis3: { likertScales, notes, analyzed }   // 人工标注位
}
```

- 主问题评分写 `feedback`，追问评分写对应 `followUps[i].feedback`；星级下方那句文字评价写进 `feedback.reason`
- 相关接口：`POST /api/responses/init-response`（类型白名单兼容 `-v2` 版本后缀）、`init-follow-up`、`set-feedback`，`GET /api/responses/latest?limit=100&before=<cursor>`（游标分页，返回 `nextCursor` / `hasMore`），以及 `DELETE /api/responses/:id`（删除自己的一轮及其独立追问）

**登录即还原历史**：拿到 token 后前端会拉一次 `GET /api/responses/latest`，把库里自己的记录整段还原成对话流——每个入口单独成列，同一轮的卡内追问挂回它所属的窗口，全部默认折叠成一行问题，点开就是当时那份完整回答，不重新请求模型。回答里的分段（分块看 / 问题一 · 第 7 行 / 修正方向）、用法小样例、顺带一提、推荐追问都会一起还原；代码理解与错误诊断的每一轮还会带上**提问时的原始代码**（`data.originalCode`，老记录退回格式化后的 `data.code`），刷新后仍能看出这一轮问的是哪段代码；只有早期版本存下的旧记录本来就没有这些字段，会退回「逐行看 / 要改的位置」列表。

- 只还原「有内容」的记录：`init-response` 建的空壳（生成失败或中途放弃）会在服务端被过滤，空壳不会变成空白轮次
- 接口只回渲染需要的字段，不把 `raw`（整段提示词 + 原始回复）发给前端，一次登录的数据量从几 MB 降到几十 KB
- 诊断的卡内追问本来是新的一条记录，靠 `data.parentId` 认回原窗口；改了代码再问同一个问题算新问题，不会跳到旧答案
- 历史回答保持生成时的语言，界面语言切换只影响外壳文案与之后的生成
- 历史列表分页首批取 100 条，底部「加载更早的记录」按游标继续往前翻；搜索在已加载的轮次里即时过滤，不额外请求后端

敏感提问单独落在 `alerts` 集合，普通跑题不会写进来：

```
{
  time, userId, userName, username,
  entry, type, question,                 // 学生原话（截断前 500 字）
  category, level,                       // 心理安全 / 高风险 · level=high|medium
  reason,                                // 命中关键词，或模型给出的归类理由
  responseId, followUpId, mainId,        // 方便回看当时的回答
  handled, handledBy, handledAt, note    // 教师处理状态
}
```

- 教师端：`GET /api/admin/alerts?handled=false`（返回列表 + 待处理/高风险计数）、`POST /api/admin/alerts/:id/handle`；这些也可以在管理员 / 教师看板 `/dashboard` 里直接查看和标记处理。教师只能看到并处理**自己班级学生**的预警，标记范围外的预警返回 403
- 同一个学生 10 分钟内重复问同一句，只记一条；分类服务不可用时退回关键词判断，**不确定就按正常提问处理**，不误报

**看板的数据范围（管理员 / 教师）**：

- 所有看板接口都走 `verifyUser` + `requireStaff`（`admin` 或 `teacher`），再由 `resolveScope` 统一收窄：管理员不传 `class` 看全校，传了只看该班；教师不传 `class` 看自己全部任课班级（没有任课班级就没有数据），传了非自己班级返回 403
- 收窄方式：先按 `className` 找到范围内的学生 `_id`，再用 `userId: {$in: …}` 过滤 `responses` 与 `alerts`
- 配套接口：`GET /api/admin/classes`（管理员拿到全部学生班级，教师拿到自己的班级，供下拉框用）、`GET /api/admin/teachers`（仅管理员，列出教师账号及已分配班级）、`POST /api/admin/update-user-classes`（仅管理员，`{userId, classes}`，目标必须是教师账号，`classes` 可传数组或逗号 / 分号 / 换行分隔的字符串，去重后最多 20 个）

**看板的高分与低分回答**：`GET /api/admin/feedback-highlights?from=YYYY-MM-DD&to=YYYY-MM-DD&class=<班级>&full=1`：

- 取区间内主问题的 `feedback.rating`：高分 `rating >= 4` 按星级降序、时间降序；低分 `1 <= rating <= 2` 按星级升序、时间降序；未评分（`rating` 缺失或 0）不进入任何一组
- 默认每组最多 3 条；`full=1` 时每组最多 300 条，供前端「导出全部」使用
- 返回 `{ success, range, class, high[], low[], counts: { high, low, rated } }`，条目含 `{ id, time, type, rating, reason, question, username, firstName, lastName, className }`
- 前端把高分与低分并排展示在「教学分析 → 高分与低分回答」面板里；导出 CSV 表头为 `group,rating,type,question,comment,username,name,class,time`

**教学看板的高频提问知识点**：`GET /api/admin/frequent-topics?from=YYYY-MM-DD&to=YYYY-MM-DD&lang=zh|en&class=<班级>&refresh=1`（管理员 / 教师）：

- `from` / `to` 为闭区间，按本地日期覆盖当天 00:00–23:59；缺省为最近 7 天，前端默认「每周」预设，也可切「每月」（最近 30 天）或自选起止日期（最长 366 天）；`class` 与看板的班级下拉联动
- 服务端只取区间内（且在班级范围内）的 `data.question` 与卡内追问 `followUps[].question`，清洗（去控制字符、去代码块、压缩空白、截断 120 字）、忽略无意义输入并按小写去重计数，最多送 120 条不同提问、500 条记录给模型
- 交给 DeepSeek 清洗提炼成知识点：只保留 C 语言学习相关卡点，忽略跑题/测试性/单纯索要完整源码的请求；输出 `{ topics: [{ name, summary, count }] }`，数量随数据浮动（一般 3 个左右，最多 6 个），**不返回学生原提问或任何个人信息**
- 结果按「区间 + 语言 + 班级范围」缓存 10 分钟，`refresh=1` 强制重新提炼；区间内没有提问时直接返回空列表，不调用模型；模型调用失败时返回 502，前端可点「重试」回到上一次有效区间
- 看板只展示知识点名称、一句常见卡点说明、估算的相关提问数与占比条，并注明「基于 N 条学生提问（去重后 M 条）提炼」与更新时间

---

## 10. 安全约定（重要）

仓库曾经发生过 API Key 硬编码并推送到公开仓库的事故，现在的防护是：

1. **`.env` 不入库**：`.gitignore` 用 `.env*` 全量忽略，只放行 `.env.example` 模板，模板里全部是占位符。任何人不要把真实 key 写进 `.env.example`。
2. **提交前自动拦截**：`.githooks/pre-commit`（通过 `core.hooksPath=.githooks` 生效）会拒绝：
   - 任何 `.env` / `.env.*` 文件（模板除外）
   - 文件内容命中密钥特征：`sk-…`、`ghp_…`、`github_pat_…`、`AKIA…`、`xox…`、`PRIVATE KEY`
3. **代码里只读环境变量**：`process.env.OPENAI_API_KEY`，源码中不写默认值。
3. **CI 二次扫描**：`.github/workflows/ci.yml` 的 `secrets` 任务运行 `node scripts/check-secrets.mjs`，对 git 跟踪的全部文件再做一遍密钥扫描，本地可用 `npm run check:secrets` 自查。
4. **泄露后的处理**：吊销 key → 修复代码 → 重写历史清除泄露提交 → 重新生成 key。只删最新一个提交是不够的，历史里仍然可查。

克隆仓库后钩子即生效，无需额外配置。换到没有钩子的机器上工作前，先确认 `git config core.hooksPath` 输出 `.githooks`。

---

## 11. 已知限制

- 后端没有 `fix-code-reply`，错误诊断的追问按一次新的诊断提交处理；前端把它归到同一轮窗口里显示，评分写它自己的记录 id。
- 只支持 npm 安装。原来的 `yarn.lock` 语法损坏（yarn 解析到第 10079 行直接报 `Invalid value type`），已从仓库移除，`lerna.json` 也改成 `npmClient: "npm"`；用 yarn 会绕过 `package-lock.json` 重新解析一套版本，不保证能复现。
- `utils/env.ts` 把 `OPENAI_ORG_ID` 作为必填项检查，但 DeepSeek 接口并不需要它；模板里留空即可，不要删除这一行。
- 生产部署提供 `deploy/nginx.conf`（HTTPS、CSP 与安全头）与 `docker-compose.yml` 样例，正式上线前仍需替换域名、证书与密钥；Socket 并发计数仍为进程内实现，多实例部署需在 Nginx 配置会话粘性。

---

## 12. 测试与 CI

### 本地测试

```bash
npm test               # 依次运行服务端与客户端单元测试
npm run check:secrets  # 扫描 git 跟踪文件里的疑似密钥
npm run lint           # 根级 ESLint 检查（0 error，历史遗留以 warning 呈现）
npm run test:e2e       # Playwright 端到端冒烟（需先启动后端与前端预览，可用 E2E_BASE_URL 指定地址）
```

- 服务端测试在 `packages/server/tests`：回答标记解析器兜底、内存/回退限流（`rate-limit.test.ts`）、响应归属与类型白名单、高频提问、账号角色与班级范围，以及新增的密钥加解密与掩码（`crypto.test.ts`）、趋势/回复正文提取（`analytics.test.ts`）和运行指标（`metrics.test.ts`），共 37 项。
- 客户端测试在 `packages/client/tests`：回答文本转义与渲染、历史记录还原、Markdown 导出与搜索/归并、看板数据整理与 CSV（含回复正文列）、周报 Markdown、较上期百分比与提问提示规则（`question-hint.test.ts`），共 26 项。
- 测试用 Node 内置的 `node:test`，通过 ts-node 直接转译 TypeScript，不需要额外测试框架；测试不连接 MongoDB，也不调用模型接口。

### 持续集成

`.github/workflows/ci.yml` 在 push 到 `main` 与 Pull Request 时运行五个任务：密钥扫描、ESLint、服务端（`tsc --noEmit` + 单元测试）、客户端（`tsc --noEmit` + 单元测试 + 生产构建）、Playwright 端到端冒烟（带 MongoDB 服务容器，覆盖登录/注册选班/进入看板与提问提示）。服务端覆盖率可用 `npm run test:coverage --workspace server` 查看（Node 内置覆盖率）。

---

## 13. 参考与致谢

本项目的界面原型、数据结构与部分早期实现参考了 Majeed Kazemi 的开源项目 [code-aid](https://github.com/MajeedKazemi/code-aid.git)，在此致谢。参考之后代码被大幅重写：提问流程、提示词与标记协议、中英双语界面、回答排版、历史还原都是在本仓库重新做的。

本仓库的贡献者只有仓库所有者（`mu-mutong`）一人；上游作者是参考来源，**不列为本项目贡献者**。
