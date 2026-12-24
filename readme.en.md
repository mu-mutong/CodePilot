# CodePilot

**[中文](readme.md) | English**

A programming teaching assistant for beginners learning C. Students describe in plain language where they are stuck, and the system answers through one of three fixed entries with **structured, deliberately short, follow-up-driven** responses. Every interaction is stored so it can be analysed later.

It is not a code generator: it deliberately refuses to hand over a complete runnable program, and instead gives the location, the idea, a fragment and a direction, so the student finishes the work themselves.

---

## 1. The three entries

The interface offers three parallel entries, matching three different kinds of blockage.

| Entry | What the student is facing | Input | Output |
| --- | --- | --- | --- |
| **Concept Q&A** | One idea is not clear | A question in plain language | An explanation + an everyday analogy + a short code fragment |
| **Code Reading** | There is code, but it does not read clearly | A block of C code + the point in question | Overall summary + block-by-block walkthrough + why this line is written this way + line-by-line comments |
| **Error Diagnosis** | The code runs but the result is wrong, or it crashes | A block of C code + the symptom | Where the problem probably is + the error type + the direction to fix it (never the finished code) |

All three entries support **in-card follow-ups**: a follow-up is grouped with its main question in the same collapsible window, and only a new question at the top starts a new round.

### Interaction and history

- While an answer is streaming you can press **Stop generating** (it aborts the model request on the server); a failed or stopped round offers **Try again**, which starts a fresh record with the same question and code
- Code cards, pseudocode cards and the "code asked about" card have a one-click **Copy** button; the quick sample in Code Reading / Error Diagnosis can be sent straight to the editor
- The code editor is a lazy-loaded, lightweight **CodeMirror 6** (C highlighting, line numbers, bracket matching); it is not part of the initial bundle
- History supports **keyword search** (questions, answers, code and line notes), **loading older records** (cursor pagination), per-round **Markdown export** and per-round **delete** (together with its follow-ups)
- Admins and teachers get a **teaching dashboard** (`/dashboard`): a left feature nav groups panels into Overview / Teaching analytics / Alerts / Reports / Settings and switches a single right-hand panel (Overview by default aggregates KPIs, usage trend, active users and answer types, high- and low-rated answers and frequent topics, and sensitive alerts, plus Teachers & classes for administrators; groups live in `dashboard-nav.ts` for easy extension; Class management and Teachers & classes are admin-only). Panels cover active users, answer-type distribution, **high- and low-rated answers** (up to 3 each for 4–5 stars and 1–2 stars, filterable by date range and class, with a one-click export of everything), **frequent question topics** (defaults to the last 7 days; switch to monthly or pick custom start/end dates, and filter by class — AI cleans student questions and distils a few knowledge points, usually around 3 and floating with the data, never showing raw questions), sensitive-question alerts handling and CSV export; admins also get class management (create / rename / delete) and a "Teachers & classes" panel to assign classes to teacher accounts under Settings. The dashboard also offers a daily usage trend (with previous-period comparison), student drill-down, a one-click weekly report (visual curated preview + full Markdown export), frequent-topic editing (rename / pin / delete / merge / add), alert level filtering with category counts, and reply-text display plus teacher notes on high/low-rated answers
- **Sign out** sits in the top-right corner: it clears the local session, disconnects the socket and returns to the login page, and the server revokes that device's refresh token
- Keyboard accessible (Enter / Space toggles rounds, entries and suggested follow-ups; star ratings are buttons) and responsive on mobile

### Accounts and roles (student / teacher / admin)

- The login / sign-up page has a **Student** / **Teacher** switch at the top; signing in through the wrong portal is rejected with a hint to switch (`RoleMismatch`), and the check runs only after the password is verified so role information never leaks to someone guessing passwords
- Students pick a **class** when signing up: a dropdown lists existing classes (maintained in the admin "Settings → Class management" panel or created automatically on sign-up) with an "Other class" option for manual entry (required, up to 50 characters); teachers give none and start with no classes — an admin assigns them in "Settings → Teachers & classes" (several classes allowed, separated by commas / semicolons / newlines, up to 20)
- **Personal model API key**: teachers and administrators can configure their own DeepSeek key in "Settings → Personal model API key" (AES-256-GCM encrypted, masked preview only, connectivity test and removal); their generation and topic distillation prefer the personal key and fall back to the platform key
- **Student side**: the workspace left panel shows "My learning profile" (total answers, active days, ratings, frequent types and a 7-day trend) and "My bookmarks" (☆ button under each answer); typing a question gives gentle hints for short, off-topic or sensitive content without blocking submission
- Dashboard data is narrowed by role: admins see the whole school by default and can switch to one class; teachers only see students in the classes assigned to them (active users, answer types, high/low-rated answers, frequent topics, sensitive alerts), and requesting a class they were not assigned returns 403
- Admin accounts cannot self-register (sign-up only accepts `student` / `teacher`): register a student or teacher account, then set its `role` to `admin` in the database (or promote it with `POST /api/admin/update-user-role` from an existing admin)
- The legacy `user` role keeps working: it counts as the student portal at login and as a student in dashboard statistics

