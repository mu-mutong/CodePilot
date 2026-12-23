/* 根级 ESLint 配置：对服务端 / 客户端 TypeScript 源码做轻量静态检查。
   历史代码中仍存留的 any / 未使用变量以 warning 呈现，不阻塞 CI。 */
module.exports = {
    root: true,
    env: { node: true, es2021: true, browser: true },
    parser: "@typescript-eslint/parser",
    parserOptions: {
        ecmaVersion: 2021,
        sourceType: "module",
        ecmaFeatures: { jsx: true },
    },
    plugins: ["@typescript-eslint", "react-hooks"],
    extends: ["eslint:recommended"],
    rules: {
        "no-unused-vars": "off",
        "@typescript-eslint/no-unused-vars": [
            "warn",
            { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        "no-empty": ["warn", { allowEmptyCatch: true }],
        "no-constant-condition": ["warn", { checkLoops: false }],
        "no-useless-escape": "warn",
        "no-undef": "off",
        "no-case-declarations": "off",
        "no-control-regex": "off",
        "react-hooks/exhaustive-deps": "off",
    },
    ignorePatterns: [
        "node_modules/",
        "dist/",
        "coverage/",
        "*.cjs",
        "*.js",
        "*.mjs",
        "figures/",
        "e2e/",
    ],
};
