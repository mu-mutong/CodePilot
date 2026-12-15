/* 回答文本 → 安全 HTML（先转义再套少量行内格式），以及推荐追问的清洗 */
/* ------------------------------ 文本渲染 ------------------------------ */

export const normalizeSuggestions = (raw?: string[]): string[] => {
    if (!raw || raw.length === 0) return [];
    const flat: string[] = [];
    raw.forEach((item) => {
        const text = String(item || "").trim();
        if (!text) return;
        // 模型有时会把三个问题写进同一个字符串，这里按问号拆开（中英文都拆）
        const parts = text
            .split(/(?<=[？?])/)
            .map((s) => s.trim())
            .filter(Boolean);
        if (parts.length > 1) flat.push(...parts);
        else flat.push(text);
    });
    return flat
        .map((s) =>
            s
                // 去掉「1.」「2、」「(3)」这类序号和包裹的引号
                .replace(/^\s*[(（]?\d+[)）.、,]\s*/, "")
                .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
                .trim()
        )
        .filter((s) => s.length > 2)
        .slice(0, 3);
};

export const escapeHtml = (text: string) =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

export const inlineHtml = (text: string) =>
    escapeHtml(text)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

/* 「第 1–4 行：」「第 7 行」这类行号开头在原型里是加粗的，
   分段正文和「修正方向」的条目都靠它做视觉锚点 */
export const leadBoldHtml = (text: string) => {
    const match = /^(第[^：:，。；;]{1,12}行)([：:]\s*)?/.exec(text || "");

    if (!match) return inlineHtml(text);

    const head = escapeHtml(match[1]);
    const rest = (text || "").slice(match[0].length);

    return `<strong class="lead">${head}${match[2] ? "：" : ""}</strong>${inlineHtml(
        rest
    )}`;
};

/** 把回答文本转成与原型一致的段落 / 列表 / 代码块 */
export const answerToHtml = (text: string) => {
    if (!text) return "";

    const lines = text.split(/\r?\n/);
    const out: string[] = [];
    let i = 0;

    while (i < lines.length) {
        const raw = lines[i];
        const line = raw.trim();

        if (!line) {
            i++;
            continue;
        }

        if (/^```/.test(line)) {
            const buf: string[] = [];
            i++;
            while (i < lines.length && !/^```/.test(lines[i].trim())) {
                buf.push(lines[i]);
                i++;
            }
            i++;
            out.push(
                `<div class="code-block">${escapeHtml(buf.join("\n"))}</div>`
            );
            continue;
        }

        if (/^#{1,4}\s+/.test(line)) {
            out.push(
                `<div class="section-label">${inlineHtml(
                    line.replace(/^#{1,4}\s+/, "")
                )}</div>`
            );
            i++;
            continue;
        }

        if (/^\d+[.、)]\s+/.test(line)) {
            const items: string[] = [];
            while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])) {
                items.push(
                    inlineHtml(lines[i].replace(/^\s*\d+[.、)]\s+/, ""))
                );
                i++;
            }
            out.push(
                `<ol style="margin-left:20px;line-height:1.9;font-size:14.5px;">${items
                    .map((x) => `<li>${x}</li>`)
                    .join("")}</ol>`
            );
            continue;
        }

        if (/^[-*·•]\s+/.test(line)) {
            const items: string[] = [];
            while (i < lines.length && /^\s*[-*·•]\s+/.test(lines[i])) {
                items.push(
                    inlineHtml(lines[i].replace(/^\s*[-*·•]\s+/, ""))
                );
                i++;
            }
            out.push(
                `<ul style="margin-left:20px;line-height:1.9;font-size:14.5px;">${items
                    .map((x) => `<li>${x}</li>`)
                    .join("")}</ul>`
            );
            continue;
        }

        out.push(
            `<p style="margin-bottom:12px;line-height:1.85;font-size:14.5px;">${inlineHtml(
                line
            )}</p>`
        );
        i++;
    }

    return out.join("");
};
