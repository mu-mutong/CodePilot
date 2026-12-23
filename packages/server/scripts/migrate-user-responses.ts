/**
 * 一次性迁移：把历史记录归属到 Response.userId，并清理用户文档里的 responses 快照。
 * 可重复执行（幂等）。
 *
 * 运行：npm run migrate（在 packages/server 目录下）
 */
import mongoose from "mongoose";

import { ClassModel } from "../models/class";
import { ResponseModel } from "../models/response";
import { UserModel } from "../models/user";
import env from "../utils/env";

async function migrate() {
    await mongoose.connect(env.MONGODB_URI);

    const users = await mongoose.connection
        .collection("users")
        .find({})
        .toArray();

    let assigned = 0;
    let alreadyOwned = 0;

    for (const u of users) {
        const arr = Array.isArray((u as any).responses)
            ? (u as any).responses
            : [];
        const ids = arr
            .map((r: any) => r?._id)
            .filter((id: any) => id && mongoose.Types.ObjectId.isValid(String(id)));

        if (!ids.length) continue;

        const missing = await ResponseModel.updateMany(
            {
                _id: { $in: ids },
                $or: [
                    { userId: { $exists: false } },
                    { userId: null },
                    { userId: "" },
                ],
            },
            { $set: { userId: String(u._id) } }
        );
        assigned += missing.modifiedCount;

        const owned = await ResponseModel.countDocuments({
            _id: { $in: ids },
            userId: String(u._id),
        });
        alreadyOwned += owned;
    }

    const orphans = await ResponseModel.countDocuments({
        $or: [{ userId: { $exists: false } }, { userId: null }, { userId: "" }],
    });

    const unsetResult = await mongoose.connection
        .collection("users")
        .updateMany({}, { $unset: { responses: "" } });

    /* 老的单项索引由复合索引替代，存在就删掉（不存在会抛错，忽略） */
    try {
        await mongoose.connection
            .collection("responses")
            .dropIndex("userId_1");
    } catch (err) {
        /* index not found: ignore */
    }

    await ResponseModel.createIndexes();

    /* 账号区分学生 / 教师后：旧学生账号的 lastName 里存的是班级备注，
       这里把它回填到 className，供看板按班级筛选；已有 className 的不动。 */
    const legacyStudents = await mongoose.connection
        .collection("users")
        .find({
            role: { $in: ["student", "user"] },
            lastName: { $type: "string", $ne: "" },
            $or: [
                { className: { $exists: false } },
                { className: null },
                { className: "" },
            ],
        })
        .toArray();

    let classBackfilled = 0;
    for (const u of legacyStudents) {
        const className = String((u as any).lastName || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 50);
        if (!className) continue;
        const res = await mongoose.connection
            .collection("users")
            .updateOne({ _id: (u as any)._id }, { $set: { className } });
        classBackfilled += res.modifiedCount;
    }

    /* 班级实体化：把学生 className 与教师 classes 里出现过的班级补建到 classes 集合，
       已有同名记录则跳过（幂等）。 */
    const studentClassNames = await UserModel.distinct("className", {
        className: { $ne: "" },
    });
    const teacherDocs = await UserModel.find({ role: "teacher" })
        .select("classes")
        .lean()
        .exec();
    const classSet = new Set<string>();
    studentClassNames.forEach((n: any) => {
        const clean = String(n || "").replace(/\s+/g, " ").trim().slice(0, 50);
        if (clean) classSet.add(clean);
    });
    teacherDocs.forEach((tDoc: any) => {
        (Array.isArray(tDoc.classes) ? tDoc.classes : []).forEach((n: any) => {
            const clean = String(n || "").replace(/\s+/g, " ").trim().slice(0, 50);
            if (clean) classSet.add(clean);
        });
    });
    let classesBackfilled = 0;
    for (const name of classSet) {
        const res = await ClassModel.updateOne(
            { name },
            { $setOnInsert: { name, createdBy: "migration" } },
            { upsert: true }
        ).exec();
        if (res.upsertedCount) classesBackfilled += 1;
    }

    console.log(
        JSON.stringify(
            {
                users: users.length,
                assigned,
                alreadyOwned,
                orphansLeft: orphans,
                usersCleaned: unsetResult.modifiedCount,
                classBackfilled,
                classesBackfilled,
                classesTotal: classSet.size,
            },
            null,
            2
        )
    );

    await mongoose.disconnect();
}

migrate().catch((err) => {
    console.error("[migrate] failed:", err);
    process.exit(1);
});
