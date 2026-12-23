import test from "node:test";
import assert from "node:assert/strict";

import {
    checkQuestionHint,
    containsKeyword,
} from "../src/components/question-hint";

test("checkQuestionHint 空输入不提示，过短给 info 提示", () => {
    assert.deepEqual(checkQuestionHint(""), { key: null, level: null });
    assert.deepEqual(checkQuestionHint("   "), { key: null, level: null });
    assert.deepEqual(checkQuestionHint("指针"), { key: "short", level: "info" });
});

test("checkQuestionHint 识别偏题内容与敏感内容", () => {
    assert.equal(checkQuestionHint("今晚有什么好看的电影推荐").key, "offtopic");
    assert.equal(
        checkQuestionHint("推荐一个好玩的 game 给我").key,
        "offtopic"
    );
    assert.equal(checkQuestionHint("我不想活了怎么办").level, "alert");
    assert.equal(checkQuestionHint("suicide").key, "sensitive");
});

test("checkQuestionHint 正常编程问题不提示", () => {
    assert.deepEqual(
        checkQuestionHint("为什么这段 C 代码的数组会越界？"),
        { key: null, level: null }
    );
    assert.equal(containsKeyword("Hello World", ["world"]), true);
    assert.equal(containsKeyword("Hello", ["bye"]), false);
});
