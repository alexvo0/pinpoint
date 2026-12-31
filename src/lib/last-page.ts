/**
 * The pages you opened last, kept on this device as they stood, so that one is there at once while the new one loads: the
 * same idea as your last Home (src/lib/last-home.ts), for a list, a thing, Explore, a profile and the diary. Only for
 * whoever is signed in, only a plain address, and gone when they sign out. It is a picture to look at: its links work, and
 * a tap on a button in it is done again on the real one.
 */
const PAGE = "page:", INDEX = "pages";
/** One page, and all of them together, in letters: logs that wait need the room more. */
const MOST = 150_000, MOST_ALL = 1_400_000, MOST_PAGES = 30;
/** How many screens of a long page are kept. */
const SCREENS = 2;
type Kept = { user: string; day: string; html: string; /** The look of what is around it, for when it stands somewhere else (src/components/going.tsx). */ main?: string };
type Entry = { path: string; size: number };

const index = (): Entry[] => { try { return JSON.parse(localStorage.getItem(INDEX) ?? "[]") as Entry[]; } catch { return []; } };
const drop = (path: string) => localStorage.removeItem(PAGE + path);

export function keepPage(path: string, box: Element) {
  try {
    const user = localStorage.getItem("me");
    if (!user) return;
    const copy = box.cloneNode(true) as Element;
    // Only the first screens: nobody is further down before the real page is in.
    const far = SCREENS * innerHeight - scrollY, rows = copy.querySelectorAll("li");
    box.querySelectorAll("li").forEach((row, i) => { if (row.getBoundingClientRect().top > far) rows[i].remove(); });
    // The map you can move is a drawing that can't be copied: the still one below it takes its place.
    copy.querySelectorAll("dialog[data-map]").forEach((map) => {
      const still = document.createElement("div");
      // Small, also when it was large at that moment.
      still.className = map.getAttribute("data-small") ?? map.className;
      if (map.firstElementChild) { map.firstElementChild.classList.remove("invisible"); still.append(map.firstElementChild); }
      map.replaceWith(still);
    });
    // What is shown once (data-once) has been seen by the next time.
    copy.querySelectorAll("script,dialog,template,option:nth-child(n+3),[data-once]").forEach((x) => x.remove());
    copy.querySelectorAll("input,textarea").forEach((x) => x.setAttribute("readonly", ""));
    const kept: Kept = { user, day: new Date().toDateString(), html: copy.innerHTML, main: box.closest("main")?.className || box.parentElement?.className }, text = JSON.stringify(kept);
    const rest = index().filter((e) => e.path !== path);
    drop(path);
    const next = text.length > MOST ? rest : [{ path, size: text.length }, ...rest];
    let all = 0;
    const stay = next.filter((e, i) => { all += e.size; const ok = i < MOST_PAGES && all <= MOST_ALL; if (!ok) drop(e.path); return ok; });
    localStorage.setItem(INDEX, JSON.stringify(stay));
    if (text.length <= MOST) localStorage.setItem(PAGE + path, text);
  } catch { forgetPages(); }
}
/** Signed out, or no room: then without. */
export function forgetPages() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PAGE)) localStorage.removeItem(key);
    localStorage.removeItem(INDEX);
  } catch { /* nothing was kept then */ }
}

/** What a button says it is, to find the same one on the real page. A box says there whether it is ticked, so a tap never undoes what changed meanwhile. */
export const nameOf = (b: Element) => b.getAttribute("aria-label") ?? b.textContent ?? "";

/**
 * Puts the kept page in a box, before the first paint, or only one piece of it (`data-piece`). Runs in the page itself, so
 * it stands on its own. It also hears a tap on a button that is only a picture, on the window for the reason in last-home.ts.
 */
export const PAGE_SCRIPT = `window.fillPage=function(b,p,a){try{
if(!a&&location.search||!/-auth-token(\\.\\d+)?=./.test(document.cookie))return;
var k=JSON.parse(localStorage.getItem("${PAGE}"+(a||location.pathname)));if(!k||k.user!==localStorage.getItem("me"))return;
var t=document.createElement("template");t.innerHTML=k.html;
var n=p?t.content.querySelector('[data-piece="'+p+'"]'):t.content;if(!n)return;
b.replaceChildren.apply(b,Array.from(n.childNodes));b.setAttribute("data-last","");if(k.main)b.setAttribute("data-main",k.main);
if(k.day!==new Date().toDateString())b.querySelectorAll("[data-day-only]").forEach(function(x){x.remove()})
}catch(e){}};
window.addEventListener("click",function(e){var b=e.target.closest("[data-last] button");
if(b&&location.pathname!=="/")window.wantTap={name:b.getAttribute("aria-label")||b.textContent,path:location.pathname,at:Date.now()}},true);`;
declare global { interface Window { fillPage?: (box: Element, piece?: string, /** The page it is about, when that isn't the one on screen. */ path?: string) => void; /** A button was tapped before the page was in. */ wantTap?: { name: string; path: string; at: number } } }
