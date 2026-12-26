import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { resetEnvCache } from "@/lib/core/env";
import { generateStructured } from "@/lib/core/llm";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetEnvCache();
});

it("skips a rate-limited provider at once and retries only the last one", async () => {
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test");
  vi.stubEnv("GROQ_API_KEY", "test");
  resetEnvCache();
  const hosts: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    hosts.push(new URL(url).hostname.includes("groq") ? "groq" : "gemini");
    return new Response("{}", { status: 429, headers: { "retry-after-ms": "1" } });
  });
  await expect(generateStructured({ system: "s", prompt: "p", schema: z.object({ a: z.string() }) })).rejects.toThrow("rate_limited_429");
  expect(hosts).toEqual(["gemini", "groq", "groq"]);
});
