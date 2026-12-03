// Starts the feedback tool on the plain demo site. Tests can change the options through window.FEEDBACK_DEMO.
(function () {
  const here = document.currentScript.src;
  FeedbackTool.init(Object.assign({
    repository: "demo/plain", root: new URL("./", here).href, site: new URL("site.js", here).href,
    feedbackEndpoint: "https://script.google.com/macros/s/demo/exec", feedbackBot: "demo-bot", showOpenFeedback: true,
  }, window.FEEDBACK_DEMO || {}));
})();
