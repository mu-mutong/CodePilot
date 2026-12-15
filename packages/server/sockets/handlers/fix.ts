import {
    mainDiffFixedCode,
    mainFixCode,
} from "../../codex-prompts/fix-code-prompt";
import {
    formatCCode,
    labelFixedCode,
    labelOriginalCode,
    removeComments,
} from "../../codex-prompts/shared/agents";
import type { Lang } from "../../codex-prompts/shared/language";
import { ResponseModel } from "../../models/response";
import type { IUser } from "../../models/user";
import { codexStreamReader, emitCodex } from "../codex-reader";
import {
    IFixedCodeResponse,
    type IParsedExplainedDiffCodeResponse,
    type IParsedFixedCodeResponse,
} from "../codex-types";

export async function fixCode(
    from: string,
    responseId: string,
    question: string,
    code: string,
    user: IUser,
    lang: Lang = "zh",
    /* 诊断的卡内追问在前端是新开一条记录，用 parentId 记住它属于哪一轮，
       刷新后历史才归得到同一个窗口里 */
    parentId?: string
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const formattedCode = await formatCCode(removeComments((code || "").trim()));
    const fixCodePrompt = mainFixCode(
        (question || "").substring(0, 500),
        formattedCode.substring(0, 2500)
    );

    let res = new IFixedCodeResponse();

    // tries to generate a fixed version of the code
    await codexStreamReader(
        from,
        responseId,
        fixCodePrompt,
        (text: string, parsed: IParsedFixedCodeResponse) => {
            res.rawFixedCode = parsed.rawFixedCode;

            if (parsed.rawFixedCode) {
                res.fixedCodeLinesCount =
                    parsed.rawFixedCode.split("\n").length - 1 || 0;
            }

            return res;
        }
    );

    if (res.rawFixedCode) {
        const fixedCode = res.rawFixedCode.replace("[fixed-code]:", "").trim();
        // create two labeled versions of the code: labeledOriginalCode (with all modified lines labeled) and labeledFixedCode (with all fixed lines labeled)
        // this LLM prompt will be used to annotate the original code with some explanation of the changes + provide an overview of all changes made
        const explainDiffPrompt = mainDiffFixedCode(
            labelOriginalCode(formattedCode, fixedCode),
            labelFixedCode(formattedCode, fixedCode),
            question.substring(0, 500),
            lang
        );

        res = await codexStreamReader(
            from,
            responseId,
            explainDiffPrompt,
            (text: string, parsed: IParsedExplainedDiffCodeResponse) => {
                res.raw = text; // this is the real raw response (not from the previous fixed-code)
                res.explanation = parsed.explanation;
                res.aside = parsed.aside;
                res.example = parsed.example;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;
                res.sections = parsed.sections;
                res.lines = parsed.lines;

                return res;
            }
        );
    }

    if (response) {
        response.data = {
            ...response.data,
            question,
            code,
            ...((code || "").trim() ? { originalCode: (code || "").trim() } : {}),
            ...(parentId ? { parentId } : {}),
            lang,
            response: res.mask(),
            raw: fixCodePrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.canUseToolbox = false;
    user.generating = false;
    await user.save();

    // notify client: finished
    emitCodex(from, {
        type: "done",
        componentId: responseId,
    });
}
