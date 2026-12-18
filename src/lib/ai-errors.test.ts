import { describe, expect, it } from "vitest";
import { failureMessage, ranOutOfRoom } from "./ai-errors";

const photo = { label: "The recipe helper", hasImage: true };
const text = { label: "The recipe helper", hasImage: false };

describe("failureMessage", () => {
  it("tells the member to let John know when credits or the key are the problem", () => {
    expect(failureMessage({ kind: "http", status: 402, message: "Insufficient credits" }, photo)).toMatch(/out of credits.*let John know/);
    expect(failureMessage({ kind: "http", status: 401, message: "No auth" }, photo)).toMatch(/key.*let John know/);
  });

  it("says busy and down are temporary", () => {
    expect(failureMessage({ kind: "http", status: 429, message: "" }, text)).toMatch(/busy.*Wait a minute/);
    expect(failureMessage({ kind: "http", status: 503, message: "" }, text)).toMatch(/having trouble.*few minutes/);
  });

  it("explains photo problems", () => {
    expect(failureMessage({ kind: "http", status: 400, message: "Invalid image format" }, photo)).toMatch(/couldn't open that photo/);
    expect(failureMessage({ kind: "http", status: 413, message: "" }, photo)).toMatch(/too big/);
  });

  it("suggests a closer photo when the answer was cut off", () => {
    const cut = { kind: "stopped", finish: "length", native: "MAX_TOKENS" } as const;
    expect(ranOutOfRoom(cut)).toBe(true);
    expect(failureMessage(cut, photo)).toMatch(/more than the recipe helper could finish.*closer photo/);
  });

  it("explains copyright and safety stops", () => {
    expect(failureMessage({ kind: "stopped", finish: "content_filter", native: "RECITATION" }, photo)).toMatch(/word for word/);
    expect(failureMessage({ kind: "stopped", finish: "content_filter", native: "SAFETY" }, photo)).toMatch(/safety filter/);
  });

  it("never echoes the service's raw error text", () => {
    const msg = failureMessage({ kind: "http", status: 400, message: "secret internal detail" }, text);
    expect(msg).not.toMatch(/secret/);
    expect(msg).toMatch(/error 400/);
  });
});
