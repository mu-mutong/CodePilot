/* 复制到剪贴板：优先用 Clipboard API，http 环境下退回隐藏 textarea */
export const copyText = async (text: string): Promise<boolean> => {
    if (!text) return false;

    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (error) {
        /* 权限被拒或非安全上下文，继续尝试兜底方案 */
    }

    try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.top = "0";
        area.style.left = "0";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.focus();
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        return ok;
    } catch (error) {
        return false;
    }
};
