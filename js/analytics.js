(() => {
  const MEASUREMENT_ID = "G-661WEF1YXX";
  const STORAGE_KEY = "bisonel_analytics_consent";
  const CONSENT_MAX_AGE_MS = 183 * 24 * 60 * 60 * 1000;
  const PRODUCTION_HOSTS = new Set(["bisonel.com", "www.bisonel.com"]);
  const CROSS_SITE_HOSTS = new Set([
    "mbddbook.com",
    "www.mbddbook.com",
    "otunfikayo.com",
    "www.otunfikayo.com",
  ]);
  const SCROLL_MARKS = [25, 50, 75, 100];
  const ENGAGEMENT_MARKS = [15, 30, 60, 120];
  const ALLOWED_EVENTS = new Set([
    "page_view",
    "scroll_depth",
    "engagement_milestone",
    "navigation_click",
    "cross_site_click",
    "outbound_click",
    "contact_click",
    "consulting_enquiry_click",
    "book_resource_click",
    "book_purchase_click",
    "download_click",
    "file_download",
    "exception",
  ]);
  const ALLOWED_PARAMS = new Set([
    "placement",
    "destination_path",
    "resource_type",
    "contact_method",
    "enquiry_type",
    "error_type",
    "error_context",
    "percent_scrolled",
    "file_extension",
    "file_name",
    "method",
    "active_seconds",
    "page_location",
    "page_referrer",
    "page_title",
    "page_path",
    "send_to",
  ]);

  const banner = document.querySelector("[data-consent-banner]");
  const acceptBtn = document.querySelector("[data-consent-accept]");
  const rejectBtn = document.querySelector("[data-consent-reject]");
  const openers = document.querySelectorAll("[data-consent-open]");

  let trackingActive = false;
  let pageViewSent = false;
  let gtagReady = false;
  let scrollMarksSent = new Set();
  let engagementMarksSent = new Set();
  let visibleMs = 0;
  let lastTick = Date.now();
  let engagementTimer = 0;
  let scrollBound = false;

  const hostName = () => window.location.hostname.toLowerCase();
  const isProductionHost = () => PRODUCTION_HOSTS.has(hostName());

  const readConsent = () => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || (parsed.status !== "granted" && parsed.status !== "denied")) {
        return null;
      }
      if (!parsed.updatedAt || Date.now() - parsed.updatedAt > CONSENT_MAX_AGE_MS) {
        window.localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return parsed.status;
    } catch (_err) {
      return null;
    }
  };

  const writeConsent = (status) => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ status, updatedAt: Date.now() })
    );
  };

  const cookieDomains = () => {
    const host = hostName();
    const domains = ["", host];
    if (host.endsWith("bisonel.com")) {
      domains.push(".bisonel.com", "bisonel.com", "www.bisonel.com");
    }
    return domains;
  };

  const deleteAnalyticsCookies = () => {
    const names = document.cookie
      .split(";")
      .map((part) => part.trim().split("=")[0])
      .filter((name) => name && (/^_ga/.test(name) || name === "_gid" || name === "_gat"));
    const expires = "Thu, 01 Jan 1970 00:00:00 GMT";
    names.forEach((name) => {
      cookieDomains().forEach((domain) => {
        const domainPart = domain ? `; domain=${domain}` : "";
        document.cookie = `${name}=; expires=${expires}; path=/${domainPart}`;
        document.cookie = `${name}=; expires=${expires}; path=/${domainPart}; SameSite=Lax`;
        document.cookie = `${name}=; expires=${expires}; path=/${domainPart}; Secure; SameSite=Lax`;
      });
    });
  };

  const sanitiseUrl = (value) => {
    if (!value) return "";
    try {
      const url = new URL(value, window.location.origin);
      if (url.protocol === "mailto:" || url.protocol === "tel:") {
        return url.protocol.replace(":", "");
      }
      return `${url.origin}${url.pathname}`;
    } catch (_err) {
      return "";
    }
  };

  const sanitisePath = (value) => {
    if (!value) return "";
    try {
      const url = new URL(value, window.location.origin);
      if (url.protocol === "mailto:" || url.protocol === "tel:") {
        return url.protocol.replace(":", "");
      }
      if (url.origin === window.location.origin) {
        return url.pathname || "/";
      }
      return `${url.hostname}${url.pathname}`;
    } catch (_err) {
      return "";
    }
  };

  const currentPageLocation = () => sanitiseUrl(window.location.href);
  const currentPageReferrer = () => sanitiseUrl(document.referrer);

  const showBanner = () => {
    if (!banner) return;
    banner.hidden = false;
    const focusTarget = acceptBtn || rejectBtn;
    if (focusTarget) focusTarget.focus();
  };

  const hideBanner = () => {
    if (!banner) return;
    banner.hidden = true;
  };

  const ensureGtag = () => {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== "function") {
      window.gtag = function gtag() {
        window.dataLayer.push(arguments);
      };
    }
  };

  const cleanParams = (params) => {
    const cleaned = {};
    Object.keys(params || {}).forEach((key) => {
      if (!ALLOWED_PARAMS.has(key)) return;
      const value = params[key];
      if (value === undefined || value === null || value === "") return;
      if (typeof value === "string") {
        if (value.includes("@") || /access_token|token=/i.test(value)) return;
        cleaned[key] = value;
        return;
      }
      cleaned[key] = value;
    });
    cleaned.page_location = currentPageLocation();
    cleaned.page_referrer = currentPageReferrer();
    return cleaned;
  };

  const sendEvent = (name, params) => {
    if (!trackingActive || !isProductionHost() || !ALLOWED_EVENTS.has(name)) return;
    if (readConsent() !== "granted") return;
    ensureGtag();
    window.gtag("event", name, cleanParams(params));
  };

  const loadAnalytics = () => {
    if (!isProductionHost() || readConsent() !== "granted" || gtagReady) {
      if (gtagReady && readConsent() === "granted" && isProductionHost()) {
        trackingActive = true;
      }
      return;
    }

    ensureGtag();
    window.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    window.gtag("consent", "update", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    });
    window.gtag("js", new Date());
    window.gtag("config", MEASUREMENT_ID, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: currentPageLocation(),
      page_referrer: currentPageReferrer(),
    });

    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    script.dataset.bisonelAnalytics = "gtag";
    document.head.appendChild(script);

    gtagReady = true;
    trackingActive = true;
    sendPageView();
    bindEngagementTracking();
    bindScrollTracking();
  };

  const sendPageView = () => {
    if (pageViewSent || !trackingActive) return;
    if (document.documentElement.hasAttribute("data-redirect-only")) return;
    pageViewSent = true;
    sendEvent("page_view", {
      page_title: document.title,
      page_path: window.location.pathname || "/",
    });
  };

  const stopTracking = () => {
    trackingActive = false;
    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        analytics_storage: "denied",
      });
    }
    deleteAnalyticsCookies();
  };

  const scrolledPercent = () => {
    const doc = document.documentElement;
    const scrollTop = window.scrollY || doc.scrollTop || 0;
    const height = Math.max(doc.scrollHeight, document.body.scrollHeight) - window.innerHeight;
    if (height <= 0) return 100;
    return Math.min(100, Math.round((scrollTop / height) * 100));
  };

  const onScroll = () => {
    if (!trackingActive) return;
    const percent = scrolledPercent();
    SCROLL_MARKS.forEach((mark) => {
      if (percent >= mark && !scrollMarksSent.has(mark)) {
        scrollMarksSent.add(mark);
        sendEvent("scroll_depth", { percent_scrolled: mark });
      }
    });
  };

  const bindScrollTracking = () => {
    if (scrollBound) {
      onScroll();
      return;
    }
    scrollBound = true;
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  };

  const tickEngagement = () => {
    const now = Date.now();
    if (document.visibilityState === "visible") {
      visibleMs += now - lastTick;
    }
    lastTick = now;
    if (!trackingActive) return;
    const seconds = Math.floor(visibleMs / 1000);
    ENGAGEMENT_MARKS.forEach((mark) => {
      if (seconds >= mark && !engagementMarksSent.has(mark)) {
        engagementMarksSent.add(mark);
        sendEvent("engagement_milestone", { active_seconds: mark });
      }
    });
  };

  const bindEngagementTracking = () => {
    if (engagementTimer) return;
    lastTick = Date.now();
    engagementTimer = window.setInterval(tickEngagement, 250);
    document.addEventListener("visibilitychange", () => {
      lastTick = Date.now();
    });
  };

  const placementFor = (link) => {
    const nav = document.querySelector("[data-nav]");
    if (nav && nav.classList.contains("is-open") && link.closest("[data-nav]")) {
      return "mobile_menu";
    }
    if (link.dataset.analyticsPlacement) return link.dataset.analyticsPlacement;
    if (link.closest(".site-header")) return "header";
    if (link.closest(".site-footer")) return "footer";
    if (link.closest(".hero")) return "hero";
    return "main";
  };

  const fileMeta = (link) => {
    const href = link.getAttribute("href") || "";
    try {
      const url = new URL(href, window.location.origin);
      const fileName = url.pathname.split("/").filter(Boolean).pop() || "";
      const extension = fileName.includes(".") ? fileName.split(".").pop().toLowerCase() : "";
      return { fileName, extension };
    } catch (_err) {
      return { fileName: "", extension: "" };
    }
  };

  const classifyClick = (link) => {
    const href = link.getAttribute("href") || "";
    const explicit = link.dataset.analyticsEvent;
    const placement = placementFor(link);
    const destination = sanitisePath(href);
    const base = { placement, destination_path: destination };

    if (link.hasAttribute("data-book-purchase")) {
      return {
        name: "book_purchase_click",
        params: { ...base, resource_type: link.dataset.resourceType || "book" },
      };
    }

    if (explicit === "consulting_enquiry_click") {
      return {
        name: "consulting_enquiry_click",
        params: {
          ...base,
          enquiry_type: link.dataset.enquiryType || "consulting",
          contact_method: href.startsWith("mailto:") ? "email" : undefined,
        },
      };
    }

    if (explicit === "book_resource_click") {
      return {
        name: "book_resource_click",
        params: { ...base, resource_type: link.dataset.resourceType || "book" },
      };
    }

    if (explicit === "contact_click" || href.startsWith("mailto:") || href.startsWith("tel:")) {
      let method = "email";
      if (href.startsWith("tel:")) method = "telephone";
      if (/linkedin\.com/i.test(href)) method = "linkedin";
      if (/linktr\.ee/i.test(href)) method = "linktree";
      return {
        name: "contact_click",
        params: {
          ...base,
          contact_method: link.dataset.contactMethod || method,
        },
      };
    }

    if (link.hasAttribute("download") || explicit === "download_click") {
      const meta = fileMeta(link);
      return {
        name: "download_click",
        params: {
          ...base,
          resource_type: link.dataset.resourceType || "download",
          file_extension: meta.extension,
          file_name: meta.fileName,
        },
      };
    }

    if (explicit === "navigation_click") {
      return { name: "navigation_click", params: base };
    }

    if (explicit === "outbound_click") {
      return { name: "outbound_click", params: base };
    }

    if (explicit === "cross_site_click") {
      return { name: "cross_site_click", params: base };
    }

    let url;
    try {
      url = new URL(href, window.location.origin);
    } catch (_err) {
      return { name: "navigation_click", params: base };
    }

    if (url.origin === window.location.origin) {
      return { name: "navigation_click", params: base };
    }

    const host = url.hostname.replace(/^www\./, "");
    if (CROSS_SITE_HOSTS.has(url.hostname) || CROSS_SITE_HOSTS.has(host) || CROSS_SITE_HOSTS.has(`www.${host}`)) {
      return { name: "cross_site_click", params: base };
    }

    return { name: "outbound_click", params: base };
  };

  const maybeTrackDownload = (link) => {
    const href = link.getAttribute("href") || "";
    let url;
    try {
      url = new URL(href, window.location.origin);
    } catch (_err) {
      return;
    }
    if (url.origin !== window.location.origin) return;
    const meta = fileMeta(link);
    fetch(url.pathname, { method: "HEAD" })
      .then((response) => {
        if (!response.ok) {
          sendEvent("exception", {
            error_type: "download",
            error_context: "file_download",
          });
          return;
        }
        sendEvent("file_download", {
          resource_type: link.dataset.resourceType || "download",
          file_extension: meta.extension,
          file_name: meta.fileName,
          destination_path: url.pathname,
        });
      })
      .catch(() => {
        sendEvent("exception", {
          error_type: "network",
          error_context: "file_download",
        });
      });
  };

  const onDocumentClick = (event) => {
    const link = event.target.closest("a");
    if (!link || !trackingActive) return;
    const classified = classifyClick(link);
    sendEvent(classified.name, classified.params);
    if (classified.name === "download_click") {
      maybeTrackDownload(link);
    }
  };

  const bindClicks = () => {
    document.addEventListener("click", onDocumentClick, true);
  };

  const bindErrors = () => {
    window.addEventListener("error", () => {
      sendEvent("exception", {
        error_type: "script",
        error_context: "runtime",
      });
    });
    window.addEventListener("unhandledrejection", () => {
      sendEvent("exception", {
        error_type: "promise",
        error_context: "runtime",
      });
    });
  };

  const applyChoice = (status) => {
    writeConsent(status);
    hideBanner();
    if (status === "granted") {
      loadAnalytics();
      return;
    }
    stopTracking();
  };

  if (acceptBtn) {
    acceptBtn.addEventListener("click", () => applyChoice("granted"));
  }
  if (rejectBtn) {
    rejectBtn.addEventListener("click", () => applyChoice("denied"));
  }
  openers.forEach((opener) => {
    opener.addEventListener("click", () => showBanner());
  });

  bindClicks();
  bindErrors();

  const existing = readConsent();
  if (existing === "granted") {
    hideBanner();
    loadAnalytics();
  } else if (existing === "denied") {
    hideBanner();
    deleteAnalyticsCookies();
  } else {
    showBanner();
    deleteAnalyticsCookies();
  }
})();
