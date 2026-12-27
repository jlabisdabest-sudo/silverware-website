const LAUNCHER_REPO = "jlabisdabest-sudo/silverware-launcher";
const $ = (id) => document.getElementById(id);

const menu = document.querySelector(".menu-toggle");
if (menu) menu.addEventListener("click", () => {
  const nav = document.querySelector(".nav-links");
  const open = nav.classList.toggle("open");
  menu.setAttribute("aria-expanded", String(open));
});

async function loadRelease() {
  const title = $("release-title");
  if (!title) return;

  const description = $("release-description");
  const version = $("release-version");
  const date = $("release-date");
  const button = $("download-button");

  try {
    const response = await fetch(
      `https://api.github.com/repos/${LAUNCHER_REPO}/releases/latest`,
      { headers: { "Accept": "application/vnd.github+json" } }
    );

    if (response.status === 404) {
      throw new Error("The launcher release has not been published yet.");
    }
    if (!response.ok) throw new Error("The launcher release feed is unavailable.");

    const release = await response.json();
    const assets = Array.isArray(release.assets) ? release.assets : [];

    // Never offer a DLL, source archive, or arbitrary asset as the website download.
    const launcher = assets.find(asset =>
      typeof asset.name === "string" &&
      asset.name.toLowerCase().endsWith(".exe") &&
      typeof asset.browser_download_url === "string"
    );

    title.textContent = release.name || release.tag_name || "Latest Silverware launcher";
    description.textContent = (release.body || "No release notes have been added yet.").slice(0, 260);
    version.textContent = `VERSION ${release.tag_name || "UNSPECIFIED"}`;
    date.textContent = `PUBLISHED ${release.published_at ? new Date(release.published_at).toLocaleDateString() : "DATE UNAVAILABLE"}`;

    if (!launcher) {
      button.removeAttribute("href");
      button.classList.add("disabled");
      button.setAttribute("aria-disabled", "true");
      button.textContent = "Launcher installer not attached";
      description.textContent += " This release does not contain a Windows .exe installer, so no download is offered.";
      return;
    }

    button.href = launcher.browser_download_url;
    button.textContent = `Download Silverware Launcher ↗`;
    button.classList.remove("disabled");
    button.removeAttribute("aria-disabled");
  } catch (error) {
    title.textContent = "Launcher download unavailable";
    description.textContent = `${error.message} The website will not substitute the DLL or a source-code archive.`;
    version.textContent = "VERSION —";
    date.textContent = "DATE —";
    button.removeAttribute("href");
    button.classList.add("disabled");
    button.setAttribute("aria-disabled", "true");
    button.textContent = "Launcher not published yet";
  }
}

loadRelease();
