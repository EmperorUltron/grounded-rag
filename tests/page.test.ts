import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { RagDemo } from "@/features/rag/ui/rag-demo";

it("the demo page names its author but shows no direct contact details", () => {
  const html = renderToStaticMarkup(createElement(RagDemo));
  expect(html).toContain("Daffa Adsya");
  expect(html).not.toMatch(/mailto:|tel:|wa\.me|[\w.+-]+@[\w-]+\.\w+/i);
});
