# CodePilot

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

---

## 2. 一条回答长什么样

回答不是一段纯文本，而是按固定结构渲染：

- **正文**：约 200 个汉字，口语化，少术语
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

---

## 4. 技术栈与目录

| 层 | 选型 |
| --- | --- |
| 前端 | Vite + React + TypeScript，Socket.IO client |
| 后端 | Express + Socket.IO + TypeScript |
| 数据库 | MongoDB（Mongoose） |
| 大模型 | OpenAI Node SDK，`baseURL` 指向 DeepSeek，模型 `deepseek-chat` |
| 代码格式化 | clang-format（不可用时自动降级） |
| 工程 | Lerna + Yarn workspaces（monorepo） |

```
code-aid/
├── packages/
│   ├── client/
│   │   └── src/
│   │       ├── components/codepilot-assistant.tsx   # 三入口主界面
│   │       ├── routes/login-page.tsx                # 登录 / 注册
│   │       ├── styles/codepilot.css                 # 界面样式
│   │       └── api/api.ts                           # REST + socket 封装
│   └── server/
│       ├── server.ts                                # 入口、路由挂载、进程级兜底
│       ├── sockets/socket-handler.ts                # 各生成流程 + 流式回传
│       ├── sockets/question-guard.ts                # 提问分类：课程内 / 跑题 / 敏感 + 留痕
│       ├── codex-prompts/                           # 提示词与解析器
│       │   ├── ask-question-prompt.ts
│       │   ├── explain-code-prompt.ts
│       │   ├── fix-code-prompt.ts
│       │   └── shared/{parsers,agents}.ts
│       ├── routes/                                  # auth / codex / responses / admin
│       └── models/{response,user,alert}.ts
├── .githooks/pre-commit                             # 提交前拦截 .env 与密钥
└── readme.md
```

---

## 5. 本地运行

### 前置

- Node.js 18+
- MongoDB（本机 27017 即可，默认不需要账号密码）
- clang-format（可选：代码理解 / 错误诊断会先用它格式化代码，没装会自动降级，不影响功能）

```bash
npm i -g clang-format          # 或 winget install LLVM.LLVM / brew install clang-format
```

### 安装

```bash
git clone https://github.com/mu-mutong/CodePilot.git
cd CodePilot
yarn install                   # 或 npm install --workspaces
```

> 仓库内的 `yarn.lock` 目前处于损坏状态，`yarn add` 会失败。补装依赖时可用
> `npm i --prefix packages/server --no-save --no-package-lock <包名>`，避免污染 lock 文件。

### 配置环境变量

```bash
cp packages/server/.env.example packages/server/.env
cp packages/client/.env.example packages/client/.env
```

然后编辑 `packages/server/.env`，至少填 `OPENAI_API_KEY`（DeepSeek 的 key）。

### 启动

```bash
yarn dev            # 前后端一起起
```

或者分开：

```bash
node_modules/.bin/ts-node -T packages/server/server.ts                        # 后端 → http://localhost:30001
node_modules/.bin/vite --port 3000 --config packages/client/vite.config.ts    # 前端 → http://localhost:3000
```

打开 <http://localhost:3000/login>。账号需要先在库里存在，也可以用注册接口自建：

```bash
curl -X POST http://localhost:30001/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"123456","firstName":"同学"}'
```

---

## 6. 环境变量

`packages/server/.env`：

| 变量 | 说明 |
| --- | --- |
| `MONGODB_URI` | MongoDB 连接串，默认 `mongodb://localhost:27017/code-aid` |
| `OPENAI_API_KEY` | DeepSeek API Key，**只放这里，不要写进代码** |
| `BASE_URL` | 模型接口地址，默认 `https://api.deepseek.com` |
| `SESSION_EXPIRY` | 会话有效期（秒） |
| `REFRESH_TOKEN_EXPIRY` | 刷新令牌有效期（秒） |
| `REFRESH_TOKEN_SECRET` / `JWT_SECRET` / `COOKIE_SECRET` | 签名密钥，请自行改成随机串 |
| `PORT_PREFIX` + `NODE_APP_INSTANCE` | 后端端口 = 两者之和，如 3000 + 1 = 30001 |
| `WHITELISTED_DOMAINS` | 允许跨域的前端地址，逗号分隔 |
| `CLANG_FORMAT_PATH` | clang-format 绝对路径；留空则从 PATH 查找 |
| `VITE_DEV_API_URL` | 后端地址（供前端开发环境使用） |

`packages/client/.env`：

| 变量 | 说明 |
| --- | --- |
| `VITE_DEV_API_URL` | 开发环境后端地址 |
| `VITE_PROD_API_URL` | 生产环境后端地址 |

