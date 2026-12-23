import test from "node:test";
import assert from "node:assert/strict";

import {
    decryptSecret,
    encryptSecret,
    maskApiKey,
    normalizeModelApiKey,
} from "../utils/crypto";

test("encryptSecret / decryptSecret 往返一致，且每次密文不同", () => {
    const plain = "sk-demo1234567890";
    const a = encryptSecret(plain);
    const b = encryptSecret(plain);

    assert.notEqual(a, b, "相同明文两次加密应使用不同随机 iv");
    assert.ok(a.startsWith("v1:"));
    assert.equal(a.split(":").length, 4);
    assert.equal(decryptSecret(a), plain);
    assert.equal(decryptSecret(b), plain);
});

test("decryptSecret 对损坏或非法密文返回 null", () => {
    assert.equal(decryptSecret(""), null);
    assert.equal(decryptSecret("not-a-cipher"), null);
    assert.equal(decryptSecret("v1:aaa:bbb:ccc"), null);

    const good = encryptSecret("sk-good-key-123456");
    const parts = good.split(":");
    const tampered = [parts[0], parts[1], parts[2], parts[3].slice(0, -2) + "AA"].join(":");
    assert.equal(decryptSecret(tampered), null);
});

test("maskApiKey 只保留首尾 4 位，短 Key 全部隐藏", () => {
    assert.equal(maskApiKey("sk-demo1234567890"), "sk-d••••7890");
    assert.equal(maskApiKey("short"), "••••••");
    assert.equal(maskApiKey(""), "");
});

test("normalizeModelApiKey 校验长度并拒绝空白 / 控制字符", () => {
    assert.equal(normalizeModelApiKey("  sk-abcdefgh1234  "), "sk-abcdefgh1234");
    assert.equal(normalizeModelApiKey("short"), null);
    assert.equal(normalizeModelApiKey("sk-with space-12345"), null);
    assert.equal(normalizeModelApiKey("sk-line\nbreak-12345"), null);
    assert.equal(normalizeModelApiKey("x".repeat(201)), null);
    assert.equal(normalizeModelApiKey(12345678), null);
    assert.equal(normalizeModelApiKey(null), null);
});
