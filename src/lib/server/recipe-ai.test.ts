import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callModel, ImportError } from "./recipe-ai";

const task = { system: "s", schemaName: "x", schema: {}, label: "The recipe helper", maxTokens: 100 };
const photo = [{ type: "image_url" as const, image_url: { url: "data:image/jpeg;base64,AAAA" } }];

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
const answer = (content: string, finish = "stop", native = "STOP") => ({
  choices: [{ finish_reason: finish, native_finish_reason: native, message: { content } }],
});

/** Runs callModel expecting it to throw; returns the ImportError. */
async function failure(): Promise<ImportError> {
  try {
    await callModel(photo, new AbortController().signal, task);
  } catch (e) {
    return e as ImportError;
  }
  throw new Error("expected callModel to fail");
}

describe("callModel", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("TIKI_OPEN_ROUTER_API_KEY", "k");
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("retries once with twice the room when the answer is cut off", async () => {
    fetchMock.mockResolvedValueOnce(reply(200, answer('{"found": tr', "length", "MAX_TOKENS")));
    fetchMock.mockResolvedValueOnce(reply(200, answer('{"found": true}')));
    await expect(callModel(photo, new AbortController().signal, task)).resolves.toEqual({ found: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).max_tokens).toBe(200);
  });

  it("gives a specific message when the retry is cut off too", async () => {
    fetchMock.mockImplementation(async () => reply(200, answer('{"found": tr', "length", "MAX_TOKENS")));
    const err = await failure();
    expect(err).toBeInstanceOf(ImportError);
    expect(err.userMessage).toMatch(/closer photo/);
    expect(err.message).toMatch(/after retry/);
  });

  it("does not retry an out-of-credits error, and says so plainly", async () => {
    fetchMock.mockImplementation(async () => reply(402, { error: { code: 402, message: "Insufficient credits" } }));
    const err = await failure();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(err.userMessage).toMatch(/out of credits/);
  });

  it("catches an error object sent inside a 200", async () => {
    fetchMock.mockImplementation(async () => reply(200, { error: { code: 429, message: "Rate limited" } }));
    const err = await failure();
    expect(err.userMessage).toMatch(/busy/);
  });

  it("explains a copyright stop", async () => {
    fetchMock.mockImplementation(async () => reply(200, answer("", "content_filter", "RECITATION")));
    const err = await failure();
    expect(err.userMessage).toMatch(/word for word/);
  });
});
