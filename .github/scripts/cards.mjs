// Renders the profile README images from the GitHub GraphQL API, so the README depends on no third-party card service.
// env: GITHUB_TOKEN, USERNAME (default haringuyendev), PINS (comma list of repo names), OUT (default assets/cards)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const USER = process.env.USERNAME || "haringuyendev";
const PINS = (process.env.PINS || "ai-native-sdlc,aura-ui,context-hub").split(",").map((s) => s.trim()).filter(Boolean);
const OUT = process.env.OUT || "assets/cards";
const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error("GITHUB_TOKEN is required");

const C = { bg: "#0D1117", border: "#38BDF8", title: "#38BDF8", name: "#70a5fd", text: "#38bdae", icon: "#06B6D4", accent: "#bf91f3", grid: "#1f2937", line: "#06B6D4", point: "#F8FAFC" };
const FONT = "'Segoe UI',Ubuntu,'Helvetica Neue',Sans-Serif";
const LANG = { JavaScript: "#f1e05a", TypeScript: "#3178c6", Rust: "#dea584", Python: "#3572A5", "C#": "#178600", Go: "#00ADD8", HTML: "#e34c26", CSS: "#663399", SCSS: "#c6538c", Shell: "#89e051", Java: "#b07219", Kotlin: "#A97BFF", Dart: "#00B4AB", Vue: "#41b883" };
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n));

async function gql(query, variables) {
  const r = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${TOKEN}`, "content-type": "application/json", "user-agent": "profile-cards" },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (!r.ok || j.errors) throw new Error(`GraphQL: ${r.status} ${JSON.stringify(j.errors ?? j)}`);
  return j.data;
}

const data = await gql(
  `query($login:String!){ user(login:$login){ name
    repositories(ownerAffiliations:OWNER, isFork:false, privacy:PUBLIC, first:100, orderBy:{field:STARGAZERS,direction:DESC}){
      totalCount nodes{ name stargazerCount languages(first:10, orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name color } } } } }
    pullRequests{ totalCount } issues{ totalCount } followers{ totalCount }
    contributionsCollection{ totalCommitContributions restrictedContributionsCount
      contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } } }
    repositoriesContributedTo(contributionTypes:[COMMIT,PULL_REQUEST,ISSUE,REPOSITORY], first:1){ totalCount } } }`,
  { login: USER },
);
const u = data.user;
mkdirSync(OUT, { recursive: true });
const write = (name, svg) => writeFileSync(join(OUT, name), svg);
const frame = (w, h, body, label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><rect width="${w}" height="${h}" rx="6" fill="${C.bg}"/><g font-family="${FONT}">${body}</g></svg>\n`;

// stats
{
  const stars = u.repositories.nodes.reduce((a, r) => a + r.stargazerCount, 0);
  const rows = [
    ["Total Stars", stars],
    ["Public commits (last 12 months)", u.contributionsCollection.totalCommitContributions],
    ["Pull Requests", u.pullRequests.totalCount],
    ["Issues", u.issues.totalCount],
    ["Public repositories", u.repositories.totalCount],
    ["Contributed to (last year)", u.repositoriesContributedTo.totalCount],
  ];
  const body = [`<text x="25" y="35" font-size="18" font-weight="600" fill="${C.title}">${esc(u.name || USER)}'s GitHub Stats</text>`];
  rows.forEach(([k, v], i) => {
    const y = 72 + i * 25;
    body.push(`<circle cx="31" cy="${y - 5}" r="4" fill="${C.icon}"/>`);
    body.push(`<text x="45" y="${y}" font-size="14" font-weight="600" fill="${C.text}">${esc(k)}:</text>`);
    body.push(`<text x="300" y="${y}" font-size="14" font-weight="700" fill="${C.text}">${fmt(v)}</text>`);
  });
  write("stats.svg", frame(380, 72 + rows.length * 25, body.join(""), `${USER} GitHub stats`));
}

