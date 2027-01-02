import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import ContextPage from "../pages/ContextPage";

it("links Context examples directly to public repository and issue routes", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={["/context"]}>
      <ContextPage />
    </MemoryRouter>,
  );

  expect(html).toContain('href="/facebook/react"');
  expect(html).toContain('href="/vercel/next.js"');
  expect(html).toContain('href="/microsoft/vscode/issues/10121"');
});