### Interface language (Chinese / English)

Both the login page and the signed-in interface carry a `中文 | EN` switch, sharing one state:

- The choice is stored in `localStorage` under `codepilot-lang`, so it survives a reload or a new login; on first visit it follows the browser language (`zh…` → Chinese, otherwise English)
- Switching changes both the **interface text** and the **language of the model's output**: the client sends `lang` in the `codex` event, and the server picks the Chinese or the English rule set, examples and follow-up suggestions accordingly. In English the body text, section titles, error badges, code comments and follow-up questions all come back in English
- Markers (`[answer]:`, `[section]:`, `[STOP-…-STOP]` and friends) never change with the language, so the parser and the renderer are unaffected
- Records written to `alerts` keep their category notes in Chinese so teachers can read them; the student's own wording is stored verbatim, never translated

---

## 2. What one answer looks like

An answer is not a block of plain text; it is rendered in a fixed structure:

- **Body**: roughly 150–280 Chinese characters (about 100–210 English words), varying with difficulty, conversational, light on jargon
- **Sections**: headings such as `Issue 1 · line 7`, each with an error-type badge (for example "Runtime error · undefined behaviour")
- **Extra note**: called "A quick example" in Concept Q&A, "By the way" in Code Reading and "One level deeper" in Error Diagnosis — always one related point that connects the concept to something the student already knows
- **Code**: read-only syntax highlighting (keywords / strings / numbers / function names / preprocessor directives) with line numbers; lines that were diagnosed get a pale red background
- **Keywords**: function names, variables and operators appear as inline code chips so they are easy to spot
- **Quick sample**: only appears when the answer involves a concrete element such as `return 0`, `break` or `scanf`, and then gives 2–5 commented lines; unrelated answers show nothing
- **Pseudocode**: when a student asks for complete code, the answer degrades into "plan + pseudocode" — stepwise, no semicolons, no runnable code
- **Follow-up suggestions**: every answer carries 3 clickable follow-ups, all anchored in C programming; clicking one drops it into the input box
- **Rating**: 1–5 stars per round, plus a single-line input underneath where the student can leave one sentence of written feedback (optional)
- **Sensitive topics**: when psychological distress, campus relationships or ethics are involved, the answer turns supportive and a record is left for the teacher side

---

## 3. How a request flows

```
Browser (React)
   │  ① POST /api/responses/init-response   create an empty record, get responseId
   │  ② socket.emit("codex", { type, id, data, lang })
   ▼
Socket.IO handler (Express)
   │  ③ side-channel classification question-guard: on-topic / off-topic / sensitive
   │     only sensitive writes an alert for the teacher, never blocking generation
   │  ④ build the prompt → OpenAI SDK (baseURL = DeepSeek)
   │  ⑤ streamed incremental text → marker parser parsers.ts
   │  ⑥ emit("response") for each parsed fragment, emit("done") at the end
   ▼
Browser  ⑦ dispatch by responseId to the right round, render incrementally
```

Key points:

- **Parsing is streaming**: the model generates while the front end prints; the parser splits fields by marker instead of waiting for the whole text.
- **Classification is a side channel**: `question-guard` has a 6-second timeout and falls back to keywords, then to "treat it as a normal question", so a failed classification never ruins an answer.
- **Fragments do not overwrite each other**: a streaming patch only carries the fields it actually brought, so a later fragment cannot wipe an earlier one.
- **A failure only affects that round**: every handler is `await`ed inside `try/catch`, and an error emits `{type:"error"}` followed by `done`, so one bad generation never takes the process down.

### Measured latency and answer length

On a local machine (`localhost`) against the real `deepseek-flash`, timed end to end in headless Chrome (creating the record, streaming, rendering), averaged over several rounds per entry:

| Entry | First characters | Round finished | Body length |
| --- | --- | --- | --- |
| Concept Q&A (Chinese) | 0.76 s (0.53–1.08) | 2.44 s (2.16–2.67) | 104–186 characters, 128–221 with the example |
| Concept Q&A (English) | 0.43 s | 2.46 s | 133 words (100–150 band) |
| In-card follow-up | 0.98 s | 2.27 s | 90–150 characters |
| Code reading | ~0.65 s | 2.97 s (2.26–4.09) | summary 75–78 characters, 292–302 including sections |
| Error diagnosis | 2.11 s (1.51–2.65) | 3.66 s (2.80–4.11) | summary 50–53 characters, 203–267 including sections |

