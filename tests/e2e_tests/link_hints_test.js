import { assert, context, setup, should, teardown } from "../vendor/shoulda.js";
import * as e2e from "./harness.js";

context("link hints", () => {
  setup(e2e.setup);
  teardown(e2e.teardown);

  should("follow a link in the current tab", async ({ tab }) => {
    await tab.load(`<a href="/fixtures/link_destination.html">target</a>`);
    await tab.keys("f");
    const markers = await tab.hintMarkers();
    assert.equal(1, markers.length);
    await tab.keys(markers[0]);
    await tab.waitFor(() => tab.path() == "/fixtures/link_destination.html");
  });

  should("show link hints on page load when automatic hints are enabled", async ({ tab }) => {
    await tab.harness.setSettings({ autoActivateLinkHints: true });
    await tab.load(`<a href="/fixtures/link_destination.html">target</a>`);
    assert.equal(1, (await tab.hintMarkers()).length);

    await tab.keys("<esc>");
    await tab.waitFor(async () => (await tab.hintMarkers({ timeoutMs: 0 })).length == 0);
  });

  should("toggle automatic hints with an unmodified Alt tap", async ({ tab }) => {
    await tab.harness.setSettings({ autoActivateLinkHints: true });
    await tab.load(`<a href="/fixtures/link_destination.html">target</a>`);
    assert.equal(1, (await tab.hintMarkers()).length);

    await tab.page.keyboard.down("Alt");
    await tab.page.keyboard.press("Shift");
    await tab.page.keyboard.up("Alt");
    assert.equal(1, (await tab.hintMarkers()).length);

    await tab.page.keyboard.down("Alt");
    assert.equal(1, (await tab.hintMarkers()).length);
    await tab.page.keyboard.up("Alt");
    await tab.waitFor(async () => (await tab.hintMarkers({ timeoutMs: 0 })).length == 0);

    await tab.page.keyboard.down("Alt");
    await tab.page.keyboard.press("Shift");
    await tab.page.keyboard.up("Alt");
    assert.equal([], await tab.hintMarkers());

    await tab.page.keyboard.press("Alt");
    assert.equal(1, (await tab.hintMarkers()).length);
    await tab.page.keyboard.press("Alt");
    await tab.waitFor(async () => (await tab.hintMarkers({ timeoutMs: 0 })).length == 0);
  });

  for (const filterLinkHints of [false, true]) {
    should(
      `learn frequent targets with ${filterLinkHints ? "filtered" : "letter"} hints`,
      async ({ tab }) => {
        await tab.harness.setSettings({ autoActivateLinkHints: true, filterLinkHints });
        await tab.load(
          '<button id="frequent" onclick="this.dataset.used = 1">Frequent</button> ' +
            '<button id="other" onclick="this.dataset.used = 1">Other</button>',
        );
        const allHints = await tab.hintMarkers();
        assert.equal(2, allHints.length);
        const frequentHint = await tab.evaluate(() =>
          Array.from(document.querySelectorAll(".vimiumHintMarker"))
            .sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left))[0].textContent
            .trim()
        );
        for (let count = 0; count < 2; count++) {
          await tab.keys(frequentHint.split(":")[0]);
          await tab.waitFor(() =>
            tab.evaluate(() => document.querySelector("#frequent").dataset.used)
          );
          await tab.page.reload();
          await tab.waitForVimium();
          assert.equal(count === 0 ? allHints : [frequentHint], await tab.hintMarkers());
        }

        await tab.keys("<s-space>");
        await tab.waitFor(async () => (await tab.hintMarkers()).length === 2);
        assert.equal(allHints, await tab.hintMarkers());
        await tab.keys("<s-space>");
        await tab.waitFor(async () => (await tab.hintMarkers()).length === 1);
        assert.equal([frequentHint], await tab.hintMarkers());
        await tab.page.keyboard.press("Alt");
        await tab.waitFor(async () => (await tab.hintMarkers({ timeoutMs: 0 })).length === 0);
        await tab.page.keyboard.press("Alt");
        assert.equal([frequentHint], await tab.hintMarkers());
      },
    );
  }

  should(
    "let Tab select only a shown prediction learned from the previous action",
    async ({ tab }) => {
      await tab.harness.setSettings({ autoActivateLinkHints: true });
      const server = tab.harness.server;
      const destination = server.addInlinePage(
        '<button id="frequent" onclick="this.dataset.used = 1">Frequent</button> ' +
          '<button id="other" onclick="this.dataset.used = 1">Other</button>',
      );
      const entry = server.addInlinePage(`<a href="${destination}">Usual entry</a>`);
      const otherEntry = server.addInlinePage(`<a href="${destination}">Other entry</a>`);
      const visit = async (source = entry) => {
        await tab.page.goto(server.url(source));
        await tab.waitForVimium();
        await tab.keys((await tab.hintMarkers())[0]);
        await tab.waitFor(() => tab.path() === destination);
        await tab.waitForVimium();
        await tab.hintMarkers();
      };
      const used = () => tab.evaluate(() => Boolean(document.querySelector("button[data-used]")));
      const badge = () =>
        tab.evaluate(() => Boolean(document.querySelector(".vimiumHintPrediction")));
      const selectFrequent = async () => {
        const label = await tab.evaluate(() =>
          Array.from(document.querySelectorAll(".vimiumHintMarker"))
            .filter((marker) => marker.style.display !== "none")
            .sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left))[0].textContent
            .trim()
        );
        await tab.keys(label);
        await tab.waitFor(used);
      };

      for (let count = 0; count < 4; count++) {
        await visit();
        assert.equal(false, await badge());
        await tab.keys("<tab>");
        assert.equal(false, await used());
        await selectFrequent();
      }

      await visit(otherEntry);
      assert.equal(false, await badge());
      await tab.keys("<tab>");
      assert.equal(false, await used());

      await visit();
      await tab.waitFor(badge);
      await tab.keys("<s-tab>");
      assert.equal(false, await used());
      await tab.page.addStyleTag({
        content: ".vimiumHintPrediction::after { visibility: hidden; }",
      });
      await tab.keys("<tab>");
      assert.equal(false, await used());

      await visit();
      await tab.waitFor(badge);
      await tab.keys("<tab>");
      await tab.waitFor(used);
      assert.equal("1", await tab.evaluate(() => document.querySelector("#frequent").dataset.used));
    },
  );

  should("learn a Tab suggestion from primary mouse clicks alone", async ({ tab }) => {
    await tab.harness.setSettings({ autoActivateLinkHints: true });
    const server = tab.harness.server;
    const destination = server.addInlinePage(
      '<button id="frequent" onclick="this.dataset.used = 1"><span>Frequent</span></button> ' +
        '<button id="other" onclick="this.dataset.used = 1">Other</button>',
    );
    const entry = server.addInlinePage(`<a href="${destination}"><span>Entry</span></a>`);
    const visit = async () => {
      await tab.page.goto(server.url(entry));
      await tab.waitForVimium();
      await tab.hintMarkers();
      await tab.page.click("a span");
      await tab.waitFor(() => tab.path() === destination);
      await tab.waitForVimium();
      await tab.hintMarkers();
    };
    const badge = () =>
      tab.evaluate(() => Boolean(document.querySelector(".vimiumHintPrediction")));

    for (let count = 0; count < 4; count++) {
      await visit();
      assert.equal(false, await badge());
      // These page-generated clicks must not train a competing suggestion.
      await tab.evaluate(() => document.querySelector("#other").click());
      await tab.page.click("#frequent span");
      await tab.waitFor(() => tab.evaluate(() => document.querySelector("#frequent").dataset.used));
    }

    await visit();
    await tab.waitFor(badge);
    await tab.keys("<tab>");
    await tab.waitFor(() => tab.evaluate(() => document.querySelector("#frequent").dataset.used));
    assert.equal(
      undefined,
      await tab.evaluate(() => document.querySelector("#other").dataset.used),
    );
  });

  should("open a link in a new tab", async ({ tab }) => {
    await tab.load(`<a href="/fixtures/link_destination.html">target</a>`);
    await tab.keys("F");
    const markers = await tab.hintMarkers();
    await tab.keys(markers[0]);
    await tab.waitFor(async () => {
      const urls = await tab.harness.tabUrls();
      return urls.length == 2 &&
        urls.some((url) => url.endsWith("/fixtures/link_destination.html"));
    }, { message: "a second tab with the target page" });
  });

  should("hint links inside a same-origin iframe", async ({ tab }) => {
    const frameSrc = tab.harness.server.addInlinePage(
      `<a href="/fixtures/link_destination.html" target="_top">in frame</a>`,
    );
    await tab.load(
      `<a href="/fixtures/link_destination.html">top</a><iframe src="${frameSrc}"></iframe>`,
    );
    await tab.keys("f");
    // One for each link, plus one for the frame's body, which lets the user focus the frame.
    assert.equal(3, (await tab.hintMarkers()).length);
  });

  should("hint links inside a cross-origin iframe", async ({ tab }) => {
    const frameSrc = tab.serverUrl(
      tab.harness.server.addInlinePage(
        `<a href="/fixtures/link_destination.html" target="_top">in frame</a>`,
      ),
      { crossOrigin: true },
    );
    await tab.load(
      `<a href="/fixtures/link_destination.html">top</a><iframe src="${frameSrc}"></iframe>`,
    );
    await tab.keys("f");
    // One for each link, plus one for the frame's body, which lets the user focus the frame.
    assert.equal(3, (await tab.hintMarkers()).length);
  });
});
