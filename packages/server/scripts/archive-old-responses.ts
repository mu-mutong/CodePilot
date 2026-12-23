/**
 * 归档并清理超过指定天数的回答记录（示例脚本，默认仅演练不删除）。
 * 建议先运行 scripts/backup.sh 做完整备份。
 *
 * 用法：
 *   ts-node -T scripts/archive-old-responses.ts --days=180 --apply
 * 不带 --apply 时只统计会被归档的记录数。
 */
import fs from "fs";
import path from "path";

import mongoose from "mongoose";

import { ResponseModel } from "../models/response";
import env from "../utils/env";

const argValue = (name: string, fallback: string): string => {
    const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : fallback;
};

const days = Math.max(1, Number(argValue("days", "180")) || 180);
const apply = process.argv.includes("--apply");
const outDir = path.resolve(argValue("out", "archive"));

const main = async () => {
    await mongoose.connect(env.MONGODB_URI as string);
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const filter = { time: { $lt: cutoff } };
    const total = await ResponseModel.countDocuments(filter);
    console.log(`responses older than ${days} days: ${total}`);
    if (total === 0) {
        await mongoose.disconnect();
        return;
    }
    const docs = await ResponseModel.find(filter).lean().exec();
    if (!apply) {
        console.log("dry run only; pass --apply to export and delete");
        await mongoose.disconnect();
        return;
    }
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, `responses-before-${cutoff.toISOString().slice(0, 10)}.json`);
    fs.writeFileSync(file, JSON.stringify(docs, null, 2), "utf8");
    const result = await ResponseModel.deleteMany(filter).exec();
    console.log(`archived ${docs.length} documents to ${file}; deleted ${result.deletedCount}`);
    await mongoose.disconnect();
};

main().catch(async (err) => {
    console.error("archive failed:", err?.message || err);
    try {
        await mongoose.disconnect();
    } catch (_) {
        /* ignore */
    }
    process.exit(1);
});
