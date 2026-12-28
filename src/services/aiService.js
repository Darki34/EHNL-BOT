import { logger } from '../utils/logger.js';
import { checkRateLimit } from '../utils/rateLimiter.js';

// Any OpenAI-compatible chat API works; Groq (free tier) is the default.
const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const DEFAULT_SYSTEM_PROMPT =
  'You are a friendly chat bot in a Discord server. Answer in the language the user writes in. Keep answers short and never use more than 1800 characters.';

const HISTORY_MESSAGES = 10;
const HISTORY_TTL_MS = 30 * 60 * 1000;
const MAX_CONVERSATIONS = 500;
const MAX_PROMPT_LENGTH = 2000;
const MAX_REPLY_LENGTH = 2000;
const REQUEST_TIMEOUT_MS = 30000;

const conversations = new Map();

function getHistory(key) {
  const entry = conversations.get(key);
  if (!entry || Date.now() - entry.updatedAt > HISTORY_TTL_MS) {
    conversations.delete(key);
    return [];
  }
  return entry.messages;
}

function saveHistory(key, messages) {
  conversations.delete(key);
  conversations.set(key, { messages: messages.slice(-HISTORY_MESSAGES), updatedAt: Date.now() });
  if (conversations.size > MAX_CONVERSATIONS) {
    conversations.delete(conversations.keys().next().value);
  }
}

/** Always resolves to text that can be sent to the user. */
export async function askAI({ guildId, channelId, userId, prompt }) {
  const apiKey = process.env.AI_CHAT_API_KEY;
  if (!apiKey) {
    return 'AI chat is not set up yet: the bot owner needs to add `AI_CHAT_API_KEY`.';
  }

  if (!(await checkRateLimit(`ai:${guildId}:${userId}`, 5, 60000))) {
    return 'You are going too fast. Try again in a minute.';
  }

  const key = `${guildId}:${channelId}:${userId}`;
  const userMessage = { role: 'user', content: prompt.slice(0, MAX_PROMPT_LENGTH) };
  const history = getHistory(key);
  const baseUrl = (process.env.AI_CHAT_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.AI_CHAT_MODEL || DEFAULT_MODEL,
        messages: [
          { role: 'system', content: process.env.AI_CHAT_SYSTEM_PROMPT || DEFAULT_SYSTEM_PROMPT },
          ...history,
          userMessage,
        ],
        max_completion_tokens: 2048,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      logger.error(`AI request failed with status ${response.status}: ${detail}`);
      return 'I could not get an answer right now. Try again later.';
    }

    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content?.trim();
    if (!answer) {
      logger.warn('AI request returned an empty answer');
      return 'I could not come up with an answer. Try asking differently.';
    }

    const reply = answer.slice(0, MAX_REPLY_LENGTH);
    saveHistory(key, [...history, userMessage, { role: 'assistant', content: reply }]);
    return reply;
  } catch (error) {
    logger.error('AI request error:', error);
    return 'I could not get an answer right now. Try again later.';
  }
}
