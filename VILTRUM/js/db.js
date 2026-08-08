/* ============================================================
   VILTRUM — Database Layer (separated)
   ------------------------------------------------------------
   This is the ONLY module that talks to Supabase.
   The UI (app.js) never queries the database directly — it
   calls the functions exposed here and falls back to
   window.VILTRUM_DEMO when the database is unavailable.
   ============================================================ */
window.ViltrumDB = (() => {
    const SUPABASE_URL = "https://zppzjslqlrahxiuczknr.supabase.co";
    const SUPABASE_KEY = "sb_publishable_k0SPYtG0mpeR_8Xtd5fr0w_-Jd9x0qn";

    let client = null;
    let initAttempted = false;

    // Stories self-destruct 24 hours after being posted.
    const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours in ms
    const CUTOFF_ISO = (now = Date.now()) =>
        new Date(now - STORY_TTL_MS).toISOString();

    /**
     * Create (once) the Supabase client.
     * Depends on the supabase-js UMD build being loaded globally.
     */
    function init() {
        if (initAttempted) return client;
        initAttempted = true;

        if (window.supabase && SUPABASE_URL && SUPABASE_KEY) {
            try {
                client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
            } catch (err) {
                console.error("[ViltrumDB] Failed to initialise Supabase client:", err);
                client = null;
            }
        } else {
            console.warn("[ViltrumDB] Supabase client unavailable — UI will use demo data.");
        }
        return client;
    }

    /**
     * Fetch the most recent approved stories.
     * @param {number} limit - max number of stories to return
     * @returns {{ data: Array|null, error: Error|null, useDemo: boolean }}
     */
    async function fetchApprovedStories(limit = 6) {
        const supabase = init();
        if (!supabase) return { data: null, error: new Error("no-client"), useDemo: true };

        try {
            let query = supabase
                .from("stories")
                .select("*");

            // Filter out stories older than 24 hours on the server so they
            // never reach the UI, even if the cleanup job hasn't run yet.
            query = query.gte("created_at", CUTOFF_ISO());
            query = query.order("created_at", { ascending: false });

            // IMPORTANT: limit server-side so we don't download the whole
            // table (large image_url data URLs) just to show a handful.
            query = query.limit(Math.max(1, Math.min(Number(limit) || 6, 100)));

            const { data, error } = await query;

            if (error) {
                console.error("[ViltrumDB] Error fetching stories:", error.message);
                return { data: null, error, useDemo: true };
            }

            // Show stories that aren't explicitly rejected. If the column is missing
            // or null, treat as approved so newly posted stories always appear.
            const approved = (data || [])
                .filter((s) => s.is_approved !== false)
                .slice(0, limit);
            return { data: approved, error: null, useDemo: false };
        } catch (err) {
            console.error("[ViltrumDB] Unexpected error fetching stories:", err);
            return { data: null, error: err, useDemo: true };
        }
    }

    /**
     * Fetch aggregate stats from the stories table.
     * @returns {{ data: {totalStories:number, smileMoments:number, sadMoments:number}|null, error: Error|null, useDemo: boolean }}
     */
    async function fetchStats() {
        const supabase = init();
        if (!supabase) return { data: null, error: new Error("no-client"), useDemo: true };

        try {
            const { data, error } = await supabase.from("stories").select("mood");

            if (error) {
                console.error("[ViltrumDB] Error fetching stats:", error.message);
                return { data: null, error, useDemo: true };
            }

            const rows = data || [];
            const words = (mood = "") => mood.toLowerCase().trim();

            const smileMoments = rows.filter((r) => {
                const w = words(r.mood);
                return w.includes("smile") || w.includes("happy");
            }).length;

            const sadMoments = rows.filter((r) => words(r.mood).includes("sad")).length;

            return {
                data: {
                    totalStories: rows.length,
                    smileMoments,
                    sadMoments
                },
                error: null,
                useDemo: false
            };
        } catch (err) {
            console.error("[ViltrumDB] Unexpected error fetching stats:", err);
            return { data: null, error: err, useDemo: true };
        }
    }

/**
     * Insert a new story into the "stories" table.
     * @param {{title:string, author_name:string, content:string}} payload
     * @returns {{ data: object|null, error: Error|null, useDemo: boolean }}
     */
    async function insertStory(payload) {
        const supabase = init();
        if (!supabase) return { data: null, error: new Error("no-client"), useDemo: true };

        // Backfill expires_at (defaults to 24h from created_at if not provided).
        const createdTs = payload.created_at ? new Date(payload.created_at).getTime() : Date.now();
        const row = {
            ...payload,
            expires_at: payload.expires_at || new Date(createdTs + STORY_TTL_MS).toISOString()
        };

        try {
            const { data, error } = await supabase
                .from("stories")
                .insert([row])
                .select()
                .single();

            if (error) {
                console.error("[ViltrumDB] Error inserting story:", error.message);
                return { data: null, error, useDemo: false };
            }
            return { data, error: null, useDemo: false };
        } catch (err) {
            console.error("[ViltrumDB] Unexpected error inserting story:", err);
            return { data: null, error: err, useDemo: true };
        }
    }

/**
     * Clear all stories from the local fallback storage.
     * (The "Clear All" UI button was removed, so this helper is retained
     * only for local/demo cleanup and does NOT touch the live database,
     * which is protected by the server-side admin auth.)
     * @returns {Promise<{ data: object|null, error: Error|null }>}
     */
    async function clearAllStories() {
        try {
            localStorage.setItem("viltrum-stories-v2", "[]");
        } catch (err) {
            console.warn("[ViltrumDB] Could not clear local stories:", err);
            return { data: null, error: err };
        }
        return { data: [], error: null };
    }

    /**
     * Purge expired stories by invoking the `delete_expired_stories`
     * RPC (a SECURITY DEFINER function in the database). Best effort —
     * if the function isn't provisioned yet, this simply no-ops.
     * @returns {Promise<{ data: any|null, error: Error|null }>}
     */
    async function deleteExpiredStories() {
        const supabase = init();
        if (!supabase) return { data: null, error: new Error("no-client") };

        try {
            const { data, error } = await supabase.rpc("delete_expired_stories");
            if (error) {
                console.warn("[ViltrumDB] delete_expired_stories RPC failed:", error.message);
                return { data: null, error };
            }
            return { data, error: null };
        } catch (err) {
            console.warn("[ViltrumDB] Unexpected error purging expired stories:", err);
            return { data: null, error: err };
        }
    }

/**
     * Fetch stories (including expired and unapproved) for the admin panel.
     * No 24h cut-off or approval filter is applied here.
     *
     * By default it selects ONLY the lightweight metadata columns and EXCLUDES
     * image_url, because those image data URLs can be large base64 blobs that
     * make the admin page slow to load. Pass includeImages = true only if the
     * caller actually needs the full image payload.
     * @param {boolean} [includeImages=false] - set true to also select image_url
     * @returns {{ data: Array|null, error: Error|null, useDemo: boolean }}
     */
    async function fetchAllStories(includeImages = false) {
        const supabase = init();
        if (!supabase) return { data: null, error: new Error("no-client"), useDemo: true };

        const columns = includeImages
            ? "*"
            : "id, title, author_name, content, mood, is_approved, created_at, expires_at";

        try {
            const { data, error } = await supabase
                .from("stories")
                .select(columns)
                .order("created_at", { ascending: false })
                .limit(100);

            if (error) {
                console.error("[ViltrumDB] Error fetching all stories:", error.message);
                return { data: null, error, useDemo: true };
            }
            return { data: data || [], error: null, useDemo: false };
        } catch (err) {
            console.error("[ViltrumDB] Unexpected error fetching all stories:", err);
            return { data: null, error: err, useDemo: true };
        }
    }

/**
     * Fetch ONLY the image_url for stories that actually have one.
     * Used by the admin panel so it can show photos/GIFs without downloading
     * image data for every story (which is what made the page slow). The
     * returned rows are { id, image_url } and are merged back onto the
     * metadata list by id.
     * @param {boolean} [includeExpired=true] - whether to include expired stories
     * @returns {{ data: Array|null, error: Error|null, useDemo: boolean }}
     */
    async function fetchStoryImages() {
        const supabase = init();
        if (!supabase) return { data: null, error: new Error("no-client"), useDemo: true };

        try {
            const { data, error } = await supabase
                .from("stories")
                .select("id, image_url")
                .not("image_url", "is", null)
                .limit(100);

            if (error) {
                console.warn("[ViltrumDB] Error fetching story images:", error.message);
                return { data: null, error, useDemo: true };
            }
            return { data: data || [], error: null, useDemo: false };
        } catch (err) {
            console.warn("[ViltrumDB] Unexpected error fetching story images:", err);
            return { data: null, error: err, useDemo: true };
        }
    }

    /**
     * Delete a single story by id.
     * 1) Removes any matching local story (fallback storage).
     * 2) Attempts the `admin_delete_story` RPC (SECURITY DEFINER).
     * 3) Falls back to a direct table DELETE (in case the RPC isn't set up yet).
     * @param {string} id - the story id (uuid from DB, or "local-..." key)
     * @returns {Promise<{ ok: boolean, data: boolean|null, error: Error|null, local: boolean }>}
     */
    async function deleteStory(id) {
        // 1) Always try to remove it from localStorage (covers local-only stories).
        let removedLocal = false;
        try {
            const LS_KEY = "viltrum-stories-v2";
            const raw = localStorage.getItem(LS_KEY) || "[]";
            let list = [];
            try { list = JSON.parse(raw); } catch { list = []; }
            if (Array.isArray(list)) {
                const before = list.length;
                list = list.filter((s) => String(s.id) !== String(id));
                if (list.length !== before) {
                    localStorage.setItem(LS_KEY, JSON.stringify(list));
                    removedLocal = true;
                }
            }
        } catch (err) {
            console.warn("[ViltrumDB] Could not update local stories during delete:", err);
        }

        // A purely local story is now gone.
        if (String(id).indexOf("local-") === 0) {
            return { ok: removedLocal, data: removedLocal, error: null, local: true };
        }

        // 2) Try the DB RPC (idempotent; no-op if the row isn't a DB row).
        const supabase = init();
        if (!supabase) {
            return { ok: removedLocal, data: removedLocal ? true : null, error: null, local: removedLocal };
        }

        try {
            const { data, error } = await supabase.rpc("admin_delete_story", { story_id: id });
            if (!error && data === true) {
                return { ok: true, data: true, error: null, local: removedLocal };
            }
            if (error) {
                console.warn("[ViltrumDB] admin_delete_story RPC failed, trying direct delete:", error.message);
            }

            // 3) Fallback: direct DELETE via the anon key.
            // This only succeeds if the "anon" role has DELETE privileges / an RLS
            // policy allows it. If RLS blocks it, we still surface a clear error.
            const del = await supabase
                .from("stories")
                .delete()
                .eq("id", id);
            if (!del.error) {
                return { ok: true, data: true, error: del.error || null, local: removedLocal };
            }
            console.error("[ViltrumDB] Direct delete failed:", del.error.message);
            return { ok: removedLocal, data: removedLocal ? true : null, error: del.error, local: removedLocal };
        } catch (err) {
            console.warn("[ViltrumDB] Unexpected error deleting story:", err);
            return { ok: removedLocal, data: removedLocal ? true : null, error: err, local: removedLocal };
        }
    }

    /** @returns {boolean} whether a live DB client is connected */
    function isReady() {
        return !!init();
    }

    /* ============================================================
       AUTH (Supabase email/password)
       The admin panel uses real auth. The delete RPC enforces that
       the caller is an authenticated admin on the server.
       ============================================================ */

    /**
     * Sign in with email + password via Supabase Auth.
     * @param {string} email
     * @param {string} password
     * @returns {Promise<{ data: any|null, error: Error|null, useDemo: boolean }>}
     */
    async function signIn(email, password) {
        const supabase = init();
        if (!supabase || !supabase.auth) return { data: null, error: new Error("no-client"), useDemo: true };
        try {
            const { data, error } = await supabase.auth.signInWithPassword({ email, password });
            if (error) return { data: null, error, useDemo: false };
            return { data, error: null, useDemo: false };
        } catch (err) {
            return { data: null, error: err, useDemo: false };
        }
    }

    /**
     * Create a new account with email + password.
     * The first account created becomes an admin via the DB trigger.
     * @param {string} email
     * @param {string} password
     * @returns {Promise<{ data: any|null, error: Error|null, useDemo: boolean }>}
     */
    async function signUp(email, password) {
        const supabase = init();
        if (!supabase || !supabase.auth) return { data: null, error: new Error("no-client"), useDemo: true };
        try {
            const { data, error } = await supabase.auth.signUp({ email, password });
            if (error) return { data: null, error, useDemo: false };
            return { data, error: null, useDemo: false };
        } catch (err) {
            return { data: null, error: err, useDemo: false };
        }
    }

    /** @returns {Promise<{ data: any|null, error: Error|null, useDemo: boolean }>} sign out */
    async function signOut() {
        const supabase = init();
        if (!supabase || !supabase.auth) return { data: null, error: new Error("no-client"), useDemo: true };
        try {
            const { error } = await supabase.auth.signOut();
            if (error) return { data: null, error, useDemo: false };
            return { data: { signedOut: true }, error: null, useDemo: false };
        } catch (err) {
            return { data: null, error: err, useDemo: false };
        }
    }

    /** @returns {Promise<{ user: object|null }>} the current signed-in user, if any */
    async function currentUser() {
        const supabase = init();
        if (!supabase || !supabase.auth) return { user: null };
        try {
            const { data } = await supabase.auth.getSession();
            return { user: (data && data.session && data.session.user) || null };
        } catch (err) {
            return { user: null };
        }
    }

    /**
     * Subscribe to auth state changes.
     * @param {(user: object|null) => void} cb
     * @returns {() => void} unsubscribe function
     */
    function onAuthStateChange(cb) {
        const supabase = init();
        if (!supabase || !supabase.auth) {
            cb(null);
            return () => {};
        }
        try {
            const { data } = supabase.auth.onAuthStateChange((_event, session) => {
                cb((session && session.user) || null);
            });
            return () => { if (data && data.subscription) data.subscription.unsubscribe(); };
        } catch (err) {
            cb(null);
            return () => {};
        }
    }

/**
     * Check whether the currently signed-in user is a server-registered admin.
     * Calls the `is_admin()` SECURITY DEFINER RPC.
     * @returns {Promise<{ admin: boolean, error: Error|null }>}
     */
    async function isAdmin() {
        const supabase = init();
        if (!supabase || !supabase.auth) return { admin: false, error: new Error("no-client") };
        try {
            const { data, error } = await supabase.rpc("is_admin");
            if (error) return { admin: false, error };
            return { admin: !!data, error: null };
        } catch (err) {
            return { admin: false, error: err };
        }
    }

/**
     * Check whether ANY admin account already exists in the database.
     * Calls the `admins_exist()` SECURITY DEFINER RPC. Used to block a
     * second admin sign-up.
     * @returns {Promise<{ exists: boolean, error: Error|null }>}
     */
    async function adminsExist() {
        const supabase = init();
        if (!supabase) return { exists: false, error: new Error("no-client") };
        try {
            const { data, error } = await supabase.rpc("admins_exist");
            if (error) return { exists: false, error };
            return { exists: !!data, error: null };
        } catch (err) {
            return { exists: false, error: err };
        }
    }

    /* ============================================================
       REALTIME — Listen for new stories so the feed can refresh
       automatically when someone posts.
       ============================================================ */

    /**
     * Subscribe to realtime INSERT events on the stories table.
     * @param {(newStory: object|null) => void} cb - called with the inserted row
     * @returns {() => void} unsubscribe function
     */
    function subscribeToStories(cb) {
        const supabase = init();
        if (!supabase || !supabase.channel) {
            if (cb) cb(null);
            return () => {};
        }
        try {
            const channel = supabase
                .channel("viltrum-stories-realtime")
                .on(
                    "postgres_changes",
                    { event: "INSERT", schema: "public", table: "stories" },
                    (payload) => {
                        if (cb) cb((payload && payload.new) || null);
                    }
                )
                .subscribe();

            return () => {
                try {
                    supabase.removeChannel(channel);
                } catch (err) {
                    console.warn("[ViltrumDB] Could not remove channel:", err);
                }
            };
        } catch (err) {
            console.warn("[ViltrumDB] Realtime subscribe failed:", err);
            return () => {};
        }
    }

    return {
        init,
        fetchApprovedStories,
        fetchStats,
        insertStory,
        clearAllStories,
deleteExpiredStories,
        fetchAllStories,
        fetchStoryImages,
        deleteStory,
        signIn,
        signUp,
        signOut,
        currentUser,
        onAuthStateChange,
        isAdmin,
        adminsExist,
        subscribeToStories,
        isReady
    };
})();

