import { suggestAskQuestion } from "../../codex-prompts/ask-question-prompt";
import { codeToPseudocode } from "../../codex-prompts/code-to-pseudocode";
import type { Lang } from "../../codex-prompts/shared/language";
import {
    mainWriteCode,
    replyWriteCode,
    suggestWriteCode,
} from "../../codex-prompts/write-code-prompt";
import { ResponseModel } from "../../models/response";
import type { IUser } from "../../models/user";
import { anchorSuggestions } from "../question-guard";
import { codexStreamReader, emitCodex, needsPseudoCode } from "../codex-reader";
import {
    IAskQuestionResponse,
    type IParsedAskQuestionResponse,
    type IParsedPseudoCodeResponse,
    type IParsedSuggestedQuestionsResponse,
} from "../codex-types";

export async function writeCode(
    from: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const mainPrompt = mainWriteCode(question.substring(0, 500));

    let res = new IAskQuestionResponse();

    await codexStreamReader(
        from,
        responseId,
        mainPrompt,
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
                res.codeLinesCount = parsed.rawCode.split("\n").length - 1 || 0;
            }

            return res;
        }
    );

    if (res.rawCode && needsPseudoCode(res.rawCode)) {
        const pseudoPrompt = codeToPseudocode(res.rawCode);

        res = await codexStreamReader(
            from,
            responseId,
            pseudoPrompt,
            (text: string, parsed: IParsedPseudoCodeResponse) => {
                res.codeParts = parsed.pseudoCode;

                return res;
            }
        );
    }

    const suggestPrompt = suggestAskQuestion(
        question.substring(0, 500),
        res.answer || "",
        lang
    );

    res = await codexStreamReader(
        from,
        responseId,
        suggestPrompt,
        (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
            res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "write",
                lang
            );

            return res;
        }
    );

    // update db: store response for user
    if (response) {
        response.data = {
            ...response.data,
            question,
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

export async function writeCodeReply(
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

        const replyPrompt = replyWriteCode(
            [
                r.data.raw,
                ...r.followUps
                    .filter((fu) => fu.raw && fu.raw.length > 0)
                    .map((fu) => fu.raw),
            ],
            (question || "").substring(0, 500)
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

        const suggestPrompt = suggestWriteCode(
            question.substring(0, 500),
            res.rawCode?.substring(0, 2500) || ""
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "write",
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