Two notes:

- **Diagnosis shows text late by design**: it first asks the model for the fixed code (no visible text in that pass), then for the summary and sections, so characters only start arriving in the second pass.
- **Length is a range, not a fixed quota**: 150–200 characters for a simple concept, 200–280 when a cause, steps or a comparison must be explained (hard cap 300); 100–150 / 150–210 words in English; the summary of code reading and diagnosis is shorter, with detail pushed into the sections. The numbers above move with network and model load — they are not guarantees.

---

## 4. Stack and layout

| Layer | Choice |
| --- | --- |
| Front end | Vite + React + TypeScript, Socket.IO client |
| Back end | Express + Socket.IO + TypeScript |
| Database | MongoDB (Mongoose) |
| Model | OpenAI Node SDK with `baseURL` pointed at DeepSeek, model `deepseek-flash` |
| Dashboard | Admin / teacher `/dashboard`: left feature nav groups (Overview / Teaching analytics / Alerts / Reports / Settings) with single-panel views, active users, answer types, high- and low-rated answers (filterable, exportable), frequent question topics (DeepSeek-distilled, 10-minute cache), visual weekly-report preview + Markdown export, alert handling, CSV export, teacher class assignment |
| Code formatting | clang-format (degrades gracefully when missing) |
| Code editor | CodeMirror 6 (lazy-loaded, C highlighting / line numbers) |
| Tests | Node's built-in `node:test` + ts-node (no extra test framework) |
| Interface language | Hand-rolled i18n (`src/i18n`: dictionary + context), no third-party library |
| Tooling | Lerna + npm workspaces (monorepo, `package-lock.json` is the only lockfile) |

```
CodePilot/
├── packages/
│   ├── client/
│   │   └── src/
│   │       ├── components/codepilot-assistant.tsx   # the three-entry main view (nav incl. dashboard + sign out)
│   │       ├── components/navigation.tsx            # layout nav (dashboard link, sign out)
│   │       ├── components/admin-dashboard.tsx       # teaching dashboard (highlights, topics, teachers)
│   │       ├── components/dashboard-utils.ts        # dashboard pure helpers, CSV and date-range utils
│   │       ├── components/dashboard-nav.ts          # dashboard left-nav groups and role filtering
│   │       ├── components/lang-switch.tsx           # Chinese / English switch
│   │       ├── i18n/{dictionary.ts,index.tsx}       # bilingual dictionary + language context
│   │       ├── routes/login-page.tsx                # login / sign-up (student / teacher portals)
│   │       ├── routes/dashboard-page.tsx            # /dashboard page (admins and teachers)
│   │       ├── styles/codepilot.css                 # interface styles
│   │       ├── styles/dashboard.css                 # dedicated light dashboard theme (.dash-root)
│   │       └── api/api.ts                           # REST + socket wrappers
│   └── server/
│       ├── server.ts                                # entry point, route mounting, process guards
│       ├── sockets/socket-handler.ts                # generation flows + streaming responses
│       ├── sockets/question-guard.ts                # question classification + alert records
│       ├── services/frequent-topics.ts              # frequent-topic cleaning, DeepSeek distillation, cache
│       ├── utils/frequent-topics.ts                 # date range, question cleaning, result parsing (pure)
│       ├── utils/accounts.ts                        # role, class fields and login portal checks (pure)
│       ├── utils/class-scope.ts                     # dashboard class-scope resolution and cache key (pure)
│       ├── codex-prompts/                           # prompts and parsers
│       │   ├── ask-question-prompt.ts
│       │   ├── explain-code-prompt.ts
│       │   ├── fix-code-prompt.ts
│       │   └── shared/{parsers,agents,language}.ts   # language.ts owns the zh/en output rules
│       ├── routes/                                  # auth / codex / responses / admin
│       └── models/{response,user,alert}.ts
├── .githooks/pre-commit                             # blocks .env files and keys before commit
└── readme.md / readme.en.md
```

---

## 5. Running locally

This section is written as "from a clean clone to asking a question", and every step was verified on Windows + Node 22.

### Prerequisites

- **Node.js 18+** (verified on v22.23.4; older versions lack `fetch` and friends)
- **MongoDB** on local `27017` is enough; no credentials needed by default
  - Start it first: without a database the server only prints one line, `[Terminating] Error connecting to MongoDB`, does not exit and never listens on its port — which looks exactly like "nothing happened"
  - Check it: `mongosh --eval "db.runCommand({ping:1})"`, or `netstat -ano | findstr :27017`
