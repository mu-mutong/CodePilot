import { useEffect, useRef } from "react";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { bracketMatching, defaultHighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
    drawSelection,
    dropCursor,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
    rectangularSelection,
} from "@codemirror/view";

/* 轻量代码编辑器：替换原来的 textarea，保留行号、C 语法着色和基础编辑快捷键。
   受控值只在外部真正变化（切换语言、样例回填）时才回写，避免光标跳动。 */

const editorTheme = EditorView.theme({
    "&": {
        backgroundColor: "transparent",
        color: "#3D3D3D",
        fontSize: "14px",
        width: "100%",
        minHeight: "232px",
    },
    "&.cm-focused": {
        outline: "none",
    },
    ".cm-content": {
        fontFamily: "'Roboto Mono', Consolas, 'Courier New', monospace",
        padding: "10px 0",
        caretColor: "#FF8C42",
        lineHeight: "1.9",
    },
    ".cm-gutters": {
        backgroundColor: "transparent",
        borderRight: "1px solid var(--bg-tertiary)",
        color: "#C4BEB2",
        fontFamily: "'Roboto Mono', Consolas, 'Courier New', monospace",
    },
    ".cm-activeLine": {
        backgroundColor: "rgba(255, 140, 66, 0.07)",
    },
    ".cm-activeLineGutter": {
        backgroundColor: "rgba(255, 140, 66, 0.07)",
    },
    ".cm-scroller": {
        overflow: "auto",
        maxHeight: "520px",
        fontFamily: "'Roboto Mono', Consolas, 'Courier New', monospace",
    },
    ".cm-selectionBackground, ::selection": {
        backgroundColor: "rgba(255, 140, 66, 0.22) !important",
    },
});

export const CodeEditor = ({
    value,
    onChange,
    ariaLabel,
}: {
    value: string;
    onChange: (value: string) => void;
    ariaLabel?: string;
}) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const valueRef = useRef(value);
    const labelRef = useRef(ariaLabel);

    onChangeRef.current = onChange;
    labelRef.current = ariaLabel;

    useEffect(() => {
        if (!hostRef.current) return;

        const state = EditorState.create({
            doc: valueRef.current,
            extensions: [
                lineNumbers(),
                highlightActiveLineGutter(),
                highlightSpecialChars(),
                history(),
                drawSelection(),
                dropCursor(),
                EditorState.allowMultipleSelections.of(true),
                indentOnInput(),
                syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
                bracketMatching(),
                closeBrackets(),
                rectangularSelection(),
                highlightActiveLine(),
                keymap.of([
                    ...closeBracketsKeymap,
                    ...defaultKeymap,
                    ...historyKeymap,
                    indentWithTab,
                ]),
                cpp(),
                editorTheme,
                EditorView.contentAttributes.of({
                    "aria-label": labelRef.current || "Code editor",
                }),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) {
                        const next = update.state.doc.toString();
                        valueRef.current = next;
                        onChangeRef.current(next);
                    }
                }),
            ],
        });
        const view = new EditorView({ state, parent: hostRef.current });
        viewRef.current = view;

        return () => {
            view.destroy();
            viewRef.current = null;
        };
    }, []);

    /* 外部值变化（切语言、样例回填）时整体替换文档内容 */
    useEffect(() => {
        const view = viewRef.current;
        if (!view || value === valueRef.current) return;
        valueRef.current = value;
        view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: value },
        });
    }, [value]);

    useEffect(() => {
        viewRef.current?.contentDOM.setAttribute(
            "aria-label",
            ariaLabel || "Code editor"
        );
    }, [ariaLabel]);

    return <div className="code-editor-cm" ref={hostRef} />;
};
