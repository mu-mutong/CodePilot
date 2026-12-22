import test from "node:test";
import assert from "node:assert/strict";

import { resolveScopeClasses, scopeCacheKey } from "../utils/class-scope";

test("管理员未指定班级时看全校，指定后只看该班级", () => {
    assert.deepEqual(resolveScopeClasses("admin", [], ""), {
        ok: true,
        classes: null,
    });
    assert.deepEqual(resolveScopeClasses("admin", [], "2023-1"), {
        ok: true,
        classes: ["2023-1"],
    });
});

test("教师只能看被分配的班级，请求未分配班级被拒绝", () => {
    assert.deepEqual(resolveScopeClasses("teacher", ["A", "B"], ""), {
        ok: true,
        classes: ["A", "B"],
    });
    assert.deepEqual(resolveScopeClasses("teacher", ["A", "B"], "B"), {
        ok: true,
        classes: ["B"],
    });
    assert.deepEqual(resolveScopeClasses("teacher", ["A"], "C"), {
        ok: false,
    });
});

test("教师没有分配班级时范围为空数组（无数据），学生角色被拒绝", () => {
    assert.deepEqual(resolveScopeClasses("teacher", [], ""), {
        ok: true,
        classes: [],
    });
    assert.deepEqual(resolveScopeClasses("teacher", undefined, "A"), {
        ok: false,
    });
    assert.deepEqual(resolveScopeClasses("student", ["A"], ""), { ok: false });
    assert.deepEqual(resolveScopeClasses("user", [], ""), { ok: false });
});

test("scopeCacheKey 区分全校、无班级与具体班级，且与顺序无关", () => {
    assert.equal(scopeCacheKey(null), "all");
    assert.equal(scopeCacheKey([]), "none");
    assert.equal(
        scopeCacheKey(["B班", "A班"]),
        scopeCacheKey(["A班", "B班"])
    );
    assert.notEqual(scopeCacheKey(["A班"]), scopeCacheKey(["B班"]));
});