- **clang-format** (optional): Code Reading and Error Diagnosis format the C code with it first and fall back to the raw code when it is missing, so nothing breaks

```bash
npm i -g clang-format          # or: winget install LLVM.LLVM / brew install clang-format
```

### Installing dependencies (with npm)

```bash
git clone https://github.com/mu-mutong/CodePilot.git
cd CodePilot
npm ci                # exact install from package-lock.json; measured 58 s / 1983 packages
```

A few notes:

- **Use `npm ci`, not `npm install --workspaces`.** The latter installs only the two packages and skips the root dev dependencies, so `lerna` is missing and `npm run dev` fails with "command not found".
- This repository **does not use yarn**: `package-lock.json` is the only lockfile and `lerna.json` sets `npmClient` to `npm`. Do not run `yarn install` — there is no lockfile for it, so it resolves a fresh set of versions.
- Add new dependencies per workspace rather than at the root: `npm install <package> -w packages/server`.

### Environment variables

```bash
cp packages/server/.env.example packages/server/.env
cp packages/client/.env.example packages/client/.env
```

Both files must exist; missing either one fails at startup:

| File | What must be right | What you see when it is missing |
| --- | --- | --- |
| `packages/server/.env` | `OPENAI_API_KEY` holds your own DeepSeek key; `OPENAI_ORG_ID` stays empty but **the line must not be deleted**; `JWT_SECRET` must be at least 16 characters and different from `SESSION_EXPIRY` | startup throws `… not set in .env` when a required key is missing, and refuses to start when `JWT_SECRET` is too short or equals `SESSION_EXPIRY`; a wrong key shows an auth error when you ask |
| `packages/client/.env` | `VITE_DEV_API_URL=http://localhost:30001` | startup throws `VITE_DEV_API_URL not set in .env` and the page stays blank |

The remaining variables (session, tokens, CORS whitelist, ports) work with the template defaults; each one is explained in section 6.

### Starting

```bash
npm run dev           # lerna starts both sides in parallel
```

Two lines in the log mean success, and both are required:

```
client:   vite v2.9.10 dev server running at:  http://localhost:3000/
server:   Express server listening at http://localhost:30001
```

You can also start the two sides separately (handy when debugging one of them, one terminal each):

```bash
cd packages/server && ../../node_modules/.bin/ts-node -T server.ts      # back end → http://localhost:30001
cd packages/client && ../../node_modules/.bin/vite --port 3000          # front end → http://localhost:3000
```

> `cd` into each directory first: the front end reads its API address from `packages/client/.env`, the back end reads its configuration from `packages/server/.env`. The back end also works from the repository root (`ts-node -T packages/server/server.ts`, it finds `.env` relative to its own file), but the front end started from the root cannot find `index.html`, so that is not recommended.

> **The port is string concatenation, not addition**: the code does `PORT_PREFIX + NODE_APP_INSTANCE`, so the default `"3000" + "1"` yields `30001`. Changing `NODE_APP_INSTANCE` to `2` yields `30002`, not 3001.

**Upgrading from an older version**: response records now carry a `userId` ownership field and history queries use a compound index, and the user collection gains `className` (student class) and `classes` (teacher classes). Run the one-off (idempotent) migration once after upgrading:

```bash
cd packages/server
npm run migrate
```

Besides backfilling `userId` and creating indexes, the migration copies the class note that older versions kept in a student's `lastName` into `className` (`classBackfilled` in the output is the number of records updated); existing roles are left untouched (`user` counts as a student), and teacher accounts are created by picking the teacher portal at sign-up.

**Health check**: `curl http://localhost:30001/healthz` returns `{"status":"ok","db":"up"}` when both the process and MongoDB are healthy; point your deployment probe at it.

### Creating the first account

Accounts must exist in the database first; create one through the sign-up endpoint (`firstName` is required, usernames are unique, and `role` is `student` or `teacher`, defaulting to `student`). Students must supply `className`:

```bash
# Student account
curl -X POST http://localhost:30001/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"stu2023001","password":"StudentPass123","firstName":"Ming","role":"student","className":"2023 class 1"}'

# Teacher account (classes are assigned by an admin in the dashboard)
curl -X POST http://localhost:30001/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"username":"teacher1","password":"TeacherPass123","firstName":"Ms Wang","role":"teacher"}'
```

A successful call returns `{"success":true,"token":"…","user":{…}}`; a duplicate username returns `SignupError`, a student without a class returns `ClassError`, and any `role` other than `student` / `teacher` returns `RoleError`. Then open <http://localhost:3000/login> and sign in through the matching portal.

