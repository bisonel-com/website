import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = 4173;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const failures = [];
const notes = [];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function isAnalyticsUrl(url) {
  return /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|\/g\/collect|\/j\/collect/.test(
    url
  );
}

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith("/")) pathname += "index.html";
      const filePath = normalize(join(ROOT, pathname));
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      const body = await readFile(filePath);
      res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch (_err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

async function dataLayerEvents(page) {
  return page.evaluate(() => {
    const layer = window.dataLayer || [];
    return layer.map((entry) => Array.from(entry));
  });
}

function eventEntries(layer) {
  return layer.filter((entry) => entry[0] === "event");
}

function hasSensitiveValue(value) {
  const text = JSON.stringify(value);
  return /access_token|secret=|token=|@bisonel\.com|hello@|mbdd@/i.test(text);
}

async function withPage(browser, host, fn) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const analyticsRequests = [];
  page.on("request", (request) => {
    if (isAnalyticsUrl(request.url())) analyticsRequests.push(request.url());
  });
  await page.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com/, async (route) => {
    analyticsRequests.push(route.request().url());
    if (route.request().url().includes("gtag/js")) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "window.dataLayer = window.dataLayer || [];",
      });
      return;
    }
    await route.fulfill({ status: 204, body: "" });
  });
  try {
    await fn(page, analyticsRequests, `http://${host}:${PORT}`);
  } finally {
    await context.close();
  }
}

async function cookiesNamedGa(page) {
  const cookies = await page.context().cookies();
  return cookies.filter((cookie) => /^_ga/.test(cookie.name) || cookie.name === "_gid");
}

