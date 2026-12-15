const escapeHtml = (text: string) =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

/* 先转义再包 span：模型/历史文本里的 HTML 不会被当成标签执行 */
export const highlightCode = (
    code: string,
    className: string = "inline-code"
) =>
    escapeHtml(code).replace(
        /`([^`]+)`/g,
        `<span class="${className}">$1</span>`
    );