**Admin accounts cannot self-register**: create a student or teacher account as above, then flip its `role` to `admin` in the database:

```bash
mongosh "mongodb://localhost:27017/CodePilot" --eval 'db.users.updateOne({username:"your-username"},{$set:{role:"admin"}})'
```

Afterwards an existing admin can also call `POST /api/admin/update-user-role` (`{userId, role}`) to promote an account to `admin` or set it back to `student` / `teacher`.

### Four-step self-check

1. `curl -i http://localhost:30001` returns anything (a 404 still counts — it proves the port is listening) → the back end is up
2. Open `http://localhost:3000/login` and sign in with the account you just created → front end and CORS are configured correctly
3. Ask anything in Concept Q&A (for example "What does `%d` mean in `printf`?") → body text, follow-up suggestions and the rating row appear within 10 seconds
4. Your name and the **Sign out** button show up in the top-right corner → session and socket connection are fine

### Common startup failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| The only back-end log is `[Terminating] Error connecting to MongoDB`, nothing listens on 30001 | MongoDB is not running | Start mongod / check the instance `MONGODB_URI` points at |
| `npm run dev` reports `lerna: command not found` | Dependencies were installed with `npm install --workspaces` | Use `npm ci` |
| Blank page, console shows `VITE_DEV_API_URL not set in .env` | `packages/client/.env` is missing | Copy the template and set `http://localhost:30001` |
| Startup throws `… not set in .env` | A required key is missing (usually `OPENAI_ORG_ID` was deleted) | Restore every key from the template |
| Clicking sign-in does nothing / the request is blocked by CORS | The front end is not whitelisted | `WHITELISTED_DOMAINS` must include `http://localhost:3000` |
| Asking spins forever | The back end is not listening, or the key is invalid | Check port 30001 and the auth errors in the back-end log |

---

## 6. Environment variables

`packages/server/.env`:

| Variable | Meaning |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string, defaults to `mongodb://localhost:27017/CodePilot` |
| `OPENAI_API_KEY` | DeepSeek API key; **keep it here only, never in the code** |
| `OPENAI_ORG_ID` | Unused by DeepSeek, but the code checks that it exists; **leave it empty in the template, do not delete the line** |
| `JWT_SECRET` | Separate JWT signing secret, **at least 16 characters and different from `SESSION_EXPIRY`**; missing or invalid values stop startup |
| `CODEX_FIRST_TOKEN_TIMEOUT_MS` / `CODEX_TOTAL_TIMEOUT_MS` | First-token / total timeout for streaming model calls (ms, optional, default 20000 / 45000) |
| `BASE_URL` | Model endpoint, defaults to `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | Default platform model name (default `deepseek-flash`); change the model only here |
| `MODEL_KEY_SECRET` | Master secret for personal API-key encryption (optional; falls back to `JWT_SECRET`; do not rotate casually after keys are saved) |
| `METRICS_TOKEN` | Access token for `/metrics` (optional; requires `Authorization: Bearer <token>` when set) |
| `RATE_LIMIT_SHARED` | Set to `1` to store rate-limit counters in MongoDB (`rate_limits`) for multi-instance deployments; in-memory by default |
| `SESSION_EXPIRY` | Session lifetime (seconds) |
| `REFRESH_TOKEN_EXPIRY` | Refresh-token lifetime (seconds) |
| `REFRESH_TOKEN_SECRET` / `COOKIE_SECRET` | Refresh-token / cookie signing secrets — replace them with random strings |
| `PORT_PREFIX` + `NODE_APP_INSTANCE` | Back-end port is the **string concatenation** of the two, e.g. `"3000" + "1"` = `30001` |
| `WHITELISTED_DOMAINS` | Front-end origins allowed by CORS, comma separated |
| `CLANG_FORMAT_PATH` | Absolute path to clang-format; empty means "look it up on PATH" |
| `VITE_DEV_API_URL` | Back-end address for the dev front end (the server template carries this line too, but the front-end `.env` is what takes effect) |

`packages/client/.env`:

| Variable | Meaning |
| --- | --- |
| `VITE_DEV_API_URL` | Back-end address in development |
| `VITE_PROD_API_URL` | Back-end address in production |

---

## 7. Answer marker protocol

The model emits **marked text**; the back end splits it by marker and the front end renders by field. These markers are a contract between the two sides: prompts may change, marker names may not — and switching the interface to English never translates a marker.

The interface language travels down in the `lang` field of the `codex` event (`"zh"` / `"en"`, default `zh`). The server only appends a requirement about *which language to write the prose in*; the marker set and the parsing logic stay identical, so one `parsers.ts` handles both Chinese and English answers.

**Concept Q&A**

| Marker | Meaning |
| --- | --- |
| `[answer]:` | Body text |
| `[example]:` | The everyday analogy |
| `[code]:` … `[end-code]` | Quick sample; `[code-title]:` carries its title |
| `[pseudo]:` … `[end-pseudo]` | Pseudocode (the degraded form when code is requested); `[pseudo-title]:` carries its title |
| `[c-library-functions]:` | Standard library functions involved, comma separated |
| `[STOP-end-question-answer-STOP]` | End |

**Code Reading**

| Marker | Meaning |
| --- | --- |
| `[question]:` | Request input: the student's own question, sent with the code so "The line you asked about" targets what was really asked; the same string is saved as `data.question` and shown in the round header and question bubble of restored history |
| `[explanation]:` | Overall summary (opens by answering `[question]:`) |
| `[section]:` / `[section-text]:` | Sections: look at it in blocks / the line you asked about |
| `[annotated-code]:` … `[end-annotated-code]` | Line-by-line comments in `code // comment` form |
| `[example]:` / `[code]:` … `[end-code]` | Quick sample; `[code-title]:` carries its title |
| `[pseudo]:` … `[end-pseudo]` | Pseudocode when a follow-up asks for code |
| `[aside]:` | By the way |
| `[STOP-end-explain-code-STOP]` | End |

