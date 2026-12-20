const REPO = "jlabisdabest-sudo/silverware";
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
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { "Accept": "application/vnd.github+json" }
    });
    if (!response.ok) throw new Error(response.status === 404 ? "No published release found yet." : "Release feed unavailable.");
    const release = await response.json();
    title.textContent = release.name || release.tag_name || "Latest Silverware release";
    $("release-description").textContent = (release.body || "No release notes have been added yet.").slice(0, 260);
    $("release-version").textContent = `VERSION ${release.tag_name || "UNSPECIFIED"}`;
    $("release-date").textContent = `PUBLISHED ${release.published_at ? new Date(release.published_at).toLocaleDateString() : "DATE UNAVAILABLE"}`;
    const button = $("download-button");
    const asset = (release.assets || []).find(a => a.name.toLowerCase().endsWith(".zip") || a.name.toLowerCase().endsWith(".exe")) || (release.assets || [])[0];
    button.href = asset ? asset.browser_download_url : release.html_url;
    button.textContent = asset ? `Download ${asset.name} ↗` : "View release ↗";
    button.classList.remove("disabled");
  } catch (error) {
    title.textContent = "No release available";
    $("release-description").textContent = `${error.message} You can still visit the repository's releases page.`;
    $("release-version").textContent = "VERSION —";
    $("release-date").textContent = "DATE —";
    const button = $("download-button");
    button.href = `https://github.com/${REPO}/releases`;
    button.textContent = "View GitHub releases ↗";
    button.classList.remove("disabled");
  }
}
loadRelease();