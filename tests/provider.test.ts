import { afterEach, expect, it, vi } from "vitest";
import { askForJson, type JsonRequest } from "../src/ai/provider";
import { DETECTION_SCHEMA } from "../src/ai/detection";

// Runs the real SDKs against a stand-in network, to pin down what is sent.
const request: JsonRequest = {
  name: "form_fields",
  schema: DETECTION_SCHEMA,
  parts: [
    { kind: "text", text: "hello" },
    { kind: "file", name: "form.jpg", mimeType: "image/jpeg", base64: "AAAA" },
    { kind: "file", name: "ref.pdf", mimeType: "application/pdf", base64: "BBBB" },
  ],
};

function mockNetwork(status: number, body: unknown) {
  const calls: { url: string; body: any }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input instanceof Request ? input.url : input), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

it("talks to Gemini", async () => {
  const calls = mockNetwork(200, { candidates: [{ content: { role: "model", parts: [{ text: '{"fields":[]}' }] } }] });
  const answer = await askForJson({ provider: "gemini", model: "gemini-3.8-flash", apiKey: "k" }, request);
  expect(answer).toEqual({ fields: [] });
  expect(calls[0]!.url).toContain("generativelanguage.googleapis.com");
  expect(calls[0]!.url).toContain("gemini-3.8-flash:generateContent");
  expect(calls[0]!.body.contents[0].parts).toEqual([
    { text: "hello" },
    { inlineData: { mimeType: "image/jpeg", data: "AAAA" } },
    { inlineData: { mimeType: "application/pdf", data: "BBBB" } },
  ]);
  expect(calls[0]!.body.generationConfig).toMatchObject({ responseMimeType: "application/json" });
  expect(calls[0]!.body.generationConfig.responseJsonSchema).toEqual(DETECTION_SCHEMA);
});

it("talks to OpenAI", async () => {
  const calls = mockNetwork(200, {
    id: "r", object: "response",
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: '{"fields":[]}', annotations: [] }] }],
  });
  const answer = await askForJson({ provider: "openai", model: "m", apiKey: "k" }, request);
  expect(answer).toEqual({ fields: [] });
  expect(calls[0]!.url).toBe("https://api.openai.com/v1/responses");
  expect(calls[0]!.body.text.format).toMatchObject({ type: "json_schema", strict: true, name: "form_fields" });
  expect(calls[0]!.body.input[0].content.map((c: { type: string }) => c.type)).toEqual(["input_text", "input_image", "input_file"]);
  expect(calls[0]!.body.store).toBe(false);
});

it("explains a rejected key in plain words", async () => {
  mockNetwork(401, { error: { message: "bad", code: 401 } });
  await expect(askForJson({ provider: "openai", model: "m", apiKey: "k" }, request)).rejects.toThrow(
    "OpenAI rejected the API key. Check it in Settings.",
  );
});