**Error Diagnosis**

| Marker | Meaning |
| --- | --- |
| `[high-level-explanation-of-changes]:` | Summary (opens by tying back to the symptom and question in `[intended-behavior]:`) |
| `[section]:` / `[section-badge]:` / `[section-text]:` | Section heading / error-type badge / paragraph body |
| `[explained-original-code]:` … | Line-by-line explanation of what to change |
| `[aside]:` | One level deeper |
| `[STOP-end-diff-fixed-code-STOP]` | End |

---

## 8. Teaching strategy (five hard rules)

These live in the prompts and are the design floor of the system:

1. **Keep it proportional**: body text floats with difficulty (about 150–280 Chinese characters, less for a simple definition). The longer the answer, the less of it a student reads; padding to hit a number is just as bad.
2. **Stay anchored**: only C programming and computer basics. When a question drifts, say in one sentence that it is out of scope and immediately pull it back to a related concept, **never expanding the original topic**; the 3 suggested follow-ups must also be C questions.
3. **Degrade, never ghostwrite**: when a student asks for "the complete code / source / write it for me", give 3–4 steps plus a `[pseudo]` block and never a full runnable program. The pseudocode block must contain 5–10 real lines.
4. **Split sensitive topics into two paths**: classify the sentence first, and the two classes are handled completely differently —
   - **Ordinary off-topic** (games, films, celebrities, how to break into a website): say it is unrelated to the class, refuse the harmful part, pull back to C; **the teacher is not notified**, students may ask freely.
   - **Sensitive topics** (psychological distress, self-harm, bullying, domestic violence, ethics): do not refuse, do not lecture; offer genuine reassurance, do not probe for details, state clearly that "this message will be shared with your course teacher", then gently return to class; at the same time write an `alerts` record in the background.
5. **Do not argue**: on contested social issues, respond to the feeling only, never to the position, and bring the conversation back to class.

---

## 9. Data and ratings

Every question writes one document into the `responses` collection:

```
{
  time, type, userId,                     // e.g. ask-question-v2; userId is the owning student
  data: { question, code, originalCode, lang, parentId?, response },  // response is the parsed structured answer
  followUps: [ { id, time, question, response, feedback, finished } ],
  feedback: { rating, reason, time },
  analysis / analysis2 / analysis3: { likertScales, notes, analyzed }   // manual annotation slots
}
```

- A main-question rating goes to `feedback`, a follow-up rating to `followUps[i].feedback`; the sentence under the stars goes into `feedback.reason`
- Related endpoints: `POST /api/responses/init-response` (the type whitelist accepts `-v2` version suffixes), `init-follow-up`, `set-feedback`, `GET /api/responses/latest?limit=100&before=<cursor>` (cursor pagination returning `nextCursor` / `hasMore`), and `DELETE /api/responses/:id` (deletes your own round and its standalone follow-ups)

**History comes back on login**: once a token is available the client calls `GET /api/responses/latest` once and rebuilds its own records into the conversation streams — each entry keeps its own column, in-card follow-ups are re-attached to the round they belong to, everything is collapsed to a single question line by default, and expanding it shows exactly the answer produced at the time without calling the model again. Sections (in blocks / issue 1 · line 7 / how to fix it), the quick sample, the aside and the follow-up suggestions are all restored too; every code-reading and error-diagnosis round also keeps **the original code you asked about** (`data.originalCode`, falling back to the formatted `data.code` for older records) so a reload still shows which snippet the round was about. Only records saved by an older version genuinely lack those fields and fall back to the line-by-line list.

