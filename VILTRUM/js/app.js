/* ============================================================
   VILTRUM - UI Logic
   ------------------------------------------------------------
   Handles theme toggle, mobile nav, reveal animations, hero
   stats, the Share Story form, and the stories feed.
   All data comes from window.ViltrumDB (the separated database
   layer) with a demo/localStorage fallback.
   ============================================================ */
(function () {
    "use strict";

const DEMO = window.VILTRUM_DEMO || { stats: {} };
    // Fresh key so previously posted stories (old key) are ignored.
    const LS_KEY = "viltrum-stories-v2";
    const OLD_KEYS = ["viltrum-stories"];

    // Stories self-destruct 24 hours after being posted.
    const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours in ms

    const $ = (id) => document.getElementById(id);

/* ---------- Remove only legacy keys; never wipe current stories ---------- */
    function clearOldStories() {
        try {
            OLD_KEYS.forEach((key) => localStorage.removeItem(key));
        } catch (err) {
            console.warn("[Viltrum] Could not clear old stories:", err);
        }
    }

    /* ---------- Escape HTML (numeric refs to survive tool decoding) ---------- */
    function escapeHtml(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&#38;")
            .replace(/</g, "&#60;")
            .replace(/>/g, "&#62;")
            .replace(/"/g, "&#34;")
            .replace(/'/g, "&#39;");
    }

    /* ---------- Escape a string for use inside a CSS attribute selector ---------- */
    function cssEscape(str) {
        return String(str == null ? "" : str).replace(/"/g, '\\"');
    }

/* ---------- Local storage helpers (demo fallback) ---------- */
    function readLocal() {
        try {
            const stories = JSON.parse(localStorage.getItem(LS_KEY)) || [];
            const cutoff = Date.now() - STORY_TTL_MS;
            const fresh = stories.filter((s) => {
                const created = s && s.created_at ? new Date(s.created_at).getTime() : 0;
                return created >= cutoff;
            });
            // Persist the pruned list so expired stories are truly gone.
            writeLocal(fresh);
            return fresh;
        } catch {
            return [];
        }
    }

    function writeLocal(stories) {
        try {
            localStorage.setItem(LS_KEY, JSON.stringify(stories));
        } catch (err) {
            console.warn("[Viltrum] Could not persist local stories:", err);
        }
    }

    /* ---------- Theme ---------- */
    function initTheme() {
        const stored = localStorage.getItem("viltrum-theme");
        const root = document.documentElement;

        if (stored === "dark" || stored === "light") {
            root.dataset.theme = stored;
        } else {
            root.dataset.theme = "dark"; // VILTRUM defaults to dark
        }

        $("themeToggle").addEventListener("click", () => {
            const next = root.dataset.theme === "dark" ? "light" : "dark";
            root.dataset.theme = next;
            localStorage.setItem("viltrum-theme", next);
        });
    }

    /* ---------- Mobile nav ---------- */
    function initMobileNav() {
        const toggle = $("menuToggle");
        const links = $("navLinks");

        toggle.addEventListener("click", () => {
            const open = links.classList.toggle("open");
            toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
        });

        links.querySelectorAll("a").forEach((a) =>
            a.addEventListener("click", () => links.classList.remove("open"))
        );
    }

    /* ---------- Sticky header shadow ---------- */
    function initHeaderShadow() {
        const navbar = $("navbar");
        const onScroll = () => navbar.classList.toggle("scrolled", window.scrollY > 8);
        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();
    }

    /* ---------- Reveal on scroll ---------- */
    function initReveals() {
        const els = document.querySelectorAll(".reveal");
        if (!window.IntersectionObserver) {
            els.forEach((el) => el.classList.add("visible"));
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
        );
        els.forEach((el) => observer.observe(el));
    }

/* ---------- Stats ---------- */
    function renderStats(stats, extra = 0) {
        const total = $("statTotal");
        if (!total) return;

const base = stats || { totalStories: 0 };
        const count = base.totalStories + extra;
        const label = count === 1 ? "Story Shared Today" : "Stories Shared Today";
        total.textContent = `${count.toLocaleString()} ${label}`;
    }

    /* ---------- Story card rendering ---------- */
    function storyCard(story) {
        const date = new Date(story.created_at || Date.now()).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric"
        });
const author = story.author_name && story.author_name.trim()
            ? story.author_name
            : "Anonymous";

        const image = story.image_url && story.image_url.trim()
            ? '<div class="story-media"><img src="' + escapeHtml(story.image_url) + '" alt="' + escapeHtml(story.title) + '" loading="lazy" /></div>'
            : "";

return (
            '<article class="story-card">' +
                '<div>' +
                    '<div class="card-top">' +
                        '<span class="pill">Story</span>' +
                        '<span class="card-date">' + escapeHtml(date) + "</span>" +
                    "</div>" +
                    '<div class="card-body">' +
                        "<h3>" + escapeHtml(story.title) + "</h3>" +
                        "<p>" + escapeHtml(story.content) + "</p>" +
                        image +
                    "</div>" +
                "</div>" +
                '<div class="card-footer">' +
                    "<span>By: <strong>" + escapeHtml(author) + "</strong></span>" +
                "</div>" +
            "</article>"
        );
    }

    function renderStories(stories) {
        const feed = $("storiesFeed");
        if (!feed) return;

        if (!stories.length) {
            feed.innerHTML = '<p class="empty-state">No stories yet — be the first to share yours. 💚</p>';
            return;
        }

feed.innerHTML = stories
            .slice()
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
            .map(storyCard)
            .join("");
    }

    /* ---------- Form: character counters ---------- */
    function bindCounters() {
        const pairs = [
            ["title", "titleCount", 60],
            ["author", "authorCount", 60],
            ["content", "contentCount", 150]
        ];

        pairs.forEach(([inputId, countId, max]) => {
            const input = $(inputId);
            const count = $(countId);
            if (!input || !count) return;

            const update = () => {
                const len = input.value.length;
                count.textContent = len;
                count.classList.toggle("warn", len >= max);
            };
            input.addEventListener("input", update);
            update();
        });
    }

/* ---------- Form validation ---------- */
    function validateField(inputId, errorId, min, max, label) {
        const input = $(inputId);
        const error = $(errorId);
        const value = (input.value || "").trim();

        if (value.length === 0) {
            error.textContent = label + " is required.";
            return false;
        }
        if (value.length < min) {
            error.textContent = label + " must be at least " + min + " characters.";
            return false;
        }
        if (value.length > max) {
            error.textContent = label + " must be at most " + max + " characters.";
            return false;
        }
        error.textContent = "";
        return true;
    }

    /* ---------- Form submission ---------- */
    function initForm() {
        const form = $("storyForm");
        const status = $("formStatus");
        const submitBtn = $("submitBtn");
        const anonToggle = $("anonToggle");
        const authorInput = $("author");

        // Live preview for the optional Image / GIF URL field.
        const imageUrlInput = $("imageUrl");
        const imagePreview = $("imagePreview");
        if (imageUrlInput && imagePreview) {
            let previewTimer = null;
            const updatePreview = () => {
                clearTimeout(previewTimer);
                previewTimer = setTimeout(() => {
                    const value = imageUrlInput.value.trim();
                    if (!value) {
                        imagePreview.hidden = true;
                        imagePreview.innerHTML = "";
                        return;
                    }
                    imagePreview.hidden = false;
                    imagePreview.innerHTML =
                        '<img src="' + escapeHtml(value) + '" alt="Preview" onerror="this.parentElement.hidden=true" />';
                }, 350);
            };
            imageUrlInput.addEventListener("input", updatePreview);
            updatePreview();
        }

        // "Add Photo/GIF" — let the user pick an image file from their device.
        const imageFileBtn = $("imageFileBtn");
        const imageFile = $("imageFile");
        if (imageFileBtn && imageFile && imageUrlInput && imagePreview) {
            imageFileBtn.addEventListener("click", () => imageFile.click());

            imageFile.addEventListener("change", () => {
                const file = imageFile.files && imageFile.files[0];
                if (!file) return;
                if (!/^image\//.test(file.type)) {
                    const err = $("imageUrlError");
                    if (err) err.textContent = "Please choose an image or GIF file.";
                    return;
                }

                const reader = new FileReader();
                reader.onload = () => {
                    const original = reader.result;

                    // Downscale large images so the data URL stays small enough
                    // to store in the stories table / localStorage.
                    const img = new Image();
                    img.onload = () => {
                        const MAX = 1200;
                        let { width, height } = img;
                        if (Math.max(width, height) > MAX) {
                            const scale = MAX / Math.max(width, height);
                            width = Math.round(width * scale);
                            height = Math.round(height * scale);
                        }

                        const canvas = document.createElement("canvas");
                        canvas.width = width;
                        canvas.height = height;
                        canvas.getContext("2d").drawImage(img, 0, 0, width, height);

                        const isGif = file.type === "image/gif" && width === img.naturalWidth;
                        const dataUrl = isGif
                            ? original
                            : canvas.toDataURL("image/jpeg", 0.82);

                        imageUrlInput.value = dataUrl;
                        imageUrlInput.dispatchEvent(new Event("input"));
                        const err = $("imageUrlError");
                        if (err) err.textContent = "";
                    };
                    img.onerror = () => {
                        const err = $("imageUrlError");
                        if (err) err.textContent = "Could not read that image file.";
                    };
                    img.src = original;
                };
                reader.readAsDataURL(file);
            });
        }

        if (!form) return;

        // When "Post anonymously" is checked, skip the username requirement.
        if (anonToggle && authorInput) {
            anonToggle.addEventListener("change", () => {
                if (anonToggle.checked) {
                    authorInput.disabled = true;
                    authorInput.value = "";
                    const err = $("authorError");
                    if (err) err.textContent = "";
                } else {
                    authorInput.disabled = false;
                }
            });
        }

        form.addEventListener("submit", async (e) => {
            e.preventDefault();

            const isAnon = anonToggle ? anonToggle.checked : false;

            const titleOk = validateField("title", "titleError", 5, 60, "Title");
            let authorOk = true;
            if (isAnon) {
                // Anonymous posts skip the username requirement.
                const err = $("authorError");
                if (err) err.textContent = "";
            } else {
                authorOk = validateField("author", "authorError", 5, 60, "Username / Nickname");
            }
            const contentOk = validateField("content", "contentError", 5, 150, "Story");

            if (!titleOk || !authorOk || !contentOk) {
                status.className = "form-status error";
                status.textContent = "Please fix the highlighted fields.";
                return;
            }

const imageUrl = $("imageUrl") ? $("imageUrl").value.trim() : "";

            const payload = {
                title: $("title").value.trim(),
                author_name: isAnon ? "Anonymous" : $("author").value.trim(),
                content: $("content").value.trim(),
                image_url: imageUrl || null,
                created_at: new Date().toISOString()
            };

            submitBtn.disabled = true;
            submitBtn.textContent = "Sharing…";
            status.className = "form-status";
            status.textContent = "";

// 1) Try the database layer first (best effort).
            try {
                if (window.ViltrumDB && window.ViltrumDB.isReady()) {
                    await window.ViltrumDB.insertStory(payload);
                }
            } catch (err) {
                console.warn("[Viltrum] DB insert failed:", err);
            }

            // 2) Always save to localStorage so the new story shows in the feed.
            const local = readLocal();
            local.push({ ...payload, id: "local-" + Date.now(), is_approved: true });
            writeLocal(local);

            // Refresh the stories feed with the locally saved stories.
            refreshStories();

            // Update stats.
            const base = DEMO.stats || {};
            renderStats(base, readLocal().length);

            form.reset();
            bindCounters();

status.className = "form-status success";
status.innerHTML = "Story shared! Thank you. 💚 " +
                '<a href="stories.html" class="status-link">View your story →</a>';

            submitBtn.disabled = false;
            submitBtn.innerHTML =
                '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 3 11 15"></path><path d="m17 3 6 6L11 21 5 15 17 3z"></path></svg> Share Story';

            // Clear status after a few seconds.
            setTimeout(() => {
                status.textContent = "";
                status.className = "form-status";
            }, 9000);
        });
    }

    /* ---------- Data loading via separated DB layer ---------- */
async function loadStats() {
        // Show aggregate stats from the database (all users) plus local stories.
        let dbStats = null;
        try {
            if (window.ViltrumDB && window.ViltrumDB.isReady()) {
                const res = await window.ViltrumDB.fetchStats();
                if (res && res.data) dbStats = res.data;
            }
        } catch (err) {
            console.warn("[Viltrum] DB stats fetch failed:", err);
        }

        const base = dbStats || DEMO.stats || { totalStories: 0 };
        renderStats(base, dbStats ? 0 : readLocal().length);
    }

async function refreshStories() {
        const feed = $("storiesFeed");
        if (!feed) return;

        let dbStories = [];
        // Try to fetch stories posted by all users from the database.
        try {
            if (window.ViltrumDB && window.ViltrumDB.isReady()) {
                const res = await window.ViltrumDB.fetchApprovedStories(50);
                if (res && res.data) dbStories = res.data;
            }
        } catch (err) {
            console.warn("[Viltrum] DB fetch failed:", err);
        }

        // Merge database stories with local-only stories (dedupe by id).
        // Build the id set from the DB rows so local-only stories (which are
        // not in the DB) are kept, while local copies of DB stories are dropped.
        const local = readLocal();
        const dbIds = new Set(dbStories.map((s) => s.id));
        const merged = [...dbStories, ...local.filter((s) => !dbIds.has(s.id))];

        // If nothing anywhere, show the empty state.
        if (!merged.length) {
            renderStories([]);
            return;
        }

        renderStories(merged);
    }

/* ---------- Trigger the DB cleanup RPC (best effort) ---------- */
    function runExpiryCleanup() {
        try {
            if (window.ViltrumDB && window.ViltrumDB.isReady()) {
                window.ViltrumDB.deleteExpiredStories();
            }
        } catch (err) {
            console.warn("[Viltrum] Expiry cleanup failed:", err);
        }
    }

    /* ---------- Realtime: auto-refresh the feed when a new story is posted ---------- */
    function initRealtimeStories() {
        const feed = $("storiesFeed");
        if (!feed) return; // Only subscribe on pages that render the feed.

        let unsubscribe = null;
        let lastRefresh = 0;
        const DEBOUNCE_MS = 1500;

        try {
            if (window.ViltrumDB && window.ViltrumDB.subscribeToStories) {
                unsubscribe = window.ViltrumDB.subscribeToStories(() => {
                    // Debounce so a burst of inserts only triggers one refresh.
                    const now = Date.now();
                    if (now - lastRefresh < DEBOUNCE_MS) return;
                    lastRefresh = now;
                    refreshStories();
                });
            }
        } catch (err) {
            console.warn("[Viltrum] Realtime subscribe failed:", err);
        }

        // Clean up the channel when leaving the page.
        window.addEventListener("beforeunload", () => {
            if (unsubscribe) {
                try { unsubscribe(); } catch (err) { console.warn(err); }
            }
        });
    }

/* ============================================================
       ADMIN PANEL (delete stories)
       ------------------------------------------------------------
       Accessible only via admin.html (no nav link). Uses real
       Supabase Auth (email + password). The first sign-up becomes
       an admin via the DB trigger; the delete RPC enforces admin
       status server-side. No external auth required at runtime.
       ============================================================ */
const ADMIN_SESSION_KEY = "viltrum-admin-session";

    // Auth mode: "login" (sign in) or "signup" (create new account).
    let adminAuthMode = "login";

    function isAdminPage() {
        return /(^|\/)admin\.html($|\?|#)/i.test(window.location.pathname);
    }

    /* Show the login screen, hide the dashboard. */
    function adminShowLogin() {
        const dash = $("adminDash");
        const login = $("adminLogin");
        if (dash) dash.hidden = true;
        if (login) login.hidden = false;
    }

    /* Show the dashboard, hide the login screen. */
    function adminShowDash() {
        const dash = $("adminDash");
        const login = $("adminLogin");
        if (login) login.hidden = true;
        if (dash) dash.hidden = false;
    }

    function adminLogout() {
        try { localStorage.removeItem(ADMIN_SESSION_KEY); } catch (err) { console.warn(err); }
        if (window.ViltrumDB && window.ViltrumDB.signOut) {
            window.ViltrumDB.signOut().catch(() => {});
        }
        adminShowLogin();
    }

    /* Update the login form UI for the current auth mode (login/signup). */
    function adminRenderAuthMode() {
        const btn = $("adminLoginBtn");
        const toggle = $("adminAuthToggle");
        const hint = $("adminAuthHint");
        const pass = $("adminPass");
        const title = $("adminPanelTitle");

        const isSignup = adminAuthMode === "signup";
        if (btn) btn.textContent = isSignup ? "Create Account" : "Sign In";
        if (toggle) toggle.textContent = isSignup ? "← Back to Sign In" : "No account? Create one";
        if (hint) hint.textContent = isSignup
            ? "The first account created becomes the admin."
            : "Sign in with your admin account.";
        if (pass) pass.setAttribute("autocomplete", isSignup ? "new-password" : "current-password");
        if (title) title.textContent = isSignup ? "Create Admin Account" : "Admin Panel";
    }

/* Toggle between login and signup modes. */
    async function adminToggleAuthMode() {
        const status = $("adminLoginStatus");
        const nextMode = adminAuthMode === "login" ? "signup" : "login";

        // Only ONE admin is allowed. If trying to switch to "Create Account"
        // and an admin already exists, block entry and keep them on login.
        if (nextMode === "signup") {
            let exists = true; // Be safe by default: block if we can't confirm.
            try {
                if (window.ViltrumDB && window.ViltrumDB.adminsExist) {
                    const check = await window.ViltrumDB.adminsExist();
                    exists = !!check.exists;
                }
            } catch (err) {
                console.warn("[Viltrum] adminsExist check failed:", err);
                exists = true;
            }

            if (exists) {
                if (status) {
                    status.className = "form-status error";
                    status.textContent = "Only one admin account is allowed. Sign in with the existing admin.";
                }
                return;
            }
        }

        adminAuthMode = nextMode;
        if (status) { status.textContent = ""; status.className = "form-status"; }
        adminRenderAuthMode();
    }

    /* Validate + submit the email/password auth (login or signup). */
    async function adminSubmitAuth() {
        const emailInput = $("adminEmail");
        const passInput = $("adminPass");
        const status = $("adminLoginStatus");
        const emailErr = $("adminEmailError");
        const passErr = $("adminPassError");
        const btn = $("adminLoginBtn");

        if (emailErr) emailErr.textContent = "";
        if (passErr) passErr.textContent = "";

        const email = emailInput ? emailInput.value.trim() : "";
        const password = passInput ? passInput.value : "";

        if (!email) { if (emailErr) emailErr.textContent = "Email is required."; return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { if (emailErr) emailErr.textContent = "Enter a valid email address."; return; }
        if (!password) { if (passErr) passErr.textContent = "Password is required."; return; }
        if (password.length < 6) { if (passErr) passErr.textContent = "Password must be at least 6 characters."; return; }

if (status) { status.className = "form-status"; status.textContent = ""; }
        if (btn) { btn.disabled = true; btn.textContent = "Please wait…"; }

        const isSignup = adminAuthMode === "signup";

        // Defense in depth: never create a second admin even if the mode was
        // somehow toggled on. The server also enforces this via the unique
        // partial index on public.admins.
        if (isSignup) {
            let exists = true;
            try {
                if (window.ViltrumDB && window.ViltrumDB.adminsExist) {
                    const check = await window.ViltrumDB.adminsExist();
                    exists = !!check.exists;
                }
            } catch (err) {
                console.warn("[Viltrum] adminsExist check failed:", err);
                exists = true;
            }
            if (exists) {
                if (btn) { btn.disabled = false; adminRenderAuthMode(); }
                if (status) {
                    status.className = "form-status error";
                    status.textContent = "Only one admin account is allowed. Sign in with the existing admin.";
                }
                return;
            }
        }

        let res = null;
        try {
            if (isSignup) {
                res = await window.ViltrumDB.signUp(email, password);
            } else {
                res = await window.ViltrumDB.signIn(email, password);
            }
        } catch (err) {
            res = { error: err };
        }

        if (btn) { btn.disabled = false; adminRenderAuthMode(); }

        if (res && res.error) {
            if (status) {
                status.className = "form-status error";
                status.textContent = res.error.message || "Authentication failed. Please try again.";
            }
            return;
        }

        // After sign-up, tell the user to confirm their email (if email confirmation is on).
        if (isSignup) {
            const user = res.data && res.data.user;
            if (user && res.data.session === null) {
                if (status) {
                    status.className = "form-status success";
                    status.textContent = "Account created! Check your email to confirm, then sign in.";
                }
                adminAuthMode = "login";
                adminRenderAuthMode();
                return;
            }
        }

        // Now verify the signed-in user is actually a server-registered admin.
        const adminCheck = await window.ViltrumDB.isAdmin();
        if (!adminCheck.admin) {
            if (status) {
                status.className = "form-status error";
                status.textContent = "Access denied — this account is not an admin.";
            }
            if (window.ViltrumDB.signOut) window.ViltrumDB.signOut().catch(() => {});
            return;
        }

        try { localStorage.setItem(ADMIN_SESSION_KEY, "1"); } catch (err) { console.warn(err); }
        adminShowDash();
        adminLoadStories();
    }

    /* Snapshot of the currently rendered admin stories (full objects). */
    let adminStoriesCache = [];

/* Merge DB + local stories for the admin list (dedupe by id). */
    async function adminLoadStories() {
        const list = $("adminList");
        if (!list) return;

        list.innerHTML = '<p class="empty-state">Loading stories…</p>';

        let dbStories = [];
        try {
            if (window.ViltrumDB && window.ViltrumDB.isReady()) {
                const res = await window.ViltrumDB.fetchAllStories();
                if (res && res.data) dbStories = res.data;
            }
        } catch (err) {
            console.warn("[Viltrum] Admin DB fetch failed:", err);
        }

        // Fetch ONLY the image_url for stories that actually have one, then
        // merge them back onto the metadata rows so the admin can still see
        // photos/GIFs without downloading image data for every story.
        try {
            if (window.ViltrumDB && window.ViltrumDB.fetchStoryImages && dbStories.length) {
                const imgRes = await window.ViltrumDB.fetchStoryImages();
                if (imgRes && imgRes.data) {
                    const imgById = {};
                    imgRes.data.forEach((r) => { imgById[r.id] = r.image_url; });
                    dbStories = dbStories.map((s) => Object.assign({}, s, {
                        image_url: imgById[s.id] || s.image_url || null
                    }));
                }
            }
        } catch (err) {
            console.warn("[Viltrum] Admin image fetch failed:", err);
        }

// Merge DB + local stories, keeping local-only stories that aren't in
        // the DB (dedupe on DB ids, not local ids).
        const local = readLocal();
        const dbIds = new Set(dbStories.map((s) => s.id));
        const merged = [...dbStories, ...local.filter((s) => !dbIds.has(s.id))]
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

        adminStoriesCache = merged;
        renderAdminList(merged);
    }

function adminStoryRow(story) {
        const date = new Date(story.created_at || Date.now()).toLocaleString(undefined, {
            month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit"
        });
        const author = story.author_name && story.author_name.trim() ? story.author_name : "Anonymous";
        const id = story.id || "local-" + Date.now();
        const isLocal = String(id).indexOf("local-") === 0;

        const image = story.image_url && story.image_url.trim()
            ? '<div class="story-media admin-item-media"><img src="' + escapeHtml(story.image_url) + '" alt="' + escapeHtml(story.title) + '" loading="lazy" /></div>'
            : "";

        return (
            '<div class="admin-item" data-id="' + escapeHtml(id) + '">' +
                '<div class="admin-item-main">' +
                    '<div class="admin-item-top">' +
                        '<span class="pill">' + escapeHtml(isLocal ? "Local" : "Live") + "</span>" +
                        '<span class="card-date">' + escapeHtml(date) + "</span>" +
                    "</div>" +
                    '<h3 class="admin-item-title">' + escapeHtml(story.title) + "</h3>" +
                    '<p class="admin-item-content">' + escapeHtml(story.content) + "</p>" +
                    image +
                    '<div class="admin-item-meta">' +
                        'By: <strong>' + escapeHtml(author) + "</strong>" +
                    "</div>" +
                "</div>" +
                '<div class="admin-item-actions">' +
                    '<button type="button" class="btn btn-rose btn-sm admin-delete" data-id="' + escapeHtml(id) + '">' +
                        '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>' +
                        " Delete" +
                    "</button>" +
                "</div>" +
            "</div>"
        );
    }

    function renderAdminList(stories) {
        const list = $("adminList");
        const count = $("adminCount");
        if (!list) return;

        if (count) count.textContent = stories.length + (stories.length === 1 ? " story" : " stories");

        if (!stories.length) {
            list.innerHTML = '<p class="empty-state">No stories to moderate. 💚</p>';
            return;
        }

list.innerHTML = stories.map(adminStoryRow).join("");

        // Wire delete buttons.
        list.querySelectorAll(".admin-delete").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const id = btn.getAttribute("data-id");
                const item = list.querySelector('.admin-item[data-id="' + cssEscape(id) + '"]');
                if (!item) return;

                const confirmed = window.confirm("Delete this story permanently? This cannot be undone.");
                if (!confirmed) return;

                btn.disabled = true;
                btn.textContent = "Deleting…";

let ok = false;
                try {
                    if (window.ViltrumDB) {
                        const res = await window.ViltrumDB.deleteStory(id);
                        ok = !!(res && res.ok);
                    }
                } catch (err) {
                    console.warn("[Viltrum] Delete failed:", err);
                }

                if (ok) {
                    item.classList.add("removing");
                    setTimeout(() => {
                        adminStoriesCache = adminStoriesCache.filter((s) => String(s.id) !== String(id));
                        renderAdminList(adminStoriesCache);
                    }, 200);
                } else {
                    btn.disabled = false;
                    btn.textContent =
                        '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg> Delete';
                    alert("Could not delete that story. It may have already expired or the database is unavailable.");
                }
            });
        });
    }

function initAdmin() {
        if (!isAdminPage()) return;

        const login = $("adminLogin");
        const dash = $("adminDash");
        const loginForm = $("adminLoginForm");
        const loginStatus = $("adminLoginStatus");

// Start on the login screen.
        adminShowLogin();
        adminRenderAuthMode();

        // If a session is already stored, go straight to the dashboard.
        try {
            if (localStorage.getItem(ADMIN_SESSION_KEY) === "1") {
                adminShowDash();
                adminLoadStories();
            }
        } catch (err) { console.warn(err); }

        if (loginForm) {
            loginForm.addEventListener("submit", (e) => {
                e.preventDefault();
                adminSubmitAuth();
            });
        }

        const authToggle = $("adminAuthToggle");
        if (authToggle) authToggle.addEventListener("click", adminToggleAuthMode);

        const refresh = $("adminRefresh");
        if (refresh) refresh.addEventListener("click", adminLoadStories);

        const logout = $("adminLogout");
        if (logout) logout.addEventListener("click", adminLogout);
    }

    /* ---------- Image / GIF lightbox ---------- */
    function initLightbox() {
        const overlay = $("imageLightbox");
        const img = $("lightboxImg");
        const closeBtn = $("lightboxClose");
        if (!overlay || !img) return;

        function open(src, alt) {
            img.src = src || "";
            img.alt = alt || "Story image";
            overlay.classList.add("open");
            document.body.style.overflow = "hidden";
        }

        function close() {
            overlay.classList.remove("open");
            document.body.style.overflow = "";
        }

        // Listen for clicks on any story or admin image (delegated so newly
        // rendered cards work without re-binding).
        document.addEventListener("click", (e) => {
            const target = e.target;
            if (target && target.tagName === "IMG" &&
                (target.closest(".story-media") || target.closest(".admin-item-media"))) {
                e.preventDefault();
                e.stopPropagation();
                open(target.currentSrc || target.src, target.alt);
            }
        });

        if (closeBtn) closeBtn.addEventListener("click", close);
        // Clicking the dark backdrop (outside the image) closes too.
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay || e.target === img) close();
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") close();
        });
    }

