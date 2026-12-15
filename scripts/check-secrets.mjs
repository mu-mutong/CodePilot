/* 提交前/CI 密钥扫描：只检查 git 跟踪的文件，避免把真实凭据带进仓库。
   用法：node scripts/check-secrets.mjs
   退出码 0 表示干净，1 表示发现疑似密钥或跟踪了环境文件。 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BINARY_EXT =
    /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|woff2?|ttf|eot|mp4|webm|mp3|wav|xmind|lock)$/i;

const RULES = [
    {
        name: "private-key",
        re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/,
    },
    {
        name: "mongodb-credentials",
        re: /mongodb(?:\+srv)?:\/\/[^\s:/@]+:[^\s@/]+@/,
        // 注释行和占位符（<用户名>:<密码>）不算泄漏
        skip: (line) =>
            /^\s*(#|\/\/)/.test(line) || /<[^>]+>|replace-with/.test(line),
    },
    {
        name: "openai-or-deepseek-key",
        re: /\bsk-[A-Za-z0-9_-]{20,}\b/,
    },
    {
        name: "github-token",
        re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
    },
    {
        name: "aws-access-key",
        re: /\bAKIA[0-9A-Z]{16}\b/,
    },
    {
        name: "google-api-key",
        re: /\bAIza[0-9A-Za-z_-]{35}\b/,
    },
];

const listTracked = () => {
    const raw = execFileSync("git", ["ls-files", "-z"], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
    return raw.split("\0").filter(Boolean);
};

const files = listTracked();
const problems = [];

for (const file of files) {
    const normalized = file.replace(/\\/g, "/");
    if (
        /(^|\/)node_modules\//.test(normalized) ||
        /(^|\/)dist\//.test(normalized) ||
        BINARY_EXT.test(normalized)
    ) {
        continue;
    }

    if (/(^|\/)\.env(\.|$)/.test(normalized) && !/\.(example|sample|template|default)$/.test(normalized)) {
        problems.push(`${file}: 不应把环境变量文件提交到仓库`);
        continue;
    }

    let text;
    try {
        text = readFileSync(file, "utf8");
    } catch {
        continue;
    }

    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
        for (const rule of RULES) {
            if (rule.re.test(line) && !(rule.skip && rule.skip(line))) {
                problems.push(`${file}:${index + 1}: 疑似密钥（${rule.name}）`);
            }
        }
    });
}

if (problems.length > 0) {
    console.error("发现疑似密钥：");
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error("\n请移除或改从环境变量读取后重试。");
    process.exit(1);
}

console.log(`密钥扫描通过：共检查 ${files.length} 个跟踪文件。`);
