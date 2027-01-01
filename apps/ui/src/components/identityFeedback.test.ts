import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getLyrics } from "../api";
import { Cover, coverInitials } from "./Cover";

afterEach(() => vi.unstubAllGlobals());

describe("artwork and lyric feedback", () => {
  it("uses meaningful initials for synthetic artwork", () => {
    expect(coverInitials("A Long Walk Through the Garden")).toBe("LW");
    expect(coverInitials("After the Rain")).toBe("AR");
    expect(coverInitials("Train to Bogota")).toBe("TB");
    expect(coverInitials("!?")).toBe("");
  });

  it("only adds initials to a labeled cover with no artwork", () => {
    const props = { seed: "opaque", fallbackLabel: "River at Dusk", size: 64 };
    const fallback = renderToStaticMarkup(createElement(Cover, { ...props, src: "" }));
    expect(fallback).toContain(">RD</text>");
    expect(fallback).toContain('aria-hidden="true"');
    const real = renderToStaticMarkup(createElement(Cover, { ...props, src: "/synthetic.png" }));
    expect(real).toContain("<img");
    expect(real).not.toContain("<svg");
  });

  it("preserves confirmed missing and offline responses", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ kind: "none" }))
      .mockResolvedValueOnce(Response.json({ kind: "offline" }));
    vi.stubGlobal("fetch", fetch);
    await expect(getLyrics("synthetic track")).resolves.toEqual({ kind: "none" });
    await expect(getLyrics("synthetic track")).resolves.toEqual({ kind: "offline" });
    expect(fetch).toHaveBeenCalledWith("/api/lyrics/synthetic%20track");
  });

  it("rejects transient HTTP and transport failures rather than marking them missing", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockRejectedValueOnce(new TypeError("synthetic offline"));
    vi.stubGlobal("fetch", fetch);
    await expect(getLyrics("synthetic")).rejects.toMatchObject({ status: 503 });
    await expect(getLyrics("synthetic")).rejects.toThrow("synthetic offline");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