// top languages (bytes across owned, non-fork repos)
{
  const sizes = new Map();
  for (const r of u.repositories.nodes) for (const e of r.languages.edges) {
    const cur = sizes.get(e.node.name) ?? { size: 0, color: e.node.color };
    cur.size += e.size;
    sizes.set(e.node.name, cur);
  }
  const top = [...sizes.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 6);
  const total = top.reduce((a, [, v]) => a + v.size, 0) || 1;
  const body = [`<text x="25" y="35" font-size="18" font-weight="600" fill="${C.title}">Most Used Languages</text>`];
  let x = 25;
  body.push(`<clipPath id="bar"><rect x="25" y="52" width="250" height="8" rx="4"/></clipPath><g clip-path="url(#bar)">`);
  for (const [name, v] of top) {
    const w = (v.size / total) * 250;
    body.push(`<rect x="${x}" y="52" width="${w}" height="8" fill="${LANG[name] ?? v.color ?? "#8b949e"}"/>`);
    x += w;
  }
  body.push(`</g>`);
  top.forEach(([name, v], i) => {
    const cx = i % 2 === 0 ? 25 : 175, cy = 85 + Math.floor(i / 2) * 25;
    body.push(`<circle cx="${cx + 5}" cy="${cy - 4}" r="5" fill="${LANG[name] ?? v.color ?? "#8b949e"}"/>`);
    body.push(`<text x="${cx + 16}" y="${cy}" font-size="11" fill="${C.text}">${esc(name)} ${((v.size / total) * 100).toFixed(2)}%</text>`);
  });
  write("top-langs.svg", frame(300, 85 + Math.ceil(top.length / 2) * 25, body.join(""), `${USER} most used languages`));
}