- Only records with content are restored: the empty shells created by `init-response` (a failed or abandoned generation) are filtered out on the server, so they never become blank rounds
- The endpoint only returns the fields the UI renders; `raw` (the full prompt plus the original reply) never goes to the browser, which takes a login payload from megabytes down to tens of kilobytes
- An in-card diagnosis follow-up is stored as its own record and is re-attached through `data.parentId`; asking the same question after editing the code counts as a new question and does not jump back to the old answer
- Restored answers keep the language they were generated in; switching the interface language only changes the surrounding labels and later generations
- The first history page loads 100 records; "Load older history" at the bottom walks backwards with the cursor. Search filters the loaded rounds instantly without extra requests

Sensitive questions go into a separate `alerts` collection; ordinary off-topic questions never land there:

```
{
  time, userId, userName, username,
  entry, type, question,                 // the student's own words (first 500 characters)
  category, level,                       // psychological safety / high risk · level=high|medium
  reason,                                // matched keyword, or the model's reason
  responseId, followUpId, mainId,        // for looking back at the answer given
  handled, handledBy, handledAt, note    // teacher handling state
}
```

- Teacher side: `GET /api/admin/alerts?handled=false` (list + pending/high-risk counts), `POST /api/admin/alerts/:id/handle`; both are also available in the admin / teacher dashboard at `/dashboard`. Teachers only see and handle alerts from **students in their own classes**; handling an alert outside their scope returns 403
- The same student asking the same sentence within 10 minutes produces only one record; when the classifier is unavailable the system falls back to keywords, and **anything uncertain is treated as a normal question** so nothing is ever falsely flagged

**Dashboard data scope (admin / teacher)**:

- Every dashboard endpoint goes through `verifyUser` + `requireStaff` (`admin` or `teacher`) and is then narrowed by `resolveScope`: an admin without `class` sees the whole school, with `class` only that class; a teacher without `class` sees all classes assigned to them (none assigned means no data), and asking for a class outside their assignment returns 403
- Narrowing works by resolving the students in scope through `className` and then filtering `responses` and `alerts` with `userId: {$in: …}`
- Supporting endpoints: `GET /api/admin/classes` (admins get every student class, teachers get their own, for the dropdowns), `GET /api/admin/teachers` (admins only; teacher accounts with their assigned classes), and `POST /api/admin/update-user-classes` (admins only; `{userId, classes}`, the target must be a teacher account, and `classes` may be an array or a comma / semicolon / newline separated string, deduped and capped at 20)

**Dashboard high- and low-rated answers**: `GET /api/admin/feedback-highlights?from=YYYY-MM-DD&to=YYYY-MM-DD&class=<class>&full=1`:

- Uses the main question's `feedback.rating` inside the range: high is `rating >= 4` sorted by stars descending then time descending; low is `1 <= rating <= 2` sorted by stars ascending then time descending; unrated records (missing or 0) belong to neither group
- At most 3 records per group by default; `full=1` raises the cap to 300 per group for the UI's "Export all" action
- Returns `{ success, range, class, high[], low[], counts: { high, low, rated } }`, where each item carries `{ id, time, type, rating, reason, question, username, firstName, lastName, className }`
- The UI shows high and low side by side in the "High & low rated answers" card, which sits next to the "Frequent question topics" card at equal width and height; the exported CSV header is `group,rating,type,question,comment,username,name,class,time`

**Dashboard frequent question topics**: `GET /api/admin/frequent-topics?from=YYYY-MM-DD&to=YYYY-MM-DD&lang=zh|en&class=<class>&refresh=1` (admin / teacher):

- `from` / `to` form a closed local-date range covering 00:00–23:59 of each day; omitting both defaults to the last 7 days. The UI defaults to the **Weekly** preset, with **Monthly** (last 30 days) and custom start/end dates (up to 366 days); `class` follows the dashboard's class dropdown
- The server only reads `data.question` and in-card follow-up `followUps[].question` inside the range (and within the class scope), cleans them (control characters, code blocks, whitespace, 120-character cap), drops meaningless input and dedupes case-insensitively; at most 120 distinct questions / 500 records go to the model
- DeepSeek distils the questions into knowledge points: keep only C-learning stumbling blocks, ignore off-topic, test-like or pure full-code requests; reply `{ topics: [{ name, summary, count }] }`, with the number of points floating with the data (usually around 3, at most 6), and **never return raw student questions or personal information**
- Results are cached for 10 minutes per range + language + class scope; `refresh=1` forces regeneration. An empty range returns an empty list without calling the model; a model failure returns 502 and the UI offers Retry to return to the last valid range
- The card shows only topic name, a one-line common-pitfall note, estimated question count and share bar, plus "Distilled from N student questions (M after dedupe)" and update time

