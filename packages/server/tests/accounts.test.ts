import test from "node:test";
import assert from "node:assert/strict";

import {
    canUsePortal,
    isStaffRole,
    normalizeClassList,
    normalizeClassName,
    normalizeSignupRole,
} from "../utils/accounts";

test("normalizeSignupRole 只接受 student / teacher，缺省按学生", () => {
    assert.equal(normalizeSignupRole(undefined), "student");
    assert.equal(normalizeSignupRole(""), "student");
    assert.equal(normalizeSignupRole("student"), "student");
    assert.equal(normalizeSignupRole("teacher"), "teacher");
    assert.equal(normalizeSignupRole("admin"), null);
    assert.equal(normalizeSignupRole("user"), null);
    assert.equal(normalizeSignupRole(123), null);
});

test("normalizeClassName 压缩空白、去首尾空格并截断", () => {
    assert.equal(normalizeClassName("  2023 级   1 班 "), "2023 级 1 班");
    assert.equal(normalizeClassName(""), "");
    assert.equal(normalizeClassName(null), "");
    assert.equal(normalizeClassName("x".repeat(80)).length, 50);
});

test("normalizeClassList 接受数组或分隔字符串，去重并限量", () => {
    assert.deepEqual(normalizeClassList([" A班 ", "A班", "", "B班"]), [
        "A班",
        "B班",
    ]);
    assert.deepEqual(normalizeClassList("A班, B班；C班\nA班"), [
        "A班",
        "B班",
        "C班",
    ]);
    assert.deepEqual(normalizeClassList(undefined), []);
    const many = Array.from({ length: 30 }, (_, i) => `C${i}`);
    assert.equal(normalizeClassList(many).length, 20);
});

test("canUsePortal 区分学生入口与教师入口", () => {
    // 教师入口：teacher / admin
    assert.equal(canUsePortal("teacher", "teacher"), true);
    assert.equal(canUsePortal("admin", "teacher"), true);
    assert.equal(canUsePortal("student", "teacher"), false);
    assert.equal(canUsePortal("user", "teacher"), false);

    // 学生入口：student / 历史遗留 user
    assert.equal(canUsePortal("student", "student"), true);
    assert.equal(canUsePortal("user", "student"), true);
    assert.equal(canUsePortal("teacher", "student"), false);
    assert.equal(canUsePortal("admin", "student"), false);

    // 未传入口（旧客户端）不限制
    assert.equal(canUsePortal("student", undefined), true);
    assert.equal(canUsePortal("teacher", "other"), true);
});

test("isStaffRole 只认管理员与教师", () => {
    assert.equal(isStaffRole("admin"), true);
    assert.equal(isStaffRole("teacher"), true);
    assert.equal(isStaffRole("student"), false);
    assert.equal(isStaffRole("user"), false);
    assert.equal(isStaffRole(undefined), false);
});