// activity graph: last 31 days of contributions
{
  const days = u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays).slice(-31);
  const W = 880, H = 300, P = { l: 50, r: 20, t: 50, b: 40 };
  const max = Math.max(4, ...days.map((d) => d.contributionCount));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const X = (i) => P.l + (i * (W - P.l - P.r)) / (days.length - 1);
  const Y = (v) => H - P.b - (v / top) * (H - P.t - P.b);
  const body = [`<text x="${W / 2}" y="30" text-anchor="middle" font-size="18" font-weight="600" fill="${C.title}">${esc(u.name || USER)}'s Contribution Graph</text>`];
  for (let v = 0; v <= top; v += step) {
    body.push(`<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${C.grid}"/>`);
    body.push(`<text x="${P.l - 10}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="${C.text}">${v}</text>`);
  }
  const pts = days.map((d, i) => `${X(i).toFixed(1)},${Y(d.contributionCount).toFixed(1)}`);
  body.push(`<polygon points="${X(0)},${Y(0)} ${pts.join(" ")} ${X(days.length - 1)},${Y(0)}" fill="${C.line}" fill-opacity="0.15"/>`);
  body.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="${C.line}" stroke-width="2" stroke-linejoin="round"/>`);
  days.forEach((d, i) => {
    body.push(`<circle cx="${X(i)}" cy="${Y(d.contributionCount)}" r="3" fill="${C.point}"><title>${d.date}: ${d.contributionCount}</title></circle>`);
    if (i % 3 === 0 || i === days.length - 1) body.push(`<text x="${X(i)}" y="${H - P.b + 20}" text-anchor="middle" font-size="11" fill="${C.text}">${+d.date.slice(8)}</text>`);
  });
  body.push(`<text x="${W / 2}" y="${H - 4}" text-anchor="middle" font-size="11" fill="${C.text}">Days (${days[0].date} – ${days[days.length - 1].date})</text>`);
  write("activity.svg", frame(W, H, body.join(""), `${USER} contributions over the last 31 days`));
}

// repo pin cards
{
  const fields = "name description stargazerCount forkCount primaryLanguage{ name color }";
  const pinData = await gql(
    `query($login:String!){ ${PINS.map((p, i) => `p${i}: repository(owner:$login, name:${JSON.stringify(p)}){ ${fields} }`).join(" ")} }`,
    { login: USER },
  );
  const byName = new Map(Object.values(pinData).filter(Boolean).map((r) => [r.name, r]));
  const wrap = (text, maxPx = 360, per = 6.4, maxLines = 3) => {
    const lines = []; let cur = "";
    for (const w of String(text ?? "").split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (next.length * per > maxPx && cur) { lines.push(cur); cur = w; } else cur = next;
    }
    if (cur) lines.push(cur);
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while ((last + " …").length * per > maxPx) last = last.replace(/\s*\S+$/, "");
    kept[maxLines - 1] = `${last} …`;
    return kept;
  };
  const REPO = "M2 2.5A2.5 2.5 0 014.5 0h8.75a.75.75 0 01.75.75v12.5a.75.75 0 01-.75.75h-2.5a.75.75 0 110-1.5h1.75v-2h-8a1 1 0 00-.714 1.7.75.75 0 01-1.072 1.05A2.495 2.495 0 012 11.5v-9zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 011-1h8z";
  const STAR = "M8 .25a.75.75 0 01.673.418l1.882 3.815 4.21.612a.75.75 0 01.416 1.279l-3.046 2.97.719 4.192a.75.75 0 01-1.088.791L8 12.347l-3.766 1.98a.75.75 0 01-1.088-.79l.72-4.194L.818 6.374a.75.75 0 01.416-1.28l4.21-.611L7.327.668A.75.75 0 018 .25z";
  const FORK = "M5 3.25a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm0 2.122a2.25 2.25 0 10-1.5 0v.878A2.25 2.25 0 005.75 8.5h1.5v2.128a2.251 2.251 0 101.5 0V8.5h1.5a2.25 2.25 0 002.25-2.25v-.878a2.25 2.25 0 10-1.5 0v.878a.75.75 0 01-.75.75h-4.5A.75.75 0 015 6.25v-.878zm3.75 7.378a.75.75 0 11-1.5 0 .75.75 0 011.5 0zm3-8.75a.75.75 0 100-1.5.75.75 0 000 1.5z";
  for (const name of PINS) {
    const r = byName.get(name);
    if (!r) { console.warn(`no repo ${name}`); continue; }
    const lines = wrap(r.description);
    // every card has room for 3 description lines, so cards side by side share one height
    const sy = 66 + 2 * 16 + 30;
    const H = sy + 20;
    let x = 25;
    const stats = [];
    if (r.primaryLanguage) {
      const lc = LANG[r.primaryLanguage.name] ?? r.primaryLanguage.color ?? "#8b949e";
      stats.push(`<circle cx="${x + 6}" cy="${sy - 4}" r="6" fill="${lc}"/><text x="${x + 18}" y="${sy}" font-size="12" fill="${C.text}">${esc(r.primaryLanguage.name)}</text>`);
      x += 18 + r.primaryLanguage.name.length * 7 + 18;
    }
    if (r.stargazerCount > 0) {
      stats.push(`<svg x="${x}" y="${sy - 12}" width="16" height="16" viewBox="0 0 16 16"><path fill="${C.accent}" d="${STAR}"/></svg><text x="${x + 22}" y="${sy}" font-size="12" fill="${C.text}">${r.stargazerCount}</text>`);
      x += 22 + String(r.stargazerCount).length * 8 + 18;
    }
    if (r.forkCount > 0) stats.push(`<svg x="${x}" y="${sy - 12}" width="16" height="16" viewBox="0 0 16 16"><path fill="${C.accent}" d="${FORK}"/></svg><text x="${x + 22}" y="${sy}" font-size="12" fill="${C.text}">${r.forkCount}</text>`);
    const body = `<rect x="0.5" y="0.5" rx="4.5" width="399" height="${H - 1}" fill="${C.bg}" stroke="${C.border}"/>`
      + `<svg x="25" y="22" width="16" height="16" viewBox="0 0 16 16"><path fill="${C.accent}" d="${REPO}"/></svg>`
      + `<text x="50" y="36" font-size="18" font-weight="600" fill="${C.name}">${esc(name)}</text>`
      + lines.map((l, i) => `<text x="25" y="${66 + i * 16}" font-size="13" fill="${C.text}">${esc(l)}</text>`).join("")
      + stats.join("");
    write(`pin-${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${H}" viewBox="0 0 400 ${H}" role="img" aria-label="${esc(name)}: ${esc(r.description)}"><g font-family="${FONT}">${body}</g></svg>\n`);
  }
}
console.log(`cards written to ${OUT}`);
