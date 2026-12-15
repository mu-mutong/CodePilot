/* 让 node --test 直接运行 packages/client 里的纯 TypeScript 工具模块：
   客户端源码是 ESNext/ESM，这里用 ts-node 以 CommonJS 转译，不依赖浏览器环境。 */
require("ts-node").register({
    transpileOnly: true,
    skipProject: true,
    compilerOptions: {
        module: "CommonJS",
        moduleResolution: "node",
        target: "ES2020",
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        jsx: "react-jsx",
    },
});
