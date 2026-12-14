import { useState } from "react";

import { useLang } from "../../i18n";

const STORAGE_KEY = "disclaimer-accepted-timestamp";

/* 首次进入时的使用须知：说明「回答可能不准」「数据会被记录」「只有同意者用于研究」，
   末尾留项目维护者的联系方式。文案跟界面语言走，邮箱不翻译。
   点过「我已知晓」就记在 localStorage 里，之后不再打扰。 */
export const DisclaimerComponent = () => {
    const { t } = useLang();
    const [showDisclaimer, setShowDisclaimer] = useState(
        () => !window.localStorage.getItem(STORAGE_KEY)
    );

    if (!showDisclaimer) return null;

    return (
        <div className="disclaimer-overlay">
            <div className="disclaimer-container" role="dialog" aria-modal="true">
                <h1 className="disclaimer-title">{t("disclaimer.title")}</h1>
                <ul className="disclaimer-message">
                    <li>{t("disclaimer.point1")}</li>
                    <li>{t("disclaimer.point2")}</li>
                    <li>{t("disclaimer.point3")}</li>
                </ul>
                <p className="disclaimer-contact">
                    {t("disclaimer.contact")}{" "}
                    <a href={`mailto:${t("disclaimer.email")}`}>
                        {t("disclaimer.email")}
                    </a>
                </p>
                <button
                    className="disclaimer-button"
                    onClick={() => {
                        setShowDisclaimer(false);
                        window.localStorage.setItem(
                            STORAGE_KEY,
                            Date.now().toString()
                        );
                    }}
                >
                    {t("disclaimer.accept")}
                </button>
            </div>
        </div>
    );
};
