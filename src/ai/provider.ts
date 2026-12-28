/** One small interface over the Gemini and OpenAI SDKs. */

export type ProviderId = "gemini" | "openai";

export const PROVIDERS: Record<ProviderId, { name: string; defaultModel: string; keyUrl: string }> = {
  gemini: {
    name: "Google Gemini",
    defaultModel: "gemini-3.8-flash",
    keyUrl: "aistudio.google.com/apikey",
  },
  openai: {
    name: "OpenAI",
    defaultModel: "gpt-6.2-sol",
    keyUrl: "platform.openai.com/api-keys",
  },
};

export type Part =
  | { kind: "text"; text: string }
  | { kind: "file"; name: string; mimeType: string; base64: string };

export interface AiConfig {
  provider: ProviderId;
  model: string;
  apiKey: string;
}

export interface JsonRequest {
  name: string;
  schema: Record<string, unknown>;
  parts: Part[];
}

// The SDKs are loaded on first use, which keeps them out of the startup bundle.

async function askGemini(config: AiConfig, request: JsonRequest): Promise<string | undefined> {
  const { GoogleGenAI } = await import("@google/genai");
  const client = new GoogleGenAI({ apiKey: config.apiKey });
  const response = await client.models.generateContent({
    model: config.model,
    contents: [
      {
        role: "user",
        parts: request.parts.map((p) =>
          p.kind === "text"
            ? { text: p.text }
            : { inlineData: { mimeType: p.mimeType, data: p.base64 } },
        ),
      },
    ],
    config: { responseMimeType: "application/json", responseJsonSchema: request.schema },
  });
  return response.text;
}

async function openAiClient(apiKey: string) {
  const { default: OpenAI } = await import("openai");
  // The key is the user's own and stays on their computer, in the app's own webview.
  return new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
}

async function askOpenAi(config: AiConfig, request: JsonRequest): Promise<string | undefined> {
  const client = await openAiClient(config.apiKey);
  const response = await client.responses.create({
    model: config.model,
    store: false,
    input: [
      {
        role: "user",
        content: request.parts.map((p) => {
          if (p.kind === "text") return { type: "input_text" as const, text: p.text };
          const url = `data:${p.mimeType};base64,${p.base64}`;
          return p.mimeType.startsWith("image/")
            ? { type: "input_image" as const, image_url: url, detail: "high" as const }
            : { type: "input_file" as const, filename: p.name, file_data: url };
        }),
      },
    ],
    text: {
      format: { type: "json_schema", name: request.name, strict: true, schema: request.schema },
    },
  });
  return response.output_text;
}

/** SDK errors carry raw JSON. This keeps the part that tells the user what to do. */
export function explainError(error: unknown, provider: ProviderId): Error {
  const name = PROVIDERS[provider].name;
  const status = (error as { status?: number })?.status;
  const raw = error instanceof Error ? error.message : String(error);
  if (status === 401 || status === 403 || /api key not valid/i.test(raw)) {
    return new Error(`${name} rejected the API key. Check it in Settings.`);
  }
  if (status === 404) return new Error(`${name} does not offer this model. Change it in Settings.`);
  if (status === 429) return new Error(`${name} says the usage limit is reached. Wait a minute, or check your plan.`);
  if (status && status >= 500) return new Error(`${name} is overloaded right now. Try again in a minute.`);
  if (/fetch|network|connection|load failed/i.test(raw)) {
    return new Error(`Could not reach ${name}. Check your internet connection.`);
  }
  return new Error(`${name}: ${raw.slice(0, 300)}`);
}

export async function askForJson(config: AiConfig, request: JsonRequest): Promise<unknown> {
  let text: string | undefined;
  try {
    text = await (config.provider === "gemini" ? askGemini : askOpenAi)(config, request);
  } catch (error) {
    throw explainError(error, config.provider);
  }
  if (!text) throw new Error("The AI returned an empty answer. Try again.");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("The AI answer was cut off. Try again, or use a larger model.");
  }
}

/** Confirms that the key works and the model exists, without using any tokens. */
export async function testConnection(config: AiConfig): Promise<void> {
  try {
    if (config.provider === "gemini") {
      const { GoogleGenAI } = await import("@google/genai");
      await new GoogleGenAI({ apiKey: config.apiKey }).models.get({ model: config.model });
    } else {
      await (await openAiClient(config.apiKey)).models.retrieve(config.model);
    }
  } catch (error) {
    throw explainError(error, config.provider);
  }
}
