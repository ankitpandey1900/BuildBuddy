// Offer the visitor's own platform first. Windows stays the default when unsure.
(function () {
  var ua = navigator.userAgent;
  var platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
  var phone = /Android|iPhone|iPad|iPod/i.test(ua);
  var os = phone ? "phone" : /mac/i.test(platform) ? "mac" : /linux/i.test(platform) ? "linux" : /win/i.test(platform) ? "windows" : null;

  var current = os && document.querySelector('.platform[data-platform="' + os + '"]');
  if (current) {
    current.classList.add("is-current");
    var mark = document.createElement("p");
    mark.className = "platform-current";
    mark.textContent = "Your system";
    current.querySelector("h3").after(mark);
    current.parentNode.prepend(current);
  }

  var primary = document.querySelector("[data-download]");
  var downloadSection = document.getElementById("download");
  var base = "https://github.com/ankitpandey1900/BuildBuddy/releases/latest/download/";
  if (primary) {
    if (os === "mac") {
      primary.textContent = "Download for macOS";
      primary.href = base + "BuildBuddy_1.0.3_universal.dmg";
    } else if (os === "linux") {
      primary.textContent = "Download for Linux";
      primary.href = base + "BuildBuddy_1.0.3_amd64.AppImage";
    } else if (os === "phone") {
      // BuildBuddy is a desktop app; show all downloads instead of starting one on a phone.
      primary.textContent = "See downloads";
      primary.href = "#download";
    }
  }

  if (!primary && !downloadSection) return;

  // Resolve exact published asset URLs so downloads track the latest GitHub Release automatically.
  fetch("https://api.github.com/repos/ankitpandey1900/BuildBuddy/releases/latest")
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (published) {
      if (!published || published.draft || published.prerelease || !Array.isArray(published.assets) || !published.assets.length) return;

      var publishedVersion = (published.tag_name || "").replace(/^v/i, "");
      if (publishedVersion) {
        var dlTitle = document.getElementById("download-title");
        if (dlTitle) dlTitle.textContent = "Download BuildBuddy " + publishedVersion;
        var note = document.querySelector("[data-platform-note]");
        if (note && note.firstChild && note.firstChild.nodeType === 3) {
          note.firstChild.nodeValue = "Version " + publishedVersion + " for macOS, Windows and Linux. ";
        }
      }

      var suffixes = [".dmg", ".exe", ".msi", ".AppImage", ".deb", ".rpm", "SHA256SUMS.txt"];
      var assetUrls = {};
      suffixes.forEach(function (suffix) {
        var match = published.assets.find(function (a) {
          return a && typeof a.name === "string" && a.name.toLowerCase().endsWith(suffix.toLowerCase()) && a.browser_download_url;
        });
        if (match) assetUrls[suffix] = match.browser_download_url;
      });

      if (primary && os !== "phone") {
        var primarySuffix = os === "mac" ? ".dmg" : os === "linux" ? ".AppImage" : ".exe";
        if (assetUrls[primarySuffix]) primary.href = assetUrls[primarySuffix];
      }

      if (downloadSection) {
        downloadSection.querySelectorAll('a[href*="releases/latest/download/"]').forEach(function (link) {
          var href = link.getAttribute("href") || "";
          var suffix = suffixes.find(function (s) { return href.endsWith(s); });
          if (suffix && assetUrls[suffix]) link.href = assetUrls[suffix];
        });
      }
    })
    .catch(function () { /* keep static fallback URLs */ });
})();

document.querySelectorAll("[data-copy-target]").forEach(function (button) {
  button.addEventListener("click", function () {
    var text = document.getElementById(button.getAttribute("data-copy-target")).innerText;
    navigator.clipboard.writeText(text).then(
      function () { button.textContent = "Copied"; },
      function () { button.textContent = "Select and copy"; }
    );
    setTimeout(function () { button.textContent = "Copy"; }, 2000);
  });
});

// Tour tabs: switch the screenshot; arrow keys move between tabs (WAI-ARIA tabs pattern).
(function () {
  var tabs = Array.prototype.slice.call(document.querySelectorAll(".tour-tabs [role=tab]"));
  var panel = document.getElementById("tour-panel");
  if (!tabs.length || !panel) return;
  var img = panel.querySelector("img");
  var caption = panel.querySelector("figcaption");
  function select(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    });
    img.src = "assets/screens/" + tab.getAttribute("data-shot") + ".webp";
    img.alt = "BuildBuddy " + tab.textContent + " screen";
    caption.textContent = tab.getAttribute("data-caption");
    panel.setAttribute("aria-labelledby", tab.id);
    if (focus) tab.focus();
  }
  tabs.forEach(function (tab, i) {
    tab.addEventListener("click", function () { select(tab, false); });
    tab.addEventListener("keydown", function (e) {
      var next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
      if (next === null) return;
      e.preventDefault();
      select(tabs[(next + tabs.length) % tabs.length], true);
    });
  });
})();

// Theme switch. Light is the default; the choice is remembered per browser.
(function () {
  var button = document.querySelector("[data-theme-toggle]");
  if (!button) return;
  var meta = document.querySelector('meta[name="theme-color"]');
  function apply(theme) {
    var dark = theme === "dark";
    if (dark) document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    button.setAttribute("aria-pressed", dark ? "true" : "false");
    button.setAttribute("aria-label", dark ? "Use light theme" : "Use dark theme");
    if (meta) meta.setAttribute("content", dark ? "#0C0C0E" : "#F5F7FA");
  }
  apply(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  button.addEventListener("click", function () {
    var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    apply(next);
    try { localStorage.setItem("bb-theme", next); } catch (e) { /* not remembered */ }
  });
})();