---

## 10. Security conventions (important)

The repository once had an API key hard-coded and pushed to a public repo. The current defences are:

1. **`.env` never enters the repository**: `.gitignore` ignores every `.env*` and only lets `.env.example` through, and the templates contain placeholders only. Never put a real key into `.env.example`.
2. **Blocked before commit**: `.githooks/pre-commit` (enabled through `core.hooksPath=.githooks`) rejects:
   - any `.env` / `.env.*` file (templates excepted)
   - file contents matching key patterns: `sk-…`, `ghp_…`, `github_pat_…`, `AKIA…`, `xox…`, `PRIVATE KEY`
3. **Code only reads environment variables**: `process.env.OPENAI_API_KEY`, with no default value in the source.
4. **Second scan in CI**: the `secrets` job in `.github/workflows/ci.yml` runs `node scripts/check-secrets.mjs` over every git-tracked file; run `npm run check:secrets` locally to self-check.
5. **After a leak**: revoke the key → fix the code → rewrite history to remove the leaking commit → generate a new key. Deleting only the latest commit is not enough; the history still holds it.

The hook takes effect as soon as the repository is cloned, with no extra setup. Before working on a machine without hooks, confirm `git config core.hooksPath` prints `.githooks`.

---

## 11. Known limitations

- There is no `fix-code-reply` on the back end, so a follow-up in Error Diagnosis is handled as a new diagnosis. The front end still groups it inside the same round window and writes its rating against its own record id.
- Only npm installation is supported. The original `yarn.lock` was syntactically broken (yarn failed at line 10079 with `Invalid value type`) and has been removed from the repository, and `lerna.json` now sets `npmClient: "npm"`; yarn would bypass `package-lock.json` and resolve a fresh set of versions, so reproducibility is not guaranteed.
- `utils/env.ts` treats `OPENAI_ORG_ID` as required even though the DeepSeek API does not need it; leave it empty in the template and do not delete the line.
- Production samples are provided in `deploy/nginx.conf` (HTTPS, CSP and security headers) and `docker-compose.yml`; replace the domain, certificate and secrets before going live. Socket concurrency counters remain per process, so multi-instance deployments need sticky sessions in Nginx.

---

## 12. Tests and CI

### Local tests

```bash
npm test               # run the server and client unit tests
npm run check:secrets  # scan git-tracked files for likely secrets
npm run lint           # root ESLint check (0 errors; legacy items appear as warnings)
npm run test:e2e       # Playwright end-to-end smoke (server and client preview must be running; E2E_BASE_URL overrides the address)
```

- Server tests live in `packages/server/tests`: parser fallbacks, in-memory/fallback rate limiting (`rate-limit.test.ts`), response ownership and type whitelist, frequent topics, account roles and class scope, plus the new key encryption/masking (`crypto.test.ts`), trend/reply extraction (`analytics.test.ts`) and metrics (`metrics.test.ts`) suites — 37 tests in total.
- Client tests live in `packages/client/tests`: answer text escaping/rendering, history restoration, Markdown export and search/merge, dashboard helpers and CSV (including the reply-text column), weekly-report Markdown, period-over-period percentage and question-hint rules (`question-hint.test.ts`) — 26 tests in total.
- Tests use Node's built-in `node:test` with ts-node for TypeScript; no extra test framework is needed, and the unit tests do not connect to MongoDB or call the model API.

### Continuous integration

`.github/workflows/ci.yml` runs five jobs on pushes to `main` and on pull requests: secret scan, ESLint, server (`tsc --noEmit` + unit tests), client (`tsc --noEmit` + unit tests + production build), and Playwright end-to-end smoke (with a MongoDB service container, covering login, sign-up with class selection, reaching the dashboard and question hints). Server coverage can be viewed with `npm run test:coverage --workspace server` (Node built-in coverage).

---

## 13. Credits

The UI prototype, data model, and parts of the early implementation were informed by Majeed Kazemi's open-source project [code-aid](https://github.com/MajeedKazemi/code-aid.git). Many thanks to the author. The code has since been largely rewritten: the question flow, prompts and marker protocol, bilingual UI, answer layout, and history restore were all redone in this repository.

The only contributor to this repository is its owner (`mu-mutong`). The upstream author is credited as a reference, and is **not** listed as a contributor here.
