import { assert, context, setup, should, teardown } from "../vendor/shoulda.js";
import * as e2e from "./harness.js";

const tallPage = `<div style="height: 5000px">Tall page</div>`;

context("normal mode", () => {
  setup(e2e.setup);
  teardown(e2e.teardown);

  should("use a custom key mapping from settings", async ({ tab }) => {
    await tab.harness.setSettings({ keyMappings: "map x scrollToBottom" });
    await tab.load(tallPage);
    await tab.keys("x");
    await tab.waitFor(() =>
      tab.evaluate(() => globalThis.scrollY + globalThis.innerHeight >= document.body.scrollHeight)
    );
  });

  should("ignore keys on a page matched by an exclusion rule", async ({ tab }) => {
    await tab.harness.setSettings({
      exclusionRules: [{ pattern: "http://localhost*", passKeys: "" }],
    });
    await tab.load(`<a href="/fixtures/link_destination.html">target</a>`);
    await tab.keys("f");
    assert.equal([], await tab.hintMarkers());
  });

  should(
    "unload active hints when Chrome invalidates the extension during a frame check",
    async ({ tab }) => {
      await tab.harness.setSettings({ autoActivateLinkHints: true });
      await tab.load('<a href="/fixtures/link_destination.html">target</a>');
      assert.equal(1, (await tab.hintMarkers()).length);

      const enabled = await tab.evalInContentScript(`(async () => {
      const sendMessage = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = () => Promise.reject(new Error("Extension context invalidated."));
      try {
        return await checkIfEnabledForUrl();
      } finally {
        chrome.runtime.sendMessage = sendMessage;
      }
    })()`);
      assert.equal(false, enabled);
      assert.equal([], await tab.hintMarkers({ timeoutMs: 0 }));
    },
  );
});