/* ---------- Age gate (18+) ---------- */
    function initAgeGate() {
        const gate = $("ageGate");
        const check = $("ageGateCheck");
        const continueBtn = $("ageGateContinue");
        if (!gate || !check || !continueBtn) return;

        // Always show the gate on every page load.
        gate.hidden = false;

        // Lock body scroll while the gate is visible.
        document.body.style.overflow = "hidden";

        // Keep the Continue button enabled/disabled in sync with the checkbox.
        const updateButton = () => {
            continueBtn.disabled = !check.checked;
        };
        updateButton();

        // Listen to both change (fires on toggle) and click (fires immediately)
        // so the button reliably unlocks the moment the checkbox is ticked.
        check.addEventListener("change", updateButton);
        check.addEventListener("click", updateButton);

        continueBtn.addEventListener("click", () => {
            if (!check.checked) return;
            // Remove the gate and restore scroll.
            gate.hidden = true;
            document.body.style.overflow = "";
        });

        // Prevent dismissing the gate with Escape while it's open.
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !gate.hidden) e.preventDefault();
        });
    }

    /* ---------- Boot ---------- */
    function init() {
        clearOldStories();
        initAgeGate();
        initTheme();
        initMobileNav();
        initHeaderShadow();
        initReveals();
        bindCounters();
initForm();
        initAdmin();
        initLightbox();
        initRealtimeStories();
        runExpiryCleanup();
        loadStats();
        refreshStories();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
