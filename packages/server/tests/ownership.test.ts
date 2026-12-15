import test from "node:test";
import assert from "node:assert/strict";

import {
    ownsResponse,
    CODEX_TYPES,
    BASE_RESPONSE_TYPES,
    isValidBaseResponseType,
} from "../utils/ownership";

test("isValidBaseResponseType 只放行白名单内的类型", () => {
    for (const type of BASE_RESPONSE_TYPES) {
        assert.equal(isValidBaseResponseType(type), true, type);
    }

    for (const type of CODEX_TYPES) {
        const isBase = (BASE_RESPONSE_TYPES as readonly string[]).includes(type);
        assert.equal(
            isValidBaseResponseType(type),
            isBase,
            `reply 类型不应作为基础类型: ${type}`
        );
    }

    assert.equal(isValidBaseResponseType("admin"), false);
    assert.equal(isValidBaseResponseType("__proto__"), false);
    assert.equal(isValidBaseResponseType(""), false);
    assert.equal(isValidBaseResponseType(null), false);
    assert.equal(isValidBaseResponseType(123), false);
});

test("ownsResponse 对非法 id 直接返回 false，不访问数据库", async () => {
    assert.equal(await ownsResponse("507f1f77bcf86cd799439011", "not-id"), false);
    assert.equal(await ownsResponse("not-id", "not-id"), false);
    assert.equal(await ownsResponse("", ""), false);
    assert.equal(await ownsResponse(undefined, undefined), false);
});
