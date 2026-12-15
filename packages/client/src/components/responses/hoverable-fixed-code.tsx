import { useEffect, useRef, useState } from "react";

import { highlightCode } from "../../utils/utils";

interface IProps {
    code: string;
    explanation: string | null;
}

export const HoverableFixedCode = (props: IProps) => {
    const [hovering, setHovering] = useState(false);

    return (
        <div
            className="hoverable-code-line-container"
            onMouseEnter={() => {
                setHovering(true);
            }}
            onMouseLeave={() => {
                setHovering(false);
            }}
        >
            <span
                className={
                    (props.explanation
                        ? "hoverable-fixed-code"
                        : "hoverable-code") +
                    (hovering && props.explanation
                        ? " hoverable-code-hovering"
                        : "")
                }
            >
                {props.code}
            </span>
            {hovering && props.explanation && (
                <div
                    className="hoverable-code-line-explanation"
                    onMouseEnter={() => {
                        setHovering(true);
                    }}
                    onMouseLeave={() => {
                        setHovering(false);
                    }}
                    dangerouslySetInnerHTML={{
                        __html: highlightCode(
                            props.explanation,
                            "exp-inline-code"
                        ),
                    }}
                ></div>
            )}
        </div>
    );
};
