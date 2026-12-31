/**
 * Your last Home, kept on this device as it stood on the page, so that it is there at once while the new one loads. Only for
 * whoever is signed in; gone when they sign out (src/components/waiting.tsx). It is a picture to look at: its links work,
 * its buttons only once the new page is in.
 */
export const LAST_HOME = "home";
/** Which piece of it: all of the left half, or only the lists (their numbers come last). */
export type Piece = "all" | "lists";
type Kept = { user: string; day: string; html: Record<Piece, string> };
/** Room is short, and logs that wait need it more. */
const MOST = 400_000;

export function keepHome(user: string, all: Element, lists: Element) {
  const html = (el: Element) => {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll("script,dialog,template,[data-once]").forEach((x) => x.remove());
    return copy.innerHTML;
  };
  const kept: Kept = { user, day: new Date().toDateString(), html: { all: html(all), lists: html(lists) } };
  const text = JSON.stringify(kept);
  try { if (text.length > MOST) localStorage.removeItem(LAST_HOME); else localStorage.setItem(LAST_HOME, text); } catch { /* no room: then without */ }
}
export function forgetHome() { try { localStorage.removeItem(LAST_HOME); } catch { /* nothing was kept then */ } }

/**
 * Puts the kept piece in a box, before the first paint. Runs in the page itself, so it stands on its own. Only on a plain
 * Home (no part or theme in the address) and with a session, and never what was only true on another day. A tap on the plus
 * of the bar is heard here too, on the window: React stops a tap on what it hasn't taken over yet, and log-host.tsx opens it then.
 */
export const FILL_SCRIPT = `window.fillHome=function(b,p,a){try{
if(!a&&(location.pathname!=="/"||location.search)||!/-auth-token(\\.\\d+)?=./.test(document.cookie))return;
var k=JSON.parse(localStorage.getItem("${LAST_HOME}"));if(!k||k.user!==localStorage.getItem("me"))return;
b.innerHTML=k.html[p];b.setAttribute("data-last","");
if(k.day!==new Date().toDateString())b.querySelectorAll("[data-day-only]").forEach(function(x){x.remove()})
}catch(e){}};
window.addEventListener("click",function(e){if(e.target.closest("[data-log]"))window.wantLog=true},true);`;
declare global { interface Window { fillHome?: (box: Element, piece: Piece, /** For another page than the one on screen. */ ahead?: boolean) => void; /** The plus was tapped before the page was in. */ wantLog?: boolean | string } }
