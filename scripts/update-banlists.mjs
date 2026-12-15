import { writeFile } from "node:fs/promises";

const OMEGA = "https://omega.duelistsunite.org/banlist-timeline";
const FORMATS = "https://formatlibrary.com/api/formats";
const OUTPUT = new URL("../src-tauri/resources/banlists/tcg.json", import.meta.url);
const HEADERS = { "User-Agent": "yugi-draft banlist updater" };
const GROUPS = { Forbidden: "forbidden", Limited: "limited", "Semi-Limited": "semiLimited" };
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(url, as) {
  const response = await fetch(url, { headers: HEADERS });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return as === "json" ? response.json() : response.text();
}

const monthName = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/** The "Full list" section only: each page shows first what changed, then the whole list. */
function fullList(date, html) {
  const start = html.indexOf('aria-labelledby="bl-full"');
  const end = html.indexOf("</section>", start);
  if (start < 0 || end < 0) throw new Error(`${date}: no full list`);
  const section = html.slice(start, end);
  const total = Number(section.match(/>Full list · (\d+)</)?.[1]);
  const list = { forbidden: [], limited: [], semiLimited: [] };
  const heading = /<b[^>]*>(Forbidden|Limited|Semi-Limited)<\/b><span[^>]*>(\d+)<\/span><\/h4>/g;
  const found = [...section.matchAll(heading)];
  found.forEach((match, index) => {
    const body = section.slice(match.index, found[index + 1]?.index ?? section.length);
    const codes = [
      ...new Set([...body.matchAll(/href="\/wiki\/card\/(\d+)"/g)].map((m) => Number(m[1]))),
    ];
    if (codes.length !== Number(match[2]))
      throw new Error(`${date}: ${match[1]} has ${codes.length} cards, the page says ${match[2]}`);
    list[GROUPS[match[1]]] = codes.sort((a, b) => a - b);
  });
  const count = list.forbidden.length + list.limited.length + list.semiLimited.length;
  if (found.length !== 3 || count !== total)
    throw new Error(`${date}: read ${count} cards, the page says ${total}`);
  return list;
}

const timeline = await get(`${OMEGA}/2002-05-07`);
const dates = [
  ...new Set(
    [...timeline.matchAll(/href="\/banlist-timeline\/(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]),
  ),
].sort();
if (new Set(dates.map(monthName)).size !== dates.length) throw new Error("two lists in one month");

const formats = new Map();
for (const format of await get(FORMATS, "json")) {
  if (format.category !== "TCG" || !format.date) continue;
  const known = formats.get(format.banlist);
  if (!known || format.date < known.date) formats.set(format.banlist, format);
}

const lists = [];
for (const date of dates) {
  const format = formats.get(monthName(date));
  lists.push({
    date,
    ...(format ? { format: format.name, formatDate: format.date } : {}),
    ...fullList(date, await get(`${OMEGA}/${date}`)),
  });
  console.log(date, format?.name ?? "-");
  await pause(400);
}

const data = {
  source:
    "TCG Forbidden & Limited Lists from YGO Omega (Yugipedia's Historic Forbidden/Limited Chart); format names and card cutoffs from FormatLibrary",
  lists,
};
const json = JSON.stringify(data, null, 1).replace(
  /\[\n\s+([\d,\n\s]+?)\n\s+\]/g,
  (_, codes) => `[${codes.replace(/\s+/g, "")}]`,
);
await writeFile(OUTPUT, `${json}\n`);
console.log(`${lists.length} lists written`);
