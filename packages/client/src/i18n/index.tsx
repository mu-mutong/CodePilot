import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from "react";

import { DICTIONARIES, Dictionary, Lang } from "./dictionary";

/* ============================================================================
 * 界面语言：中文 / English
 *   - 登录页与登录后页面都能切换，选择存在 localStorage，刷新后保持
 *   - 第一次进来按浏览器语言判断：zh 开头用中文，其余用英文
 *   - 切换语言后，发给后端的问题带上 lang，模型输出也跟着换语言
 * ==========================================================================*/

export * from "./dictionary";

const STORAGE_KEY = "codepilot-lang";

export const detectLang = (): Lang => {
    try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved === "zh" || saved === "en") return saved;
    } catch (error) {
        /* 隐私模式下读不到，按浏览器语言走 */
    }

    const nav = (navigator.language || "zh").toLowerCase();
    return nav.indexOf("zh") === 0 ? "zh" : "en";
};

const lookup = (dict: Dictionary, path: string): string => {
    const parts = path.split(".");
    let current: any = dict;

    for (const part of parts) {
        if (current && typeof current === "object" && part in current) {
            current = current[part];
        } else {
            return "";
        }
    }

    return typeof current === "string" ? current : "";
};

const interpolate = (text: string, vars?: Record<string, string | number>) => {
    if (!vars) return text;

    return text.replace(/\{(\w+)\}/g, (whole, key) =>
        vars[key] !== undefined ? String(vars[key]) : whole
    );
};

interface LangContextValue {
    lang: Lang;
    setLang: (lang: Lang) => void;
    t: (path: string, vars?: Record<string, string | number>) => string;
    copy: Dictionary;
}

const LangContext = createContext<LangContextValue>({
    lang: "zh",
    setLang: () => {},
    t: (path: string) => path,
    copy: DICTIONARIES.zh,
});

export const useLang = () => useContext(LangContext);

export const LangProvider = ({ children }: { children: React.ReactNode }) => {
    const [lang, setLangState] = useState<Lang>(detectLang);

    const setLang = useCallback((next: Lang) => {
        setLangState(next);
        try {
            window.localStorage.setItem(STORAGE_KEY, next);
        } catch (error) {
            /* 存不下来也不影响本次使用 */
        }
    }, []);

    const copy = DICTIONARIES[lang];

    useEffect(() => {
        document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
        document.title =
            lang === "zh"
                ? "CodePilot · C 语言编程助教"
                : "CodePilot · C Programming Teaching Assistant";
    }, [lang]);

    const value = useMemo<LangContextValue>(() => {
        const t = (path: string, vars?: Record<string, string | number>) => {
            // 缺 key 时退回中文，宁可显示中文也不显示空字符串
            const text =
                lookup(copy, path) || lookup(DICTIONARIES.zh, path) || path;
            return interpolate(text, vars);
        };

        return { lang, setLang, t, copy };
    }, [lang, copy, setLang]);

    return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
};
