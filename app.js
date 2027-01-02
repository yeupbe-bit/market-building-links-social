    const WORKER_SCRAPE_BASE = "/api/scrape";
    const API_BASE = "";
    const FEED_PAGE_SIZE = 20;
    const SORT_KEY = "ssr_builds_sort_v1";
    const FAVS_KEY = "ssr_favorites_v1";
    const OPEN_STATS_KEY = "ssr_open_stats_v1";
    const AUTH_TOKEN_KEY = "ssr_auth_token_v1";

    const CAR_TAGS = [
      "MATSUDOKI RUSE",
      "TOKAI PUBLIC A11",
      "TOKAI PUBLIC A20",
      "ROGUE DAJIBAN",
      "TAIKYU HUNTER 80",
      "FALCO CORONA",
      "TAIKYU RUNNER KAMINARI",
      "SAKURAI EIGHTY",
      "SAKURAI WEIGHTY",
      "KORUKU RE-Z F3",
      "SAKURAI HORIZON BN1",
      "SAKURAI WARBLER",
      "SAKURAI EIBLER",
      "LEISTUNG RL30",
      "BOKUSA BRC",
      "YAMAUCHI GEN V",
      "SAKURAI HORIZON BN4",
      "ROSENBERG RENNEN",
      "KORUKU RE-Z F4",
      "TAIKYU HYPRA",
    ];
    const STYLE_TAGS = ["MINIMAL", "MODDED", "RICED", "MOTORSPORTS"];
    const LIVERY_TAGS = ["NO LIVERY", "MINIMAL LIVERY", "MEDIUM LIVERY", "HIGH LIVERY", "MAX LIVERY"];
    const LEVEL_TAGS = ["UNDER LEVEL 5", "UNDER LEVEL 10", "UNDER LEVEL 20", "MAX LEVEL"];
    const TAG_GROUPS = [
      { key: "car", label: "Car", catLabel: "CARS", tags: CAR_TAGS, cls: "car" },
      { key: "style", label: "Style", catLabel: "STYLES", tags: STYLE_TAGS, cls: "style" },
      { key: "livery", label: "Livery", catLabel: "LIVERY", tags: LIVERY_TAGS, cls: "livery" },
      { key: "level", label: "Level", catLabel: "LEVELS", tags: LEVEL_TAGS, cls: "level" },
    ];
    const OTHER_GROUP = { key: "other", label: "Other", catLabel: "OTHER", cls: "other", custom: true };
    const CUSTOM_TAGS_KEY = "ssr_custom_tags_v1";

    function loadCustomTags() {
      const out = [];
      try {
        const raw = JSON.parse(localStorage.getItem(CUSTOM_TAGS_KEY) || "[]");
        let list = [];
        if (Array.isArray(raw)) list = raw;
        else if (raw && Array.isArray(raw.tags)) list = raw.tags;
        else if (raw && typeof raw === "object") {
          for (const v of Object.values(raw)) if (Array.isArray(v)) list = list.concat(v);
        }
        const builtin = TAG_GROUPS.flatMap((g) => g.tags);
        for (const t of list) {
          const tag = String(t || "").trim().replace(/\s+/g, " ").toUpperCase().slice(0, 24);
          if (!tag || out.includes(tag) || builtin.includes(tag)) continue;
          out.push(tag);
        }
      } catch {}
      return out;
    }
    let customTags = loadCustomTags();

    function saveCustomTags() {
      try { localStorage.setItem(CUSTOM_TAGS_KEY, JSON.stringify(customTags)); } catch {}
    }
    function allGroups() {
      return TAG_GROUPS.concat([OTHER_GROUP]);
    }
    function groupTags(g) {
      return g.custom ? customTags.slice() : g.tags;
    }
    function allTags() {
      return TAG_GROUPS.flatMap((g) => g.tags).concat(customTags);
    }
    function tagGroupOf(tag) {
      return TAG_GROUPS.find((g) => g.tags.includes(tag)) || null;
    }
    function addCustomTag(raw) {
      const tag = String(raw || "").trim().replace(/\s+/g, " ").toUpperCase();
      if (!tag) return { ok: false, error: "Type a tag name." };
      if (tag.length > 24) return { ok: false, error: "Use 24 characters or less." };
      if (allTags().some((t) => t.toLowerCase() === tag.toLowerCase())) {
        return { ok: false, error: "That tag already exists." };
      }
      customTags.push(tag);
      saveCustomTags();
      return { ok: true, tag };
    }
    function sanitizeTags(tags) {
      const usedGroups = new Set();
      const out = [];
      for (const t of Array.isArray(tags) ? tags : []) {
        const tag = String(t || "").trim();
        if (!tag) continue;
        const g = tagGroupOf(tag);
        if (g) {
          if (usedGroups.has(g.key)) continue;
          usedGroups.add(g.key);
          out.push(tag);
        } else if (!out.includes(tag)) {
          out.push(tag);
        }
      }
      return out;
    }
    function orderedTags(tags, includeCar) {
      const rankOf = (t) => {
        const g = tagGroupOf(t);
        const key = g ? g.key : "other";
        return { car: 0, style: 1, livery: 2, level: 3, other: 4 }[key];
      };
      return (Array.isArray(tags) ? tags : [])
        .filter((t) => {
          const g = tagGroupOf(t);
          return includeCar || !(g && g.key === "car");
        })
        .slice()
        .sort((a, b) => rankOf(a) - rankOf(b));
    }
    function titleFromAuthor(author) {
      const name = String(author || "").trim();
      if (!name || /staticshiftracing\.com/i.test(name)) return "Shared Build";
      return `${name}'s build`;
    }
    function hasCarTag(tags) {
      const list = Array.isArray(tags) ? tags : [...(tags || [])];
      return list.some((t) => CAR_TAGS.includes(String(t || "").trim().replace(/\s+/g, " ").toUpperCase()));
    }
    function normalizeBuildAuthorName(raw) {
      const val = String(raw || "").trim().replace(/\s+/g, " ");
      if (!val || /^(?:www\.)?staticshiftracing\.com$/i.test(val)) return "";
      return val;
    }
    function formatReportReason(reason) {
      const labels = {
        bad_link: "Broken or dead link",
        spam: "Spam or duplicate",
        scam: "Scam or misleading",
        malware: "Malware or unsafe link",
        nsfw_livery: "NSFW livery",
        other: "Other",
      };
      const key = String(reason || "").trim().toLowerCase();
      return labels[key] || (reason || "flagged");
    }

    const FALLBACK_IMAGE =
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="340" viewBox="0 0 800 340">
          <rect width="800" height="340" fill="#0e171e"/>
          <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle"
                fill="#8fa5b5" font-family="Filson Pro, sans-serif" font-size="20">
            SSR BUILD PREVIEW UNAVAILABLE
          </text>
        </svg>`
      );

    /* Element refs */
    const buildsGrid    = document.getElementById("buildsGrid");
    const feedPagination = document.getElementById("feedPagination");
    const pagePrevBtn   = document.getElementById("pagePrevBtn");
    const pageInfo      = document.getElementById("pageInfo");
    const pageNextBtn   = document.getElementById("pageNextBtn");
    const feedToolbar   = document.getElementById("feedToolbar");
    const feedTabNew    = document.getElementById("feedTabNew");
    const feedTabPopular = document.getElementById("feedTabPopular");
    const feedTabRandom = document.getElementById("feedTabRandom");
    const feedTabProfile = document.getElementById("feedTabProfile");
    const profileView   = document.getElementById("profileView");
    const profileAvatar = document.getElementById("profileAvatar");
    const profileUsername = document.getElementById("profileUsername");
    const profileRoleBadge = document.getElementById("profileRoleBadge");
    const profilePostCount = document.getElementById("profilePostCount");
    const profileLikeCount = document.getElementById("profileLikeCount");
    const profileJoinedWrap = document.getElementById("profileJoinedWrap");
    const profileJoinedText = document.getElementById("profileJoinedText");
    const profileBackBtn = document.getElementById("profileBackBtn");
    const profileSearchBtn = document.getElementById("profileSearchBtn");
    const profileAddBtn = document.getElementById("profileAddBtn");
    const profileAdminBtn = document.getElementById("profileAdminBtn");
    const profileLogoutBtn = document.getElementById("profileLogoutBtn");
    const profileEmailCard = document.getElementById("profileEmailCard");
    const profileEmailStatusText = document.getElementById("profileEmailStatusText");
    const profileEmailBadge = document.getElementById("profileEmailBadge");
    const profileEmailCurrentRow = document.getElementById("profileEmailCurrentRow");
    const profileEmailCurrentVal = document.getElementById("profileEmailCurrentVal");
    const profileEmailRemoveBtn = document.getElementById("profileEmailRemoveBtn");
    const profileEmailForm = document.getElementById("profileEmailForm");
    const profileEmailInput = document.getElementById("profileEmailInput");
    const profileEmailSendBtn = document.getElementById("profileEmailSendBtn");
    const profileEmailVerifyForm = document.getElementById("profileEmailVerifyForm");
    const profileEmailCodeInput = document.getElementById("profileEmailCodeInput");
    const profileEmailVerifyBtn = document.getElementById("profileEmailVerifyBtn");
    const profileEmailMsg = document.getElementById("profileEmailMsg");
    const profileBuildsGrid = document.getElementById("profileBuildsGrid");
    const searchInput   = document.getElementById("searchInput");
    const favFilterBtn  = document.getElementById("favFilterBtn");
    const tagsFilterBtn = document.getElementById("tagsFilterBtn");
    const feedRefreshBtn = document.getElementById("feedRefreshBtn");
    const tagFilterBar = document.getElementById("tagFilterBar");
    const tagFilterPill = document.getElementById("tagFilterPill");
    const tagFilterClearBtn = document.getElementById("tagFilterClearBtn");

    const accountBtn    = document.getElementById("accountBtn");
    const accountLabel  = document.getElementById("accountLabel");
    const addBuildBtn   = document.getElementById("addBuildBtn");
    const menuBtn       = document.getElementById("menuBtn");
    const menuBackdrop  = document.getElementById("menuBackdrop");
    const menuDropdown  = document.getElementById("menuDropdown");
    const menuAdmin     = document.getElementById("menuAdmin");
    const menuRandom    = document.getElementById("menuRandom");
    const menuIO        = document.getElementById("menuIO");

    const modal           = document.getElementById("buildModal");
    const modalImg        = document.getElementById("modalImg");
    const modalTitle      = document.getElementById("modalTitle");
    const modalAuthor     = document.getElementById("modalAuthor");
    const modalMeta       = document.getElementById("modalMeta");
    const modalNotes      = document.getElementById("modalNotes");
    const modalTags       = document.getElementById("modalTags");
    const modalUrlChip    = document.getElementById("modalUrl");
    const modalUrlText    = document.getElementById("modalUrlText");
    const modalCloseBtn   = document.getElementById("modalCloseBtn");
    const modalOpenAppBtn = document.getElementById("modalOpenAppBtn");
    const modalCopyBtn    = document.getElementById("modalCopyBtn");
    const modalLikeBtn    = document.getElementById("modalLikeBtn");
    const modalLikeCount  = document.getElementById("modalLikeCount");
    const modalEditBtn    = document.getElementById("modalEditBtn");
    const modalRefreshBtn = document.getElementById("modalRefreshBtn");
    const modalFavBtn     = document.getElementById("modalFavBtn");
    const modalFavCount   = document.getElementById("modalFavCount");
    const editStatus      = document.getElementById("editStatus");
    const modalReportBtn  = document.getElementById("modalReportBtn");
    const modalDeleteBtn  = document.getElementById("modalDeleteBtn");
    const modalAdminWrap  = document.getElementById("modalAdminWrap");
    const modalAdminBtn   = document.getElementById("modalAdminBtn");
    const modalAdminMenu  = document.getElementById("modalAdminMenu");
    const modalAdminEditBtn    = document.getElementById("modalAdminEditBtn");
    const modalAdminDeleteBtn  = document.getElementById("modalAdminDeleteBtn");
    const modalAdminBanBtn     = document.getElementById("modalAdminBanBtn");
    const modalAdminRefreshBtn = document.getElementById("modalAdminRefreshBtn");
    const adminDeleteModal       = document.getElementById("adminDeleteModal");
    const adminDeleteCloseBtn    = document.getElementById("adminDeleteCloseBtn");
    const adminDeleteCancelBtn   = document.getElementById("adminDeleteCancelBtn");
    const adminDeleteOnlyBtn     = document.getElementById("adminDeleteOnlyBtn");
    const adminDeleteRestrictBtn = document.getElementById("adminDeleteRestrictBtn");
    const adminDeleteText        = document.getElementById("adminDeleteText");
    const adminDeleteStatus      = document.getElementById("adminDeleteStatus");

    const confirmModal     = document.getElementById("confirmModal");
    const confirmText      = document.getElementById("confirmText");
    const confirmNoteWrap  = document.getElementById("confirmNoteWrap");
    const confirmNoteLabel = document.getElementById("confirmNoteLabel");
    const confirmNoteInput = document.getElementById("confirmNoteInput");
    const confirmBanAuthorWrap = document.getElementById("confirmBanAuthorWrap");
    const confirmBanAuthorCheckbox = document.getElementById("confirmBanAuthorCheckbox");
    const confirmBanAuthorLabel = document.getElementById("confirmBanAuthorLabel");
    const confirmCancelBtn = document.getElementById("confirmCancelBtn");
    const confirmOkBtn     = document.getElementById("confirmOkBtn");

    const banModal           = document.getElementById("banModal");
    const banCloseBtn        = document.getElementById("banCloseBtn");
    const banTargetText      = document.getElementById("banTargetText");
    const banForm            = document.getElementById("banForm");
    const banDurationSelect  = document.getElementById("banDurationSelect");
    const banCustomHoursWrap = document.getElementById("banCustomHoursWrap");
    const banCustomHoursInput = document.getElementById("banCustomHoursInput");
    const banReasonInput     = document.getElementById("banReasonInput");
    const banStatus          = document.getElementById("banStatus");
    const banCancelBtn       = document.getElementById("banCancelBtn");
    const banSubmitBtn       = document.getElementById("banSubmitBtn");

    const addModal      = document.getElementById("addModal");
    const addCloseBtn   = document.getElementById("addCloseBtn");
    const buildForm     = document.getElementById("buildForm");
    const buildUrlInput = document.getElementById("buildUrlInput");
    const addStatus     = document.getElementById("addStatus");
    const addTagPicker  = document.getElementById("addTagPicker");
    const addTagCount   = document.getElementById("addTagCount");
    const addPreviewBtn      = document.getElementById("addPreviewBtn");
    const addPreviewBox      = document.getElementById("addPreviewBox");
    const addPreviewImg      = document.getElementById("addPreviewImg");
    const addPreviewFallback = document.getElementById("addPreviewFallback");
    const addPreviewTitle    = document.getElementById("addPreviewTitle");
    const addPreviewAuthor   = document.getElementById("addPreviewAuthor");
    const addPreviewUrl      = document.getElementById("addPreviewUrl");
    const addPreviewTags     = document.getElementById("addPreviewTags");
    const addPreviewStatus   = document.getElementById("addPreviewStatus");
    const addPreviewBackBtn  = document.getElementById("addPreviewBackBtn");
    const addConfirmPostBtn  = document.getElementById("addConfirmPostBtn");
    let pendingAddBuild = null;
    let addPreviewBusy = false;
    let addConfirmBusy = false;

    const editModal       = document.getElementById("editModal");
    const editCloseBtn    = document.getElementById("editCloseBtn");
    const editForm        = document.getElementById("editForm");
    const editAuthorInput = document.getElementById("editAuthorInput");
    const editNewUrlInput = document.getElementById("editNewUrlInput");
    const editNotesInput  = document.getElementById("editNotesInput");
    const editAdminNoteWrap = document.getElementById("editAdminNoteWrap");
    const editAdminNoteInput = document.getElementById("editAdminNoteInput");
    const editTagPicker   = document.getElementById("editTagPicker");
    const editTagCount    = document.getElementById("editTagCount");

    const tagFilterModal    = document.getElementById("tagFilterModal");
    const tagFilterCloseBtn = document.getElementById("tagFilterCloseBtn");
    const tagBrowseList     = document.getElementById("tagBrowseList");
    const tagSearchInput    = document.getElementById("tagSearchInput");

    const ioModal     = document.getElementById("ioModal");
    const ioCloseBtn  = document.getElementById("ioCloseBtn");
    const ioCarSelect = document.getElementById("ioCarSelect");
    const ioTextarea  = document.getElementById("ioTextarea");
    const exportBtn   = document.getElementById("exportBtn");
    const uploadBtn   = document.getElementById("uploadBtn");
    const downloadBtn = document.getElementById("downloadBtn");
    const importBtn   = document.getElementById("importBtn");
    const ioStatus    = document.getElementById("ioStatus");
    const fileInput   = document.getElementById("fileInput");

    const authModal          = document.getElementById("authModal");
    const authCloseBtn       = document.getElementById("authCloseBtn");
    const authModalSub       = document.getElementById("authModalSub");
    const authLoggedOutView  = document.getElementById("authLoggedOutView");
    const authLoggedInView   = document.getElementById("authLoggedInView");
    const authTabs           = document.getElementById("authTabs");
    const authTabLogin       = document.getElementById("authTabLogin");
    const authTabRegister    = document.getElementById("authTabRegister");
    const authForm           = document.getElementById("authForm");
    const authUsername       = document.getElementById("authUsername");
    const authEmailWrap      = document.getElementById("authEmailWrap");
    const authEmail          = document.getElementById("authEmail");
    const authPassword       = document.getElementById("authPassword");
    const authForgotLinkWrap = document.getElementById("authForgotLinkWrap");
    const authForgotBtn      = document.getElementById("authForgotBtn");
    const authStatus         = document.getElementById("authStatus");
    const authSubmitBtn      = document.getElementById("authSubmitBtn");
    const authResetRequestForm = document.getElementById("authResetRequestForm");
    const resetEmailInput    = document.getElementById("resetEmailInput");
    const resetRequestStatus = document.getElementById("resetRequestStatus");
    const resetRequestBackBtn = document.getElementById("resetRequestBackBtn");
    const resetRequestSubmitBtn = document.getElementById("resetRequestSubmitBtn");
    const authResetConfirmForm = document.getElementById("authResetConfirmForm");
    const resetCodeInput     = document.getElementById("resetCodeInput");
    const resetNewPasswordInput = document.getElementById("resetNewPasswordInput");
    const resetConfirmStatus = document.getElementById("resetConfirmStatus");
    const resetConfirmBackBtn = document.getElementById("resetConfirmBackBtn");
    const resetConfirmSubmitBtn = document.getElementById("resetConfirmSubmitBtn");
    const accountSummaryName = document.getElementById("accountSummaryName");
    const accountSummaryRole = document.getElementById("accountSummaryRole");
    const accountSummaryEmail = document.getElementById("accountSummaryEmail");
    const authProfileBtn     = document.getElementById("authProfileBtn");
    const authAdminBtn       = document.getElementById("authAdminBtn");
    const logoutBtn          = document.getElementById("logoutBtn");

    const reportModal     = document.getElementById("reportModal");
    const reportCloseBtn  = document.getElementById("reportCloseBtn");
    const reportCancelBtn = document.getElementById("reportCancelBtn");
    const reportForm      = document.getElementById("reportForm");
    const reportTargetText = document.getElementById("reportTargetText");
    const reportReason    = document.getElementById("reportReason");
    const reportDetails   = document.getElementById("reportDetails");
    const reportStatus    = document.getElementById("reportStatus");
    const reportSubmitBtn = document.getElementById("reportSubmitBtn");

    const adminModal          = document.getElementById("adminModal");
    const adminCloseBtn       = document.getElementById("adminCloseBtn");
    const adminTabQuarantine  = document.getElementById("adminTabQuarantine");
    const adminTabReports     = document.getElementById("adminTabReports");
    const adminTabBans        = document.getElementById("adminTabBans");
    const adminTabLinkUpdates = document.getElementById("adminTabLinkUpdates");
    const adminLinkUpdatesPane = document.getElementById("adminLinkUpdatesPane");
    const adminRefreshBtn     = document.getElementById("adminRefreshBtn");
    const adminStatus         = document.getElementById("adminStatus");
    const adminQuarantinePane = document.getElementById("adminQuarantinePane");
    const adminReportsPane    = document.getElementById("adminReportsPane");
    const adminBansPane       = document.getElementById("adminBansPane");

    const toastStack  = document.getElementById("toastStack");

    let activeBuildId = null;
    let activeBuild = null;
    let editingBuildId = null;
    let reportingBuildId = null;
    let importing = false;
    let isLoadingBuilds = true;
    let buildsLoadError = "";
    let currentPage = 1;
    let totalPages = 1;
    let totalBuilds = 0;
    let hasMoreBuilds = false;
    let viewMode = "feed";
    let activeProfileUser = null;
    let activeProfileStats = { post_count: 0, total_likes: 0 };
    let activeProfileIsSelf = false;
    let profileBuilds = [];
    let isLoadingProfile = false;
    let profileLoadError = "";
    let pendingVerifyEmail = "";
    let pendingResetEmail = "";
    let emailConfigured = null;
    let searchDebounceTimer = null;
    let searchQuery = "";
    let favOnly = false;
    let sortMode = localStorage.getItem(SORT_KEY) || "newest";
    let addSelectedTags = new Set();
    let editSelectedTags = new Set();
    let tagFilterQuery = "";
    let activeTagFilter = "";
    let currentUser = null;
    let authMode = "login";
    let adminTab = "quarantine";

    /* Dialog focus handling */
    const dialogStack = [];
    const dialogClosers = new Map();
    function focusableIn(root) {
      const nodes = root.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      return Array.prototype.filter.call(nodes, (el) => el.offsetParent !== null || el === document.activeElement);
    }
    function isTextField(node) {
      if (!node) return false;
      const tag = node.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (tag !== "INPUT") return false;
      const type = (node.getAttribute("type") || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "range", "color", "hidden", "image"].includes(type);
    }
    function openDialog(el, focusTarget, opener) {
      if (el.classList.contains("open")) return;
      const from = opener || document.activeElement;
      dialogStack.push({ el, opener: from });
      el.style.zIndex = String(50 + dialogStack.length);
      el.classList.add("open");
      setTimeout(() => {
        if (!el.classList.contains("open")) return;
        // Never open a text field or textarea automatically (it pops up the keyboard)
        if (isTextField(focusTarget)) return;
        const target = focusTarget || focusableIn(el).find((n) => !isTextField(n)) || el;
        if (isTextField(target)) return;
        try { target.focus(); } catch {}
      }, 40);
    }
    function closeDialog(el) {
      if (!el.classList.contains("open")) return;
      el.classList.remove("open");
      el.style.zIndex = "";
      const idx = dialogStack.map((d) => d.el).lastIndexOf(el);
      let opener = null;
      if (idx !== -1) {
        opener = dialogStack[idx].opener;
        dialogStack.splice(idx, 1);
      }
      if (opener && document.contains(opener) && typeof opener.focus === "function") {
        try { opener.focus({ preventScroll: true }); } catch { try { opener.focus(); } catch {} }
      }
    }

    /* Helpers */
    function makeId() {
      if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
      return `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }

    function esc(str) {
      return String(str == null ? "" : str)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function formatDate(ts) {
      if (!ts) return "";
      try {
        return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
      } catch { return ""; }
    }

    function formatDateTime(ts) {
      if (!ts) return "";
      try {
        return new Date(ts).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      } catch { return ""; }
    }

    function parseStrictBuildUrl(rawUrl) {
      const trimmed = (rawUrl || "").trim();
      if (!trimmed) return null;

      let candidate = trimmed;
      const md = candidate.match(/^\[[^\]]*\]\((https?:\/\/[^\s)]+)\)$/i);
      if (md) candidate = md[1];
      if (/^(?:www\.)?staticshiftracing\.com\/b\//i.test(candidate)) {
        candidate = `https://${candidate}`;
      }

      let parsed;
      try { parsed = new URL(candidate); } catch { return null; }

      if (!["http:", "https:"].includes(parsed.protocol)) return null;
      const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
      if (host !== "staticshiftracing.com") return null;

      const match = parsed.pathname.match(/^\/b\/([A-Za-z0-9_-]+)\/?$/);
      if (!match || !match[1]) return null;

      return `https://www.staticshiftracing.com/b/${match[1]}/`;
    }

    function extractLinksFromInput(raw) {
      const text = (raw || "").trim();
      if (!text) return [];

      if (text.startsWith("[") || text.startsWith("{")) {
        try {
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.builds) ? parsed.builds : null);
          if (arr) {
            return arr
              .map((x) => (typeof x === "string" ? x : x && x.url))
              .filter(Boolean);
          }
        } catch { /* not JSON, fall through */ }
      }

      return text.split(/\r?\n|\s+/).map((s) => s.trim()).filter(Boolean);
    }

    function buildSsrAppUrl(cleanUrl) {
      const parsed = new URL(cleanUrl);
      const path = parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname}/`;
      return `intent://play-ssr${path}#Intent;scheme=play-ssr;package=com.timbojimbo.ssr;end`;
    }

    function openInSsrApp(cleanUrl) {
      window.location.href = buildSsrAppUrl(cleanUrl);
    }

    function setAddStatus(text, isError = false) {
      addStatus.textContent = text;
      addStatus.classList.toggle("error", isError);
    }
    function setIoStatus(text, isError = false) {
      ioStatus.textContent = text;
      ioStatus.classList.toggle("error", isError);
    }

    /* Toasts: stacked; important ones (Undo) stick at the top */
    const TOAST_MS = 3800;
    const TOAST_IMPORTANT_MS = 8000;
    function toastRingPath(w, h, r, sw) {
      const x = sw / 2, y = sw / 2, W = w - sw, H = h - sw;
      const rr = Math.min(r, W / 2, H / 2);
      return `M ${x + rr} ${y} H ${x + W - rr} A ${rr} ${rr} 0 0 1 ${x + W} ${y + rr} V ${y + H - rr} A ${rr} ${rr} 0 0 1 ${x + W - rr} ${y + H} H ${x + rr} A ${rr} ${rr} 0 0 1 ${x} ${y + H - rr} V ${y + rr} A ${rr} ${rr} 0 0 1 ${x + rr} ${y} Z`;
    }
    function showToast(text, actionLabel, onAction, durationMs, isError = false) {
      const important = !!(actionLabel && onAction);
      const ms = durationMs || (important ? TOAST_IMPORTANT_MS : TOAST_MS);
      const el = document.createElement("div");
      el.className = "toast" + (important ? " toast-important" : "") + (isError ? " toast-error" : "");
      el.style.setProperty("--toast-dur", `${ms}ms`);
      const textEl = document.createElement("span");
      textEl.className = "toast-text";
      textEl.textContent = text;
      el.appendChild(textEl);
      let timer = null;
      const remove = () => {
        clearTimeout(timer);
        el.classList.remove("show");
        setTimeout(() => el.remove(), 320);
      };
      const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      ring.setAttribute("class", "toast-ring");
      ring.setAttribute("aria-hidden", "true");
      ring.setAttribute("focusable", "false");
      const ringPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      ringPath.setAttribute("pathLength", "100");
      ring.appendChild(ringPath);
      el.appendChild(ring);
      if (important) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = actionLabel;
        btn.addEventListener("click", () => {
          remove();
          onAction();
        });
        el.appendChild(btn);
        toastStack.prepend(el);
      } else {
        toastStack.appendChild(el);
      }
      // Keep at most 4 toasts; drop the oldest normal one first
      const items = [...toastStack.children];
      while (items.length > 4) {
        const idx = items.findIndex((t) => !t.classList.contains("toast-important"));
        const drop = items.splice(idx === -1 ? 0 : idx, 1)[0];
        drop.remove();
      }
      void el.offsetWidth;
      const sw = 1.5;
      const w = el.clientWidth, h = el.clientHeight;
      ring.setAttribute("viewBox", `0 0 ${w} ${h}`);
      ringPath.setAttribute("d", toastRingPath(w, h, 11.25, sw));
      el.classList.add("show");
      timer = setTimeout(remove, ms);
    }

    /* API Client */
    function getAuthToken() {
      try { return localStorage.getItem(AUTH_TOKEN_KEY) || ""; } catch { return ""; }
    }
    function setAuthToken(token) {
      try {
        if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
        else localStorage.removeItem(AUTH_TOKEN_KEY);
      } catch {}
    }
    async function apiFetch(path, options = {}) {
      const headers = new Headers(options.headers || {});
      const token = getAuthToken();
      if (token && !headers.has("Authorization")) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      if (typeof options.body === "string" && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      const res = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        ...options,
        headers,
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    }

    /* Local user preferences (favorites + open counts) */
    function loadFavoritesSet() {
      try {
        const raw = JSON.parse(localStorage.getItem(FAVS_KEY) || "[]");
        return new Set(Array.isArray(raw) ? raw.map((u) => parseStrictBuildUrl(u)).filter(Boolean) : []);
      } catch { return new Set(); }
    }
    let favoritesSet = loadFavoritesSet();
    function saveFavoritesSet() {
      try { localStorage.setItem(FAVS_KEY, JSON.stringify([...favoritesSet])); } catch {}
    }

    function loadOpenStats() {
      try {
        const raw = JSON.parse(localStorage.getItem(OPEN_STATS_KEY) || "{}");
        return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
      } catch { return {}; }
    }
    let openStatsMap = loadOpenStats();
    function saveOpenStats() {
      try { localStorage.setItem(OPEN_STATS_KEY, JSON.stringify(openStatsMap)); } catch {}
    }

    function parseTimestampMs(raw) {
      if (raw == null || raw === "") return NaN;
      if (typeof raw === "number" && Number.isFinite(raw)) {
        return raw < 1e12 ? raw * 1000 : raw;
      }
      const num = Number(raw);
      if (Number.isFinite(num) && String(raw).trim() !== "") {
        return num < 1e12 ? num * 1000 : num;
      }
      const parsed = Date.parse(String(raw));
      return Number.isNaN(parsed) ? NaN : parsed;
    }

    function parseTagsField(raw) {
      if (Array.isArray(raw)) return raw;
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        } catch {}
        return raw.split(",").map((s) => s.trim()).filter(Boolean);
      }
      return [];
    }

    function normalizeBuild(b, index) {
      const clean = parseStrictBuildUrl(b && (b.url || b.build_url));
      if (!clean) return null;
      const author = ((b && (b.author || b.author_name)) || "").trim() || "www.staticshiftracing.com";
      const username = (b && b.username) ? String(b.username).trim() : "";
      const createdTs = parseTimestampMs(b && b.created_at);
      const stats = openStatsMap[clean] || {};
      return {
        id: (b && b.id != null) ? String(b.id) : makeId(),
        url: clean,
        title: (b && b.title) ? String(b.title).trim() || titleFromAuthor(author) : titleFromAuthor(author),
        author,
        username,
        image: ((b && (b.image || b.image_url || b.thumbnail)) || "").trim() || FALLBACK_IMAGE,
        favorite: !!(b && (b.favorited_by_me ?? b.favorite)) || favoritesSet.has(clean),
        favoriteCount: Number((b && (b.favorite_count ?? b.favoriteCount)) || 0),
        notes: (b && typeof (b.notes ?? b.description) === "string") ? (b.notes ?? b.description) : "",
        openCount: Math.max((b && Number(b.openCount ?? b.open_count)) || 0, Number(stats.openCount) || 0),
        lastOpenedAt: Math.max((b && Number(b.lastOpenedAt)) || 0, Number(stats.lastOpenedAt) || 0),
        addedAt: (b && Number(b.addedAt)) || (!Number.isNaN(createdTs) ? createdTs : (Date.now() - index * 1000)),
        tags: sanitizeTags(parseTagsField(b && b.tags)),
        likesCount: Number((b && (b.likesCount ?? b.like_count ?? b.likes_count ?? b.likes)) || 0),
        liked: !!(b && (b.liked ?? b.is_liked ?? b.user_liked ?? b.liked_by_me)),
        userId: (b && (b.userId ?? b.user_id)) ?? null,
        status: (b && b.status) || "active",
      };
    }

    let builds = [];

    function findBuild(id) {
      return builds.find((b) => String(b.id) === String(id))
        || profileBuilds.find((b) => String(b.id) === String(id))
        || (activeBuild && String(activeBuild.id) === String(id) ? activeBuild : null);
    }

    function apiSortParam(mode) {
      if (mode === "popular") return "popular";
      if (mode === "random") return "random";
      return "new";
    }

    function renderPagination() {
      if (!feedPagination) return;
      const show = viewMode === "feed" && !isLoadingBuilds && builds.length > 0 && (totalPages > 1 || sortMode === "random");
      feedPagination.hidden = !show;
      if (!show) return;
      if (sortMode === "random") {
        if (pagePrevBtn) pagePrevBtn.hidden = true;
        if (pageInfo) pageInfo.textContent = `Showing ${builds.length} random of ${totalBuilds} build${totalBuilds === 1 ? "" : "s"}`;
        if (pageNextBtn) {
          pageNextBtn.textContent = "Shuffle";
          pageNextBtn.disabled = totalBuilds <= FEED_PAGE_SIZE;
        }
        return;
      }
      if (pagePrevBtn) {
        pagePrevBtn.hidden = false;
        pagePrevBtn.disabled = currentPage <= 1;
      }
      if (pageInfo) {
        pageInfo.textContent = `Page ${currentPage} of ${totalPages} (${totalBuilds} build${totalBuilds === 1 ? "" : "s"})`;
      }
      if (pageNextBtn) {
        pageNextBtn.textContent = "Next";
        pageNextBtn.disabled = !hasMoreBuilds && currentPage >= totalPages;
      }
    }

    async function loadPostsFromApi(targetPage) {
      if (typeof targetPage === "number" && Number.isFinite(targetPage) && targetPage >= 1) {
        currentPage = Math.trunc(targetPage);
      }
      isLoadingBuilds = true;
      buildsLoadError = "";
      if (!builds.length) renderBuilds();
      try {
        const sort = apiSortParam(sortMode);
        const pageQuery = sort === "random" ? 1 : currentPage;
        const { ok, status, data } = await apiFetch(
          `/api/posts?sort=${encodeURIComponent(sort)}&limit=${FEED_PAGE_SIZE}&page=${encodeURIComponent(pageQuery)}`
        );
        if (!ok) {
          throw new Error((data && data.error) || `Server error (${status})`);
        }
        const rows = Array.isArray(data) ? data : (Array.isArray(data.posts) ? data.posts : (Array.isArray(data.items) ? data.items : null));
        if (!rows) {
          throw new Error("Invalid response from server.");
        }

        const next = [];
        for (let i = 0; i < rows.length; i++) {
          const norm = normalizeBuild(rows[i], i);
          if (norm) next.push(norm);
        }
        builds = next;
        for (const b of next) {
          const key = String(b.id);
          const ls = likeSyncMap.get(key);
          if (ls && !ls.timer && !ls.inFlight) {
            ls.synced = Boolean(b.liked);
            ls.syncedCount = Number(b.likesCount || 0);
          }
          const fs = favSyncMap.get(key);
          if (fs && !fs.timer && !fs.inFlight) {
            fs.synced = Boolean(b.favorite);
            fs.syncedCount = Number(b.favoriteCount || 0);
          }
        }
        currentPage = Number(data.page) || pageQuery;
        totalBuilds = typeof data.total === "number" ? data.total : next.length;
        totalPages = Number(data.total_pages) || Math.max(1, Math.ceil(totalBuilds / FEED_PAGE_SIZE));
        hasMoreBuilds = typeof data.has_more === "boolean" ? data.has_more : currentPage < totalPages;
        isLoadingBuilds = false;
        buildsLoadError = "";
        renderBuilds();
        return true;
      } catch (err) {
        isLoadingBuilds = false;
        buildsLoadError = (err && err.message) || "Could not load builds from server.";
        builds = [];
        totalBuilds = 0;
        totalPages = 1;
        hasMoreBuilds = false;
        renderBuilds();
        return false;
      }
    }

    const TOGGLE_DEBOUNCE_MS = 800;
    const likeSyncMap = new Map();
    const favSyncMap = new Map();

    function getToggleSyncState(map, key, currentActive, currentCount) {
      let state = map.get(key);
      if (!state) {
        state = {
          synced: Boolean(currentActive),
          syncedCount: Number(currentCount || 0),
          timer: null,
          inFlight: false,
        };
        map.set(key, state);
      }
      return state;
    }

    function applyLikeUi(build) {
      renderBuilds();
      if (viewMode === "profile") renderProfile();
      if (activeBuildId && String(activeBuildId) === String(build.id)) renderDetail(build);
    }

    function scheduleLikeSync(build, state) {
      clearTimeout(state.timer);
      state.timer = setTimeout(async () => {
        state.timer = null;
        if (state.inFlight) {
          scheduleLikeSync(build, state);
          return;
        }
        const desired = Boolean(build.liked);
        // Skip API call if final state matches last synced server state
        if (desired === state.synced) return;

        state.inFlight = true;
        try {
          const { ok, status, data } = await apiFetch(`/api/posts/${encodeURIComponent(build.id)}/like`, {
            method: "POST",
            body: JSON.stringify({ active: desired }),
          });
          if (status === 401) {
            build.liked = state.synced;
            build.likesCount = state.syncedCount;
            applyLikeUi(build);
            showToast("Sign in to like builds.");
            openAuthModal();
            return;
          }
          if (status === 429) {
            build.liked = state.synced;
            build.likesCount = state.syncedCount;
            applyLikeUi(build);
            showToast((data && data.error) || "Too many requests. Please slow down.", null, null, 3500, true);
            return;
          }
          if (!ok) {
            throw new Error((data && data.error) || `Failed to update like (${status})`);
          }
          const serverLiked = typeof data.liked === "boolean" ? data.liked : desired;
          const serverCount = data.like_count ?? data.likes_count ?? data.likesCount ?? data.likes;
          state.synced = serverLiked;
          state.syncedCount = typeof serverCount === "number" ? serverCount : Math.max(0, state.syncedCount + (serverLiked ? 1 : -1));

          // Only overwrite UI if user hasn't toggled again while request was in flight
          if (Boolean(build.liked) === desired) {
            build.liked = state.synced;
            build.likesCount = state.syncedCount;
            applyLikeUi(build);
          } else {
            scheduleLikeSync(build, state);
          }
        } catch (err) {
          build.liked = state.synced;
          build.likesCount = state.syncedCount;
          applyLikeUi(build);
          showToast(err.message || "Could not update like.", null, null, 3500, true);
        } finally {
          state.inFlight = false;
        }
      }, TOGGLE_DEBOUNCE_MS);
    }

    function toggleLike(buildId) {
      const build = findBuild(buildId);
      if (!build) return;
      if (!currentUser) {
        showToast("Sign in to like builds.");
        openAuthModal();
        return;
      }
      if (build.userId != null && Number(build.userId) === Number(currentUser.id)) {
        showToast("You cant like your own posts, silly! 🤪", null, null, 3500);
        return;
      }
      const key = String(build.id);
      const state = getToggleSyncState(likeSyncMap, key, build.liked, build.likesCount);
      const nextLiked = !Boolean(build.liked);
      build.liked = nextLiked;
      build.likesCount = Math.max(0, Number(build.likesCount || 0) + (nextLiked ? 1 : -1));
      applyLikeUi(build);
      scheduleLikeSync(build, state);
    }

    // --- Content Safety Regex Filters (mirrors server validation) ---
    const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
    const USERNAME_FORMAT_RE = /^[a-zA-Z0-9_-]{3,32}$/;
    const BLOCKED_SLUR_PATTERNS = [
      /\bn[i1!|l]+g+[e3a4@]*r+s?\b/i,
      /\bn[i1!|l]+g+a+s?\b/i,
      /\bf[a4@]+g+[o0]*t+s?\b/i,
      /\bf[a4@]+g+s?\b/i,
      /\bk[i1!|]+k[e3]+s?\b/i,
      /\bch[i1!|]+n+k+s?\b/i,
      /\bg[o0]{2,}k+s?\b/i,
      /\bsp[i1!|]+c+k?s?\b/i,
      /\bw[e3]+tb[a4@]+ck+s?\b/i,
      /\btr[a4@]+n+y+\b/i,
      /\btr[a4@]+n+i+[e3]+s?\b/i,
      /\br[e3]+t[a4@]+rd(?:ed|s)?\b/i,
      /\bc[o0]{2,}n+s?\b/i,
      /\bd[y1!|]+k[e3]+s?\b/i,
      /\bn[a4@]+z[i1!|]+s?\b/i,
      /\bh[i1!|]+tl[e3]+r+\b/i,
      /\bkkk\b/i,
    ];
    const BLOCKED_PROFANITY_PATTERNS = [
      /\bf+[\s._-]*u+[\s._-]*c+[\s._-]*k+(?:er|ers|ed|ing|s|head|face|wit|tard|off)?\b/i,
      /\bmoth?e?r?[\s._-]*f+u+c+k+(?:er|ers|ing|ed|s)?\b/i,
      /\bsh+[i1!|]+t+(?:ty|ter|ting|ted|s|head|hole|show|post|stain)?\b/i,
      /\bb+[i1!|]+t+c+h+(?:es|ed|ing|y)?\b/i,
      /\bc+u+n+t+s?\b/i,
      /\b[a4@]+s+s+h+[o0]+l+[e3]+s?\b/i,
      /\b[a4@]+s+s+(?:hat|wipe|face|clown|bag)?\b/i,
      /\bd+[i1!|]+c+k+(?:s|head|bag|face|wad|weed)?\b/i,
      /\bc+[o0]+c+k+(?:s|sucker|suckers|sucking|head)?\b/i,
      /\bp+u+s+s+(?:y|ies)\b/i,
      /\bsl+u+t+s?\b/i,
      /\bwh+[o0]+r+[e3]+s?\b/i,
      /\bb+[a4@]+s+t+[a4@]+r+d+s?\b/i,
      /\bd+[a4@]+m+n+(?:ed|it)?\b/i,
      /\bcr+[a4@]+p+(?:py|ped|ping|s)?\b/i,
      /\bp+[i1!|]+s+s+(?:ed|es|ing|off)?\b/i,
      /\bw+[a4@]+n+k+(?:er|ers|ing|s)?\b/i,
      /\btw+[a4@]+t+s?\b/i,
      /\bp+[e3]+n+[i1!|]+s+\b/i,
      /\bv+[a4@]+g+[i1!|]+n+[a4@]+\b/i,
      /\bp+[o0]+r+n+(?:o|ography|hub)?\b/i,
      /\br+[a4@]+p+[e3]+(?:d|r|rs|s|ist|ists)?\b/i,
      /\bkys\b/i,
      /\bkill[\s._-]*yourself\b/i,
      /\bneck[\s._-]*yourself\b/i,
      /\bgo[\s._-]*die\b/i,
      /\bputa(?:ng(?:ina)?)?\b/i,
      /\bgago\b/i,
      /\btangina\b/i,
      /\bbobo\b/i,
      /\btanga\b/i,
      /\bulol\b/i,
      /\btarantado\b/i,
    ];
    const COMPACT_SLUR_PATTERNS = [
      /n[i1]+g+e*r/,
      /n[i1]+g+a+/,
      /f[a4]+g+o+t/,
      /r[e3]+t[a4]+rd/,
      /ch[i1]+nk/,
      /w[e3]+tb[a4]+ck/,
      /tr[a4]+nn[yi1]/,
      /k[i1]+ll+yourself/,
      /m[o0]+th[e3]*rfuck/,
      /p[u]+t[a4]+ng[i1]+n[a4]+/,
    ];
    function normalizeForModeration(input) {
      const cleaned = String(input || "")
        .replace(ZERO_WIDTH_RE, "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const leet = cleaned
        .replace(/[@4]/g, "a")
        .replace(/3/g, "e")
        .replace(/[1!|]/g, "i")
        .replace(/0/g, "o")
        .replace(/[$5]/g, "s")
        .replace(/7/g, "t")
        .replace(/8/g, "b");
      const spaced = leet
        .replace(/[_\-.]+/g, " ")
        .replace(/(.)\1{2,}/g, "$1$1")
        .replace(/\s+/g, " ")
        .trim();
      const compact = spaced.replace(/[^a-z]/g, "");
      return { spaced, compact };
    }
    function containsOffensiveLanguage(input) {
      if (!input) return false;
      const { spaced, compact } = normalizeForModeration(input);
      if (!spaced && !compact) return false;
      for (const re of BLOCKED_SLUR_PATTERNS) { if (re.test(spaced)) return true; }
      for (const re of BLOCKED_PROFANITY_PATTERNS) { if (re.test(spaced)) return true; }
      for (const re of COMPACT_SLUR_PATTERNS) { if (re.test(compact)) return true; }
      return false;
    }
    function validateUsernameLocal(username) {
      if (!USERNAME_FORMAT_RE.test(username)) {
        return "Username must be 3-32 characters (letters, numbers, _ or -).";
      }
      if (/^[_-]+$/.test(username)) {
        return "Username must include at least one letter or number.";
      }
      if (containsOffensiveLanguage(username)) {
        return "Username contains prohibited or offensive language.";
      }
      return null;
    }
    function validateNotesLocal(notes) {
      if (notes.length > 500) return "Notes must be 500 characters or fewer.";
      if (containsOffensiveLanguage(notes)) {
        return "Notes contain prohibited or offensive language. Please keep descriptions respectful.";
      }
      return null;
    }

    function applyFavoriteUi(build, showStarReveal = false) {
      if (build.favorite) favoritesSet.add(build.url);
      else favoritesSet.delete(build.url);
      saveFavoritesSet();
      if (showStarReveal) {
        clearTimeout(starShowTimer);
        starShowId = build.id;
        scheduleStarHide();
      }
      renderBuilds();
      if (viewMode === "profile") renderProfile();
      if (activeBuildId && String(activeBuildId) === String(build.id)) renderDetail(build);
    }

    function scheduleFavoriteSync(build, state) {
      clearTimeout(state.timer);
      state.timer = setTimeout(async () => {
        state.timer = null;
        if (state.inFlight) {
          scheduleFavoriteSync(build, state);
          return;
        }
        const desired = Boolean(build.favorite);
        // Skip API call if final state matches last synced server state
        if (desired === state.synced) return;

        state.inFlight = true;
        try {
          const { ok, status, data } = await apiFetch(`/api/posts/${encodeURIComponent(build.id)}/favorite`, {
            method: "POST",
            body: JSON.stringify({ active: desired }),
          });
          if (status === 401) {
            build.favorite = state.synced;
            build.favoriteCount = state.syncedCount;
            applyFavoriteUi(build, false);
            showToast("Sign in to save favorites to your account.");
            openAuthModal();
            return;
          }
          if (status === 429) {
            build.favorite = state.synced;
            build.favoriteCount = state.syncedCount;
            applyFavoriteUi(build, false);
            showToast((data && data.error) || "Too many requests. Please slow down.", null, null, 3500, true);
            return;
          }
          if (!ok) {
            throw new Error((data && data.error) || `Failed to update favorite (${status})`);
          }
          const serverFav = typeof data.favorited === "boolean" ? data.favorited : desired;
          const serverCount = data.favorite_count ?? data.favoriteCount;
          state.synced = serverFav;
          state.syncedCount = typeof serverCount === "number" ? serverCount : Math.max(0, state.syncedCount + (serverFav ? 1 : -1));

          if (Boolean(build.favorite) === desired) {
            build.favorite = state.synced;
            build.favoriteCount = state.syncedCount;
            applyFavoriteUi(build, false);
          } else {
            scheduleFavoriteSync(build, state);
          }
        } catch (err) {
          build.favorite = state.synced;
          build.favoriteCount = state.syncedCount;
          applyFavoriteUi(build, false);
          showToast(err.message || "Could not update favorite.", null, null, 3500, true);
        } finally {
          state.inFlight = false;
        }
      }, TOGGLE_DEBOUNCE_MS);
    }

    function toggleFavorite(buildId, showStarReveal = false) {
      const build = findBuild(buildId);
      if (!build) return;
      const key = String(build.id);
      const state = getToggleSyncState(favSyncMap, key, build.favorite, build.favoriteCount);
      const nextFav = !Boolean(build.favorite);
      build.favorite = nextFav;
      build.favoriteCount = Math.max(0, Number(build.favoriteCount || 0) + (nextFav ? 1 : -1));
      applyFavoriteUi(build, showStarReveal);
      if (currentUser) {
        scheduleFavoriteSync(build, state);
      } else {
        state.synced = nextFav;
        state.syncedCount = build.favoriteCount;
      }
      showToast(nextFav ? "Added to favorites." : "Removed from favorites.");
    }

    /* Sort + filter */
    function getVisibleBuilds() {
      const q = searchQuery;
      const qNoAt = q.replace(/^@/, "");
      let list = builds.filter((b) => {
        if (favOnly && !b.favorite) return false;
        if (!q) return true;
        if (b.title.toLowerCase().includes(q)) return true;
        if (b.author.toLowerCase().includes(q)) return true;
        if (b.username && b.username.toLowerCase().includes(qNoAt || q)) return true;
        if (b.url.toLowerCase().includes(q)) return true;
        if (b.notes && b.notes.toLowerCase().includes(q)) return true;
        if (Array.isArray(b.tags) && b.tags.some((t) => t.toLowerCase().includes(q))) return true;
        return false;
      });

      if (sortMode === "random") return list.slice();

      const comparators = {
        newest:     (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
        popular:    (a, b) => ((b.likesCount || 0) - (a.likesCount || 0)) || ((b.addedAt || 0) - (a.addedAt || 0)),
        oldest:     (a, b) => (a.addedAt || 0) - (b.addedAt || 0),
        authorAZ:   (a, b) => a.author.localeCompare(b.author, undefined, { sensitivity: "base" }),
        authorZA:   (a, b) => b.author.localeCompare(a.author, undefined, { sensitivity: "base" }),
        tagAZ:      (a, b) => {
          const at = (a.tags || []).slice().sort()[0] || "~";
          const bt = (b.tags || []).slice().sort()[0] || "~";
          return at.localeCompare(bt, undefined, { sensitivity: "base" });
        },
        recentOpen: (a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0),
        mostOpened: (a, b) => (b.openCount || 0) - (a.openCount || 0),
      };
      const cmp = comparators[sortMode] || comparators.newest;

      return list.slice().sort(cmp);
    }

    /* Delete */
    async function deleteBuild(buildId, { restrictLink = false, reason = "" } = {}) {
      const removed = findBuild(buildId);
      if (!removed) return false;
      try {
        const cleanReason = String(reason || "").trim().slice(0, 500);
        const qs = restrictLink ? "?restrict=1" : "";
        const fetchOpts = { method: "DELETE" };
        if (restrictLink || cleanReason) {
          fetchOpts.body = JSON.stringify({ restrict_link: restrictLink, reason: cleanReason });
        }
        const { ok, status, data } = await apiFetch(`/api/posts/${encodeURIComponent(removed.id)}${qs}`, fetchOpts);
        if (status === 401) {
          showToast("Sign in to delete builds.");
          openAuthModal();
          return false;
        }
        if (status === 403) {
          showToast(data.error || "You cannot delete this build.", null, null, 4000, true);
          return false;
        }
        if (!ok && status !== 404) {
          showToast(data.error || "Could not delete build.", null, null, 4000, true);
          return false;
        }
      } catch {
        showToast("Could not reach the server to delete this build.", null, null, 4000, true);
        return false;
      }
      builds = builds.filter((b) => String(b.id) !== String(removed.id));
      profileBuilds = profileBuilds.filter((b) => String(b.id) !== String(removed.id));
      totalBuilds = Math.max(0, totalBuilds - 1);
      if (viewMode === "feed" && !builds.length && currentPage > 1) {
        await loadPostsFromApi(currentPage - 1);
      } else {
        renderBuilds();
      }
      if (viewMode === "profile") renderProfile();
      if (adminModal && adminModal.classList.contains("open")) loadAdminData();
      closeModal();
      showToast(restrictLink ? "Build deleted and link restricted." : "Build deleted.");
      return true;
    }

    /* Cache-first metadata lookup via this Worker (never auto-triggered on page views/feed loads) */
    async function scrapeMetadata(cleanUrl) {
      const fallbackAuthor = "www.staticshiftracing.com";
      const fallbackTitle  = "Shared Build";
      const base = {
        id: makeId(),
        url: cleanUrl,
        addedAt: Date.now(),
        favorite: false,
        notes: "",
        tags: [],
        openCount: 0,
        lastOpenedAt: 0,
      };
      try {
        const endpoint = `${WORKER_SCRAPE_BASE}?url=${encodeURIComponent(cleanUrl)}`;
        const { ok, status, data } = await apiFetch(endpoint);
        if (!ok || data.error) {
          const err = new Error(data.error || `Request failed (${status})`);
          err.status = status;
          err.code = data.code || "";
          throw err;
        }
        const author = (data.author || data.author_name || "").trim() || fallbackAuthor;
        const rawImg = data.imageUrl || data.image || data.image_url || data.thumbnail || data.og_image || data.preview_image || "";
        return {
          ...base,
          title: (data.title && String(data.title).trim()) || titleFromAuthor(author),
          author,
          image: String(rawImg).trim() || FALLBACK_IMAGE,
          cached: Boolean(data.cached),
        };
      } catch (err) {
        return {
          ...base,
          title: fallbackTitle,
          author: fallbackAuthor,
          image: FALLBACK_IMAGE,
          _error: err.message,
          _status: err.status || 0,
          _code: err.code || "",
        };
      }
    }

    /* Explicit refresh action for a single build (owner/admin only) */
    async function refreshActiveBuild() {
      if (!activeBuildId) return;
      const build = findBuild(activeBuildId);
      if (!build) return;
      if (modalRefreshBtn) modalRefreshBtn.disabled = true;
      showToast("Refreshing build info…");
      try {
        const { ok, status, data } = await apiFetch(`/api/posts/${encodeURIComponent(build.id)}/refresh`, {
          method: "POST",
        });
        if (!ok) {
          throw new Error((data && data.error) || `Could not refresh build (${status}).`);
        }
        if (data && data.post) {
          const updated = normalizeBuild(data.post, 0);
          if (updated) Object.assign(build, updated);
        }
        renderBuilds();
        if (viewMode === "profile") renderProfile();
        if (activeBuildId && String(activeBuildId) === String(build.id)) renderDetail(build);
        showToast("Build info refreshed.");
      } catch (err) {
        showToast(err.message || "Could not refresh build info.", null, null, 4000, true);
      } finally {
        if (modalRefreshBtn) modalRefreshBtn.disabled = false;
      }
    }

    /* Menu */
    function openMenu() {
      menuBackdrop.classList.add("open");
      menuDropdown.classList.add("open");
      menuBtn.setAttribute("aria-expanded", "true");
    }
    function closeMenu() {
      menuBackdrop.classList.remove("open");
      menuDropdown.classList.remove("open");
      menuBtn.setAttribute("aria-expanded", "false");
    }
    menuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (menuBackdrop.classList.contains("open")) closeMenu();
      else openMenu();
    });
    menuBackdrop.addEventListener("click", () => {
      closeMenu();
    });

    /* Tags */
    function updateTagCount(el, set) {
      if (!el) return;
      el.textContent = `${set.size} selected`;
    }

    function createTagField(g, ctx) {
      const open = ctx.openKey === g.key;
      const tags = groupTags(g);
      const field = document.createElement("div");
      field.className = "tag-field";
      field.dataset.group = g.key;

      const row = document.createElement("div");
      row.className = "tag-field-row";

      const chosen = ctx.mode === "select" ? tags.filter((t) => ctx.selected.has(t)) : [];
      const replaced = !g.custom && chosen.length > 0;

      if (!replaced) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "tag-cat";
        pill.setAttribute("aria-haspopup", "true");
        pill.setAttribute("aria-expanded", open ? "true" : "false");
        pill.setAttribute("aria-label", g.catLabel + " tags");
        const pillText = document.createElement("span");
        pillText.textContent = g.catLabel;
        const pillPlus = document.createElement("span");
        pillPlus.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`;
        pill.append(pillText, pillPlus);
        pill.addEventListener("click", () => ctx.rerender(open ? null : g.key));
        row.appendChild(pill);
      }

      for (const tag of chosen) {
        const cls = g.cls && g.cls !== "car" ? " " + g.cls : "";
        let chip;
        if (g.custom) {
          chip = document.createElement("span");
          chip.className = "picker-chip on tag-picked" + cls;
        } else {
          chip = document.createElement("button");
          chip.type = "button";
          chip.className = "picker-chip on tag-picked clickable" + cls;
          chip.setAttribute("aria-haspopup", "true");
          chip.setAttribute("aria-expanded", open ? "true" : "false");
          chip.setAttribute("aria-label", g.catLabel + " tag: " + tag + ". Tap to change.");
          chip.addEventListener("click", () => ctx.rerender(open ? null : g.key));
        }
        chip.textContent = tag;
        row.appendChild(chip);
      }
      field.appendChild(row);
      if (!open) return field;

      const menu = document.createElement("div");
      menu.className = "tag-menu";
      const options = document.createElement("div");
      options.className = "tag-options";

      const pickTag = (tag) => {
        if (ctx.mode === "filter") {
          closeTagFilterModal();
          searchByTag(tag);
          return;
        }
        if (g.custom) {
          if (ctx.selected.has(tag)) ctx.selected.delete(tag);
          else ctx.selected.add(tag);
        } else {
          for (const other of tags) ctx.selected.delete(other);
          if (tag) ctx.selected.add(tag);
        }
        updateTagCount(ctx.countEl, ctx.selected);
        ctx.rerender(null);
      };

      if (ctx.mode === "select" && !g.custom) {
        const hasChosen = tags.some((t) => ctx.selected.has(t));
        const none = document.createElement("button");
        none.type = "button";
        none.className = "picker-chip" + (hasChosen ? "" : " on");
        none.textContent = "None";
        none.addEventListener("click", () => pickTag(""));
        options.appendChild(none);
      }
      if (g.custom && !tags.length) {
        const empty = document.createElement("p");
        empty.className = "tag-opt-empty";
        empty.textContent = "No custom tags yet.";
        menu.appendChild(empty);
      }
      for (const tag of tags) {
        const chip = document.createElement("button");
        chip.type = "button";
        const cls = g.cls && g.cls !== "car" ? " " + g.cls : "";
        const on = ctx.mode === "select" && ctx.selected.has(tag);
        chip.className = "picker-chip" + cls + (on ? " on" : "");
        chip.textContent = tag;
        chip.dataset.tag = tag;
        chip.title = ctx.mode === "filter" ? `Show builds tagged "${tag}"` : tag;
        chip.setAttribute("aria-pressed", on ? "true" : "false");
        chip.addEventListener("click", () => pickTag(tag));
        options.appendChild(chip);
      }
      menu.appendChild(options);

      if (g.custom) {
        const newRow = document.createElement("div");
        newRow.className = "tag-new-row";
        const newInput = document.createElement("input");
        newInput.type = "text";
        newInput.className = "tag-new-input";
        newInput.placeholder = "New tag…";
        newInput.maxLength = 24;
        newInput.setAttribute("aria-label", "New tag");
        const newBtn = document.createElement("button");
        newBtn.type = "button";
        newBtn.className = "tag-new-add";
        newBtn.textContent = "Add";
        const newErr = document.createElement("p");
        newErr.className = "tag-new-error";
        newErr.setAttribute("role", "alert");
        const submitNew = () => {
          const res = addCustomTag(newInput.value);
          if (!res.ok) { newErr.textContent = res.error; return; }
          showToast(`Tag "${res.tag}" added.`);
          if (ctx.mode === "select") {
            ctx.selected.add(res.tag);
            updateTagCount(ctx.countEl, ctx.selected);
            ctx.rerender(null);
          } else {
            ctx.rerender(g.key);
          }
        };
        newBtn.addEventListener("click", submitNew);
        newInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); submitNew(); }
        });
        newRow.append(newInput, newBtn);
        menu.append(newRow, newErr);
      }
      if (ctx.pendingMenus) ctx.pendingMenus.push(menu);
      else field.appendChild(menu);

      return field;
    }

    function renderTagPicker(container, selected, countEl, openKey) {
      container.innerHTML = "";
      const pendingMenus = [];
      for (const g of allGroups()) {
        container.appendChild(createTagField(g, {
          mode: "select",
          selected,
          countEl,
          openKey: openKey || null,
          pendingMenus,
          rerender: (key) => renderTagPicker(container, selected, countEl, key),
        }));
      }
      for (const menu of pendingMenus) container.appendChild(menu);
      updateTagCount(countEl, selected);
    }

    function renderTagBrowser(openKey) {
      tagBrowseList.innerHTML = "";
      const raw = (tagFilterQuery || "").trim();
      const q = raw.toLowerCase();

      if (q) {
        let found = 0;
        for (const g of allGroups()) {
          const matches = groupTags(g).filter((t) => t.toLowerCase().includes(q));
          if (!matches.length) continue;
          found += matches.length;
          const label = document.createElement("div");
          label.className = "picker-group-label";
          label.textContent = g.label;
          const chips = document.createElement("div");
          chips.className = "picker-chips";
          for (const tag of matches) {
            const cls = g.cls && g.cls !== "car" ? " " + g.cls : "";
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "picker-chip" + cls;
            chip.textContent = tag;
            chip.title = `Show builds tagged "${tag}"`;
            chip.addEventListener("click", () => {
              closeTagFilterModal();
              searchByTag(tag);
            });
            chips.appendChild(chip);
          }
          tagBrowseList.append(label, chips);
        }
        if (!found) {
          const empty = document.createElement("p");
          empty.className = "picker-empty";
          empty.textContent = `No tags match "${raw}".`;
          tagBrowseList.appendChild(empty);
        }
        return;
      }

      const pendingMenus = [];
      for (const g of allGroups()) {
        tagBrowseList.appendChild(createTagField(g, {
          mode: "filter",
          openKey: openKey || null,
          pendingMenus,
          rerender: (key) => renderTagBrowser(key),
        }));
      }
      for (const menu of pendingMenus) tagBrowseList.appendChild(menu);
    }

    function openTagFilterModal() {
      closeMenu();
      tagFilterQuery = "";
      if (tagSearchInput) tagSearchInput.value = "";
      renderTagBrowser();
      openDialog(tagFilterModal, tagSearchInput);
      tagsFilterBtn.setAttribute("aria-expanded", "true");
    }
    function closeTagFilterModal() {
      closeDialog(tagFilterModal);
      tagsFilterBtn.setAttribute("aria-expanded", "false");
    }

    function renderTagFilterBar() {
      if (!tagFilterBar) return;
      if (!activeTagFilter) { tagFilterBar.hidden = true; return; }
      const grp = tagGroupOf(activeTagFilter);
      tagFilterPill.className = "tag-filter-pill" + (grp && grp.cls !== "car" ? " " + grp.cls : "");
      tagFilterPill.textContent = activeTagFilter;
      tagFilterBar.hidden = false;
    }

    function clearAllFilters() {
      searchQuery = "";
      searchInput.value = "";
      activeTagFilter = "";
      renderTagFilterBar();
      favOnly = false;
      favFilterBtn.classList.remove("active");
      favFilterBtn.setAttribute("aria-pressed", "false");
      loadPostsFromApi(1);
    }

    function searchByTag(tag) {
      searchQuery = tag.toLowerCase();
      searchInput.value = tag;
      activeTagFilter = tag;
      renderTagFilterBar();
      favOnly = false;
      favFilterBtn.classList.remove("active");
      favFilterBtn.setAttribute("aria-pressed", "false");
      closeModal();
      if (viewMode === "profile") closeProfileView();
      loadPostsFromApi(1);
      window.scrollTo({ top: 0, behavior: "auto" });
      showToast(`Showing builds tagged "${tag}".`);
    }

    function createTagChip(tag, clickable) {
      const el = document.createElement(clickable ? "button" : "span");
      if (clickable) el.type = "button";
      const grp = tagGroupOf(tag);
      el.className = "b-tag" + (grp && grp.cls !== "car" ? " " + grp.cls : "");
      el.textContent = tag;
      if (clickable) {
        el.title = `Find builds tagged "${tag}"`;
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          searchByTag(tag);
        });
      }
      return el;
    }

    /* Detail modal */
    function renderDetail(build) {
      modalTags.innerHTML = "";
      const tags = orderedTags(build.tags || [], true);
      if (tags.length) {
        for (const tag of tags) modalTags.appendChild(createTagChip(tag, true));
        modalTags.hidden = false;
      } else {
        modalTags.hidden = true;
      }

      modalImg.referrerPolicy = "no-referrer";
      modalImg.src = build.image || FALLBACK_IMAGE;
      modalImg.alt = build.title;
      modalImg.onerror = () => {
        modalImg.onerror = null;
        modalImg.src = FALLBACK_IMAGE;
      };
      modalTitle.textContent = build.title;
      modalAuthor.innerHTML = "";
      const scrapedAuthor = normalizeBuildAuthorName(build.author);
      const hasPoster = Boolean(build.username);
      if (scrapedAuthor || hasPoster || build.author) {
        if (scrapedAuthor) {
          modalAuthor.appendChild(document.createTextNode(`Build by ${scrapedAuthor}`));
        }
        if (hasPoster) {
          if (scrapedAuthor) modalAuthor.appendChild(document.createTextNode(" · "));
          modalAuthor.appendChild(document.createTextNode("Posted by "));
          const posterBtn = document.createElement("button");
          posterBtn.type = "button";
          posterBtn.className = "modal-poster-link";
          posterBtn.textContent = `@${build.username}`;
          posterBtn.title = `View @${build.username}'s profile`;
          posterBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            closeModal();
            openUserProfile(build.username);
          });
          modalAuthor.appendChild(posterBtn);
        } else if (!scrapedAuthor && build.author) {
          modalAuthor.appendChild(document.createTextNode(`Posted by @${build.author}`));
        }
        modalAuthor.hidden = false;
      } else {
        modalAuthor.hidden = true;
      }

      const metaParts = [];
      if (build.addedAt) metaParts.push(`Added ${formatDate(build.addedAt)}`);
      metaParts.push(`Opened ${build.openCount || 0} time${(build.openCount || 0) === 1 ? "" : "s"}`);
      modalMeta.textContent = metaParts.join(" · ");

      if (build.notes && build.notes.trim()) {
        modalNotes.textContent = build.notes.trim();
        modalNotes.hidden = false;
      } else {
        modalNotes.hidden = true;
      }

      const id = build.url.replace(/\/$/, "").split("/").pop();
      modalUrlText.textContent = id;
      modalUrlChip.title = build.url;
      const favTotal = Number(build.favoriteCount || 0);
      const favLabel = build.favorite ? `Remove from favorites (${favTotal})` : `Add to favorites (${favTotal})`;
      modalFavBtn.classList.toggle("fav-on", !!build.favorite);
      modalFavBtn.setAttribute("aria-pressed", build.favorite ? "true" : "false");
      modalFavBtn.setAttribute("aria-label", favLabel);
      modalFavBtn.title = build.favorite ? "Remove from favorites" : "Add to favorites";
      if (modalFavCount) modalFavCount.textContent = String(favTotal);

      const likeCount = Number(build.likesCount || 0);
      modalLikeBtn.classList.toggle("liked", !!build.liked);
      modalLikeBtn.setAttribute("aria-pressed", build.liked ? "true" : "false");
      modalLikeBtn.setAttribute("aria-label", build.liked ? `Unlike build (${likeCount})` : `Like build (${likeCount})`);
      modalLikeBtn.title = build.liked ? "Unlike" : "Like";
      modalLikeCount.textContent = String(likeCount);

      const showAdmin = isAdminUser();
      const isOwner = !!(currentUser && build.userId != null && Number(build.userId) === Number(currentUser.id));
      const showOwnerActions = isOwner && !showAdmin;
      modalEditBtn.hidden = !showOwnerActions;
      if (modalRefreshBtn) modalRefreshBtn.hidden = !showOwnerActions;
      modalDeleteBtn.hidden = !showOwnerActions;
      if (modalAdminWrap) {
        modalAdminWrap.hidden = !showAdmin;
        closeAdminPostMenu();
        if (modalAdminBanBtn) {
          const canBan = showAdmin && build.userId != null && Number(build.userId) !== Number(currentUser.id);
          modalAdminBanBtn.disabled = !canBan;
          modalAdminBanBtn.title = canBan ? "Ban user" : "Cannot ban this user";
        }
      }
    }

    function closeAdminPostMenu() {
      if (modalAdminMenu) modalAdminMenu.hidden = true;
      if (modalAdminBtn) modalAdminBtn.setAttribute("aria-expanded", "false");
    }
    let adminDeleteBusy = false;
    function openAdminDeleteModal() {
      const build = activeBuildId ? findBuild(activeBuildId) : activeBuild;
      if (!build || !isAdminUser() || !adminDeleteModal) return;
      if (adminDeleteText) adminDeleteText.textContent = `Choose how to remove "${build.title}".`;
      if (adminDeleteNoteInput) adminDeleteNoteInput.value = "";
      if (adminDeleteStatus) {
        adminDeleteStatus.textContent = "";
        adminDeleteStatus.classList.remove("error");
      }
      adminDeleteBusy = false;
      if (adminDeleteOnlyBtn) adminDeleteOnlyBtn.disabled = false;
      if (adminDeleteRestrictBtn) adminDeleteRestrictBtn.disabled = false;
      openDialog(adminDeleteModal, adminDeleteNoteInput || adminDeleteCancelBtn, modalAdminBtn);
    }
    function closeAdminDeleteModal() {
      if (adminDeleteBusy || !adminDeleteModal) return;
      closeDialog(adminDeleteModal);
    }
    async function runAdminDelete(restrictLink) {
      const build = activeBuildId ? findBuild(activeBuildId) : activeBuild;
      if (!build || !isAdminUser() || adminDeleteBusy) return;
      const reason = adminDeleteNoteInput ? adminDeleteNoteInput.value.trim().slice(0, 500) : "";
      adminDeleteBusy = true;
      if (adminDeleteOnlyBtn) adminDeleteOnlyBtn.disabled = true;
      if (adminDeleteRestrictBtn) adminDeleteRestrictBtn.disabled = true;
      if (adminDeleteStatus) {
        adminDeleteStatus.textContent = restrictLink ? "Deleting post & restricting link…" : "Deleting post…";
        adminDeleteStatus.classList.remove("error");
      }
      const deleted = await deleteBuild(build.id, { restrictLink, reason });
      adminDeleteBusy = false;
      if (adminDeleteOnlyBtn) adminDeleteOnlyBtn.disabled = false;
      if (adminDeleteRestrictBtn) adminDeleteRestrictBtn.disabled = false;
      if (deleted) {
        closeDialog(adminDeleteModal);
      } else if (adminDeleteStatus) {
        adminDeleteStatus.textContent = "Could not delete post.";
        adminDeleteStatus.classList.add("error");
      }
    }

    const confirmTitle = document.getElementById("confirmTitle");
    let confirmAction = null;
    function openConfirm({ title, text, okLabel, opener, banAuthorName, noteLabel, notePlaceholder, onConfirm }) {
      confirmTitle.textContent = title;
      confirmText.textContent = text;
      confirmOkBtn.textContent = okLabel;
      if (confirmNoteWrap && confirmNoteInput) {
        confirmNoteInput.value = "";
        if (noteLabel) {
          if (confirmNoteLabel) confirmNoteLabel.textContent = noteLabel;
          confirmNoteInput.placeholder = notePlaceholder || "Add an optional note for the user…";
          confirmNoteWrap.hidden = false;
        } else {
          confirmNoteWrap.hidden = true;
        }
      }
      const cleanAuthor = normalizeBuildAuthorName(banAuthorName);
      if (confirmBanAuthorWrap && confirmBanAuthorCheckbox && confirmBanAuthorLabel) {
        confirmBanAuthorCheckbox.checked = false;
        if (cleanAuthor) {
          confirmBanAuthorLabel.textContent = `Also ban build author "${cleanAuthor}" (blocks future builds from this staticshiftracing.com author; reversible in Admin → Bans).`;
          confirmBanAuthorWrap.hidden = false;
        } else {
          confirmBanAuthorWrap.hidden = true;
        }
      }
      confirmAction = () =>
        onConfirm({
          banBuildAuthor: Boolean(confirmBanAuthorCheckbox && !confirmBanAuthorWrap.hidden && confirmBanAuthorCheckbox.checked),
          notes: confirmNoteWrap && !confirmNoteWrap.hidden && confirmNoteInput ? confirmNoteInput.value.trim().slice(0, 500) : "",
        });
      openDialog(confirmModal, confirmCancelBtn, opener);
    }
    function openDeleteConfirm() {
      const build = activeBuildId ? findBuild(activeBuildId) : null;
      if (!build) return;
      openConfirm({
        title: "Delete this build?",
        text: `"${build.title}" will be permanently removed from the community hub.`,
        okLabel: "Delete build",
        opener: modalDeleteBtn,
        onConfirm: () => deleteBuild(build.id),
      });
    }
    function closeDeleteConfirm() {
      confirmAction = null;
      if (confirmBanAuthorWrap) confirmBanAuthorWrap.hidden = true;
      if (confirmBanAuthorCheckbox) confirmBanAuthorCheckbox.checked = false;
      closeDialog(confirmModal);
    }

    function openModal(buildOrId, opener) {
      const build = (buildOrId && typeof buildOrId === "object") ? buildOrId : findBuild(buildOrId);
      if (!build) return;
      activeBuildId = build.id;
      activeBuild = build;
      renderDetail(build);
      openDialog(modal, modalCloseBtn, opener);
    }
    function closeModal() {
      closeDialog(modal);
      activeBuildId = null;
      activeBuild = null;
    }

    function markOpened(buildId) {
      const build = findBuild(buildId);
      if (!build) return null;
      build.openCount = (build.openCount || 0) + 1;
      build.lastOpenedAt = Date.now();
      openStatsMap[build.url] = { openCount: build.openCount, lastOpenedAt: build.lastOpenedAt };
      saveOpenStats();
      return build;
    }

    /* Edit modal */
    function openEditModal(buildId) {
      const build = findBuild(buildId);
      if (!build) return;
      editingBuildId = build.id;
      editAuthorInput.value = build.author;
      if (editNewUrlInput) editNewUrlInput.value = "";
      editNotesInput.value = build.notes || "";
      editSelectedTags = new Set(sanitizeTags(build.tags || []));
      renderTagPicker(editTagPicker, editSelectedTags, editTagCount);
      openDialog(editModal, editNotesInput);
    }
    function closeEditModal() {
      closeDialog(editModal);
      editingBuildId = null;
    }

    /* Add modal */
    function setAddPreviewStatus(text, isError = false) {
      if (!addPreviewStatus) return;
      addPreviewStatus.textContent = text;
      addPreviewStatus.classList.toggle("error", isError);
    }
    function resetAddPreview() {
      pendingAddBuild = null;
      addPreviewBusy = false;
      addConfirmBusy = false;
      if (addPreviewBtn) {
        addPreviewBtn.disabled = false;
        const span = addPreviewBtn.querySelector("span");
        if (span) span.textContent = "Preview Build";
      }
      if (addConfirmPostBtn) {
        addConfirmPostBtn.disabled = false;
        const span = addConfirmPostBtn.querySelector("span");
        if (span) span.textContent = "Confirm & Post";
      }
      if (addPreviewBackBtn) addPreviewBackBtn.disabled = false;
      if (addPreviewBox) addPreviewBox.hidden = true;
      if (buildForm) buildForm.hidden = false;
      if (addPreviewImg) {
        addPreviewImg.removeAttribute("src");
        addPreviewImg.hidden = true;
      }
      if (addPreviewFallback) addPreviewFallback.hidden = true;
      if (addPreviewTitle) addPreviewTitle.textContent = "";
      if (addPreviewAuthor) addPreviewAuthor.textContent = "";
      if (addPreviewUrl) addPreviewUrl.textContent = "";
      if (addPreviewTags) addPreviewTags.innerHTML = "";
      setAddPreviewStatus("");
    }
    function openAddModal() {
      closeMenu();
      setAddStatus("");
      resetAddPreview();
      buildUrlInput.value = "";
      addSelectedTags = new Set();
      renderTagPicker(addTagPicker, addSelectedTags, addTagCount);
      openDialog(addModal, buildUrlInput);
    }
    function closeAddModal() {
      if (addConfirmBusy) return;
      resetAddPreview();
      closeDialog(addModal);
    }

    /* IO modal */
    function openIoModal() {
      closeMenu();
      setIoStatus("");
      ioTextarea.value = builds.map((b) => b.url).join("\n");
      openDialog(ioModal, ioCloseBtn);
    }
    function closeIoModal() {
      if (importing) return;
      closeDialog(ioModal);
    }

    /* Render */
    function createEmptyState(iconSvg, title, text, btnLabel, onClick) {
      const wrap = document.createElement("div");
      wrap.className = "empty-state";
      wrap.innerHTML = `${iconSvg}<h2>${esc(title)}</h2><p>${esc(text)}</p>`;
      if (btnLabel) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn-primary";
        btn.textContent = btnLabel;
        btn.addEventListener("click", onClick);
        wrap.appendChild(btn);
      }
      return wrap;
    }

    /* Favorite star reveal: stays visible for 5s after touch release or favorite toggle */
    const STAR_SHOW_MS = 5000;
    let starShowId = null;
    let starShowTimer = null;
    function scheduleStarHide() {
      clearTimeout(starShowTimer);
      starShowTimer = setTimeout(() => {
        starShowId = null;
        document.querySelectorAll(".card.star-show").forEach((c) => c.classList.remove("star-show"));
      }, STAR_SHOW_MS);
    }
    function hideOtherStars(keepCard) {
      document.querySelectorAll(".card.star-show").forEach((c) => {
        if (c !== keepCard) c.classList.remove("star-show");
      });
    }

    function createCard(build) {
      const card = document.createElement("article");
      card.className = "card";
      if (starShowId === build.id) card.classList.add("star-show");
      card.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") return;
        clearTimeout(starShowTimer);
        hideOtherStars(card);
        starShowId = build.id;
        card.classList.add("star-show");
      });
      card.addEventListener("focusin", () => {
        if (starShowId && starShowId !== build.id) {
          clearTimeout(starShowTimer);
          hideOtherStars(null);
          starShowId = null;
        }
      });
      const releaseStar = (e) => {
        if (e && e.pointerType === "mouse") return;
        if (starShowId !== build.id) return;
        scheduleStarHide();
      };
      card.addEventListener("pointerup", releaseStar);
      card.addEventListener("pointercancel", releaseStar);
      card.addEventListener("pointerleave", releaseStar);

      const media = document.createElement("div");
      media.className = "card-media";

      const hit = document.createElement("button");
      hit.type = "button";
      hit.className = "card-hit";
      hit.setAttribute("aria-label", `View details for ${build.title}`);
      hit.addEventListener("click", (e) => {
        e.stopPropagation();
        openModal(build.id);
      });

      const img = document.createElement("img");
      img.className = "image";
      img.referrerPolicy = "no-referrer";
      img.src = build.image || FALLBACK_IMAGE;
      img.alt = build.title;
      img.loading = "lazy";
      img.onerror = () => {
        img.onerror = null;
        img.src = FALLBACK_IMAGE;
      };

      const star = document.createElement("button");
      star.type = "button";
      star.className = "fav-star" + (build.favorite ? " on" : "");
      star.setAttribute("aria-pressed", build.favorite ? "true" : "false");
      star.setAttribute("aria-label", build.favorite ? "Remove from favorites" : "Add to favorites");
      star.title = build.favorite ? "Remove from favorites" : "Add to favorites";
      star.innerHTML = `<svg viewBox="0 0 24 24" fill="${build.favorite ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.9 5.9 6.5 0.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-0.9L12 3z"/></svg>`;
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleFavorite(build.id, true);
      });

      media.append(img, hit, star);

      const carTag = (build.tags || []).find((t) => {
        const g = tagGroupOf(t);
        return g && g.key === "car";
      });
      if (carTag) {
        const carChip = createTagChip(carTag, true);
        carChip.classList.add("card-car");
        media.append(carChip);
      }

      const body = document.createElement("div");
      body.className = "card-body";

      const titleEl = document.createElement("h2");
      titleEl.className = "card-title";
      titleEl.textContent = build.title;
      titleEl.title = build.title;

      const postedByEl = document.createElement("p");
      postedByEl.className = "card-posted-by";
      const postedByName = build.username || build.author || "community";
      if (build.username) {
        postedByEl.appendChild(document.createTextNode("Posted by "));
        const posterBtn = document.createElement("button");
        posterBtn.type = "button";
        posterBtn.className = "card-posted-by-btn";
        posterBtn.textContent = `@${build.username}`;
        posterBtn.title = `View @${build.username}'s profile`;
        posterBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          openUserProfile(build.username);
        });
        postedByEl.appendChild(posterBtn);
        postedByEl.title = `View @${build.username}'s profile`;
      } else {
        postedByEl.innerHTML = `Posted by <span>@${esc(postedByName)}</span>`;
        postedByEl.title = `Posted by @${postedByName}`;
      }

      const tagsWrap = document.createElement("div");
      tagsWrap.className = "card-tags";
      const tags = orderedTags(build.tags || [], false);
      const shownTags = tags.slice(0, 3);
      for (const tag of shownTags) tagsWrap.appendChild(createTagChip(tag, true));
      if (tags.length > shownTags.length) {
        const more = document.createElement("span");
        more.className = "b-tag more";
        more.textContent = `+${tags.length - shownTags.length}`;
        more.title = tags.slice(3).join(", ");
        tagsWrap.appendChild(more);
      }
      if (shownTags.length) tagsWrap.style.marginTop = "6px";

      const actions = document.createElement("div");
      actions.className = "card-actions";

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "btn-in";
      openBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg><span>Open Build</span>`;
      openBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        markOpened(build.id);
        openInSsrApp(build.url);
      });

      const likeBtn = document.createElement("button");
      likeBtn.type = "button";
      likeBtn.className = "like-btn" + (build.liked ? " liked" : "");
      likeBtn.setAttribute("aria-pressed", build.liked ? "true" : "false");
      likeBtn.setAttribute("aria-label", build.liked ? `Unlike (${build.likesCount || 0})` : `Like (${build.likesCount || 0})`);
      likeBtn.title = build.liked ? "Unlike" : "Like";
      likeBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="${build.liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-4.35-9.33-8.36C.8 9.45 2.4 5.5 6.2 5.1c2.1-.22 4.1.85 5.8 2.7 1.7-1.85 3.7-2.92 5.8-2.7 3.8.4 5.4 4.35 3.53 7.54C19 16.65 12 21 12 21z"/></svg><span>${Number(build.likesCount || 0)}</span>`;
      likeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleLike(build.id);
      });

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "mini-btn";
      copyBtn.title = "Copy link";
      copyBtn.setAttribute("aria-label", "Copy link");
      copyBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
      copyBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const ok = await copyToClipboard(build.url);
        showToast(ok ? "Link copied." : "Unable to copy.");
      });

      actions.append(openBtn, likeBtn, copyBtn);
      body.append(titleEl, postedByEl);
      if (shownTags.length) body.append(tagsWrap);
      body.append(actions);
      card.append(media, body);

      const openDetail = () => openModal(build.id);
      card.addEventListener("click", openDetail);

      return card;
    }

    function renderBuilds() {
      const seen = new Set();
      builds = builds.filter((b) => {
        const clean = parseStrictBuildUrl(b.url);
        if (!clean || seen.has(clean)) return false;
        seen.add(clean);
        b.url = clean;
        return true;
      });

      const visible = getVisibleBuilds();

      buildsGrid.innerHTML = "";

      if (isLoadingBuilds && !builds.length) {
        buildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>`,
          "Loading community builds…",
          "Fetching the latest builds from the server."
        ));
        renderPagination();
        return;
      }

      if (buildsLoadError && !builds.length) {
        buildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`,
          "Unable to load builds",
          buildsLoadError,
          "Retry",
          () => loadPostsFromApi(currentPage)
        ));
        renderPagination();
        return;
      }

      if (!builds.length) {
        buildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>`,
          "No community builds yet",
          "Be the first to share a Static Shift Racing build link with the community.",
          "Add a build",
          openAddModal
        ));
        renderPagination();
        return;
      }

      if (!visible.length) {
        buildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>`,
          "No builds match",
          favOnly && !searchQuery ? "You have no favorite builds yet. Tap the star on a build to add one." : "Try a different search or clear the filters.",
          "Clear filters",
          clearAllFilters
        ));
        renderPagination();
        return;
      }

      const frag = document.createDocumentFragment();
      for (const build of visible) frag.appendChild(createCard(build));
      buildsGrid.appendChild(frag);
      renderPagination();
    }

    /* Clipboard */
    async function copyToClipboard(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { await navigator.clipboard.writeText(text); return true; } catch {}
      }
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      helper.setSelectionRange(0, helper.value.length);
      let ok = false;
      try { ok = document.execCommand("copy"); } catch {}
      document.body.removeChild(helper);
      return ok;
    }

    /* Import logic */
    async function importLinks(rawText) {
      if (importing) return;
      if (!currentUser) {
        setIoStatus("Sign in to import builds to the community.", true);
        showToast("Sign in to import builds.");
        openAuthModal();
        return;
      }
      const selectedCar = ioCarSelect ? String(ioCarSelect.value || "").trim() : "";
      if (!hasCarTag([selectedCar])) {
        setIoStatus("Please select a Car category tag before importing builds.", true);
        showToast("Select a Car category tag first.", null, null, 4000, true);
        return;
      }
      const rawLinks = extractLinksFromInput(rawText);
      if (!rawLinks.length) {
        setIoStatus("Paste at least one link first.", true);
        return;
      }

      const existingUrls = new Set(builds.map((b) => parseStrictBuildUrl(b.url)));
      const seen = new Set();
      const toAdd = [];
      let invalid = 0, dupExisting = 0, dupInput = 0;

      for (const link of rawLinks) {
        const clean = parseStrictBuildUrl(link);
        if (!clean) { invalid++; continue; }
        if (existingUrls.has(clean)) { dupExisting++; continue; }
        if (seen.has(clean)) { dupInput++; continue; }
        seen.add(clean);
        toAdd.push(clean);
      }

      if (!toAdd.length) {
        setIoStatus(
          `Nothing to import. ${invalid} invalid, ${dupExisting} already posted, ${dupInput} duplicates.`,
          true
        );
        return;
      }

      importing = true;
      importBtn.disabled = true;
      exportBtn.disabled = true;
      uploadBtn.disabled = true;

      let added = 0, failed = 0, banned = 0, authStopped = false;
      const total = toAdd.length;

      for (let i = 0; i < toAdd.length; i++) {
        const clean = toAdd[i];
        setIoStatus(`Publishing ${i + 1}/${total}...`);
        try {
          // Single cache-first POST /api/posts request checks build_cache before scraping and enforces banned authors
          const { ok, status, data } = await apiFetch("/api/posts", {
            method: "POST",
            body: JSON.stringify({
              url: clean,
              tags: [selectedCar],
              notes: "",
            }),
          });
          if (status === 401) {
            authStopped = true;
            break;
          }
          if (status === 403 && data && data.code === "AUTHOR_BANNED") {
            banned++;
            continue;
          }
          if (status === 409) {
            dupExisting++;
            continue;
          }
          if (!ok || !data || data.error || data.ok === false) {
            failed++;
            continue;
          }
          added++;
        } catch {
          failed++;
        }
      }

      setTimeout(() => {
        importing = false;
        importBtn.disabled = false;
        exportBtn.disabled = false;
        uploadBtn.disabled = false;
      }, 800);

      if (authStopped) {
        setIoStatus("Sign in to publish builds.", true);
        openAuthModal();
        return;
      }

      if (added > 0) {
        await loadPostsFromApi(1);
      }

      const parts = [];
      parts.push(`Published ${added} build${added === 1 ? "" : "s"}`);
      if (banned) parts.push(`${banned} blocked (banned author)`);
      if (failed) parts.push(`${failed} failed`);
      if (invalid) parts.push(`${invalid} invalid`);
      if (dupExisting) parts.push(`${dupExisting} already posted`);
      if (dupInput) parts.push(`${dupInput} duplicates in input`);
      setIoStatus(parts.join(" · "));
      if (banned) showToast(`${banned} link${banned === 1 ? "" : "s"} skipped (banned build author).`, null, null, 5000, true);
      if (failed) showToast(`${failed} link${failed === 1 ? "" : "s"} failed to publish.`, null, null, 5000, true);
      ioTextarea.value = builds.map((b) => b.url).join("\n");
    }

    /* Auth */
    function isAdminUser() {
      return !!(currentUser && currentUser.role === "admin");
    }
    function setAuthStatus(text, isError = false) {
      authStatus.textContent = text;
      authStatus.classList.toggle("error", isError);
    }
    function setResetRequestStatus(text, isError = false) {
      if (!resetRequestStatus) return;
      resetRequestStatus.textContent = text;
      resetRequestStatus.classList.toggle("error", isError);
    }
    function setResetConfirmStatus(text, isError = false) {
      if (!resetConfirmStatus) return;
      resetConfirmStatus.textContent = text;
      resetConfirmStatus.classList.toggle("error", isError);
    }
    function setProfileEmailMsg(text, isError = false) {
      if (!profileEmailMsg) return;
      profileEmailMsg.textContent = text;
      profileEmailMsg.classList.toggle("error", isError);
    }
    function setAuthMode(mode) {
      if (mode === "register" || mode === "forgot" || mode === "reset") authMode = mode;
      else authMode = "login";
      const isReg = authMode === "register";
      const isLogin = authMode === "login";
      const isForgot = authMode === "forgot";
      const isReset = authMode === "reset";

      if (authTabs) authTabs.hidden = isForgot || isReset;
      authTabLogin.classList.toggle("active", isLogin);
      authTabLogin.setAttribute("aria-selected", String(isLogin));
      authTabRegister.classList.toggle("active", isReg);
      authTabRegister.setAttribute("aria-selected", String(isReg));

      if (authForm) authForm.hidden = isForgot || isReset;
      if (authEmailWrap) authEmailWrap.hidden = !isReg;
      if (authForgotLinkWrap) authForgotLinkWrap.hidden = !isLogin;
      if (authResetRequestForm) authResetRequestForm.hidden = !isForgot;
      if (authResetConfirmForm) authResetConfirmForm.hidden = !isReset;

      authPassword.setAttribute("autocomplete", isReg ? "new-password" : "current-password");
      authSubmitBtn.textContent = isReg ? "Create Account" : "Sign In";
      if (isForgot) authModalSub.textContent = "Recover your username or password";
      else if (isReset) authModalSub.textContent = "Enter your 4-character reset code";
      else authModalSub.textContent = "Sign in or create an account";

      setAuthStatus("");
      setResetRequestStatus("");
      setResetConfirmStatus("");
    }
    function syncFeedTabs() {
      const tabs = [
        [feedTabNew, viewMode === "feed" && sortMode === "newest"],
        [feedTabPopular, viewMode === "feed" && sortMode === "popular"],
        [feedTabRandom, viewMode === "feed" && sortMode === "random"],
        [feedTabProfile, viewMode === "profile" && activeProfileIsSelf],
      ];
      for (const [el, active] of tabs) {
        if (!el) continue;
        el.classList.toggle("active", active);
        el.setAttribute("aria-pressed", active ? "true" : "false");
      }
    }

    function renderProfileEmailCard() {
      if (!profileEmailCard) return;
      if (!activeProfileIsSelf || !currentUser) {
        profileEmailCard.hidden = true;
        return;
      }
      profileEmailCard.hidden = false;
      const hasEmail = Boolean(currentUser.email);
      const isVerified = Boolean(currentUser.email && currentUser.email_verified);
      if (profileEmailBadge) {
        profileEmailBadge.hidden = !hasEmail;
        profileEmailBadge.textContent = isVerified ? "Verified" : "Unverified";
        profileEmailBadge.classList.toggle("unverified", hasEmail && !isVerified);
      }
      if (profileEmailCurrentRow) profileEmailCurrentRow.hidden = !hasEmail;
      if (profileEmailCurrentVal) profileEmailCurrentVal.textContent = currentUser.email || "";
      if (profileEmailStatusText) {
        if (emailConfigured === false) {
          profileEmailStatusText.textContent =
            "Optional — you can save or remove a recovery email. Note: outbound email sending isn't configured on the server yet.";
        } else {
          profileEmailStatusText.textContent =
            "Optional — lets you recover your username or reset your password with a 4-character code.";
        }
      }
      if (profileEmailVerifyForm) profileEmailVerifyForm.hidden = !pendingVerifyEmail;
    }

    function renderProfile() {
      if (!profileView || !profileBuildsGrid) return;
      const target = activeProfileUser || (activeProfileIsSelf ? currentUser : null);
      if (!target) {
        if (isLoadingProfile) {
          profileBuildsGrid.innerHTML = "";
          profileBuildsGrid.appendChild(createEmptyState(
            `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>`,
            "Loading profile…",
            "Fetching user details and posted builds."
          ));
          return;
        }
        if (profileLoadError) {
          if (profileAvatar) profileAvatar.textContent = "?";
          if (profileUsername) profileUsername.textContent = "Profile not found";
          if (profileRoleBadge) profileRoleBadge.hidden = true;
          if (profileJoinedWrap) profileJoinedWrap.hidden = true;
          if (profilePostCount) profilePostCount.textContent = "0";
          if (profileLikeCount) profileLikeCount.textContent = "0";
          if (profileSearchBtn) profileSearchBtn.hidden = true;
          if (profileAddBtn) profileAddBtn.hidden = true;
          if (profileAdminBtn) profileAdminBtn.hidden = true;
          if (profileLogoutBtn) profileLogoutBtn.hidden = true;
          if (profileEmailCard) profileEmailCard.hidden = true;
          profileBuildsGrid.innerHTML = "";
          profileBuildsGrid.appendChild(createEmptyState(
            `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`,
            "Profile unavailable",
            profileLoadError,
            "Back to Feed",
            closeProfileView
          ));
          return;
        }
        closeProfileView();
        return;
      }

      const uname = target.username || "User";
      const isSelf = Boolean(activeProfileIsSelf && currentUser && Number(target.id) === Number(currentUser.id));
      const isTargetAdmin = target.role === "admin";
      if (profileAvatar) profileAvatar.textContent = uname.charAt(0).toUpperCase();
      if (profileUsername) profileUsername.textContent = `@${uname}`;
      if (profileRoleBadge) profileRoleBadge.hidden = !isTargetAdmin;
      if (profileJoinedWrap && profileJoinedText) {
        const joinedMs = parseTimestampMs(target.created_at);
        if (!Number.isNaN(joinedMs)) {
          profileJoinedText.textContent = `Joined ${formatDate(joinedMs)}`;
          profileJoinedWrap.hidden = false;
        } else {
          profileJoinedWrap.hidden = true;
        }
      }

      if (profileSearchBtn) profileSearchBtn.hidden = false;
      if (profileAddBtn) profileAddBtn.hidden = !isSelf;
      if (profileAdminBtn) profileAdminBtn.hidden = !(isSelf && isAdminUser());
      if (profileLogoutBtn) profileLogoutBtn.hidden = !isSelf;

      const computedLikes = profileBuilds.reduce((sum, b) => sum + Number(b.likesCount || 0), 0);
      const displayPostCount = profileBuilds.length || Number(activeProfileStats.post_count || 0);
      const displayLikeCount = profileBuilds.length ? computedLikes : Number(activeProfileStats.total_likes || 0);
      if (profilePostCount) profilePostCount.textContent = String(displayPostCount);
      if (profileLikeCount) profileLikeCount.textContent = String(displayLikeCount);

      renderProfileEmailCard();

      profileBuildsGrid.innerHTML = "";
      if (isLoadingProfile && !profileBuilds.length) {
        profileBuildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>`,
          isSelf ? "Loading your builds…" : `Loading @${uname}'s builds…`,
          isSelf ? "Fetching the links you have posted." : "Fetching the links this user has shared."
        ));
        return;
      }
      if (profileLoadError && !profileBuilds.length) {
        profileBuildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`,
          "Unable to load profile",
          profileLoadError,
          "Retry",
          () => loadProfileData(uname)
        ));
        return;
      }
      if (!profileBuilds.length) {
        profileBuildsGrid.appendChild(createEmptyState(
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>`,
          "No builds posted yet",
          isSelf
            ? "Share your first Static Shift Racing build link and it will appear on your profile."
            : `@${uname} hasn't shared any builds yet.`,
          isSelf ? "Add a build" : "Back to Feed",
          isSelf ? openAddModal : closeProfileView
        ));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const build of profileBuilds) frag.appendChild(createCard(build));
      profileBuildsGrid.appendChild(frag);
    }

    async function loadProfileData(username) {
      const cleanName = String(username || "").trim().replace(/^@/, "");
      if (!cleanName) return false;
      isLoadingProfile = true;
      profileLoadError = "";
      renderProfile();
      try {
        const profileRes = await apiFetch(`/api/users/${encodeURIComponent(cleanName)}`);
        if (!profileRes.ok || !profileRes.data || !profileRes.data.user) {
          throw new Error((profileRes.data && profileRes.data.error) || `User @${cleanName} not found.`);
        }
        activeProfileUser = profileRes.data.user;
        activeProfileStats = profileRes.data.stats || { post_count: 0, total_likes: 0 };
        activeProfileIsSelf = Boolean(profileRes.data.is_self || (currentUser && Number(currentUser.id) === Number(activeProfileUser.id)));

        const postsRes = await apiFetch(`/api/posts?user_id=${encodeURIComponent(activeProfileUser.id)}&limit=100`);
        if (!postsRes.ok) throw new Error((postsRes.data && postsRes.data.error) || `Server error (${postsRes.status})`);
        const rows = Array.isArray(postsRes.data) ? postsRes.data : (Array.isArray(postsRes.data.posts) ? postsRes.data.posts : []);
        profileBuilds = rows.map((r, i) => normalizeBuild(r, i)).filter(Boolean);
        isLoadingProfile = false;
        profileLoadError = "";
        syncFeedTabs();
        renderProfile();
        return true;
      } catch (err) {
        isLoadingProfile = false;
        profileLoadError = (err && err.message) || "Could not load this profile.";
        if (!activeProfileUser) profileBuilds = [];
        syncFeedTabs();
        renderProfile();
        return false;
      }
    }

    async function loadProfilePosts() {
      if (activeProfileUser && activeProfileUser.username) {
        return loadProfileData(activeProfileUser.username);
      }
      if (currentUser && currentUser.username) {
        return loadProfileData(currentUser.username);
      }
      return false;
    }

    function animateViewEnter(el) {
      if (!el) return;
      el.classList.remove("view-enter");
      void el.offsetWidth;
      el.classList.add("view-enter");
    }

    function openUserProfile(username) {
      const cleanName = String(username || "").trim().replace(/^@/, "");
      if (!cleanName) return;
      closeMenu();
      viewMode = "profile";
      activeProfileIsSelf = Boolean(currentUser && currentUser.username && currentUser.username.toLowerCase() === cleanName.toLowerCase());
      activeProfileUser = activeProfileIsSelf ? currentUser : null;
      activeProfileStats = { post_count: 0, total_likes: 0 };
      profileBuilds = [];
      profileLoadError = "";
      pendingVerifyEmail = "";
      setProfileEmailMsg("");
      if (profileEmailVerifyForm) profileEmailVerifyForm.hidden = true;
      if (profileEmailCodeInput) profileEmailCodeInput.value = "";
      if (feedToolbar) feedToolbar.hidden = true;
      if (buildsGrid) buildsGrid.hidden = true;
      if (feedPagination) feedPagination.hidden = true;
      if (profileView) {
        profileView.hidden = false;
        animateViewEnter(profileView);
      }
      syncFeedTabs();
      try {
        history.replaceState(null, "", `#profile/${encodeURIComponent(cleanName)}`);
      } catch {}
      window.scrollTo({ top: 0, behavior: "auto" });
      loadProfileData(cleanName);
    }

    function openProfileView() {
      if (!currentUser) {
        showToast("Sign in to view your profile.");
        openAuthModal();
        return;
      }
      openUserProfile(currentUser.username);
    }

    function closeProfileView() {
      viewMode = "feed";
      activeProfileUser = null;
      activeProfileIsSelf = false;
      profileBuilds = [];
      profileLoadError = "";
      if (profileView) profileView.hidden = true;
      if (feedToolbar) {
        feedToolbar.hidden = false;
        animateViewEnter(feedToolbar);
      }
      if (buildsGrid) {
        buildsGrid.hidden = false;
        animateViewEnter(buildsGrid);
      }
      if (window.location.hash.startsWith("#profile/")) {
        try {
          history.replaceState(null, "", window.location.pathname + window.location.search);
        } catch {}
      }
      syncFeedTabs();
      renderBuilds();
    }

    function updateAuthUi() {
      const signedIn = !!currentUser;
      const admin = isAdminUser();
      accountLabel.textContent = signedIn ? (currentUser.username || "Account") : "Sign In";
      accountBtn.classList.toggle("signed-in", signedIn);
      accountBtn.classList.toggle("is-admin", admin);
      accountBtn.title = signedIn ? `Signed in as ${currentUser.username}${admin ? " (admin)" : ""}` : "Sign In";
      if (menuAdmin) menuAdmin.hidden = !admin;
      if (authAdminBtn) authAdminBtn.hidden = !admin;
      if (profileAdminBtn) profileAdminBtn.hidden = !(activeProfileIsSelf && admin);
      authLoggedOutView.hidden = signedIn;
      authLoggedInView.hidden = !signedIn;
      if (signedIn) {
        authModalSub.textContent = "Signed in";
        accountSummaryName.textContent = currentUser.username || "User";
        accountSummaryRole.textContent = admin ? "Role: Admin" : `Role: ${currentUser.role || "user"}`;
        if (accountSummaryEmail) {
          if (currentUser.email) {
            accountSummaryEmail.textContent = `Recovery email: ${currentUser.email}${currentUser.email_verified ? " (verified)" : " (unverified)"}`;
          } else {
            accountSummaryEmail.textContent = "Recovery email: not set (manage in My Profile)";
          }
        }
        if (viewMode === "profile" && activeProfileIsSelf) renderProfile();
      } else {
        setAuthMode(authMode);
        if (viewMode === "profile" && activeProfileIsSelf) closeProfileView();
      }
    }
    function openAuthModal(initialMode) {
      closeMenu();
      setAuthStatus("");
      setResetRequestStatus("");
      setResetConfirmStatus("");
      if (!currentUser && initialMode) setAuthMode(initialMode);
      updateAuthUi();
      openDialog(authModal, currentUser ? authCloseBtn : authUsername);
    }
    function closeAuthModal() {
      closeDialog(authModal);
    }
    async function fetchCurrentUser() {
      try {
        const { ok, data } = await apiFetch("/api/auth/me");
        if (data && typeof data.email_configured === "boolean") {
          emailConfigured = data.email_configured;
        }
        if (ok && data && data.user) {
          currentUser = data.user;
          if (typeof setUnreadNotificationCount === "function") {
            setUnreadNotificationCount(data.unread_notifications ?? 0);
          }
        } else if (ok && data && data.id && data.username) {
          currentUser = data;
          if (typeof setUnreadNotificationCount === "function") {
            setUnreadNotificationCount(data.unread_notifications ?? 0);
          }
        } else {
          currentUser = null;
          if (typeof resetNotificationState === "function") resetNotificationState();
        }
      } catch {
        currentUser = null;
        if (typeof resetNotificationState === "function") resetNotificationState();
      }
      updateAuthUi();
      if (isAdminUser() && (window.location.pathname === "/admin" || window.location.hash === "#admin")) {
        openAdminModal();
      } else if (window.location.hash.startsWith("#profile/")) {
        const hashUser = decodeURIComponent(window.location.hash.slice("#profile/".length));
        if (hashUser) openUserProfile(hashUser);
      }
    }

    /* Report */
    function setReportStatus(text, isError = false) {
      reportStatus.textContent = text;
      reportStatus.classList.toggle("error", isError);
    }
    function openReportModal(buildId) {
      const build = findBuild(buildId);
      if (!build) return;
      reportingBuildId = build.id;
      reportTargetText.textContent = `Reporting "${build.title}"`;
      reportReason.value = "bad_link";
      reportDetails.value = "";
      setReportStatus("");
      openDialog(reportModal, reportCloseBtn, modalReportBtn);
    }
    function closeReportModal() {
      closeDialog(reportModal);
      reportingBuildId = null;
    }

    /* Admin */
    function setAdminStatus(text, isError = false) {
      adminStatus.textContent = text;
      adminStatus.classList.toggle("error", isError);
    }
    function setAdminTab(tab) {
      if (tab === "reports") adminTab = "reports";
      else if (tab === "bans") adminTab = "bans";
      else if (tab === "link_updates") adminTab = "link_updates";
      else adminTab = "quarantine";
      const isQ = adminTab === "quarantine";
      const isRep = adminTab === "reports";
      const isBans = adminTab === "bans";
      const isLU = adminTab === "link_updates";
      adminTabQuarantine.classList.toggle("active", isQ);
      adminTabQuarantine.setAttribute("aria-selected", String(isQ));
      adminTabReports.classList.toggle("active", isRep);
      adminTabReports.setAttribute("aria-selected", String(isRep));
      if (adminTabBans) {
        adminTabBans.classList.toggle("active", isBans);
        adminTabBans.setAttribute("aria-selected", String(isBans));
      }
      if (adminTabLinkUpdates) {
        adminTabLinkUpdates.classList.toggle("active", isLU);
        adminTabLinkUpdates.setAttribute("aria-selected", String(isLU));
      }
      adminQuarantinePane.hidden = !isQ;
      adminReportsPane.hidden = !isRep;
      if (adminBansPane) adminBansPane.hidden = !isBans;
      if (adminLinkUpdatesPane) adminLinkUpdatesPane.hidden = !isLU;
    }

    async function loadAdminLinkUpdates() {
      if (!adminLinkUpdatesPane || !isAdminUser()) return;
      try {
        const { ok, data } = await apiFetch("/api/admin/link-updates?status=pending");
        if (!ok || !data) {
          adminLinkUpdatesPane.innerHTML = '<p class="empty-msg">Could not load link update requests.</p>';
          return;
        }
        const requests = Array.isArray(data.requests) ? data.requests : [];
        if (!requests.length) {
          adminLinkUpdatesPane.innerHTML = '<p class="empty-msg">No pending link update requests.</p>';
          return;
        }
        adminLinkUpdatesPane.innerHTML = "";
        for (const req of requests) {
          const card = document.createElement("div");
          card.className = "admin-item";
          const header = document.createElement("div");
          header.className = "admin-item-head";
          const title = document.createElement("strong");
          title.textContent = `${req.old_title || "Build"} (by @${req.requester_username || "user"})`;
          const stats = document.createElement("span");
          stats.className = "picker-hint";
          stats.textContent = `Keeps ${req.like_count ?? 0} likes · ${req.favorite_count ?? 0} saves`;
          header.appendChild(title);
          header.appendChild(stats);

          const diff = document.createElement("div");
          diff.className = "link-update-diff";
          const oldLine = document.createElement("div");
          oldLine.className = "picker-hint";
          oldLine.textContent = `Current: ${req.old_url || ""}`;
          const newLine = document.createElement("div");
          newLine.className = "picker-hint link-update-new";
          newLine.textContent = `Requested: ${req.new_url || ""}`;
          diff.appendChild(oldLine);
          diff.appendChild(newLine);

          if (req.new_image_url) {
            const img = document.createElement("img");
            img.src = req.new_image_url;
            img.alt = req.new_title || "New build preview";
            img.className = "link-update-thumb";
            diff.appendChild(img);
          }

          const actions = document.createElement("div");
          actions.className = "admin-item-actions";
          const approveBtn = document.createElement("button");
          approveBtn.type = "button";
          approveBtn.className = "btn-primary";
          approveBtn.textContent = "Approve";
          approveBtn.addEventListener("click", () => reviewLinkUpdate(req.id, "approve"));

          const rejectBtn = document.createElement("button");
          rejectBtn.type = "button";
          rejectBtn.className = "btn-danger";
          rejectBtn.textContent = "Reject";
          rejectBtn.addEventListener("click", () => reviewLinkUpdate(req.id, "reject"));

          actions.appendChild(approveBtn);
          actions.appendChild(rejectBtn);

          card.appendChild(header);
          card.appendChild(diff);
          card.appendChild(actions);
          adminLinkUpdatesPane.appendChild(card);
        }
      } catch {
        adminLinkUpdatesPane.innerHTML = '<p class="empty-msg">Could not reach the server.</p>';
      }
    }

    async function reviewLinkUpdate(reqId, decision) {
      setAdminStatus(decision === "approve" ? "Approving link update…" : "Rejecting link update…");
      try {
        const { ok, data } = await apiFetch(`/api/admin/link-updates/${encodeURIComponent(reqId)}`, {
          method: "POST",
          body: JSON.stringify({ decision }),
        });
        if (!ok) {
          setAdminStatus((data && data.error) || "Could not review request.", true);
          return;
        }
        setAdminStatus(decision === "approve" ? "Link update approved. Likes & saves retained." : "Link update rejected.");
        showToast(decision === "approve" ? "Link update approved." : "Link update rejected.");
        await loadAdminLinkUpdates();
        if (decision === "approve") {
          await loadPostsFromApi(currentPage || 1);
          if (viewMode === "profile") loadProfilePosts();
        }
      } catch {
        setAdminStatus("Could not reach the server.", true);
      }
    }
    async function adminAction(payload, successMsg) {
      setAdminStatus("Working…");
      try {
        const { ok, status, data } = await apiFetch("/api/admin/actions", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (!ok) throw new Error(data.error || `Request failed (${status})`);
        const msg =
          payload.action === "remove" && data && data.banned_author
            ? `Post removed and build author "${data.banned_author}" banned.`
            : successMsg;
        setAdminStatus(msg);
        showToast(msg);
        await loadAdminData();
        await loadPostsFromApi(currentPage);
        return true;
      } catch (err) {
        setAdminStatus(err.message || "Admin action failed.", true);
        showToast(err.message || "Admin action failed.", null, null, 4000, true);
        return false;
      }
    }
    function buildFromAdminReport(item) {
      if (!item || item.post_id == null) return null;
      return normalizeBuild({
        id: item.post_id,
        url: item.post_url,
        title: item.post_title,
        author_name: item.post_author_name,
        username: item.post_author_username,
        image_url: item.post_image_url,
        tags: item.post_tags,
        notes: item.post_notes,
        like_count: item.post_like_count,
        created_at: item.post_created_at,
        user_id: item.post_author_id,
        status: item.post_status,
      }, 0);
    }
    async function openAdminBuild(item, opener) {
      let build = buildFromAdminReport(item);
      if (!build && item && item.post_id != null) {
        try {
          const { ok, data } = await apiFetch(`/api/posts/${encodeURIComponent(item.post_id)}`);
          if (ok && data && data.post) {
            build = normalizeBuild(data.post, 0);
          }
        } catch {}
      }
      if (!build) {
        showToast("Build details unavailable.", null, null, 3500, true);
        return;
      }
      openModal(build, opener);
    }
    let banTargetContext = null;
    function setBanStatus(text, isError = false) {
      if (!banStatus) return;
      banStatus.textContent = text;
      banStatus.classList.toggle("error", isError);
    }
    function openBanUserModal({ targetUserId, username, postId = null, reportId = null, opener = null }) {
      if (!banModal || targetUserId == null) return;
      banTargetContext = { targetUserId, username: username || `User #${targetUserId}`, postId, reportId };
      if (banTargetText) {
        banTargetText.textContent = username
          ? `Suspend or permanently ban @${username}`
          : `Suspend or permanently ban user #${targetUserId}`;
      }
      if (banDurationSelect) banDurationSelect.value = "24";
      if (banCustomHoursWrap) banCustomHoursWrap.hidden = true;
      if (banCustomHoursInput) banCustomHoursInput.value = "";
      if (banReasonInput) banReasonInput.value = "";
      setBanStatus("");
      openDialog(banModal, banReasonInput || banDurationSelect || banCloseBtn, opener);
    }
    function closeBanModal() {
      if (!banModal) return;
      closeDialog(banModal);
      banTargetContext = null;
    }

    function confirmRemoveReportedPost(item, opener, reportId) {
      const buildAuthor = normalizeBuildAuthorName(item.post_author_name);
      const alreadyBanned = Boolean(item.post_build_author_banned);
      openConfirm({
        title: "Remove this build?",
        text: `Post #${item.post_id}${item.post_title ? ` ("${item.post_title}")` : ""} will be removed from the community hub.`,
        okLabel: "Remove Post",
        opener,
        banAuthorName: alreadyBanned ? "" : buildAuthor,
        noteLabel: "Removal note to user (optional)",
        notePlaceholder: "Explain why this build was removed (sent as a notification)…",
        onConfirm: ({ banBuildAuthor, notes }) => {
          const payload = {
            action: "remove",
            post_id: item.post_id,
            report_id: reportId ?? null,
          };
          if (notes) {
            payload.notes = notes;
          }
          if (banBuildAuthor && buildAuthor) {
            payload.ban_build_author = true;
            payload.author_name = buildAuthor;
          }
          adminAction(payload, "Post removed.");
        },
      });
    }
    function renderAdminQuarantine(items) {
      adminQuarantinePane.innerHTML = "";
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "No quarantined builds.";
        adminQuarantinePane.appendChild(empty);
        return;
      }
      for (const item of items) {
        const buildAuthor = normalizeBuildAuthorName(item.post_author_name);
        const row = document.createElement("div");
        row.className = "admin-item";
        const head = document.createElement("div");
        head.className = "admin-item-head";
        const info = document.createElement("div");
        const title = document.createElement("p");
        title.className = "admin-item-title";
        title.textContent = item.post_title || titleFromAuthor(item.post_author_name || item.post_author_username) || `Post #${item.post_id}`;
        const meta = document.createElement("p");
        meta.className = "admin-item-meta";
        meta.textContent = [
          buildAuthor ? `Build author: ${buildAuthor}${item.post_build_author_banned ? " (banned)" : ""}` : "",
          item.post_author_username ? `Poster: @${item.post_author_username}${item.post_author_banned ? " (banned)" : ""}` : "",
          item.post_url || "",
          item.post_report_count != null ? `Reports: ${item.post_report_count}` : "",
        ].filter(Boolean).join(" · ");
        info.append(title, meta);
        head.appendChild(info);

        const acts = document.createElement("div");
        acts.className = "admin-item-actions";
        const viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "btn-outline";
        viewBtn.textContent = "View Build";
        viewBtn.addEventListener("click", () => openAdminBuild(item, viewBtn));

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn-secondary";
        restoreBtn.textContent = "Restore";
        restoreBtn.addEventListener("click", () => adminAction({ action: "restore", post_id: item.post_id }, "Post restored."));

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn-danger";
        removeBtn.textContent = "Remove";
        removeBtn.addEventListener("click", () => confirmRemoveReportedPost(item, removeBtn, null));

        acts.append(viewBtn, restoreBtn, removeBtn);
        if (buildAuthor) {
          const authorBtn = document.createElement("button");
          authorBtn.type = "button";
          authorBtn.className = item.post_build_author_banned ? "btn-outline" : "btn-danger";
          authorBtn.textContent = item.post_build_author_banned ? "Unban Build Author" : "Ban Build Author";
          authorBtn.addEventListener("click", () => {
            if (item.post_build_author_banned) {
              adminAction({ action: "unban_author", author_name: buildAuthor, post_id: item.post_id }, `Unbanned build author "${buildAuthor}".`);
            } else {
              adminAction({ action: "ban_author", author_name: buildAuthor, post_id: item.post_id }, `Banned build author "${buildAuthor}".`);
            }
          });
          acts.appendChild(authorBtn);
        }
        if (item.post_author_id != null) {
          const userBtn = document.createElement("button");
          userBtn.type = "button";
          userBtn.className = "btn-outline";
          userBtn.textContent = item.post_author_banned ? "Unban User" : "Ban User";
          userBtn.addEventListener("click", () => {
            if (item.post_author_banned) {
              adminAction({ action: "unban_user", target_user_id: item.post_author_id, post_id: item.post_id }, "User unbanned.");
            } else {
              adminAction({ action: "ban_user", target_user_id: item.post_author_id, post_id: item.post_id }, "User banned.");
            }
          });
          acts.appendChild(userBtn);
        }
        row.append(head, acts);
        adminQuarantinePane.appendChild(row);
      }
    }
    function renderAdminReports(items) {
      adminReportsPane.innerHTML = "";
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "No open reports.";
        adminReportsPane.appendChild(empty);
        return;
      }
      for (const rep of items) {
        const buildAuthor = normalizeBuildAuthorName(rep.post_author_name);
        const row = document.createElement("div");
        row.className = "admin-item";
        const head = document.createElement("div");
        head.className = "admin-item-head";
        const info = document.createElement("div");
        const title = document.createElement("p");
        title.className = "admin-item-title";
        title.textContent = `Report #${rep.id}: ${formatReportReason(rep.reason)}`;
        const meta = document.createElement("p");
        meta.className = "admin-item-meta";
        meta.textContent = [
          rep.post_id != null ? `Post #${rep.post_id}` : "",
          rep.post_title || "",
          buildAuthor ? `Build author: ${buildAuthor}${rep.post_build_author_banned ? " (banned)" : ""}` : "",
          rep.post_author_username ? `Poster: @${rep.post_author_username}${rep.post_author_banned ? " (banned)" : ""}` : "",
          rep.post_url || "",
          rep.post_status ? `Status: ${rep.post_status}` : "",
          rep.reporter_username ? `Reported by: @${rep.reporter_username}` : "",
          rep.details || "",
        ].filter(Boolean).join(" · ");
        info.append(title, meta);
        head.appendChild(info);

        const acts = document.createElement("div");
        acts.className = "admin-item-actions";
        if (rep.post_id != null) {
          const viewBtn = document.createElement("button");
          viewBtn.type = "button";
          viewBtn.className = "btn-outline";
          viewBtn.textContent = "View Build";
          viewBtn.addEventListener("click", () => openAdminBuild(rep, viewBtn));
          acts.appendChild(viewBtn);
        }
        const dismissBtn = document.createElement("button");
        dismissBtn.type = "button";
        dismissBtn.className = "btn-outline";
        dismissBtn.textContent = "Dismiss";
        dismissBtn.addEventListener("click", () => adminAction({ action: "dismiss", report_id: rep.id }, "Report dismissed."));
        acts.appendChild(dismissBtn);

        if (rep.post_id != null) {
          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "btn-danger";
          removeBtn.textContent = "Remove Post";
          removeBtn.addEventListener("click", () => confirmRemoveReportedPost(rep, removeBtn, rep.id));
          acts.appendChild(removeBtn);
        }
        if (buildAuthor) {
          const authorBtn = document.createElement("button");
          authorBtn.type = "button";
          authorBtn.className = rep.post_build_author_banned ? "btn-outline" : "btn-danger";
          authorBtn.textContent = rep.post_build_author_banned ? "Unban Build Author" : "Ban Build Author";
          authorBtn.addEventListener("click", () => {
            if (rep.post_build_author_banned) {
              adminAction({ action: "unban_author", author_name: buildAuthor, post_id: rep.post_id, report_id: rep.id }, `Unbanned build author "${buildAuthor}".`);
            } else {
              adminAction({ action: "ban_author", author_name: buildAuthor, post_id: rep.post_id, report_id: rep.id }, `Banned build author "${buildAuthor}".`);
            }
          });
          acts.appendChild(authorBtn);
        }
        if (rep.post_author_id != null) {
          const userBtn = document.createElement("button");
          userBtn.type = "button";
          userBtn.className = rep.post_author_banned ? "btn-outline" : "btn-danger";
          userBtn.textContent = rep.post_author_banned ? "Unban User" : "Ban User";
          userBtn.addEventListener("click", () => {
            if (rep.post_author_banned) {
              adminAction({ action: "unban_user", target_user_id: rep.post_author_id, post_id: rep.post_id, report_id: rep.id }, "User unbanned.");
            } else {
              openBanUserModal({
                targetUserId: rep.post_author_id,
                username: rep.post_author_username,
                postId: rep.post_id,
                reportId: rep.id,
                opener: userBtn,
              });
            }
          });
          acts.appendChild(userBtn);
        }
        row.append(head, acts);
        adminReportsPane.appendChild(row);
      }
    }
    function renderAdminBans(bannedAuthors, bannedUsers) {
      if (!adminBansPane) return;
      adminBansPane.innerHTML = "";

      const authorHeading = document.createElement("p");
      authorHeading.className = "admin-section-title";
      authorHeading.textContent = `Banned Build Authors (${bannedAuthors.length})`;
      adminBansPane.appendChild(authorHeading);

      const banForm = document.createElement("form");
      banForm.className = "admin-ban-form";
      const authorInput = document.createElement("input");
      authorInput.type = "text";
      authorInput.className = "text-input";
      authorInput.placeholder = "staticshiftracing.com author name…";
      authorInput.maxLength = 80;
      const banBtn = document.createElement("button");
      banBtn.type = "submit";
      banBtn.className = "btn-danger";
      banBtn.textContent = "Ban Author";
      banForm.append(authorInput, banBtn);
      banForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = normalizeBuildAuthorName(authorInput.value);
        if (!name) {
          setAdminStatus("Enter a valid build author name to ban.", true);
          return;
        }
        adminAction({ action: "ban_author", author_name: name }, `Banned build author "${name}".`);
      });
      adminBansPane.appendChild(banForm);

      if (!bannedAuthors.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "No banned build authors.";
        adminBansPane.appendChild(empty);
      } else {
        for (const ba of bannedAuthors) {
          const row = document.createElement("div");
          row.className = "admin-item";
          const head = document.createElement("div");
          head.className = "admin-item-head";
          const info = document.createElement("div");
          const title = document.createElement("p");
          title.className = "admin-item-title";
          title.textContent = ba.author_name;
          const meta = document.createElement("p");
          meta.className = "admin-item-meta";
          meta.textContent = [
            ba.reason || "No reason provided",
            ba.banned_by_username ? `By: @${ba.banned_by_username}` : "",
            ba.banned_at ? formatDate(parseTimestampMs(ba.banned_at)) : "",
          ].filter(Boolean).join(" · ");
          info.append(title, meta);
          head.appendChild(info);

          const acts = document.createElement("div");
          acts.className = "admin-item-actions";
          const unbanBtn = document.createElement("button");
          unbanBtn.type = "button";
          unbanBtn.className = "btn-secondary";
          unbanBtn.textContent = "Unban Author";
          unbanBtn.addEventListener("click", () =>
            adminAction({ action: "unban_author", banned_author_id: ba.id, author_name: ba.author_name }, `Unbanned build author "${ba.author_name}".`)
          );
          acts.appendChild(unbanBtn);
          row.append(head, acts);
          adminBansPane.appendChild(row);
        }
      }

      const userHeading = document.createElement("p");
      userHeading.className = "admin-section-title";
      userHeading.textContent = `Banned Site Users (${bannedUsers.length})`;
      adminBansPane.appendChild(userHeading);

      if (!bannedUsers.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = "No banned site users.";
        adminBansPane.appendChild(empty);
      } else {
        for (const u of bannedUsers) {
          const row = document.createElement("div");
          row.className = "admin-item";
          const head = document.createElement("div");
          head.className = "admin-item-head";
          const info = document.createElement("div");
          const title = document.createElement("p");
          title.className = "admin-item-title";
          title.textContent = `@${u.username}`;
          const meta = document.createElement("p");
          meta.className = "admin-item-meta";
          const expiryLabel = u.ban_expires_at != null
            ? `Temporary · expires ${formatDateTime(parseTimestampMs(u.ban_expires_at))}`
            : "Permanent";
          meta.textContent = [
            expiryLabel,
            u.ban_reason ? `Reason: ${u.ban_reason}` : "",
            u.banned_at ? `Banned ${formatDate(parseTimestampMs(u.banned_at))}` : "",
          ].filter(Boolean).join(" · ");
          info.append(title, meta);
          head.appendChild(info);

          const acts = document.createElement("div");
          acts.className = "admin-item-actions";
          const unbanBtn = document.createElement("button");
          unbanBtn.type = "button";
          unbanBtn.className = "btn-secondary";
          unbanBtn.textContent = "Unban User";
          unbanBtn.addEventListener("click", () =>
            adminAction({ action: "unban_user", target_user_id: u.id }, `Unbanned @${u.username}.`)
          );
          acts.appendChild(unbanBtn);
          row.append(head, acts);
          adminBansPane.appendChild(row);
        }
      }
    }
    async function loadAdminData() {
      if (!isAdminUser()) return;
      setAdminStatus("Loading moderation queue…");
      try {
        const [reportsRes, bansRes] = await Promise.all([
          apiFetch("/api/admin/reports?status=all&limit=100"),
          apiFetch("/api/admin/bans"),
        ]);
        if (!reportsRes.ok) throw new Error(reportsRes.data.error || `Failed (${reportsRes.status})`);
        if (!bansRes.ok) throw new Error(bansRes.data.error || `Failed (${bansRes.status})`);
        const allReports = Array.isArray(reportsRes.data.reports) ? reportsRes.data.reports : [];
        const openReports = allReports.filter((r) => r.status === "open");
        const quarantinedMap = new Map();
        for (const r of allReports) {
          if (r.post_status === "quarantined" && !quarantinedMap.has(r.post_id)) {
            quarantinedMap.set(r.post_id, r);
          }
        }
        renderAdminQuarantine([...quarantinedMap.values()]);
        renderAdminReports(openReports);
        renderAdminBans(
          Array.isArray(bansRes.data.banned_authors) ? bansRes.data.banned_authors : [],
          Array.isArray(bansRes.data.banned_users) ? bansRes.data.banned_users : []
        );
        await loadAdminLinkUpdates();
        setAdminStatus("");
      } catch (err) {
        setAdminStatus(err.message || "Could not load admin queue.", true);
      }
    }
    function openAdminModal() {
      if (!isAdminUser()) {
        showToast("Admin access required.", null, null, 3500, true);
        return;
      }
      closeMenu();
      setAdminTab("quarantine");
      openDialog(adminModal, adminCloseBtn);
      loadAdminData();
    }
    function closeAdminModal() {
      closeDialog(adminModal);
    }

    /* Wiring */
    dialogClosers.set(modal, closeModal);
    dialogClosers.set(confirmModal, closeDeleteConfirm);
    dialogClosers.set(addModal, closeAddModal);
    dialogClosers.set(editModal, closeEditModal);
    dialogClosers.set(tagFilterModal, closeTagFilterModal);
    dialogClosers.set(ioModal, closeIoModal);
    dialogClosers.set(authModal, closeAuthModal);
    dialogClosers.set(reportModal, closeReportModal);
    dialogClosers.set(adminModal, closeAdminModal);
    if (banModal) dialogClosers.set(banModal, closeBanModal);
    if (banCloseBtn) banCloseBtn.addEventListener("click", closeBanModal);
    if (banCancelBtn) banCancelBtn.addEventListener("click", closeBanModal);
    if (banModal) banModal.addEventListener("click", (e) => { if (e.target === banModal) closeBanModal(); });
    if (banDurationSelect) {
      banDurationSelect.addEventListener("change", () => {
        if (banCustomHoursWrap) {
          banCustomHoursWrap.hidden = banDurationSelect.value !== "custom";
        }
      });
    }
    if (banForm) {
      banForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!banTargetContext) return;
        const durationChoice = banDurationSelect ? banDurationSelect.value : "24";
        let banDurationHours = 0;
        if (durationChoice === "custom") {
          const parsed = Number(banCustomHoursInput ? banCustomHoursInput.value : "");
          if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 87600) {
            setBanStatus("Enter a valid duration between 1 and 87600 hours.", true);
            return;
          }
          banDurationHours = parsed;
        } else {
          banDurationHours = Number(durationChoice) || 0;
        }
        const notes = banReasonInput ? banReasonInput.value.trim().slice(0, 500) : "";
        const payload = {
          action: "ban_user",
          target_user_id: banTargetContext.targetUserId,
          post_id: banTargetContext.postId ?? null,
          report_id: banTargetContext.reportId ?? null,
          ban_duration_hours: banDurationHours,
        };
        if (notes) payload.notes = notes;
        const label = banDurationHours > 0
          ? `Suspended @${banTargetContext.username} for ${banDurationHours}h.`
          : `Permanently banned @${banTargetContext.username}.`;
        setBanStatus("Applying ban…");
        if (banSubmitBtn) banSubmitBtn.disabled = true;
        try {
          await adminAction(payload, label);
          closeBanModal();
        } finally {
          if (banSubmitBtn) banSubmitBtn.disabled = false;
        }
      });
    }

    accountBtn.addEventListener("click", () => openAuthModal());
    authCloseBtn.addEventListener("click", closeAuthModal);
    authModal.addEventListener("click", (e) => { if (e.target === authModal) closeAuthModal(); });
    authTabLogin.addEventListener("click", () => setAuthMode("login"));
    authTabRegister.addEventListener("click", () => setAuthMode("register"));
    if (authForgotBtn) authForgotBtn.addEventListener("click", () => setAuthMode("forgot"));
    if (resetRequestBackBtn) resetRequestBackBtn.addEventListener("click", () => setAuthMode("login"));
    if (resetConfirmBackBtn) resetConfirmBackBtn.addEventListener("click", () => setAuthMode("forgot"));
    if (authProfileBtn) authProfileBtn.addEventListener("click", () => { closeAuthModal(); openProfileView(); });
    if (authAdminBtn) authAdminBtn.addEventListener("click", () => { closeAuthModal(); openAdminModal(); });

    const normalizeCodeField = (inputEl) => {
      if (!inputEl) return;
      inputEl.addEventListener("input", () => {
        const cleaned = inputEl.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 4);
        if (inputEl.value !== cleaned) inputEl.value = cleaned;
      });
    };
    normalizeCodeField(resetCodeInput);
    normalizeCodeField(profileEmailCodeInput);

    authForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = authUsername.value.trim();
      const password = authPassword.value;
      const email = authMode === "register" && authEmail ? authEmail.value.trim() : "";
      if (!username || !password) {
        setAuthStatus("Enter username and password.", true);
        return;
      }
      if (authMode === "register") {
        const usernameError = validateUsernameLocal(username);
        if (usernameError) {
          setAuthStatus(usernameError, true);
          return;
        }
      }
      setAuthStatus(authMode === "register" ? "Creating account…" : "Signing in…");
      authSubmitBtn.disabled = true;
      try {
        const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
        const payload = authMode === "register" ? { username, password, ...(email ? { email } : {}) } : { username, password };
        const { ok, status, data } = await apiFetch(endpoint, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (!ok) {
          throw new Error(data.error || `Authentication failed (${status})`);
        }
        if (typeof data.email_configured === "boolean") emailConfigured = data.email_configured;
        if (data.token) setAuthToken(data.token);
        currentUser = data.user || { username, role: data.role || "user" };
        if (typeof setUnreadNotificationCount === "function") {
          setUnreadNotificationCount(data.unread_notifications ?? 0);
        }
        updateAuthUi();
        authPassword.value = "";
        if (authEmail) authEmail.value = "";
        closeAuthModal();
        showToast(`Signed in as ${currentUser.username}.`);
        await loadPostsFromApi();
      } catch (err) {
        setAuthStatus(err.message || "Could not sign in.", true);
      } finally {
        authSubmitBtn.disabled = false;
      }
    });

    if (authResetRequestForm) {
      authResetRequestForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = resetEmailInput ? resetEmailInput.value.trim() : "";
        if (!email) {
          setResetRequestStatus("Enter your recovery email address.", true);
          return;
        }
        setResetRequestStatus("Sending 4-character reset code…");
        if (resetRequestSubmitBtn) resetRequestSubmitBtn.disabled = true;
        try {
          const { ok, status, data } = await apiFetch("/api/auth/forgot", {
            method: "POST",
            body: JSON.stringify({ email }),
          });
          if (data && typeof data.email_configured === "boolean") emailConfigured = data.email_configured;
          if (!ok) {
            throw new Error(data.error || `Could not send code (${status})`);
          }
          pendingResetEmail = email;
          setAuthMode("reset");
          if (resetCodeInput) resetCodeInput.value = "";
          if (resetNewPasswordInput) resetNewPasswordInput.value = "";
          setResetConfirmStatus(data.message || "Check your email for your username and 4-character code.");
        } catch (err) {
          setResetRequestStatus(err.message || "Could not send reset code.", true);
        } finally {
          if (resetRequestSubmitBtn) resetRequestSubmitBtn.disabled = false;
        }
      });
    }

    if (authResetConfirmForm) {
      authResetConfirmForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = pendingResetEmail || (resetEmailInput ? resetEmailInput.value.trim() : "");
        const code = resetCodeInput ? resetCodeInput.value.trim().toUpperCase() : "";
        const newPassword = resetNewPasswordInput ? resetNewPasswordInput.value : "";
        if (!email) {
          setResetConfirmStatus("Go back and enter your recovery email.", true);
          return;
        }
        if (code.length !== 4) {
          setResetConfirmStatus("Enter the 4-character uppercase code.", true);
          return;
        }
        if (newPassword.length < 8) {
          setResetConfirmStatus("New password must be at least 8 characters.", true);
          return;
        }
        setResetConfirmStatus("Resetting password…");
        if (resetConfirmSubmitBtn) resetConfirmSubmitBtn.disabled = true;
        try {
          const { ok, status, data } = await apiFetch("/api/auth/reset", {
            method: "POST",
            body: JSON.stringify({ email, code, new_password: newPassword }),
          });
          if (!ok) {
            throw new Error(data.error || `Could not reset password (${status})`);
          }
          pendingResetEmail = "";
          if (resetCodeInput) resetCodeInput.value = "";
          if (resetNewPasswordInput) resetNewPasswordInput.value = "";
          setAuthMode("login");
          if (data.username && authUsername) authUsername.value = data.username;
          setAuthStatus(data.message || "Password reset. You can now sign in.");
          showToast(data.username ? `Password reset for @${data.username}.` : "Password reset successfully.");
        } catch (err) {
          setResetConfirmStatus(err.message || "Could not reset password.", true);
        } finally {
          if (resetConfirmSubmitBtn) resetConfirmSubmitBtn.disabled = false;
        }
      });
    }

    if (profileEmailForm) {
      profileEmailForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = profileEmailInput ? profileEmailInput.value.trim() : "";
        if (!email) {
          setProfileEmailMsg("Enter an email address first.", true);
          return;
        }
        setProfileEmailMsg("Sending 4-character verification code…");
        if (profileEmailSendBtn) profileEmailSendBtn.disabled = true;
        try {
          const { ok, status, data } = await apiFetch("/api/auth/email/request-code", {
            method: "POST",
            body: JSON.stringify({ email }),
          });
          if (data && typeof data.email_configured === "boolean") emailConfigured = data.email_configured;
          if (!ok) {
            throw new Error(data.error || `Could not send verification code (${status})`);
          }
          pendingVerifyEmail = email;
          if (profileEmailCodeInput) profileEmailCodeInput.value = "";
          renderProfileEmailCard();
          setProfileEmailMsg(data.message || `Code sent to ${email}. Enter it below to verify.`);
        } catch (err) {
          setProfileEmailMsg(err.message || "Could not send verification code.", true);
        } finally {
          if (profileEmailSendBtn) profileEmailSendBtn.disabled = false;
        }
      });
    }

    if (profileEmailVerifyForm) {
      profileEmailVerifyForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = pendingVerifyEmail || (profileEmailInput ? profileEmailInput.value.trim() : "");
        const code = profileEmailCodeInput ? profileEmailCodeInput.value.trim().toUpperCase() : "";
        if (!email || code.length !== 4) {
          setProfileEmailMsg("Enter the 4-character verification code.", true);
          return;
        }
        setProfileEmailMsg("Verifying code…");
        if (profileEmailVerifyBtn) profileEmailVerifyBtn.disabled = true;
        try {
          const { ok, status, data } = await apiFetch("/api/auth/email/verify", {
            method: "POST",
            body: JSON.stringify({ email, code }),
          });
          if (!ok) {
            throw new Error(data.error || `Verification failed (${status})`);
          }
          if (data.user) currentUser = data.user;
          pendingVerifyEmail = "";
          if (profileEmailInput) profileEmailInput.value = "";
          if (profileEmailCodeInput) profileEmailCodeInput.value = "";
          updateAuthUi();
          renderProfileEmailCard();
          setProfileEmailMsg(data.message || "Recovery email verified and saved.");
          showToast("Recovery email verified.");
        } catch (err) {
          setProfileEmailMsg(err.message || "Could not verify code.", true);
        } finally {
          if (profileEmailVerifyBtn) profileEmailVerifyBtn.disabled = false;
        }
      });
    }

    if (profileEmailRemoveBtn) {
      profileEmailRemoveBtn.addEventListener("click", async () => {
        if (!currentUser || !currentUser.email) return;
        profileEmailRemoveBtn.disabled = true;
        setProfileEmailMsg("Removing recovery email…");
        try {
          const { ok, status, data } = await apiFetch("/api/auth/email", { method: "DELETE" });
          if (!ok) {
            throw new Error(data.error || `Could not remove email (${status})`);
          }
          if (data.user) currentUser = data.user;
          pendingVerifyEmail = "";
          if (profileEmailCodeInput) profileEmailCodeInput.value = "";
          updateAuthUi();
          renderProfileEmailCard();
          setProfileEmailMsg("Recovery email removed.");
          showToast("Recovery email removed.");
        } catch (err) {
          setProfileEmailMsg(err.message || "Could not remove email.", true);
        } finally {
          profileEmailRemoveBtn.disabled = false;
        }
      });
    }

    if (profileSearchBtn) {
      profileSearchBtn.addEventListener("click", () => {
        const target = activeProfileUser || (activeProfileIsSelf ? currentUser : null);
        if (!target || !target.username) return;
        const uname = target.username;
        searchQuery = `@${uname}`.toLowerCase();
        if (searchInput) searchInput.value = `@${uname}`;
        activeTagFilter = "";
        renderTagFilterBar();
        favOnly = false;
        favFilterBtn.classList.remove("active");
        favFilterBtn.setAttribute("aria-pressed", "false");
        closeProfileView();
        loadPostsFromApi(1);
        window.scrollTo({ top: 0, behavior: "auto" });
      });
    }

    async function performLogout() {
      try { await apiFetch("/api/auth/logout", { method: "POST" }); } catch {}
      setAuthToken("");
      currentUser = null;
      pendingVerifyEmail = "";
      updateAuthUi();
      closeAuthModal();
      showToast("Signed out.");
      loadPostsFromApi();
    }
    logoutBtn.addEventListener("click", performLogout);
    if (profileBackBtn) profileBackBtn.addEventListener("click", closeProfileView);
    if (profileAddBtn) profileAddBtn.addEventListener("click", openAddModal);
    if (profileAdminBtn) profileAdminBtn.addEventListener("click", openAdminModal);
    if (profileLogoutBtn) profileLogoutBtn.addEventListener("click", performLogout);

    function selectFeedSort(mode) {
      sortMode = mode;
      currentPage = 1;
      try { localStorage.setItem(SORT_KEY, sortMode); } catch {}
      if (viewMode === "profile") {
        closeProfileView();
      } else {
        syncFeedTabs();
        animateViewEnter(buildsGrid);
      }
      loadPostsFromApi(1);
    }
    if (feedTabNew) feedTabNew.addEventListener("click", () => selectFeedSort("newest"));
    if (feedTabPopular) feedTabPopular.addEventListener("click", () => selectFeedSort("popular"));
    if (feedTabRandom) feedTabRandom.addEventListener("click", () => selectFeedSort("random"));
    if (feedTabProfile) feedTabProfile.addEventListener("click", openProfileView);

    if (pagePrevBtn) {
      pagePrevBtn.addEventListener("click", () => {
        if (currentPage <= 1) return;
        loadPostsFromApi(currentPage - 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    if (pageNextBtn) {
      pageNextBtn.addEventListener("click", () => {
        if (sortMode === "random") {
          loadPostsFromApi(1);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (currentPage >= totalPages && !hasMoreBuilds) return;
        loadPostsFromApi(currentPage + 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    reportCloseBtn.addEventListener("click", closeReportModal);
    reportCancelBtn.addEventListener("click", closeReportModal);
    reportModal.addEventListener("click", (e) => { if (e.target === reportModal) closeReportModal(); });
    reportForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!reportingBuildId) return;
      setReportStatus("Submitting report…");
      reportSubmitBtn.disabled = true;
      try {
        const { ok, status, data } = await apiFetch("/api/reports", {
          method: "POST",
          body: JSON.stringify({
            post_id: reportingBuildId,
            postId: reportingBuildId,
            reason: reportReason.value,
            details: reportDetails.value.trim(),
          }),
        });
        if (status === 401) {
          closeReportModal();
          showToast("Sign in to submit a report.");
          openAuthModal();
          return;
        }
        if (!ok) throw new Error(data.error || `Report failed (${status})`);
        closeReportModal();
        showToast("Report submitted. Thank you.");
      } catch (err) {
        setReportStatus(err.message || "Could not submit report.", true);
      } finally {
        reportSubmitBtn.disabled = false;
      }
    });

    adminCloseBtn.addEventListener("click", closeAdminModal);
    adminModal.addEventListener("click", (e) => { if (e.target === adminModal) closeAdminModal(); });
    adminTabQuarantine.addEventListener("click", () => setAdminTab("quarantine"));
    adminTabReports.addEventListener("click", () => setAdminTab("reports"));
    if (adminTabBans) adminTabBans.addEventListener("click", () => setAdminTab("bans"));
    if (adminTabLinkUpdates) adminTabLinkUpdates.addEventListener("click", () => {
      setAdminTab("link_updates");
      loadAdminLinkUpdates();
    });
    adminRefreshBtn.addEventListener("click", loadAdminData);
    if (menuAdmin) menuAdmin.addEventListener("click", openAdminModal);

    addBuildBtn.addEventListener("click", openAddModal);

    menuRandom.addEventListener("click", () => {
      closeMenu();
      if (!builds.length) { showToast("No builds available yet."); return; }
      const pick = builds[Math.floor(Math.random() * builds.length)];
      markOpened(pick.id);
      openInSsrApp(pick.url);
    });
    menuIO.addEventListener("click", openIoModal);

    if (!["newest", "popular", "random"].includes(sortMode)) sortMode = "newest";

    if (ioCarSelect) {
      for (const car of CAR_TAGS) {
        const opt = document.createElement("option");
        opt.value = car;
        opt.textContent = car;
        ioCarSelect.appendChild(opt);
      }
    }

    let lastSearchedQuery = "";
    searchInput.addEventListener("input", () => {
      const nextQuery = searchInput.value.trim().toLowerCase();
      searchQuery = nextQuery;
      if (activeTagFilter) { activeTagFilter = ""; renderTagFilterBar(); }
      if (viewMode === "profile") closeProfileView();
      else renderBuilds();
      clearTimeout(searchDebounceTimer);
      if (!nextQuery) {
        lastSearchedQuery = "";
        return;
      }
      if (nextQuery === lastSearchedQuery) return;
      searchDebounceTimer = setTimeout(() => {
        const current = searchInput.value.trim().toLowerCase();
        if (!current || current === lastSearchedQuery) return;
        lastSearchedQuery = current;
        if (viewMode === "feed") loadPostsFromApi(1);
      }, 380);
    });
    if (tagFilterClearBtn) tagFilterClearBtn.addEventListener("click", clearAllFilters);

    favFilterBtn.addEventListener("click", () => {
      favOnly = !favOnly;
      favFilterBtn.classList.toggle("active", favOnly);
      favFilterBtn.setAttribute("aria-pressed", favOnly ? "true" : "false");
      renderBuilds();
    });

    tagsFilterBtn.addEventListener("click", openTagFilterModal);
    if (feedRefreshBtn) {
      feedRefreshBtn.addEventListener("click", async () => {
        if (feedRefreshBtn.disabled) return;
        feedRefreshBtn.disabled = true;
        feedRefreshBtn.classList.add("is-spinning");
        try {
          await loadPostsFromApi(currentPage);
          showToast(buildsLoadError ? "Could not refresh feed." : "Feed refreshed.", null, null, 2200, !!buildsLoadError);
        } finally {
          feedRefreshBtn.classList.remove("is-spinning");
          feedRefreshBtn.disabled = false;
        }
      });
    }
    tagFilterCloseBtn.addEventListener("click", closeTagFilterModal);
    tagFilterModal.addEventListener("click", (e) => { if (e.target === tagFilterModal) closeTagFilterModal(); });
    if (tagSearchInput) {
      tagSearchInput.addEventListener("input", () => {
        tagFilterQuery = tagSearchInput.value;
        renderTagBrowser();
      });
    }
    modalCloseBtn.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    modalOpenAppBtn.addEventListener("click", () => {
      if (!activeBuildId) return;
      const build = markOpened(activeBuildId);
      if (build) openInSsrApp(build.url);
    });
    const copyActiveBuildLink = async () => {
      const build = activeBuildId ? findBuild(activeBuildId) : null;
      if (!build) return;
      const ok = await copyToClipboard(build.url);
      showToast(ok ? "Link copied." : "Unable to copy.");
    };
    modalCopyBtn.addEventListener("click", copyActiveBuildLink);
    modalLikeBtn.addEventListener("click", () => {
      if (activeBuildId) toggleLike(activeBuildId);
    });
    modalReportBtn.addEventListener("click", () => {
      if (activeBuildId) openReportModal(activeBuildId);
    });
    modalUrlChip.addEventListener("click", copyActiveBuildLink);
    modalUrlChip.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); copyActiveBuildLink(); }
    });
    modalEditBtn.addEventListener("click", () => {
      if (activeBuildId) openEditModal(activeBuildId);
    });
    if (modalRefreshBtn) {
      modalRefreshBtn.addEventListener("click", refreshActiveBuild);
    }
    modalFavBtn.addEventListener("click", () => {
      if (!activeBuildId) return;
      toggleFavorite(activeBuildId, false);
    });
    modalDeleteBtn.addEventListener("click", openDeleteConfirm);
    if (adminDeleteModal) {
      dialogClosers.set(adminDeleteModal, closeAdminDeleteModal);
      adminDeleteModal.addEventListener("click", (e) => {
        if (e.target === adminDeleteModal) closeAdminDeleteModal();
      });
    }
    if (adminDeleteCloseBtn) adminDeleteCloseBtn.addEventListener("click", closeAdminDeleteModal);
    if (adminDeleteCancelBtn) adminDeleteCancelBtn.addEventListener("click", closeAdminDeleteModal);
    if (adminDeleteOnlyBtn) adminDeleteOnlyBtn.addEventListener("click", () => runAdminDelete(false));
    if (adminDeleteRestrictBtn) adminDeleteRestrictBtn.addEventListener("click", () => runAdminDelete(true));

    if (modalAdminBtn && modalAdminMenu) {
      modalAdminBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!isAdminUser()) return;
        const willOpen = modalAdminMenu.hidden;
        modalAdminMenu.hidden = !willOpen;
        modalAdminBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      });
      document.addEventListener("click", (e) => {
        if (!modalAdminMenu.hidden && modalAdminWrap && !modalAdminWrap.contains(e.target)) {
          closeAdminPostMenu();
        }
      });
    }
    if (modalAdminEditBtn) {
      modalAdminEditBtn.addEventListener("click", () => {
        closeAdminPostMenu();
        if (isAdminUser() && activeBuildId) openEditModal(activeBuildId);
      });
    }
    if (modalAdminDeleteBtn) {
      modalAdminDeleteBtn.addEventListener("click", () => {
        closeAdminPostMenu();
        if (isAdminUser() && activeBuildId) openAdminDeleteModal();
      });
    }
    if (modalAdminBanBtn) {
      modalAdminBanBtn.addEventListener("click", () => {
        closeAdminPostMenu();
        const build = activeBuildId ? findBuild(activeBuildId) : activeBuild;
        if (!isAdminUser() || !build || build.userId == null) return;
        if (Number(build.userId) === Number(currentUser.id)) {
          showToast("You cannot ban your own account.", null, null, 3500, true);
          return;
        }
        openBanUserModal({
          targetUserId: build.userId,
          username: build.username || build.author || `user #${build.userId}`,
          postId: build.id,
          opener: modalAdminBtn,
        });
      });
    }
    if (modalAdminRefreshBtn) {
      modalAdminRefreshBtn.addEventListener("click", () => {
        closeAdminPostMenu();
        if (isAdminUser()) refreshActiveBuild();
      });
    }
    confirmCancelBtn.addEventListener("click", closeDeleteConfirm);
    confirmModal.addEventListener("click", (e) => { if (e.target === confirmModal) closeDeleteConfirm(); });
    confirmOkBtn.addEventListener("click", () => {
      const action = confirmAction;
      if (action) action();
      closeDeleteConfirm();
    });

    addCloseBtn.addEventListener("click", closeAddModal);
    addModal.addEventListener("click", (e) => { if (e.target === addModal) closeAddModal(); });

    editCloseBtn.addEventListener("click", closeEditModal);
    editModal.addEventListener("click", (e) => { if (e.target === editModal) closeEditModal(); });
    editForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const build = editingBuildId ? findBuild(editingBuildId) : null;
      if (!build) { closeEditModal(); return; }
      const nextNotes = editNotesInput.value.trim();
      const notesError = validateNotesLocal(nextNotes);
      if (notesError) {
        if (editStatus) {
          editStatus.textContent = notesError;
          editStatus.classList.add("error");
        }
        showToast(notesError, null, null, 4000, true);
        return;
      }
      if (editStatus) {
        editStatus.textContent = "";
        editStatus.classList.remove("error");
      }
      const nextTags = sanitizeTags([...editSelectedTags]);
      const rawNewUrl = editNewUrlInput ? editNewUrlInput.value.trim() : "";
      let requestedNewUrl = "";
      if (rawNewUrl) {
        const parsedNew = parseStrictBuildUrl(rawNewUrl);
        if (!parsedNew) {
          const msg = "Only staticshiftracing.com/b/####/ links are allowed.";
          if (editStatus) {
            editStatus.textContent = msg;
            editStatus.classList.add("error");
          }
          showToast(msg, null, null, 4000, true);
          return;
        }
        if (parseStrictBuildUrl(build.url) !== parsedNew) {
          requestedNewUrl = parsedNew;
        }
      }

      const patchBody = { notes: nextNotes, tags: nextTags };
      if (editAdminNoteWrap && !editAdminNoteWrap.hidden && editAdminNoteInput) {
        const note = editAdminNoteInput.value.trim().slice(0, 500);
        if (note) patchBody.admin_note = note;
      }

      try {
        const { ok, status, data } = await apiFetch(`/api/posts/${encodeURIComponent(build.id)}`, {
          method: "PATCH",
          body: JSON.stringify(patchBody),
        });
        if (status === 401) {
          showToast("Sign in to edit builds.");
          openAuthModal();
          return;
        }
        if (!ok) {
          showToast((data && data.error) || "Could not save changes.", null, null, 4000, true);
          return;
        }
        if (data && data.post) {
          const updated = normalizeBuild(data.post, 0);
          if (updated) Object.assign(build, updated);
        } else {
          build.title = titleFromAuthor(build.author);
          build.notes = nextNotes;
          build.tags = nextTags;
        }
      } catch {
        showToast("Could not reach the server to save changes.", null, null, 4000, true);
        return;
      }

      let linkUpdateMsg = "";
      if (requestedNewUrl) {
        try {
          const { ok, data } = await apiFetch(
            `/api/posts/${encodeURIComponent(build.id)}/link-update`,
            {
              method: "POST",
              body: JSON.stringify({ url: requestedNewUrl }),
            }
          );
          if (!ok) {
            const msg = (data && data.error) || "Could not submit link update request.";
            if (editStatus) {
              editStatus.textContent = msg;
              editStatus.classList.add("error");
            }
            showToast(msg, null, null, 5000, true);
            renderBuilds();
            if (activeBuildId === build.id) renderDetail(build);
            return;
          }
          linkUpdateMsg = " Link update sent for admin approval (likes & saves preserved).";
        } catch {
          showToast("Changes saved, but could not submit link update request.", null, null, 5000, true);
          renderBuilds();
          if (activeBuildId === build.id) renderDetail(build);
          closeEditModal();
          return;
        }
      }

      renderBuilds();
      if (activeBuildId === build.id) renderDetail(build);
      closeEditModal();
      showToast(`Changes saved.${linkUpdateMsg}`, null, null, requestedNewUrl ? 5000 : 3000);
    });

    ioCloseBtn.addEventListener("click", closeIoModal);
    ioModal.addEventListener("click", (e) => { if (e.target === ioModal) closeIoModal(); });

    /* Add build (step 1: preview, step 2: confirm & post) */
    if (addPreviewImg) {
      addPreviewImg.addEventListener("error", () => {
        addPreviewImg.hidden = true;
        if (addPreviewFallback) addPreviewFallback.hidden = false;
      });
      addPreviewImg.addEventListener("load", () => {
        if (addPreviewImg.getAttribute("src")) {
          addPreviewImg.hidden = false;
          if (addPreviewFallback) addPreviewFallback.hidden = true;
        }
      });
    }

    if (addPreviewBackBtn) {
      addPreviewBackBtn.addEventListener("click", () => {
        if (addConfirmBusy) return;
        if (addPreviewBox) addPreviewBox.hidden = true;
        if (buildForm) buildForm.hidden = false;
        setAddPreviewStatus("");
        setAddStatus("");
        if (buildUrlInput) buildUrlInput.focus();
      });
    }

    buildForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (addPreviewBusy || addConfirmBusy) return;
      if (!currentUser) {
        setAddStatus("Sign in to publish builds.", true);
        showToast("Sign in to publish builds.");
        openAuthModal();
        return;
      }
      const cleanUrl = parseStrictBuildUrl(buildUrlInput.value);
      if (!cleanUrl) {
        setAddStatus("Only staticshiftracing.com/b/####/ links are allowed.", true);
        return;
      }
      const selectedTags = sanitizeTags([...addSelectedTags]);
      if (!hasCarTag(selectedTags)) {
        const msg = "Please select a Car category tag before submitting this build.";
        setAddStatus(msg, true);
        showToast(msg, null, null, 4000, true);
        return;
      }
      if (builds.some((b) => parseStrictBuildUrl(b.url) === cleanUrl)) {
        setAddStatus("That build has already been posted.", true);
        return;
      }

      addPreviewBusy = true;
      if (addPreviewBtn) {
        addPreviewBtn.disabled = true;
        const span = addPreviewBtn.querySelector("span");
        if (span) span.textContent = "Loading preview…";
      }
      setAddStatus("Fetching build preview…");

      try {
        const { ok, status, data } = await apiFetch(
          `${WORKER_SCRAPE_BASE}?url=${encodeURIComponent(cleanUrl)}`
        );
        if (status === 401) {
          setAddStatus("Sign in to publish builds.", true);
          showToast("Sign in to publish builds.");
          openAuthModal();
          return;
        }
        if (!ok || !data) {
          const msg = (data && data.error) || `Could not load build preview (${status}).`;
          setAddStatus(msg, true);
          showToast(msg, null, null, 5000, true);
          return;
        }

        const previewImage = String(data.imageUrl || data.image_url || "").trim();
        const previewTitle = String(data.title || "Shared Build").trim() || "Shared Build";
        const previewAuthor = String(data.author || "").trim();

        pendingAddBuild = {
          url: cleanUrl,
          tags: selectedTags,
          title: previewTitle,
          author_name: previewAuthor,
          image_url: previewImage,
        };

        if (addPreviewTitle) addPreviewTitle.textContent = previewTitle;
        if (addPreviewAuthor) {
          addPreviewAuthor.textContent = previewAuthor ? `by ${previewAuthor}` : "";
          addPreviewAuthor.hidden = !previewAuthor;
        }
        if (addPreviewUrl) addPreviewUrl.textContent = cleanUrl;
        if (addPreviewTags) {
          addPreviewTags.innerHTML = "";
          for (const tag of selectedTags) {
            const chip = document.createElement("span");
            chip.className = "tag-chip";
            chip.textContent = tag;
            addPreviewTags.appendChild(chip);
          }
        }
        if (addPreviewImg && addPreviewFallback) {
          if (previewImage) {
            addPreviewFallback.hidden = true;
            addPreviewImg.hidden = false;
            addPreviewImg.src = previewImage;
          } else {
            addPreviewImg.removeAttribute("src");
            addPreviewImg.hidden = true;
            addPreviewFallback.hidden = false;
          }
        }

        setAddStatus("");
        setAddPreviewStatus("");
        if (buildForm) buildForm.hidden = true;
        if (addPreviewBox) addPreviewBox.hidden = false;
        if (addConfirmPostBtn) addConfirmPostBtn.focus();
      } catch {
        setAddStatus("Could not reach the server. Please try again.", true);
        showToast("Could not reach the server. Please try again.", null, null, 4000, true);
      } finally {
        addPreviewBusy = false;
        if (addPreviewBtn) {
          addPreviewBtn.disabled = false;
          const span = addPreviewBtn.querySelector("span");
          if (span) span.textContent = "Preview Build";
        }
      }
    });

    if (addConfirmPostBtn) {
      addConfirmPostBtn.addEventListener("click", async () => {
        if (addConfirmBusy || !pendingAddBuild) return;
        if (!currentUser) {
          setAddPreviewStatus("Sign in to publish builds.", true);
          showToast("Sign in to publish builds.");
          openAuthModal();
          return;
        }

        addConfirmBusy = true;
        addConfirmPostBtn.disabled = true;
        if (addPreviewBackBtn) addPreviewBackBtn.disabled = true;
        const span = addConfirmPostBtn.querySelector("span");
        if (span) span.textContent = "Posting…";
        setAddPreviewStatus("Publishing build…");

        let createdTitle = pendingAddBuild.title || "build";
        try {
          const { ok, status, data } = await apiFetch("/api/posts", {
            method: "POST",
            body: JSON.stringify({
              url: pendingAddBuild.url,
              tags: pendingAddBuild.tags,
              title: pendingAddBuild.title,
              author_name: pendingAddBuild.author_name,
              image_url: pendingAddBuild.image_url,
              notes: "",
            }),
          });
          if (status === 401) {
            setAddPreviewStatus("Sign in to publish builds.", true);
            showToast("Sign in to publish builds.");
            openAuthModal();
            return;
          }
          if (!ok) {
            const msg = (data && data.error) || `Could not publish build (${status}).`;
            setAddPreviewStatus(msg, true);
            showToast(msg, null, null, 5000, true);
            return;
          }
          if (data && data.post) {
            const created = normalizeBuild(data.post, 0);
            if (created) createdTitle = created.title;
          }
        } catch {
          setAddPreviewStatus("Could not reach the server. Please try again.", true);
          showToast("Could not reach the server. Please try again.", null, null, 4000, true);
          return;
        } finally {
          addConfirmBusy = false;
          if (addConfirmPostBtn) addConfirmPostBtn.disabled = false;
          if (addPreviewBackBtn) addPreviewBackBtn.disabled = false;
          if (span) span.textContent = "Confirm & Post";
        }

        await loadPostsFromApi(1);
        if (viewMode === "profile") loadProfilePosts();

        setAddPreviewStatus(`Added "${createdTitle}".`);
        showToast(`Added "${createdTitle}".`);
        buildUrlInput.value = "";
        addSelectedTags = new Set();
        pendingAddBuild = null;
        setTimeout(closeAddModal, 700);
      });
    }

    /* Export / download / upload */
    exportBtn.addEventListener("click", async () => {
      const payload = builds.map((b) => b.url).join("\n");
      ioTextarea.value = payload;
      if (!builds.length) { setIoStatus("No builds to export.", true); return; }
      const ok = await copyToClipboard(payload);
      setIoStatus(
        ok
          ? `Exported ${builds.length} link${builds.length === 1 ? "" : "s"} and copied to clipboard.`
          : `Exported ${builds.length} link${builds.length === 1 ? "" : "s"} to the box above.`
      );
    });

    downloadBtn.addEventListener("click", () => {
      if (!builds.length) { setIoStatus("No builds to back up.", true); return; }
      try {
        const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), builds }, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const date = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `ssr-builds-${date}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setIoStatus(`Downloaded backup with ${builds.length} build${builds.length === 1 ? "" : "s"}.`);
      } catch (err) {
        setIoStatus("Could not create the backup file.", true);
      }
    });

    uploadBtn.addEventListener("click", () => {
      if (importing) return;
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        ioTextarea.value = String(reader.result || "");
        setIoStatus(`Loaded "${file.name}". Press Import Links to add them.`);
      };
      reader.onerror = () => setIoStatus("Could not read that file.", true);
      reader.readAsText(file);
    });

    importBtn.addEventListener("click", () => importLinks(ioTextarea.value));

    /* Keyboard shortcuts */
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const top = dialogStack[dialogStack.length - 1];
        if (top) {
          const close = dialogClosers.get(top.el);
          if (close) close();
          return;
        }
        if (menuBackdrop.classList.contains("open")) { closeMenu(); menuBtn.focus(); return; }
        if (typeof isNotifPanelOpen === "function" && isNotifPanelOpen()) { closeNotifPanel(); if (notifBtn) notifBtn.focus(); return; }
        return;
      }
      if (e.key === "Tab" && dialogStack.length) {
        const topEl = dialogStack[dialogStack.length - 1].el;
        const items = focusableIn(topEl);
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!topEl.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
        if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); return; }
        if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); return; }
      }
      const tag = (e.target && e.target.tagName) || "";
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || e.ctrlKey || e.metaKey || e.altKey) return;
      const anyModalOpen = modal.classList.contains("open") || addModal.classList.contains("open")
        || editModal.classList.contains("open") || ioModal.classList.contains("open")
        || tagFilterModal.classList.contains("open") || authModal.classList.contains("open")
        || reportModal.classList.contains("open") || adminModal.classList.contains("open")
        || (banModal && banModal.classList.contains("open"));
      if (anyModalOpen) return;
      if (e.key === "/") {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        openAddModal();
      }
    });

    /* Polling pause/resume when tab visibility changes */
    const activePollers = new Set();
    function registerPollingTask(fn, intervalMs) {
      let timerId = null;
      const start = () => {
        if (timerId !== null || document.hidden) return;
        timerId = setInterval(() => {
          if (!document.hidden) fn();
        }, intervalMs);
      };
      const stop = () => {
        if (timerId !== null) {
          clearInterval(timerId);
          timerId = null;
        }
      };
      const entry = { start, stop };
      activePollers.add(entry);
      start();
      return () => {
        stop();
        activePollers.delete(entry);
      };
    }
    document.addEventListener("visibilitychange", () => {
      activePollers.forEach((p) => {
        if (document.hidden) p.stop();
        else p.start();
      });
    });

    /* Global form submit lock (isSubmitting) with short post-submit cooldown */
    const SUBMIT_COOLDOWN_MS = 800;
    document.addEventListener("submit", (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.dataset.isSubmitting === "true") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      form.dataset.isSubmitting = "true";
      const submitControls = Array.from(form.querySelectorAll('button[type="submit"], input[type="submit"], button:not([type])'));
      submitControls.forEach((btn) => { btn.disabled = true; });
      setTimeout(() => {
        form.dataset.isSubmitting = "false";
        submitControls.forEach((btn) => { btn.disabled = false; });
      }, SUBMIT_COOLDOWN_MS);
    }, true);

    /* Header notification button, unread badge & popover */
    const notifBtn = document.getElementById("notifBtn");
    const notifBadge = document.getElementById("notifBadge");
    const notifBackdrop = document.getElementById("notifBackdrop");
    const notifDropdown = document.getElementById("notifDropdown");
    const notifStatus = document.getElementById("notifStatus");
    const notifList = document.getElementById("notifList");
    const notifMarkAllBtn = document.getElementById("notifMarkAllBtn");
    const notifFooter = document.getElementById("notifFooter");
    const notifLoadMoreBtn = document.getElementById("notifLoadMoreBtn");

    let notifUnreadCount = 0;
    let notifItems = [];
    let notifHasMore = false;
    let notifNextBeforeId = null;
    let notifLoading = false;

    function setNotifStatus(text, isError = false) {
      if (!notifStatus) return;
      const msg = String(text || "").trim();
      notifStatus.textContent = msg;
      notifStatus.classList.toggle("error", Boolean(isError));
      notifStatus.hidden = !msg;
    }

    function setUnreadNotificationCount(count) {
      const n = Math.max(0, Math.trunc(Number(count) || 0));
      notifUnreadCount = n;
      if (notifBadge) {
        if (n > 0) {
          notifBadge.textContent = n > 99 ? "99+" : String(n);
          notifBadge.hidden = false;
        } else {
          notifBadge.textContent = "0";
          notifBadge.hidden = true;
        }
      }
      if (notifMarkAllBtn) {
        notifMarkAllBtn.hidden = !currentUser;
        notifMarkAllBtn.disabled = n === 0 || notifLoading;
      }
    }

    function isNotifPanelOpen() {
      return Boolean(notifDropdown && notifDropdown.classList.contains("open"));
    }

    function closeNotifPanel() {
      if (notifBackdrop) notifBackdrop.classList.remove("open");
      if (notifDropdown) notifDropdown.classList.remove("open");
      if (notifBtn) notifBtn.setAttribute("aria-expanded", "false");
    }

    function resetNotificationState() {
      notifItems = [];
      notifHasMore = false;
      notifNextBeforeId = null;
      notifLoading = false;
      setUnreadNotificationCount(0);
      setNotifStatus("");
      closeNotifPanel();
      if (notifList) notifList.innerHTML = "";
      if (notifFooter) notifFooter.hidden = true;
    }

    function formatNotifTypeLabel(type) {
      if (type === "post_removed") return "Post Removed";
      if (type === "post_edited") return "Post Edited";
      if (type === "user_banned") return "Suspension / Ban";
      if (type === "user_unbanned") return "Ban Lifted";
      return "Notice";
    }

    function renderNotifications() {
      if (!notifList) return;
      notifList.innerHTML = "";

      if (!currentUser) {
        const wrap = document.createElement("div");
        wrap.className = "notif-empty-cta";
        const p = document.createElement("p");
        p.className = "notif-empty";
        p.style.padding = "4px 0 0";
        p.textContent = "Sign in to view post-removal notes and account notices.";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn-primary";
        btn.textContent = "Sign In";
        btn.addEventListener("click", () => {
          closeNotifPanel();
          openAuthModal("login");
        });
        wrap.append(p, btn);
        notifList.appendChild(wrap);
        if (notifMarkAllBtn) notifMarkAllBtn.hidden = true;
        if (notifFooter) notifFooter.hidden = true;
        return;
      }

      if (notifMarkAllBtn) {
        notifMarkAllBtn.hidden = false;
        notifMarkAllBtn.disabled = notifUnreadCount === 0 || notifLoading;
      }

      if (!notifItems.length) {
        const empty = document.createElement("p");
        empty.className = "notif-empty";
        empty.textContent = notifLoading ? "Loading notifications…" : "You're all caught up. No notifications yet.";
        notifList.appendChild(empty);
        if (notifFooter) notifFooter.hidden = true;
        return;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      for (const item of notifItems) {
        const card = document.createElement("article");
        card.className = `notif-item${item.is_read ? "" : " unread"}`;

        const top = document.createElement("div");
        top.className = "notif-item-top";
        const pill = document.createElement("span");
        pill.className = `notif-type-pill ${item.type || "notice"}`;
        pill.textContent = formatNotifTypeLabel(item.type);
        top.appendChild(pill);
        if (!item.is_read) {
          const dot = document.createElement("span");
          dot.className = "notif-unread-dot";
          dot.setAttribute("aria-label", "Unread");
          top.appendChild(dot);
        }

        const title = document.createElement("p");
        title.className = "notif-item-title";
        title.textContent = item.title || "Notification";

        card.append(top, title);

        if (item.message) {
          const msg = document.createElement("p");
          msg.className = "notif-item-msg";
          msg.textContent = item.message;
          card.appendChild(msg);
        }

        if (item.type === "user_banned") {
          const expiry = document.createElement("p");
          expiry.className = "notif-item-expiry";
          if (item.ban_expires_at != null) {
            const expMs = parseTimestampMs(item.ban_expires_at);
            const expired = Number(item.ban_expires_at) <= nowSec;
            expiry.textContent = expired
              ? `Temporary ban ended: ${formatDateTime(expMs)}`
              : `Temporary ban expires: ${formatDateTime(expMs)}`;
          } else {
            expiry.textContent = "Duration: Permanent";
          }
          card.appendChild(expiry);
        }

        const foot = document.createElement("div");
        foot.className = "notif-item-foot";
        const time = document.createElement("span");
        time.className = "notif-item-time";
        time.textContent = item.created_at ? formatDateTime(parseTimestampMs(item.created_at)) : "";
        foot.appendChild(time);

        if (!item.is_read) {
          const readBtn = document.createElement("button");
          readBtn.type = "button";
          readBtn.className = "notif-item-read-btn";
          readBtn.textContent = "Mark read";
          readBtn.addEventListener("click", () => markNotificationRead(item.id, readBtn));
          foot.appendChild(readBtn);
        }

        card.appendChild(foot);
        notifList.appendChild(card);
      }

      if (notifFooter && notifLoadMoreBtn) {
        notifFooter.hidden = !notifHasMore;
        notifLoadMoreBtn.disabled = notifLoading;
      }
    }

    async function fetchNotifications({ append = false } = {}) {
      if (!currentUser || notifLoading) return;
      notifLoading = true;
      setNotifStatus(append ? "Loading older notifications…" : "Loading…");
      renderNotifications();
      try {
        const params = new URLSearchParams({ limit: "20" });
        if (append && notifNextBeforeId != null) {
          params.set("before_id", String(notifNextBeforeId));
        }
        const { ok, status, data } = await apiFetch(`/api/notifications?${params.toString()}`);
        if (status === 401) {
          resetNotificationState();
          return;
        }
        if (!ok) {
          throw new Error(data.error || `Failed to load notifications (${status})`);
        }
        const incoming = Array.isArray(data.notifications) ? data.notifications : [];
        notifItems = append ? notifItems.concat(incoming) : incoming;
        notifHasMore = Boolean(data.has_more);
        notifNextBeforeId = data.next_before_id != null ? Number(data.next_before_id) : null;
        if (data.unread_count != null) {
          setUnreadNotificationCount(data.unread_count);
        }
        setNotifStatus("");
      } catch (err) {
        setNotifStatus(err.message || "Could not load notifications.", true);
      } finally {
        notifLoading = false;
        renderNotifications();
      }
    }

    async function markNotificationRead(id, btn) {
      const target = notifItems.find((n) => n.id === id);
      if (!target || target.is_read) return;
      if (btn) btn.disabled = true;
      target.is_read = true;
      setUnreadNotificationCount(Math.max(0, notifUnreadCount - 1));
      renderNotifications();
      try {
        const { ok, status, data } = await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
          method: "POST",
        });
        if (!ok) throw new Error(data.error || `Request failed (${status})`);
        if (data && data.unread_count != null) {
          setUnreadNotificationCount(data.unread_count);
        }
      } catch (err) {
        target.is_read = false;
        setUnreadNotificationCount(notifUnreadCount + 1);
        setNotifStatus(err.message || "Could not mark notification as read.", true);
        renderNotifications();
      }
    }

    async function markAllNotificationsRead() {
      if (!currentUser || notifUnreadCount === 0) return;
      if (notifMarkAllBtn) notifMarkAllBtn.disabled = true;
      try {
        const { ok, status, data } = await apiFetch("/api/notifications/read-all", {
          method: "POST",
        });
        if (!ok) throw new Error(data.error || `Request failed (${status})`);
        for (const item of notifItems) {
          item.is_read = true;
        }
        setUnreadNotificationCount(0);
        setNotifStatus("");
        renderNotifications();
      } catch (err) {
        setNotifStatus(err.message || "Could not mark all as read.", true);
        if (notifMarkAllBtn) notifMarkAllBtn.disabled = notifUnreadCount === 0;
      }
    }

    async function pollUnreadNotifications() {
      if (!currentUser || document.hidden) return;
      try {
        const { ok, status, data } = await apiFetch("/api/notifications/unread-count");
        if (status === 401) {
          resetNotificationState();
          return;
        }
        if (ok && data && data.unread_count != null) {
          setUnreadNotificationCount(data.unread_count);
        }
      } catch {}
    }

    function openNotifPanel() {
      closeMenu();
      if (notifBackdrop) notifBackdrop.classList.add("open");
      if (notifDropdown) notifDropdown.classList.add("open");
      if (notifBtn) notifBtn.setAttribute("aria-expanded", "true");
      renderNotifications();
      if (currentUser) fetchNotifications({ append: false });
    }

    if (notifBtn) {
      notifBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (isNotifPanelOpen()) closeNotifPanel();
        else openNotifPanel();
      });
    }
    if (notifBackdrop) notifBackdrop.addEventListener("click", closeNotifPanel);
    if (notifMarkAllBtn) notifMarkAllBtn.addEventListener("click", markAllNotificationsRead);
    if (notifLoadMoreBtn) notifLoadMoreBtn.addEventListener("click", () => fetchNotifications({ append: true }));

    // Low-frequency (5 min) unread count polling; pauses automatically when tab is hidden
    registerPollingTask(pollUnreadNotifications, 5 * 60 * 1000);

    window.setUnreadNotificationCount = setUnreadNotificationCount;
    window.registerPollingTask = registerPollingTask;

    syncFeedTabs();
    renderBuilds();
    fetchCurrentUser();
    loadPostsFromApi();
