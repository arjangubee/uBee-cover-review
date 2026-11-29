// Drafts (1.40.0 part 69, Arjang's call 51: "covers or reels she changed that aren't with Pollen yet").
//
// A change she makes to a cover stamps it: changedAt for the post (its text, layout, photos, carousel, caption, song, T),
// reelChangedAt for the reel's own text and framing. Only her own changes count, through the routes below; the passes
// that run by themselves (the layout pass, the color pass) never stamp. A cover is a draft while it has a stamp, isn't
// rejected, and that format isn't with Pollen yet (waiting, leased, booked or posted).
import { draftsOf } from "./draftRules.js";
import { LOCKED } from "./pollen.js";
import { OWNER_SPACE, runIn, store } from "./store.js";

const REEL_ROUTES = /^\/api\/items\/(\d+)\/(?:reel-unlink|reel-style|story-framing)$/;
const POST_ROUTES = new RegExp("^/api/items/(\\d+)/(?:style|edit|quote-toggle|photo|image-edit|swap-photo|restore-original|focus|remix-now|remix-fields"
  + "|regen/pick|slide-bars|slides|slides/from|slides/generate|slides/order|slides/arrange|slides/\\d+/(?:remove|restore|fit|text))$");

/** Middleware, before the item routes: a change that saves stamps its cover as it answers. */
export function draftStamp(req, res, next) {
  if (req.method !== "POST") return next();
  const reel = REEL_ROUTES.exec(req.path);
  const m = reel || POST_ROUTES.exec(req.path);
  if (!m) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 300) {
      runIn(req.space ?? OWNER_SPACE, () => {
        const item = store.getItem(m[1]);
        if (!item) return;
        item[reel ? "reelChangedAt" : "changedAt"] = Date.now();
        store.saveDb();
      });
    }
    return json(body);
  };
  next();
}

export function registerDrafts(app) {
  app.get("/api/drafts", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(draftsOf(store.db.items, LOCKED));
  });
}
