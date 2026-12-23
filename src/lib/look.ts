/** User agents that are surely a phone. A tablet or a narrow window on a computer is not. */
export const PHONE = /iPhone|iPod|Android.+Mobile/;

export type Look = "system" | "light" | "dark";
export const LOOK_KEY = "theme";

/** Nothing chosen yet: phones start dark, anything else follows the device. "system" is stored when somebody picks it. */
export function currentLook(): Look {
  try {
    const t = localStorage.getItem(LOOK_KEY);
    if (t === "light" || t === "dark" || t === "system") return t;
  } catch { /* private mode */ }
  return PHONE.test(navigator.userAgent) ? "dark" : "system";
}

declare global { interface Window { applyLook?: (look?: Look) => void } }

/**
 * Runs in <head>, before the first paint, so the page never flashes. Says the same as currentLook(), and also gives the
 * bar of the browser the colour of the page. Settings calls it again after a choice.
 */
export const LOOK_SCRIPT = `(function(){var q=matchMedia("(prefers-color-scheme: dark)"),now;
window.applyLook=function(t){if(!t){try{t=localStorage.getItem("${LOOK_KEY}")}catch(e){}if(t!=="light"&&t!=="dark"&&t!=="system")t=${PHONE}.test(navigator.userAgent)?"dark":"system"}
now=t;var c=document.documentElement.classList;c.remove("light","dark");if(t!=="system")c.add(t);
var m=document.getElementById("bar-colour");if(!m){m=document.createElement("meta");m.id="bar-colour";m.name="theme-color";document.head.appendChild(m)}
m.content=t==="dark"||(t==="system"&&q.matches)?"#120E26":"#F4F4F6"};
applyLook();q.addEventListener("change",function(){applyLook(now)})})()`;
