/* ============================================================================
 * 界面文案：中文 / 英文两套，key 一一对应
 * 只放 UI 上出现的字，模型生成的内容由服务端按 lang 决定语言，不在这里
 * ==========================================================================*/

export type Lang = "zh" | "en";

export interface EntryCopy {
    label: string;
    hint: string;
    title: string;
    submitHint: string;
    button: string;
    prompt?: string;
    placeholder: string;
}

export interface Dictionary {
    langName: string;
    switchLabel: string;
    login: Record<string, string>;
    nav: Record<string, string>;
    panel: Record<string, string>;
    thread: Record<string, string>;
    round: Record<string, string>;
    top: Record<string, string>;
    toast: Record<string, string>;
    tips: Record<string, string>;
    rating: Record<string, string>;
    comment: Record<string, string>;
    sample: Record<string, string>;
    pseudo: Record<string, string>;
    disclaimer: Record<string, string>;
    inline: Record<string, string>;
    head: Record<string, string>;
    entries: Record<"ask" | "read" | "diag", EntryCopy>;
    defaults: Record<"ask" | "read" | "diag", string>;
}

const zh: Dictionary = {
    langName: "中文",
    switchLabel: "语言",
    login: {
        welcomeBack: "欢迎回来 👋",
        createAccount: "创建账户",
        subLogin: "用课程账号登录，开始本周的编程练习",
        subRegister: "填写下面的信息，完成课程账号注册",
        name: "姓名",
        namePh: "请输入姓名",
        roleLabel: "登录身份",
        roleStudent: "学生",
        roleTeacher: "教师",
        classLabel: "班级",
        classPh: "例如：2023 级 1 班",
        classSelectPh: "请选择班级",
        classOther: "其他班级（手动填写）",
        teacherHint: "教师账号注册后由管理员分配班级；工作区与看板入口和学生端一致。",
        username: "学号 / 用户名",
        usernamePh: "请输入学号",
        usernameTeacher: "用户名 / 工号",
        usernameTeacherPh: "请输入用户名或工号",
        password: "密码",
        wait: "请稍候…",
        login: "登录",
        register: "注册并登录",
        noAccount: "还没有账号？",
        hasAccount: "已经有账号？",
        toRegister: "用课程邀请码注册",
        toLogin: "返回登录",
        notice: "仅供课程教学使用 · 交互记录用于教学研究",
        tagline: "为 C 语言课堂设计的受限型 GenAI 助手",
        bullet1: "只有三个固定入口：概念问答、代码理解、错误诊断",
        bullet2: "要完整代码的请求会被降级为步骤与伪代码",
        bullet3: "每次回答附举例、三个追问与 1–5 分评分",
        errEmpty: "请填写用户名和密码",
        errName: "请填写姓名",
        errClass: "请填写班级",
        errBad: "用户名或密码不正确",
        errRole: "账号身份与所选入口不一致，请切换后重试",
        errSignup: "注册失败，用户名可能已被占用",
        errNet: "网络异常，请稍后重试",
    },
    nav: {
        welcome: "欢迎，{name}",
        defaultName: "同学",
        avatarAlt: "用户",
        dashboard: "教学看板",
        logout: "退出登录",
    },
    panel: {
        entriesTitle: "三个入口",
        entryNote:
            "界面只提供这三个入口，每个入口单独记录本次对话。先判断自己的问题是概念不懂、代码读不懂，还是代码有错，再选对应入口。",
        recentTitle: "最近对话",
        recentEmpty: "暂无历史记录",
    },
    thread: {
        meta: "本次对话 · {n} 轮",
        collapseAll: "全部折叠",
        expandAll: "全部展开",
        newTopic: "新提问",
        examplePrefix: "例：",
        placeholderEmpty: "把你的追问写清楚…",
        groupNo: "第 {n} 轮",
        groupCount: "含 {n} 次追问",
        expand: "展开",
        fold: "收起",
        codeOnly: "{label}（一段代码）",
        searchPlaceholder: "搜索问题、回答或代码…",
        searchClear: "清空",
        searchEmpty: "没有匹配的轮次",
        exportBtn: "导出 Markdown",
        deleteBtn: "删除",
        bookmarkBtn: "☆ 收藏",
        bookmarkedBtn: "★ 已收藏",
        bookmarked: "已加入收藏",
        unbookmarked: "已取消收藏",
        bookmarkFailed: "收藏操作失败，请稍后重试",
        confirmDelete: "删除这一轮？删除后无法恢复。",
        deleted: "这一轮已删除",
        deleteFailed: "删除失败，请稍后再试",
        exported: "已导出 Markdown 文件",
        loadMore: "加载更早的记录",
        loadingMore: "正在加载…",
    },
    round: {
        followTag: "追问 {n}",
        loading: "正在生成回答…",
        empty: "这次没有拿到回答，请再试一次。",
        codeTag: "提问时的代码",
        codeLines: "共 {n} 行",
        codeExpand: "展开代码",
        codeFold: "收起代码",
        stop: "停止生成",
        cancelled: "已停止生成，可以重试或换个问法",
        retry: "重试一下",
    },
    top: {
        editCode: "编辑代码",
        doneEdit: "完成编辑",
        chipReturn: "示例：`return 0` 到底有什么用？",
        chipSystem: "示例：帮我写一个完整的通讯录管理系统",
        chipReturnAsk: "return 0 到底有什么用？不写会怎样？",
        chipSystemAsk: "帮我写一个完整的通讯录管理系统，要有增删改查。",
    },
    toast: {
        needQuestion: "请先输入问题",
        needCode: "请先粘贴或输入代码",
        initFailed: "初始化失败，请重试",
        submitted: "已提交 · 顶部输入框已清空",
        submitFailed: "提交失败，请重试",
        followFailed: "追问失败，请重试",
        followNoRecord: "追问没能建立，刷新页面后再试一次",
        followSent: "追问已提交，正在生成…",
        rated: "评分已写入本次交互记录",
        rateFailed: "评分提交失败",
        commentEmpty: "先写一句评价再提交",
        commentNeedRate: "先点一下星星打分，再写评价",
        commentSent: "评价已提交，谢谢你的反馈",
        commentFailed: "评价提交失败，请稍后再试",
        noSocket: "连接还没建立好，刷新页面后再试一次",
        generateFailed: "这次没能生成回答，请再试一次",
        generateTimeout: "这次等太久没等到回答，请再试一次",
        followEmpty: "先写一句追问，或直接点上面的推荐问题",
        duplicated: "这个问题已在第 {n} 轮回答过",
    },
    tips: {
        example: "举个例子",
        aside: "顺带一提",
        deeper: "再深一层",
        diagBoundary: "按错误诊断的边界",
        diagBoundaryText:
            "这里只给位置、类型和方向，不生成改好的完整代码。把这几处改过来、再跑一次，是你自己的练习；如果改完还有问题，把新的现象再提交一次即可。",
    },
    rating: {
        starLabel: "{n} 星",
        ask: "这个回答对你有帮助吗？",
        read: "这个解释对你有帮助吗？",
        diag: "这次诊断对你有帮助吗？",
        rated: "已评分 {n} 分 · 已写入本次交互记录",
        notRated: "评分会写入本次交互记录",
    },
    comment: {
        placeholder: "想补充一句？比如哪里还没讲清楚（可选）",
        donePlaceholder: "评价已记录，谢谢你的这句话",
        submit: "提交",
        done: "已提交",
    },
    sample: {
        tag: "用法小样例",
        copy: "复制代码",
        copyHint: "复制这段代码到剪贴板",
        copied: "已复制",
        use: "填入编辑器",
        used: "样例代码已填入编辑器",
    },
    disclaimer: {
        title: "使用须知",
        point1: "工具生成的回答有时会显得过于笃定，也可能有小错误，请以教材和课堂讲解为准。",
        point2: "为持续改进系统，所有学生的使用数据都会被记录。",
        point3: "只有明确同意参与研究的学生数据，才会用于研究分析。",
        contact: "如有疑问或顾虑，请联系：",
        email: "p2413231@mpu.edu.mo",
        accept: "我已知晓",
    },
    pseudo: {
        tag: "思路 · 伪代码",
        hint: "按课程约定，不给完整代码",
    },
    inline: {
        label: "在这一轮继续追问",
        count: "追加为本轮第 {n} 条追问",
        hint: "追问接在本轮里，不会再开一个窗口；要开新一轮请用顶部提问",
        newTopic: "改问新内容",
        submit: "追问",
    },
    head: {
        read: "代码解释",
        diag: "诊断结果",
        ask: "回答 · 概念解释",
        suggestions: "你可能接着问：",
        lineNotesRead: "逐行看",
        lineNotesDiag: "要改的位置",
    },
    entries: {
        ask: {
            label: "概念问答",
            hint: "一个知识点没弄懂",
            title: "概念问答",
            submitHint: "回答以自然语言为主，不提供多行可执行代码",
            button: "提问",
            placeholder: "return 0 到底有什么用？不写会怎样？",
        },
        read: {
            label: "代码理解",
            hint: "这段代码在做什么",
            title: "代码理解",
            submitHint: "只解释这段代码在做什么，不给出改写后的代码",
            button: "解释这段代码",
            prompt: "你想弄懂哪一部分？",
            placeholder:
                "例：swap(&arr[j], &arr[j + 1]) 这里为什么一定要取地址？",
        },
        diag: {
            label: "错误诊断",
            hint: "报错在哪、为什么",
            title: "错误诊断",
            submitHint: "只给位置、类型和修正方向，不生成改好的代码",
            button: "诊断这段代码",
            prompt: "出错的现象是什么？",
            placeholder: "例：输入 3 之后程序直接崩了，什么都没打印出来。",
        },
    },
    defaults: {
        ask: "return 0 到底有什么用？不写会怎样？",
        read: "swap(&arr[j], &arr[j + 1]) 这里为什么一定要取地址？",
        diag: "输入 3 之后程序直接崩了，什么都没打印出来。",
    },
};