async function run() {
  const server = await startServer();
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--host-resolver-rules=MAP bisonel.com 127.0.0.1, MAP www.bisonel.com 127.0.0.1, MAP localhost 127.0.0.1",
    ],
  });

  try {
    console.log("consent gate");
    await withPage(browser, "bisonel.com", async (page, analyticsRequests, origin) => {
      await page.goto(`${origin}/?secret=token-value#access_token=hidden`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("[data-consent-banner]:not([hidden])");
      assert(analyticsRequests.length === 0, "Google Analytics requested before consent");
      assert((await cookiesNamedGa(page)).length === 0, "Analytics cookies present before consent");
      const bannerText = await page.locator("[data-consent-banner]").innerText();
      assert(bannerText.includes("Accept analytics"), "Accept analytics button missing");
      assert(bannerText.includes("Reject analytics"), "Reject analytics button missing");
      await page.screenshot({ path: "/opt/cursor/artifacts/bisonel-consent-desktop.png", fullPage: false });
    });

    console.log("reject");
    await withPage(browser, "bisonel.com", async (page, analyticsRequests, origin) => {
      await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Reject analytics" }).click();
      await page.waitForTimeout(300);
      assert(analyticsRequests.length === 0, "Google Analytics requested after rejection");
      assert((await cookiesNamedGa(page)).length === 0, "Analytics cookies present after rejection");
      const stored = await page.evaluate(() => localStorage.getItem("bisonel_analytics_consent"));
      assert(stored && stored.includes("denied"), "Rejection was not stored");
    });

    console.log("accept");
    await withPage(browser, "bisonel.com", async (page, analyticsRequests, origin) => {
      await page.goto(`${origin}/services/?utm_source=test#section`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Accept analytics" }).click();
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[0] === "event" && entry[1] === "page_view"));
      const layer = await dataLayerEvents(page);
      const pageViews = eventEntries(layer).filter((entry) => entry[1] === "page_view");
      assert(pageViews.length === 1, `Expected one page_view after acceptance, got ${pageViews.length}`);
      const config = layer.find((entry) => entry[0] === "config");
      assert(config && config[1] === "G-661WEF1YXX", "Measurement ID mismatch");
      assert(config[2].send_page_view === false, "Automatic page_view was not disabled");
      assert(config[2].allow_google_signals === false, "Google signals were not disabled");
      assert(config[2].allow_ad_personalization_signals === false, "Ad personalisation signals were not disabled");
      assert(!String(config[2].page_location).includes("?"), "page_location still contains a query string");
      assert(!String(config[2].page_location).includes("#"), "page_location still contains a fragment");
      assert(!hasSensitiveValue(layer), "Analytics payload contained a token or email address");
      const consentDefault = layer.find((entry) => entry[0] === "consent" && entry[1] === "default");
      assert(consentDefault[2].ad_storage === "denied", "ad_storage was not denied");
      assert(consentDefault[2].ad_user_data === "denied", "ad_user_data was not denied");
      assert(consentDefault[2].ad_personalization === "denied", "ad_personalization was not denied");
      assert(analyticsRequests.some((url) => url.includes("G-661WEF1YXX")), "gtag.js was not requested after acceptance");
      notes.push(`Accepted analytics requests: ${analyticsRequests.length}`);
    });

    console.log("withdraw");
    await withPage(browser, "bisonel.com", async (page, analyticsRequests, origin) => {
      await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Accept analytics" }).click();
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));
      await page.evaluate(() => {
        document.cookie = "_ga=GA1.1.123; path=/";
        document.cookie = "_ga_TEST=GS1.1.123; path=/";
      });
      await page.getByRole("button", { name: "Cookie settings" }).click();
      await page.waitForSelector("[data-consent-banner]:not([hidden])");
      await page.getByRole("button", { name: "Reject analytics" }).click();
      await page.waitForTimeout(200);
      const remaining = await page.evaluate(() => document.cookie);
      assert(!/_ga/.test(remaining), "Analytics cookies remained after withdrawal");
      const before = eventEntries(await dataLayerEvents(page)).length;
      await page.evaluate(() => {
        const link = document.querySelector("a.preview-link");
        link.addEventListener("click", (event) => event.preventDefault(), { once: true });
        link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
      const after = eventEntries(await dataLayerEvents(page)).length;
      assert(after === before, "Events continued after consent withdrawal");
      notes.push(`Requests recorded during withdrawal flow: ${analyticsRequests.length}`);
    });

    console.log("events");
    await withPage(browser, "bisonel.com", async (page, _requests, origin) => {
      await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Accept analytics" }).click();
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));

      const collected = [];
      const collect = async () => {
        collected.push(...(await dataLayerEvents(page)));
      };
      const clickWithoutNav = async (selector) => {
        await page.evaluate((sel) => {
          const link = document.querySelector(sel);
          link.addEventListener("click", (event) => event.preventDefault(), { once: true });
          link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        }, selector);
      };

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(100);
      await page.waitForTimeout(16000);
      await collect();

      await clickWithoutNav(".hero-actions a.btn-primary");
      await collect();
      await page.goto(`${origin}/services/`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));
      await clickWithoutNav("a[data-analytics-event='consulting_enquiry_click']");
      await collect();
      await page.goto(`${origin}/contact/`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));
      await clickWithoutNav("a.contact-email");
      await clickWithoutNav(".contact-note-secondary a");
      await collect();
      await page.goto(`${origin}/clients/`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));
      await clickWithoutNav("a.client-link");
      await collect();
      await page.goto(`${origin}/about/`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));
      await clickWithoutNav("a[data-resource-type='book']");
      await page.evaluate(() => {
        const clickLink = (link) => {
          link.addEventListener("click", (event) => event.preventDefault(), { once: true });
          link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        };

        const purchase = document.createElement("a");
        purchase.href = "https://example.com/buy";
        purchase.setAttribute("data-book-purchase", "");
        purchase.dataset.resourceType = "book";
        purchase.textContent = "Pre-order";
        document.body.appendChild(purchase);
        clickLink(purchase);

        const download = document.createElement("a");
        download.href = "/assets/logo.png";
        download.setAttribute("download", "logo.png");
        download.dataset.resourceType = "logo";
        download.textContent = "Download";
        document.body.appendChild(download);
        clickLink(download);

        const cross = document.createElement("a");
        cross.href = "https://otunfikayo.com/about/?ref=bisonel#top";
        cross.textContent = "Otun";
        document.body.appendChild(cross);
        clickLink(cross);
      });
      await page.waitForTimeout(400);
      await collect();

      const events = eventEntries(collected).map((entry) => entry[1]);
      [
        "page_view",
        "scroll_depth",
        "engagement_milestone",
        "consulting_enquiry_click",
        "contact_click",
        "outbound_click",
        "book_resource_click",
        "book_purchase_click",
        "download_click",
        "file_download",
        "cross_site_click",
      ].forEach((name) => {
        assert(events.includes(name), `Missing event ${name}`);
      });

      assert(!hasSensitiveValue(collected), "Event parameters contained personal data or tokens");
      const destinations = eventEntries(collected)
        .map((entry) => entry[2] && entry[2].destination_path)
        .filter(Boolean);
      destinations.forEach((path) => {
        assert(!String(path).includes("?"), `destination_path contained a query: ${path}`);
        assert(!String(path).includes("#"), `destination_path contained a fragment: ${path}`);
        assert(!String(path).includes("@"), `destination_path contained an email: ${path}`);
      });
    });

    console.log("mobile");
    await withPage(browser, "bisonel.com", async (page, _requests, origin) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Accept analytics" }).click();
      await page.waitForFunction(() => (window.dataLayer || []).some((entry) => entry[1] === "page_view"));
      await page.locator("[data-nav-toggle]").click();
      await page.evaluate(() => {
        const link = document.querySelector("#site-nav a[href='services/']");
        link.addEventListener("click", (event) => event.preventDefault(), { once: true });
        link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
      const events = eventEntries(await dataLayerEvents(page));
      const navClick = events.find((entry) => entry[1] === "navigation_click");
      assert(navClick, "Mobile menu navigation_click was not sent");
      assert(navClick[2].placement === "mobile_menu", "Mobile menu placement was not recorded");
      await page.screenshot({ path: "/opt/cursor/artifacts/bisonel-consent-mobile.png", fullPage: false });
    });

    console.log("localhost");
    await withPage(browser, "localhost", async (page, analyticsRequests, origin) => {
      await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
      const banner = page.locator("[data-consent-banner]");
      if (await banner.isVisible()) {
        await page.getByRole("button", { name: "Accept analytics" }).click();
      }
      await page.waitForTimeout(300);
      assert(analyticsRequests.length === 0, "Localhost sent Google Analytics requests");
    });

    console.log("privacy");
    await withPage(browser, "bisonel.com", async (page, _requests, origin) => {
      await page.goto(`${origin}/privacy/`, { waitUntil: "domcontentloaded" });
      const text = await page.locator("main").innerText();
      assert(text.includes("Bisonel Ltd"), "Privacy page missing Bisonel Ltd");
      assert(text.includes("14557664"), "Privacy page missing company number");
      assert(text.includes("hello@bisonel.com"), "Privacy page missing contact email");
      assert(text.includes("ZC271129"), "Privacy page missing ICO reference");
      assert(text.includes("two months"), "Privacy page missing event retention");
      assert(text.includes("fourteen months"), "Privacy page missing user retention");
      assert(!/street|road|avenue|london|nigeria|registered office|postal/i.test(text), "Privacy page included a physical address or extra company detail");
      await page.screenshot({ path: "/opt/cursor/artifacts/bisonel-privacy-desktop.png", fullPage: true });
    });
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    console.error("FAILED");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log("PASSED");
  notes.forEach((note) => console.log(note));
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
