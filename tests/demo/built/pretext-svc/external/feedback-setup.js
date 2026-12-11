// Starts the feedback tool on the demo book. PreTeXt adds this file to every page (html.js.extra in project.ptx), but
// can't give it settings, so it adds the tool's script tag with the book's.
(function () {
  const tag = document.createElement("script");
  tag.src = new URL("../../../../../web/start.js", document.currentScript.src).href;   // this repository's web/ folder
  Object.assign(tag.dataset, { repo: "demo/book", site: "pretext", relay: "https://script.google.com/macros/s/demo/exec", bot: "demo-bot" });
  document.head.append(tag);
})();