const en: Dictionary = {
    langName: "English",
    switchLabel: "Language",
    login: {
        welcomeBack: "Welcome back 👋",
        createAccount: "Create an account",
        subLogin: "Sign in with your course account to start this week's practice",
        subRegister: "Fill in the details below to set up your course account",
        name: "Name",
        namePh: "Your name",
        roleLabel: "Sign in as",
        roleStudent: "Student",
        roleTeacher: "Teacher",
        classLabel: "Class",
        classPh: "e.g. Class 1, 2023 intake",
        classSelectPh: "Select a class",
        classOther: "Other class (enter manually)",
        teacherHint:
            "Teacher accounts are assigned classes by an administrator after sign-up; the workspace and dashboard work the same way.",
        username: "Student ID / username",
        usernamePh: "Your student ID",
        usernameTeacher: "Username / staff ID",
        usernameTeacherPh: "Your username or staff ID",
        password: "Password",
        wait: "Please wait…",
        login: "Sign in",
        register: "Sign up and continue",
        noAccount: "No account yet?",
        hasAccount: "Already have an account?",
        toRegister: "Sign up with a course code",
        toLogin: "Back to sign in",
        notice: "For classroom use only · Interactions are recorded for teaching research",
        tagline: "A constrained GenAI assistant built for the C programming classroom",
        bullet1: "Only three fixed entries: Concept Q&A, Code Reading, Error Diagnosis",
        bullet2: "Requests for full code are downgraded to steps and pseudocode",
        bullet3: "Every answer comes with an example, three follow-ups and a 1–5 rating",
        errEmpty: "Please enter your username and password",
        errName: "Please enter your name",
        errClass: "Please enter your class",
        errBad: "Incorrect username or password",
        errRole: "This account does not match the selected role — switch and try again",
        errSignup: "Sign-up failed — the username may already be taken",
        errNet: "Network error, please try again later",
    },
    nav: {
        welcome: "Hi, {name}",
        defaultName: "student",
        avatarAlt: "user",
        dashboard: "Dashboard",
        logout: "Sign out",
    },
    panel: {
        entriesTitle: "Three entries",
        entryNote:
            "The interface offers only these three entries, and each one keeps its own conversation. Decide first whether you are stuck on a concept, on reading code, or on a bug — then pick the matching entry.",
        recentTitle: "Recent",
        recentEmpty: "Nothing here yet",
    },
    thread: {
        meta: "This conversation · {n} round{s}",
        collapseAll: "Collapse all",
        expandAll: "Expand all",
        newTopic: "New question",
        examplePrefix: "e.g. ",
        placeholderEmpty: "Write your follow-up clearly…",
        groupNo: "Round {n}",
        groupCount: "{n} follow-up{s}",
        expand: "Expand",
        fold: "Collapse",
        codeOnly: "{label} (a block of code)",
        searchPlaceholder: "Search questions, answers or code…",
        searchClear: "Clear",
        searchEmpty: "No matching rounds",
        exportBtn: "Export Markdown",
        deleteBtn: "Delete",
        bookmarkBtn: "☆ Bookmark",
        bookmarkedBtn: "★ Bookmarked",
        bookmarked: "Added to bookmarks",
        unbookmarked: "Removed from bookmarks",
        bookmarkFailed: "Bookmark failed, please try again",
        confirmDelete: "Delete this round? This cannot be undone.",
        deleted: "Round deleted",
        deleteFailed: "Could not delete — please try again",
        exported: "Markdown file exported",
        loadMore: "Load older history",
        loadingMore: "Loading…",
    },
    round: {
        followTag: "Follow-up {n}",
        loading: "Generating the answer…",
        empty: "No answer came back this time — please try again.",
        codeTag: "Code you asked about",
        codeLines: "{n} line{s}",
        codeExpand: "Show code",
        codeFold: "Hide code",
        stop: "Stop generating",
        cancelled: "Generation stopped — retry or rephrase it",
        retry: "Try again",
    },
    top: {
        editCode: "Edit code",
        doneEdit: "Done editing",
        chipReturn: "Try: what does `return 0` actually do?",
        chipSystem: "Try: write me a complete contact management system",
        chipReturnAsk:
            "What does return 0 actually do? What if I leave it out?",
        chipSystemAsk:
            "Write me a complete contact management system with add, delete, update and search.",
    },
    toast: {
        needQuestion: "Please type your question first",
        needCode: "Please paste or type some code first",
        initFailed: "Could not start this round, please retry",
        submitted: "Submitted · the input above has been cleared",
        submitFailed: "Submission failed, please retry",
        followFailed: "Follow-up failed, please retry",
        followNoRecord: "This follow-up could not be created — reload and try again",
        followSent: "Follow-up sent, generating…",
        rated: "Rating saved to this interaction",
        rateFailed: "Rating could not be saved",
        commentEmpty: "Write a sentence before submitting",
        commentNeedRate: "Pick a star rating first, then write your comment",
        commentSent: "Comment saved, thanks for the feedback",
        commentFailed: "Comment could not be saved, please try later",
        noSocket: "The connection is not ready yet — reload the page and try again",
        generateFailed: "This answer could not be generated, please try again",
        generateTimeout: "That took too long — please try again",
        followEmpty: "Write a follow-up, or click one of the suggestions above",
        duplicated: "This question was already answered in round {n}",
    },
    tips: {
        example: "A quick example",
        aside: "By the way",
        deeper: "One level deeper",
        diagBoundary: "Where diagnosis stops",
        diagBoundaryText:
            "This only gives the location, the error type and the direction — not the finished code. Fixing these spots and running it again is your practice; if something still goes wrong, submit the new symptom and we will look again.",
    },
    rating: {
        starLabel: "{n} star",
        ask: "Was this answer helpful?",
        read: "Was this explanation helpful?",
        diag: "Was this diagnosis helpful?",
        rated: "Rated {n} · saved to this interaction",
        notRated: "Your rating is saved to this interaction",
    },
    comment: {
        placeholder: "Anything to add? e.g. what is still unclear (optional)",
        donePlaceholder: "Comment saved — thank you for the note",
        submit: "Submit",
        done: "Submitted",
    },
    sample: {
        tag: "Quick sample",
        copy: "Copy code",
        copyHint: "Copy this code to the clipboard",
        copied: "Copied",
        use: "Use in editor",
        used: "Sample code copied into the editor",
    },
    disclaimer: {
        title: "Disclaimer",
        point1: "The tool may at times generate responses with excessive confidence or be slightly incorrect.",
        point2: "Usage data is being collected from all students to improve the system over time.",
        point3: "Only data collected from students who have provided informed consent will be used for research purposes.",
        contact: "If you have any questions or concerns, please contact",
        email: "p2413231@mpu.edu.mo",
        accept: "I understand",
    },
    pseudo: {
        tag: "Plan · pseudocode",
        hint: "Per course rules, no complete code",
    },
    inline: {
        label: "Keep asking in this round",
        count: "Adds follow-up {n} to this round",
        hint: "Follow-ups stay in this round and never open a new one; use the input at the top to start over",
        newTopic: "Ask something else",
        submit: "Ask",
    },
    head: {
        read: "Code explanation",
        diag: "Diagnosis",
        ask: "Answer · concept",
        suggestions: "You might ask next:",
        lineNotesRead: "Line by line",
        lineNotesDiag: "Where to change",
    },
    entries: {
        ask: {
            label: "Concept Q&A",
            hint: "One idea I don't get",
            title: "Concept Q&A",
            submitHint:
                "Answers stay in plain language — no multi-line runnable code",
            button: "Ask",
            placeholder:
                "What does return 0 actually do? What if I leave it out?",
        },
        read: {
            label: "Code Reading",
            hint: "What does this code do",
            title: "Code Reading",
            submitHint:
                "Explains what this code does, without rewriting it for you",
            button: "Explain this code",
            prompt: "Which part do you want to understand?",
            placeholder:
                "e.g. why does swap(&arr[j], &arr[j + 1]) have to take addresses?",
        },
        diag: {
            label: "Error Diagnosis",
            hint: "Where it breaks and why",
            title: "Error Diagnosis",
            submitHint:
                "Gives the location, the error type and the direction — not the fixed code",
            button: "Diagnose this code",
            prompt: "What happened when you ran it?",
            placeholder:
                "e.g. right after I typed 3 the program crashed and printed nothing.",
        },
    },
    defaults: {
        ask: "What does return 0 actually do? What if I leave it out?",
        read: "Why does swap(&arr[j], &arr[j + 1]) have to take addresses here?",
        diag: "After I typed 3 the program just crashed and printed nothing.",
    },
};

export const DICTIONARIES: Record<Lang, Dictionary> = { zh, en };
