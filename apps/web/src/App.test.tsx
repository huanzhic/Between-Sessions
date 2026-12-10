import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToString } from "react-dom/server";
import App from "./App";

test("the connection page waits for server identity and never renders a fake connection", () => {
  const html = renderToString(<App />);
  assert.match(html, /Checking your session/);
  assert.doesNotMatch(html, /Connection confirmed|Connection code/);
  assert.doesNotMatch(html, /Therapist navigation|Preview navigation/);
  assert.doesNotMatch(html, /Welcome back|Your summary|Review your letter|View tasks|Client navigation/);
});
