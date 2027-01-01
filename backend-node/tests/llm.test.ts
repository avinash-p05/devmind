import { expect, it } from "vitest";
import { chatRequest } from "../src/services/llm.ts";
import { withSettings } from "./helpers.ts";

it("sends the configured model and cost limits to OpenAI", () => {
  withSettings({ llmModel: "gpt-4o-mini", llmBaseUrl: "https://api.openai.com/v1" });
  const body = chatRequest([{ role: "user", content: "hi" }]);
  expect(body).toMatchObject({
    model: "gpt-4o-mini",
    temperature: 0,
    max_completion_tokens: 600,
  });
  expect(body).not.toHaveProperty("max_tokens");
});

it("sends max_tokens to Ollama, which ignores max_completion_tokens", () => {
  withSettings({ llmBaseUrl: "http://localhost:11434/v1" });
  const body = chatRequest([{ role: "user", content: "hi" }]);
  expect(body).toMatchObject({ max_tokens: 600 });
  expect(body).not.toHaveProperty("max_completion_tokens");
});
