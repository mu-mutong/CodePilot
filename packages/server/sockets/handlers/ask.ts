import {
    mainAskFromCode,
    replyAskFromCode,
    suggestAskFromCode,
} from "../../codex-prompts/ask-from-code-prompt";
import {
    mainAskQuestion,
    replyAskQuestion,
    suggestAskQuestion,
} from "../../codex-prompts/ask-question-prompt";
import { codeToPseudocode } from "../../codex-prompts/code-to-pseudocode";
import { formatCCode, removeComments } from "../../codex-prompts/shared/agents";
import type { Lang } from "../../codex-prompts/shared/language";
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

export async function askQuestion(
    from: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const mainPrompt = mainAskQuestion(
        (question || "").substring(0, 500),
        lang
    );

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
                "ask",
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

export async function askQuestionFromCode(
    from: string,
    responseId: string,
    question: string,
    code: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const formattedCode = await formatCCode(removeComments(code));
    const mainPrompt = mainAskFromCode(
        question.substring(0, 500),
        formattedCode.substring(0, 2500)
    );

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

    const suggestPrompt = suggestAskFromCode(
        formattedCode.substring(0, 2500),
        question.substring(0, 500),
        res.answer || ""
    );

    res = await codexStreamReader(
        from,
        responseId,
        suggestPrompt,
        (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
            res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
                lang
            );

            return res;
        }
    );

    if (response) {
        response.data = {
            ...response.data,
            question,
            code: formattedCode,
            response: res.mask(),
            raw: mainPrompt.raw(res.raw || ""),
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

export async function askQuestionReply(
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

        const replyPrompt = replyAskQuestion(
            [
                r.data.raw,
                ...r.followUps
                    .filter((fu) => fu.raw && fu.raw.length > 0)
                    .map((fu) => fu.raw),
            ],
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

        const suggestPrompt = suggestAskQuestion(
            (question || "").substring(0, 500),
            res.answer || "",
            lang
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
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

export async function askQuestionFromCodeReply(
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

        const replyPrompt = replyAskFromCode(
            (r?.data?.code || "").substring(0, 2500),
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

        const suggestPrompt = suggestAskFromCode(
            (r?.data?.code || "").substring(0, 2500),
            (question || "").substring(0, 500),
            res.answer || ""
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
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
