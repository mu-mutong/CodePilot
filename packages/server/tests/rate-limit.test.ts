import test from "node:test";
import assert from "node:assert/strict";

import {
    consume,
    consumeAny,
    peek,
    peekAny,
    bump,
    bumpAny,
    resetKey,
    resetKeyAny,
    __clearAllForTest,
} from "../utils/rate-limit";

test.beforeEach(() => __clearAllForTest());

test("consume 在窗口内计数，到达上限后拒绝", () => {
    const first = consume("k1", 60_000, 2);
    const second = consume("k1", 60_000, 2);
    const third = consume("k1", 60_000, 2);

    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);

    assert.equal(third.allowed, false);
    assert.equal(third.remaining, 0);
    assert.ok(third.retryAfter > 0);
});

test("peek 只读不计数，bump 单独记失败次数", () => {
    assert.equal(peek("login", 2).allowed, true);
    assert.equal(consume("login", 60_000, 2).allowed, true);

    bump("login", 60_000);
    bump("login", 60_000);

    const blocked = peek("login", 2);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfter > 0);

    // 不同的 key 互不影响
    assert.equal(peek("login-other", 2).allowed, true);
});

test("resetKey 清空计数，窗口过期后自动重置", async () => {
    consume("k2", 50, 1);
    assert.equal(consume("k2", 50, 1).allowed, false);

    resetKey("k2");
    assert.equal(consume("k2", 50, 1).allowed, true);

    await new Promise((resolve) => setTimeout(resolve, 70));
    assert.equal(consume("k2", 50, 1).allowed, true);
});

test("未开启 RATE_LIMIT_SHARED 时 *Any 走内存限流（与同步版本行为一致）", async () => {
    delete process.env.RATE_LIMIT_SHARED;

    assert.equal((await consumeAny("any-1", 60_000, 2)).remaining, 1);
    assert.equal((await consumeAny("any-1", 60_000, 2)).allowed, true);
    assert.equal((await consumeAny("any-1", 60_000, 2)).allowed, false);

    await bumpAny("any-login", 60_000);
    assert.equal((await peekAny("any-login", 1)).allowed, false);
    await resetKeyAny("any-login");
    assert.equal((await peekAny("any-login", 1)).allowed, true);
});
