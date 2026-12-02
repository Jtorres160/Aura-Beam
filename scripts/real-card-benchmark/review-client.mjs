const $ = (id) => document.getElementById(id);
const form = $("label");
const control = (name) => form.elements.namedItem(name);
let entries = [];
let visible = [];
let selected;
let currentPrediction;
let saving = false;
const gameName = { POKEMON: "Pokémon", YUGIOH: "Yu-Gi-Oh!", MTG: "Magic: The Gathering" };
const headline = (card) => [card?.name, gameName[card?.game]].filter(Boolean).join(" · ");
const printing = (card) => [card?.set, card?.setCode, card?.collectorNumber && "#" + card.collectorNumber]
  .filter(Boolean).join(" · ");
const showMessage = (text) => { $("message").textContent = text; };
const displayArt = (image, value) => {
  const url = typeof value === "string" && value.startsWith("https://") ? value : null;
  image.hidden = !url;
  if (url) image.src = url;
  else image.removeAttribute("src");
  return Boolean(url);
};
const make = (tag, text) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
};

function updateQueue() {
  const target = $("filter").value;
  const query = $("search").value.trim().toLowerCase();
  visible = entries.filter((entry) => (
    (target === "all" || (target === "reviewed" && entry.label) || (target === "unreviewed" && !entry.label) ||
      (target === "failed" && ["error", "retake", "unreadable"].includes(entry.scan?.status))) &&
    (!query || (entry.files.join(" ") + " " + (entry.scan?.predicted?.name ?? "")).toLowerCase().includes(query))
  ));
  $("queue").replaceChildren(...visible.map((entry) => {
    const button = make("button", entry.files[0]);
    button.type = "button";
    button.append(make("small", entry.label ? `Reviewed · ${entry.label.status}` : entry.scan?.predicted?.name ?? entry.scan?.status ?? "Pending"));
    button.setAttribute("aria-current", String(entry.id === selected?.id));
    button.addEventListener("click", () => open(entry));
    return button;
  }));
  const scanned = entries.filter((entry) => entry.scan).length;
  $("counts").textContent = `${scanned}/${entries.length} scanned · ${entries.filter((entry) => entry.label).length} reviewed`;
}

function fillCard(card) {
  for (const [name, value] of Object.entries({
    name: card?.name, game: card?.game, set: card?.set, setCode: card?.setCode,
    collectorNumber: card?.collectorNumber, printingId: card?.printingId,
  })) control(name).value = value ?? "";
  control("printingConfirmed").checked = false;
}

function open(entry) {
  selected = entry;
  currentPrediction = entry.scan?.predicted ?? null;
  $("detail").hidden = false;
  $("filename").textContent = entry.files[0];
  $("scan-state").textContent = [
    entry.scan?.status ?? "Awaiting scan", entry.scan?.latencyMs != null && `${entry.scan.latencyMs} ms`,
    !currentPrediction && gameName[entry.scan?.detectedGame],
    entry.prior && "Previously benchmarked photo",
    entry.tuning && "Used for tuning",
    entry.files.length > 1 && `${entry.files.length} byte-identical files`, entry.scan?.message,
  ].filter(Boolean).join(" · ");
  const photo = $("photo");
  photo.hidden = !entry.scan?.photo;
  $("photo-none").hidden = Boolean(entry.scan?.photo);
  if (entry.scan?.photo) photo.src = "/preview/" + entry.id;
  else photo.removeAttribute("src");
  $("download").href = "/original/" + entry.id;
  $("prediction-label").textContent = currentPrediction?.accepted ? "Aura’s accepted match" : "Aura’s suggested match";
  $("artwork-none").hidden = displayArt($("artwork"), currentPrediction?.artwork);
  $("prediction").textContent = currentPrediction
    ? [headline(currentPrediction), printing(currentPrediction) || "Printing unresolved"].filter(Boolean).join(" · ")
    : "No card match available";
  $("candidates").replaceChildren(...(entry.scan?.topThree?.length ? entry.scan.topThree.map((card, index) => {
    const tile = make("article");
    const image = make("img");
    image.loading = "lazy";
    image.alt = `${card.name} catalog reference`;
    if (displayArt(image, card.artwork)) tile.append(image);
    tile.append(make("strong", `${index + 1}. ${headline(card)}`), make("p", printing(card) || "Printing unresolved"));
    const use = make("button", "Use candidate");
    use.type = "button";
    use.addEventListener("click", () => {
      fillCard(card);
      control("name").focus();
      showMessage("Candidate copied to the form. Verify it against the photograph before saving.");
    });
    tile.append(use);
    return tile;
  }) : [make("p", "No candidates from this scan.")]));
  $("evidence").textContent = JSON.stringify(entry.scan?.evidence ?? {}, null, 2);
  const label = entry.label;
  if (label?.status === "card") {
    fillCard({ ...label, ...label.printing, printingId: label.printing?.id });
    control("printingConfirmed").checked = Boolean(label.printing);
  } else fillCard(label ? null : currentPrediction);
  for (const [name, fallback] of Object.entries({ blur: "unknown", lighting: "unknown", group: "", split: "", notes: "" })) {
    control(name).value = label?.[name] ?? fallback;
  }
  $("saved-state").textContent = label ? `Saved · ${label.status}` : "Unreviewed";
  $("group-hint").hidden = !entry.groupHint;
  $("group-hint").textContent = entry.groupHint ? `Use similar-photo hint ${entry.groupHint}` : "";
  $("confirm").disabled = !currentPrediction?.game || !currentPrediction?.name;
  updateQueue();
}

