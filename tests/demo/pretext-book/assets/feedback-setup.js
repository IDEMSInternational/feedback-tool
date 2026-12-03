// Starts the feedback tool on the demo book, as a book's own start-up script does. PreTeXt adds it to every page
// (html.js.extra in project.ptx). Tests can change the options through window.FEEDBACK_DEMO.
(function () {
  const me = document.currentScript;
  const tool = new URL("../../../../../web/", me.src).href;   // this repository's web/ folder
  const root = new URL("../", me.src).href;                    // the book's home folder
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = tool + "feedback.css";
  document.head.appendChild(css);
  const s = document.createElement("script"); s.src = tool + "tool.js";
  s.onload = () => FeedbackTool.init(Object.assign({
    repository: "demo/book", root, site: tool + "plugins/pretext-site.js",
    feedbackEndpoint: "https://script.google.com/macros/s/demo/exec", feedbackBot: "demo-bot",
    showOpenFeedback: true, markers: "touch",
  }, window.FEEDBACK_DEMO || {}));
  document.body.appendChild(s);
})();
