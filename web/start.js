// Starts the feedback tool from its own script tag, so a site needs no code of its own. Every page has:
//
//   <script src="<this folder>/start.js" data-repo="owner/name" data-site="pretext"></script>
//
//   data-repo     the public repository that receives feedback as issues, "owner/name"
//   data-site     the site plug-in: the name of one in plugins/ ("pretext" for plugins/pretext-site.js), or the URL of
//                 the site's own
//   data-root     optional: the site's home folder (default: the page's own folder, as in a PreTeXt book)
//   data-forge    optional: the address of the Forgejo host the repository is on, e.g. https://git.idems.international
//                 (default: GitHub)
//   data-open     optional, with data-forge: the site's open.json, which lists open feedback (default: open.json
//                 beside this file)
//   data-relay    optional: the web app that sends anonymous feedback (relay/)
//   data-bot      optional, with data-relay: the account that web app posts as
//   data-markers  optional: "touch" (the default) shows a 💬 beside each part on touch screens, "always" on every
//                 screen, "no" on none
//   data-others   optional: "no" leaves out the button that shows everyone else's open feedback
//
// Addresses are relative to the page. This file loads tool.js and feedback.css from beside itself, with the version
// it was loaded with (?v=…), unless the page has them already. Other options of the tool (tool.js) can be set in
// window.FeedbackToolOptions before the page has loaded; they win over the tag's.
(function () {
  const me = document.currentScript, d = me.dataset;
  const base = new URL(".", me.src).href, v = new URL(me.src).search;
  const page = url => new URL(url, location.href).href;
  if (!d.repo || !d.site) return console.error("The feedback tool's script tag needs data-repo and data-site.");

  const go = () => FeedbackTool.init({
    repository: d.repo,
    root: page(d.root || "."),
    site: /^[\w-]+$/.test(d.site) ? `${base}plugins/${d.site}-site.js${v}` : page(d.site),
    ...(d.forge ? { forge: `${base}plugins/forgejo.js${v}`, forgeURL: d.forge.replace(/\/+$/, ""),
      openFeedback: d.open ? page(d.open) : base + "open.json" } : {}),
    ...(d.relay ? { feedbackEndpoint: d.relay, ...(d.bot ? { feedbackBot: d.bot } : {}) } : {}),
    showOpenFeedback: d.others !== "no",
    markers: d.markers === "always" ? true : d.markers === "no" ? false : "touch",
    ...window.FeedbackToolOptions,
  });
  const ready = () => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", go) : go();

  if (![...document.querySelectorAll("link[rel=stylesheet]")].some(l => l.href.split("?")[0] === base + "feedback.css")) {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = base + "feedback.css" + v;
    document.head.append(css);
  }
  if (window.FeedbackTool) return ready();
  const tool = document.createElement("script");
  tool.src = base + "tool.js" + v;
  tool.onload = ready;
  tool.onerror = () => console.error(`The feedback tool couldn't be loaded from ${tool.src}`);
  document.head.append(tool);
})();
