import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

/* 原项目的 vite-plugin-radar（Google Analytics G-QFEEEEVZ6D + Hotjar 3330462）
   会把学生的访问数据上报到上游作者的账号，构建产物里也会注入这两段脚本，
   与本项目无关，已移除。需要自己的统计时，在这里接自己的站点 id。 */
export default defineConfig({
    resolve: {
        alias: [
            {
                find: "vscode",
                replacement: path.resolve(
                    __dirname,
                    "../../node_modules/monaco-languageclient/lib/vscode-compatibility"
                ),
            },
        ],
    },
    plugins: [react()],
});
