# VILTRUM — Remove "Read More / Expand" Feature

## Goal
Remove all "read more / expand" dropdown behavior from story cards and the
admin rows (text collapse + chevron), while keeping the fullscreen image/GIF
lightbox working.

## Steps
- [x] 1. `js/app.js` — `storyCard()`: removed expand bits (image renders
       directly, full text, no chevron).
- [x] 2. `js/app.js` — `adminStoryRow()`: removed the `admin-item-cheveron` block.
- [x] 3. `js/app.js` — `renderAdminList()`: removed the `.admin-item`
       click-to-expand wiring (delete wiring kept).
- [x] 4. `js/app.js` — removed `wireStoryExpand()` and its call in
       `renderStories()`.
- [x] 5. `css/styles.css` — removed expand-related CSS rules
       (`.card-text`, `.card-media-holder`, `.expand-hint`, `.story-card.expanded`,
       `.admin-item .admin-item-content` clamp, `.admin-item-cheveron`,
       `.admin-item.expanded`). Kept all lightbox styles.
- [x] 6. Verified `initLightbox()` is still present and wired in the boot
       sequence; lightbox markup in `stories.html` / `admin.html` preserved.

## Acceptance
- No dropdown / read-more / chevron anywhere.
- Story text is shown in full; admin rows show full content.
- Lightbox still opens/closes normally when a story/admin photo/GIF is tapped.

---

# VILTRUM — Fix "Can't Post a Story"

## Root cause
In `refreshStories()` and `adminLoadStories()` in `js/app.js`, the dedupe built
its id set from the local story list itself:

```js
const localIds = new Set(local.map((s) => s.id));
const merged = [...dbStories, ...local.filter((s) => !localIds.has(s.id))];
```

`local.filter((s) => !localIds.has(s.id))` always returns `[]` because every id
in `local` IS in `localIds`. So newly posted local-only stories were silently
dropped from the feed even though "Story shared!" appeared.

## Fix
Build the id set from the DB rows so local-only stories are kept:

```js
const dbIds = new Set(dbStories.map((s) => s.id));
const merged = [...dbStories, ...local.filter((s) => !dbIds.has(s.id))];
```

Applied in both `refreshStories()` (public feed) and `adminLoadStories()`
(admin list).
</content>
