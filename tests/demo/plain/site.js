// The plain demo site's plug-in (see web/tool.js for what a site plug-in provides). Each part people can comment on
// is marked with data-part, its permanent key, and its name is its data-name or the nearest heading's.
(function () {
  const PART = "[data-part]";
  const elFor = key => document.querySelector(`[data-part="${CSS.escape(key)}"]`);
  const headingOf = el => { for (let x = el; x; x = x.previousElementSibling || x.parentElement) if (/^H[1-6]$/.test(x.tagName)) return x; return null; };
  const labelFor = key => {
    const el = elFor(key); if (!el) return "a part of this page";
    if (el.dataset.name) return el.dataset.name;
    const h = headingOf(el); return h && h !== el ? `Paragraph in “${h.textContent.trim()}”` : el.textContent.trim().slice(0, 40);
  };
  FeedbackTool.register("site", {
    targets: PART, keyOf: el => el.closest(PART).dataset.part, elFor, labelFor,
    pageTitle: () => document.title.replace(/ · .*$/, ""),
    ignore: ".demo-toolbar, nav",
  });
})();
