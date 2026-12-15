import type { ParsedSection } from "../codex-prompts/shared/parsers";

export type ChatCompletionRequestMessage = {
    role: "system" | "user" | "assistant";
    content: string;
};

export interface IParsedResponse { }

export interface IParsedFixedCodeResponse {
    rawFixedCode?: string;
}

export interface IParsedExplainedDiffCodeResponse {
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    explanation?: string;
    aside?: string;
    example?: string;
    codeTitle?: string;
    rawCode?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];
}

export interface IParsedAskQuestionResponse {
    answer?: string;
    example?: string;
    aside?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
    rawCode?: string;
}

export interface IParsedExplainCodeResponse {
    explanation?: string;
    aside?: string;
    example?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    rawCode?: string;
    sections?: ParsedSection[];
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
}

export interface IParsedPseudoCodeResponse {
    pseudoCode?: Array<{
        title: string;
        lines: Array<{
            code: string;
            explanation: string;
        }>;
    }>;
}

export interface IParsedSuggestedQuestionsResponse {
    suggestions?: Array<string>;
}

export interface IResponse {
    mask: () => IResponse;
}

export class IAskQuestionResponse implements IResponse {
    raw?: string;
    answer?: string;
    example?: string;
    aside?: string;
    sections?: ParsedSection[];
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
    rawCode?: string;
    codeTitle?: string;
    /* 伪代码：学生直接要代码时，降级成「思路 + 伪代码」 */
    pseudo?: string;
    pseudoTitle?: string;
    codeLinesCount?: number;
    codeParts?: Array<{
        title: string;
        lines: Array<{
            code: string;
            explanation: string;
        }>;
    }>;
    suggestions?: Array<string>;

    mask() {
        return {
            answer: this.answer,
            example: this.example,
            aside: this.aside,
            sections: this.sections,
            cLibraryFunctions: this.cLibraryFunctions,
            rawCode: this.rawCode,
            codeTitle: this.codeTitle,
            pseudo: this.pseudo,
            pseudoTitle: this.pseudoTitle,
            codeLinesCount: this.codeLinesCount,
            codeParts: this.codeParts,
            suggestions: this.suggestions,
        } as IAskQuestionResponse;
    }
}

export class IExplainCodeResponse implements IResponse {
    raw?: string;
    explanation?: string;
    aside?: string;
    /* 用法小样例：只有回答涉及具体语言要素时才会有值 */
    example?: string;
    rawCode?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    suggestions?: Array<string>;

    mask() {
        return {
            explanation: this.explanation,
            aside: this.aside,
            example: this.example,
            rawCode: this.rawCode,
            codeTitle: this.codeTitle,
            pseudo: this.pseudo,
            pseudoTitle: this.pseudoTitle,
            sections: this.sections,
            cLibraryFunctions: this.cLibraryFunctions,
            lines: this.lines,
            suggestions: this.suggestions,
        } as IExplainCodeResponse;
    }
}

export class IFixedCodeResponse implements IResponse {
    raw?: string;

    rawFixedCode?: string;
    rawExplainedLines?: string;

    fixedCodeLinesCount?: number;

    // line-by-line pseudocode + changes
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    explanation?: string;
    aside?: string;
    /* 用法小样例：只有诊断牵涉到具体函数/关键字时才出现 */
    example?: string;
    rawCode?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];

    mask() {
        return {
            fixedCodeLinesCount: this.fixedCodeLinesCount,
            explanation: this.explanation,
            aside: this.aside,
            example: this.example,
            rawCode: this.rawCode,
            codeTitle: this.codeTitle,
            pseudo: this.pseudo,
            pseudoTitle: this.pseudoTitle,
            sections: this.sections,
            lines: this.lines,
        } as IFixedCodeResponse;
    }
}