---

## 7. 回答标记协议

模型输出的是**带标记的文本**，后端按标记切字段，前端按字段渲染。这些标记是前后端契约，改提示词时不能改标记名。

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
| `[explanation]:` | 整体说明 |
| `[annotated-code]:` … `[end-annotated-code]` | 逐行注释，格式为 `代码 // 注释` |
| `[pseudo]:` … `[end-pseudo]` | 追问要代码时给的伪代码 |
| `[aside]:` | 顺带一提 |
| `[STOP-end-explain-code-STOP]` | 结束 |

**错误诊断**

| 标记 | 含义 |
| --- | --- |
| `[high-level-explanation-of-changes]:` | 总述 |
| `[section]:` / `[section-badge]:` / `[section-text]:` | 分段标题 / 错误类型徽章 / 段落正文 |
| `[explained-original-code]:` … | 逐行说明要改哪里 |
| `[aside]:` | 再深一层 |
| `[STOP-end-diff-fixed-code-STOP]` | 结束 |

---

## 8. 教学策略（五条硬规则）

写在提示词里，是这套系统的设计底线：

1. **控制篇幅**：正文约 200 汉字。回答越长，学生越不想读，认知负担越重。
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
  time, type,                             // 如 ask-question-v2
  data: { question, code, response },     // response 是解析后的结构化回答
  raw,                                    // 模型原始输出，便于复盘
  followUps: [ { id, question, answer, response, raw, feedback, finished } ],
  feedback: { rating, reason, time },
  analysis / analysis2 / analysis3: { likertScales, notes, analyzed }   // 人工标注位
}
```

- 主问题评分写 `feedback`，追问评分写对应 `followUps[i].feedback`；星级下方那句文字评价写进 `feedback.reason`
- 相关接口：`POST /api/responses/init-response`、`init-follow-up`、`set-feedback`，`GET /api/responses/latest`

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

- 教师端：`GET /api/admin/alerts?handled=false`（返回列表 + 待处理/高风险计数）、`POST /api/admin/alerts/:id/handle`
- 同一个学生 10 分钟内重复问同一句，只记一条；分类服务不可用时退回关键词判断，**不确定就按正常提问处理**，不误报

---

## 10. 安全约定（重要）

仓库曾经发生过 API Key 硬编码并推送到公开仓库的事故，现在的防护是：

1. **`.env` 不入库**：`.gitignore` 用 `.env*` 全量忽略，只放行 `.env.example` 模板，模板里全部是占位符。任何人不要把真实 key 写进 `.env.example`。
2. **提交前自动拦截**：`.githooks/pre-commit`（通过 `core.hooksPath=.githooks` 生效）会拒绝：
   - 任何 `.env` / `.env.*` 文件（模板除外）
   - 文件内容命中密钥特征：`sk-…`、`ghp_…`、`github_pat_…`、`AKIA…`、`xox…`、`PRIVATE KEY`
3. **代码里只读环境变量**：`process.env.OPENAI_API_KEY`，源码中不写默认值。
4. **泄露后的处理**：吊销 key → 修复代码 → 重写历史清除泄露提交 → 重新生成 key。只删最新一个提交是不够的，历史里仍然可查。

克隆仓库后钩子即生效，无需额外配置。换到没有钩子的机器上工作前，先确认 `git config core.hooksPath` 输出 `.githooks`。

---

## 11. 已知限制

- `utils/env.ts` 中 `JWT_SECRET` 实际取自 `SESSION_EXPIRY`，这是历史遗留的赋值错误，尚未修复；在此之前请把 `SESSION_EXPIRY` 当作 JWT 签名密钥来理解。
- 后端没有 `fix-code-reply`，错误诊断的追问按一次新的诊断提交处理；前端把它归到同一轮窗口里显示，评分写它自己的记录 id。
- 敏感提问提醒只做了后端接口，还没有教师端界面：`GET /api/admin/alerts` 需要以 `role="admin"` 的账号调用，库里默认账号是普通学生角色。
- `yarn.lock` 损坏，暂时只能绕开 yarn 安装依赖。
- 前端只做了本地开发配置，生产构建与部署（CSP、缓存、反向代理）尚未配置。

---

## 12. 与论文原型的对应关系

登录页、三入口、回答卡、追问、评分按论文 demo 的 `index.html` / `dashboard.html` / `styles.css` 一比一实现；区别只在于 demo 用写死的示例数据，而这里全部走真实后端：真实提问、真实流式回答、真实落库评分。

演示数据、预置问答都不保留——看到的每一段回答都是模型当场生成的。
