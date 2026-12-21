/** The expert, asked through the Anthropic API from the reader's browser with the reader's key. */

// [knowledge] Loaded lazily, with the first question, to keep the SDK out of the Desk's bundle.
import Anthropic, {
    APIError,
    APIUserAbortError,
    AuthenticationError,
    OverloadedError,
    PermissionDeniedError,
    RateLimitError,
} from '@anthropic-ai/sdk';
import { readAnswer } from './answer';
import { ExpertError } from './failure';
import { KNOWLEDGE, buildPrompt } from './prompt';
import { trialOf, TRY_STEPS } from './trial';
import type { Expert, ExpertAnswer, ExpertFailure, ExpertRequest } from './types';

type Message = Anthropic.Beta.BetaMessage;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type ContentBlock = Anthropic.Beta.BetaContentBlock;
type Asked = Parameters<Anthropic['beta']['messages']['stream']>[0];

/** Sends one request, and answers with the whole message once all of it has arrived. */
export type Send = (asked: Asked, signal?: AbortSignal) => Promise<Message>;

/** The most turns a remark gets: its trials, its answer, and a few rewritten tool calls. */
const TURNS = 8;

export const senderWith = (apiKey: string): Send => {
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    return (asked, signal) => client.beta.messages.stream(asked, { signal }).finalMessage();
};

const asked = (model: string, messages: MessageParam[]): Asked => ({
    model,
    // Thinking counts towards it, and a remark over a long passage is thought about at length.
    max_tokens: 64000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    // Where the model declines for its safeguards, the API asks the one it names for that case.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    // Two cache marks: the knowledge shared by every remark, and one moving with the conversation.
    system: [{ type: 'text', text: KNOWLEDGE, cache_control: { type: 'ephemeral' } }],
    cache_control: { type: 'ephemeral' },
    tools: [{ ...TRY_STEPS, eager_input_streaming: true }],
    messages,
});

/**
 * One turn, asked again at most twice when the stream fails (an unparsable tool input or a lost
 * connection); an error from the API itself is not retried.
 */
const oneTurn = async (send: Send, request: Asked, signal?: AbortSignal): Promise<Message> => {
    for (let again = 0; ; again++) {
        try {
            return await send(request, signal);
        } catch (thrown) {
            if (thrown instanceof APIError || signal?.aborted || again === 2) throw thrown;
        }
    }
};

const BEFORE_A_HANDOVER = new Set(['thinking', 'redacted_thinking', 'tool_use']);

/**
 * A turn's content as it is sent back: unchanged, thinking included, except that thinking and tool
 * calls before a fallback handover are dropped, since the API refuses them.
 */
const sentBack = (content: ContentBlock[]): ContentBlock[] => {
    const handover = content.findLastIndex((block) => block.type === 'fallback');
    return content.filter(
        (block, index) => index >= handover || !BEFORE_A_HANDOVER.has(block.type),
    );
};

const reasonOf = (thrown: unknown, signal?: AbortSignal): ExpertFailure => {
    if (thrown instanceof APIUserAbortError || signal?.aborted) return 'stopped';
    if (thrown instanceof AuthenticationError || thrown instanceof PermissionDeniedError) {
        return 'key';
    }
    if (thrown instanceof RateLimitError || thrown instanceof OverloadedError) return 'busy';
    // An error that arrives inside a stream has no status to be classed by, only its type.
    if (thrown instanceof APIError) {
        if (thrown.type === 'authentication_error' || thrown.type === 'permission_error') {
            return 'key';
        }
        if (thrown.type === 'rate_limit_error' || thrown.type === 'overloaded_error') {
            return 'busy';
        }
    }
    return 'failed';
};

/** The conversation about one remark: turn by turn until the model answers and no longer tries. */
const converse = async (
    send: Send,
    model: string,
    request: ExpertRequest,
    signal?: AbortSignal,
    onProgress?: (line: string) => void,
): Promise<ExpertAnswer> => {
    const trial = trialOf(request, onProgress);
    let messages: MessageParam[] = [{ role: 'user', content: buildPrompt(request) }];
    onProgress?.('Reading the passage…');

    for (let turns = 0; turns < TURNS; turns++) {
        signal?.throwIfAborted();
        const message = await oneTurn(send, asked(model, messages), signal);
        // Checked first: a declined or cut-off turn has no answer, and its tool call may be cut.
        if (message.stop_reason === 'refusal') throw new ExpertError('declined');
        if (message.stop_reason === 'max_tokens') throw new ExpertError('unreadable');

        const content = sentBack(message.content);
        const calls = content.filter((block) => block.type === 'tool_use');
        if (calls.length === 0) {
            const text = content.flatMap((block) => (block.type === 'text' ? block.text : []));
            const answer = readAnswer(text.join(''));
            if (!answer) throw new ExpertError('unreadable');
            return { ...answer, model: message.model };
        }

        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const { id, input } of calls) {
            const { content: result, failed } = await trial(input);
            results.push({
                type: 'tool_result',
                tool_use_id: id,
                content: result,
                ...(failed && { is_error: true }),
            });
        }
        signal?.throwIfAborted();
        messages = [
            ...messages,
            { role: 'assistant', content },
            { role: 'user', content: results },
        ];
        onProgress?.('Reading what the trial left…');
    }
    throw new ExpertError('unreadable');
};

/** An expert asking `model` through `send`; each answer names the model that answered. */
export const expertThrough = (send: Send, model: string): Expert => ({
    ask: async (request, { signal, onProgress } = {}) => {
        try {
            return await converse(send, model, request, signal, onProgress);
        } catch (thrown) {
            if (thrown instanceof ExpertError) throw thrown;
            throw new ExpertError(reasonOf(thrown, signal), { cause: thrown });
        }
    },
});
