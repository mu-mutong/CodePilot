import React, { Fragment, useEffect, useRef, useState } from "react";

interface IQuickDocCode {
    code: string;
}

export const QuickDocCode = (props: IQuickDocCode) => {

    return (
        <div className="quick-doc-code">
            {props.code}
        </div>
    );
};

export const QuickDocInlineCode = (props: IQuickDocCode) => {

    return (
        <span className="quick-doc-inline-code">
            {props.code}
        </span>
    );
};
