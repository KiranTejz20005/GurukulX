export const THEME_KEY = "gurukulx-theme"

/**
 * Runs inline before the first paint, so the page never flashes the wrong theme. It stays active for the
 * life of the document: "system" follows later changes of the device setting, and a choice made in
 * another tab is picked up here. Dark is the default. Keep the rule in step with `applyTheme` in useTheme.
 */
export const THEME_SCRIPT = `(function(){
var m=window.matchMedia("(prefers-color-scheme: dark)");
function apply(){var t=null;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){return}
document.documentElement.classList.toggle("dark",t==="system"?m.matches:t!=="light")}
apply();m.addEventListener("change",apply);
window.addEventListener("storage",function(e){if(e.key==="${THEME_KEY}"||e.key===null)apply()});
})()`
