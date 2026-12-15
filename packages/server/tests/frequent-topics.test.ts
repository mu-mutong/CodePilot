import test from "node:test";
import assert from "node:assert/strict";

import {
    buildFrequentTopicsMessages,
    collectFrequentQuestions,
    normalizeDateRange,
    parseFrequentTopics,
    sanitizeQuestion,
} from "../utils/frequent-topics";

test("sanitizeQuestion 去掉控制字符与代码块、压缩空白并截断", () => {
    assert.equal(sanitizeQuestion("  printf  里的\t%d\n是什么意思？ "), "printf 里的 %d 是什么意思？");
    assert.equal(sanitizeQuestion("这段代码\n```c\nint main(){}\n```\n为什么报错"), "这段代码 为什么报错");
    assert.equal(sanitizeQuestion("a".repeat(200), 20), "a".repeat(20));
    assert.equal(sanitizeQuestion(123), "");
    assert.equal(sanitizeQuestion(null), "");
});

test("collectFrequentQuestions 清洗去重、统计追问并忽略无意义输入", () => {
    const docs = [
        { data: { question: "指针和数组有什么区别？" }, followUps: [] },
        { data: { question: "指针和数组有什么区别?" }, followUps: [{ question: "为什么数组名能当指针用" }] },
        { data: { question: "   " }, followUps: [{ question: "???" }] },
        { data: {}, followUps: [{ question: "scanf 里的 & 什么时候要写" }] },
        { data: { question: "指针和数组有什么区别？" } },
        null,
    ];

    const result = collectFrequentQuestions(docs);
    assert.equal(result.totalQuestions, 5);
    assert.equal(result.uniqueQuestions, 4);
    assert.equal(result.questions[0].count, 2);
    assert.ok(result.questions.some((q) => q.question === "scanf 里的 & 什么时候要写"));

    const capped = collectFrequentQuestions(docs, { maxUnique: 2 });
    assert.equal(capped.uniqueQuestions, 4);
    assert.equal(capped.questions.length, 2);
});

test("normalizeDateRange 默认最近 7 天并可校验非法输入", () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);
    const def = normalizeDateRange({}, now);
    assert.equal(def.ok, true);
    if (def.ok) {
        assert.equal(def.range.from, "2026-12-09");
        assert.equal(def.range.to, "2026-12-15");
        assert.equal(def.range.fromDate.getDate(), 9);
        assert.equal(def.range.fromDate.getHours(), 0);
        assert.equal(def.range.toDate.getHours(), 23);
        assert.equal(def.range.toDate.getMilliseconds(), 999);
    }

    const explicit = normalizeDateRange({ from: "2026-09-01", to: "2026-09-30" }, now);
    assert.equal(explicit.ok, true);
    if (explicit.ok) {
        assert.equal(explicit.range.from, "2026-09-01");
        assert.equal(explicit.range.to, "2026-09-30");
    }

    const bad = normalizeDateRange({ from: "2026-02-30", to: "2026-03-01" }, now);
    assert.deepEqual(bad, { ok: false, error: "INVALID_DATE" });

    const reversed = normalizeDateRange({ from: "2026-12-15", to: "2026-12-01" }, now);
    assert.deepEqual(reversed, { ok: false, error: "INVALID_RANGE" });

    const tooLong = normalizeDateRange({ from: "2024-01-01", to: "2026-12-15" }, now);
    assert.deepEqual(tooLong, { ok: false, error: "RANGE_TOO_LARGE" });
});

test("buildFrequentTopicsMessages 只给清洗后的提问并区分中英文要求", () => {
    const questions = [{ question: "指针越界为什么不一定崩溃", count: 3 }];
    const zh = buildFrequentTopicsMessages(questions, "zh", 5);
    assert.equal(zh.length, 2);
    assert.equal(zh[0].role, "system");
    assert.ok(zh[0].content.includes("不要罗列或复述学生原问题"));
    assert.ok(zh[1].content.includes("(x3) 指针越界为什么不一定崩溃"));
    assert.ok(zh[1].content.includes("共 5 条"));

    const en = buildFrequentTopicsMessages(questions, "en", 5);
    assert.ok(en[0].content.includes("Never list or quote"));
    assert.ok(en[1].content.includes("Total questions in this period: 5"));
});

test("parseFrequentTopics 容错代码块/前后说明并清洗字段", () => {
    const fenced = parseFrequentTopics(
        "```json\n{\"topics\":[{\"name\":\"指针与数组\",\"summary\":\"数组名退化成指针\",\"count\":4},{\"name\":\"指针与数组\",\"summary\":\"重复项\",\"count\":1},{\"name\":\"\",\"count\":2},{\"topic\":\"scanf 格式符\",\"hint\":\"忘记写 &\",\"frequency\":\"3\"}]}\n```"
    );
    assert.equal(fenced.length, 2);
    assert.deepEqual(fenced[0], { name: "指针与数组", summary: "数组名退化成指针", count: 4 });
    assert.deepEqual(fenced[1], { name: "scanf 格式符", summary: "忘记写 &", count: 3 });

    const withNoise = parseFrequentTopics(
        "好的，以下是结果：{\"topics\":[{\"name\":\"循环边界\",\"summary\":\"off-by-one\",\"count\":-2}]} 希望有帮助"
    );
    assert.deepEqual(withNoise, [{ name: "循环边界", summary: "off-by-one", count: 0 }]);

    const arrayForm = parseFrequentTopics(
        "[{\"name\":\"A\"},{\"name\":\"B\"},{\"name\":\"C\"},{\"name\":\"D\"},{\"name\":\"E\"},{\"name\":\"F\"},{\"name\":\"G\"}]"
    );
    assert.equal(arrayForm.length, 6);

    const longEnglish = parseFrequentTopics(
        "{\"topics\":[{\"name\":\"Pointers and address-of operator usage\",\"summary\":\"ok\",\"count\":1}]}"
    );
    assert.equal(longEnglish[0].name, "Pointers and address-of operator usage");

    assert.deepEqual(parseFrequentTopics("not json at all"), []);
    assert.deepEqual(parseFrequentTopics(""), []);
    assert.deepEqual(parseFrequentTopics(null), []);
    assert.deepEqual(parseFrequentTopics("{\"topics\":\"oops\"}"), []);
});