async function refresh() {
  const res = await fetch("/api/state");
  const state = await res.json();
  if (!res.ok) throw new Error(state.error);
  entries = state.entries;
  $("unsupported").hidden = state.unsupported.length === 0;
  $("unsupported-list").replaceChildren(...state.unsupported.map((entry) => make("li", `${entry.file} · ${entry.reason}`)));
  updateQueue();
  if (!selected && visible.length) open(visible[0]);
  if (selected && !selected.scan) {
    const updated = entries.find((entry) => entry.id === selected.id);
    if (updated?.scan && !form.matches(":focus-within")) open(updated);
  }
}

async function save(status, usePrediction) {
  if (!selected || saving) return;
  const entry = selected;
  const values = Object.fromEntries(new FormData(form));
  const data = { ...values, status, printingConfirmed: control("printingConfirmed").checked };
  if (usePrediction) {
    data.name = currentPrediction.name;
    data.game = currentPrediction.game;
    // Confirming the predicted identity cannot silently bless a different
    // printing ID that the collector previously copied into the form.
    if (values.name !== data.name || values.game !== data.game) {
      showMessage("The form has a different identity. Save it as a correction.");
      return;
    }
  }
  saving = true;
  try {
    const res = await fetch("/api/labels/" + entry.id, {
      method: "PUT", headers: { "Content-Type": "application/json", "X-Review-Token": document.body.dataset.token },
      body: JSON.stringify(data),
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error);
    entry.label = result;
    $("saved-state").textContent = `Saved · ${result.status}`;
    updateQueue();
    showMessage("Collector verification saved.");
  } catch (error) {
    showMessage(error.message);
  } finally {
    saving = false;
  }
}

for (const name of ["name", "game", "set", "setCode", "collectorNumber"]) {
  control(name).addEventListener("input", () => { control("printingId").value = ""; });
}
$("group-hint").addEventListener("click", () => { control("group").value = selected.groupHint; });
$("refresh").addEventListener("click", () => refresh().then(() => showMessage("Scan queue refreshed.")).catch((err) => showMessage(err.message)));
$("search").addEventListener("input", updateQueue);
$("filter").addEventListener("change", updateQueue);
for (const [id, step] of [["prev", -1], ["next", 1]]) {
  $(id).addEventListener("click", () => {
    const index = visible.findIndex((entry) => entry.id === selected?.id);
    const target = visible[index < 0 ? 0 : (index + step + visible.length) % visible.length];
    if (target) open(target);
  });
}
form.addEventListener("submit", (event) => { event.preventDefault(); void save("card", false); });
$("confirm").addEventListener("click", () => { void save("card", true); });
$("unreadable").addEventListener("click", () => { void save("unreadable", false); });
$("negative").addEventListener("click", () => { void save("negative", false); });
refresh().catch((err) => showMessage(err.message));
