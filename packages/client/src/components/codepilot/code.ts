/* C 代码高亮：先转义再按词法包 span，不会把模型输出当 HTML 执行 */
/* --------------------------- C 代码语法着色 ---------------------------
 * 与论文原型一致：关键字 / 字符串 / 数字 / 函数名 / 预处理指令各自一种颜色，
 * 行号用 .ln，出错或待改的行加 .hit 底纹。
 */

export const C_KEYWORDS = new Set([
    "auto", "break", "case", "char", "const", "continue", "default", "do",
    "double", "else", "enum", "extern", "float", "for", "goto", "if",
    "inline", "int", "long", "register", "restrict", "return", "short",
    "signed", "sizeof", "static", "struct", "switch", "typedef", "union",
    "unsigned", "void", "volatile", "while", "NULL", "true", "false", "bool",
]);

export const cssEscape = (text: string) =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

export const highlightLine = (line: string): string => {
    const out: string[] = [];
    let buffer = "";
    let i = 0;

    const flush = () => {
        if (buffer) {
            out.push(cssEscape(buffer));
            buffer = "";
        }
    };

    while (i < line.length) {
        const ch = line[i];

        // 行注释
        if (ch === "/" && line[i + 1] === "/") {
            flush();
            out.push(`<span class="comment">${cssEscape(line.slice(i))}</span>`);
            return out.join("");
        }

        // 字符串 / 字符
        if (ch === '"' || ch === "'") {
            let j = i + 1;
            while (j < line.length && line[j] !== ch) {
                if (line[j] === "\\") j++;
                j++;
            }
            j = Math.min(j + 1, line.length);
            flush();
            out.push(`<span class="string">${cssEscape(line.slice(i, j))}</span>`);
            i = j;
            continue;
        }

        // 头文件：<stdio.h>
        if (ch === "<" && /^<[A-Za-z0-9_./]+>/.test(line.slice(i))) {
            const matched = line.slice(i).match(/^<[A-Za-z0-9_./]+>/)![0];
            flush();
            out.push(`<span class="string">${cssEscape(matched)}</span>`);
            i += matched.length;
            continue;
        }

        // 预处理指令
        if (ch === "#") {
            let j = i + 1;
            while (j < line.length && /\s/.test(line[j])) j++;
            const start = j;
            while (j < line.length && /[A-Za-z]/.test(line[j])) j++;
            flush();
            out.push(`<span class="preprocessor">#</span>`);
            out.push(
                `<span class="preprocessor">${cssEscape(
                    line.slice(start, j)
                )}</span>`
            );
            i = j;
            continue;
        }

        // 数字
        if (/[0-9]/.test(ch) && !/[A-Za-z_]/.test(line[i - 1] || "")) {
            let j = i;
            while (j < line.length && /[0-9a-fA-FxX.]/.test(line[j])) j++;
            flush();
            out.push(`<span class="number">${cssEscape(line.slice(i, j))}</span>`);
            i = j;
            continue;
        }

        // 标识符：关键字 / 函数名 / 普通
        if (/[A-Za-z_]/.test(ch)) {
            let j = i;
            while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j++;
            const word = line.slice(i, j);
            const isCall = /^\s*\(/.test(line.slice(j));

            if (C_KEYWORDS.has(word)) {
                flush();
                out.push(`<span class="keyword">${word}</span>`);
            } else if (isCall) {
                flush();
                out.push(`<span class="function">${word}</span>`);
            } else {
                buffer += word;
            }
            i = j;
            continue;
        }

        buffer += ch;
        i++;
    }

    flush();
    return out.join("");
};

/** 整段代码渲染成原型里的 .code-line 行结构；hit 里的行加高亮底色 */
export const highlightCode = (
    code: string,
    hits?: Set<string>,
    withLn = true
): string =>
    code
        .split("\n")
        .map((line, index) => {
            const hit =
                !!hits &&
                hits.size > 0 &&
                line.trim().length > 0 &&
                hits.has(line.trim());
            const ln = withLn ? `<span class="ln">${index + 1}</span>` : "";
            return (
                `<span class="code-line${hit ? " hit" : ""}">` +
                ln +
                `${highlightLine(line)}</span>`
            );
        })
        .join("");
