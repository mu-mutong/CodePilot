import { codeToPseudocode } from "../../codex-prompts/code-to-pseudocode";
import {
    mainExplainCode,
    replyExplainCode,
    suggestExplainCode,
} from "../../codex-prompts/explain-code-prompt";
import { formatCCode, removeComments } from "../../codex-prompts/shared/agents";
import type { Lang } from "../../codex-prompts/shared/language";
import { ResponseModel } from "../../models/response";
import type { IUser } from "../../models/user";
import { anchorSuggestions } from "../question-guard";
import { codexStreamReader, emitCodex, needsPseudoCode } from "../codex-reader";
import {
    IExplainCodeResponse,
    IAskQuestionResponse,
    type IParsedAskQuestionResponse,
    type IParsedExplainCodeResponse,
    type IParsedPseudoCodeResponse,
    type IParsedSuggestedQuestionsResponse,
} from "../codex-types";

export async function explainCode(
    from: string,
    responseId: string,
    code: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const formattedCode = await formatCCode(removeComments((code || "").trim()));
    const askedQuestion =
        typeof question === "string" ? question.trim().substring(0, 500) : "";
    /* 学生问的那句话必须进提示词：否则「你问的这一行」只能猜，
       答案和提问对不上，历史里也说不清当初问的是哪一处 */
    const mainPrompt = mainExplainCode(
        formattedCode.substring(0, 2500),
        askedQuestion,
        lang
    );

    let res = new IExplainCodeResponse();

    await codexStreamReader(
        from,
        responseId,
        mainPrompt,
        (text: string, parsed: IParsedExplainCodeResponse) => {
            res.raw = text;
            res.explanation = parsed.explanation;
            res.aside = parsed.aside;
            res.example = parsed.example;
            res.rawCode = parsed.rawCode;
            res.codeTitle = parsed.codeTitle;
            res.pseudo = parsed.pseudo;
            res.pseudoTitle = parsed.pseudoTitle;
            res.sections = parsed.sections;
            res.cLibraryFunctions = parsed.cLibraryFunctions;
            res.lines = parsed.lines;

            return res;
        }
    );

    /* 推荐追问挂在「分块看 / 你问的这一行」这种分段式回答下面。
       分段式回答不一定有 [annotated-code]（新格式已经不再输出逐行注释），
       所以不能拿 lines 当判断条件，否则推荐追问永远不出现。 */
    const hasAnswerBody =
        !!res.explanation ||
        !!res.example ||
        (res.sections && res.sections.length > 0) ||
        (res.lines && res.lines.length > 0);

    if (hasAnswerBody) {
        const suggestPrompt = suggestExplainCode(
            formattedCode.substring(0, 2500),
            askedQuestion,
            lang
        );

        res = await codexStreamReader(
            from,
            responseId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                    parsed.suggestions,
                    "read",
                    lang
                );

                return res;
            }
        );
    }

    // update db: store response for user
    if (response) {
        response.data = {
            ...response.data,
            /* 问的那句话要一起存：历史还原时卡头显示的是「你问的这行/问的是什么」 */
            ...(typeof question === "string" && question.trim()
                ? { question: question.trim() }
                : {}),
            code: formattedCode,
            /* 学生提交的原始代码（含注释、原缩进）：历史里要看到当初问的是哪段代码 */
            ...((code || "").trim() ? { originalCode: (code || "").trim() } : {}),
            lang,
            response: res.mask(),
            raw: mainPrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.generating = false;
    user.canUseToolbox = false;
    await user.save();

    // notify client: finished
    emitCodex(from, {
        type: "done",
        componentId: responseId,
    });
}

export async function explainCodeReply(
    from: string,
    replyId: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const r = await ResponseModel.findById(responseId);

    if (r) {
        const followUps = r.followUps;
        const followUpIndex = followUps.findIndex((f) => f.id === replyId);

        if (followUpIndex === -1) return;
        if (followUps[followUpIndex].finished) return;

        const replyPrompt = replyExplainCode(
            (r?.data?.code || "").substring(0, 2500),
            r.followUps
                .filter((fu) => fu.raw && fu.raw.length > 0)
                .map((fu) => fu.raw || ""),
            (question || "").substring(0, 500),
            lang
        );

        let res = new IAskQuestionResponse();

        await codexStreamReader(
            from,
            replyId,
            replyPrompt,
            (text: string, parsed: IParsedAskQuestionResponse) => {
                res.raw = text;
                res.answer = parsed.answer;
                res.example = parsed.example;
                res.cLibraryFunctions = parsed.cLibraryFunctions;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;

                if (parsed.rawCode) {
                    res.codeLinesCount =
                        parsed.rawCode.split("\n").length - 1 || 0;
                }

                return res;
            }
        );

        if (res.rawCode && needsPseudoCode(res.rawCode)) {
            const pseudoPrompt = codeToPseudocode(res.rawCode);

            res = await codexStreamReader(
                from,
                replyId,
                pseudoPrompt,
                (text: string, parsed: IParsedPseudoCodeResponse) => {
                    res.codeParts = parsed.pseudoCode;

                    return res;
                }
            );
        }

        const suggestPrompt = suggestExplainCode(
            (r?.data?.code || "").substring(0, 2500),
            typeof question === "string" ? question.trim().substring(0, 300) : "",
            lang
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                    parsed.suggestions,
                    "read",
                    lang
                );

                return res;
            }
        );

        if (followUpIndex !== -1) {
            followUps[followUpIndex] = {
                ...followUps[followUpIndex],
                time: new Date(),
                raw: replyPrompt.raw(res.raw || ""),
                question,
                response: res.mask(),
                finished: true,
            };
        }

        r.followUps = followUps;
        r.save();

        user.canUseToolbox = false;
        user.generating = false;
        await user.save();

        // notify client: finished
        emitCodex(from, {
            type: "done",
            componentId: replyId,
        });
    }
}
