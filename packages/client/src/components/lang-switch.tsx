import React from "react";

import { useLang } from "../i18n";

/* 语言切换：登录页和登录后页面共用同一个组件，按钮样式随底色切换 */
export const LangSwitch = ({ tone = "light" }: { tone?: "light" | "dark" }) => {
    const { lang, setLang, t } = useLang();

    const options: Array<{ value: "zh" | "en"; label: string }> = [
        { value: "zh", label: "中文" },
        { value: "en", label: "EN" },
    ];

    return (
        <div
            className={"lang-switch" + (tone === "dark" ? " is-dark" : "")}
            role="group"
            aria-label={t("switchLabel")}
        >
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    className={
                        "lang-switch-item" +
                        (lang === option.value ? " active" : "")
                    }
                    aria-pressed={lang === option.value}
                    onClick={() => setLang(option.value)}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
};
