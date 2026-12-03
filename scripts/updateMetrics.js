import fs from "fs";
import path from "path";
import crypto from "crypto";

const OWNER = "Khurram-Devs";
const API = "https://api.github.com/graphql";
const ASSETS = "assets";
const README = "README.md";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const THEMES = {
  dark: {
    bg: "#161b22",
    border: "#30363d",
    text: "#e6edf3",
    muted: "#8b949e",
    faint: "#6e7681",
    levels: ["#21262d", "#0e4429", "#006d32", "#26a641", "#39d353"],
  },
  light: {
    bg: "#ffffff",
    border: "#d0d7de",
    text: "#1f2328",
    muted: "#57606a",
    faint: "#6e7781",
    levels: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
  },
};

const QUERY = `query($login: String!) {
  user(login: $login) {
    login
    name
    createdAt
    followers { totalCount }
    following { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: {field: PUSHED_AT, direction: DESC}) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        primaryLanguage { name color }
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const fmt = (n) => Number(n).toLocaleString("en-US");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plural = (n) => `${n} day${n === 1 ? "" : "s"}`;

function computeStreaks(days) {
  const today = new Date().toISOString().slice(0, 10);
  const sorted = [...days]
    .filter((day) => day.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  let longest = 0;
  let run = 0;
  for (const day of sorted) {
    if (day.contributionCount > 0) {
      run++;
      longest = Math.max(longest, run);
    } else {
      run = 0;
    }
  }

  let i = sorted.length - 1;
  if (i >= 0 && sorted[i].contributionCount === 0) i--;
  let current = 0;
  while (i >= 0 && sorted[i].contributionCount > 0) {
    current++;
    i--;
  }

  return { current, longest };
}

function levelThresholds(days) {
  const counts = days
    .map((day) => day.contributionCount)
    .filter((count) => count > 0)
    .sort((a, b) => a - b);
  if (!counts.length) return [0, 0, 0];
  const quantile = (p) => counts[Math.min(counts.length - 1, Math.floor(p * counts.length))];
  return [quantile(0.25), quantile(0.5), quantile(0.75)];
}

function levelFor(count, thresholds) {
  if (count <= 0) return 0;
  if (count <= thresholds[0]) return 1;
  if (count <= thresholds[1]) return 2;
  if (count <= thresholds[2]) return 3;
  return 4;
}

function buildDerived(data) {
  const days = data.weeks.flatMap((week) => week.contributionDays);
  return {
    ...data,
    days,
    languageTotal: data.languages.reduce((sum, language) => sum + language.size, 0),
    streaks: computeStreaks(days),
    thresholds: levelThresholds(days),
  };
}

function normalize(user) {
  const repos = user.repositories.nodes;
  const stars = repos.reduce((sum, repo) => sum + repo.stargazerCount, 0);
  const forks = repos.reduce((sum, repo) => sum + repo.forkCount, 0);

  const languageMap = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      const color = edge.node.color || "#8b949e";
      const current = languageMap.get(name) || { name, color, size: 0 };
      current.size += edge.size;
      languageMap.set(name, current);
    }
  }

  return buildDerived({
    login: user.login,
    name: user.name,
    memberSince: new Date(user.createdAt).getUTCFullYear(),
    followers: user.followers.totalCount,
    following: user.following.totalCount,
    repos: user.repositories.totalCount,
    stars,
    forks,
    commits: user.contributionsCollection.totalCommitContributions,
    prs: user.contributionsCollection.totalPullRequestContributions,
    issues: user.contributionsCollection.totalIssueContributions,
    totalContributions: user.contributionsCollection.contributionCalendar.totalContributions,
    weeks: user.contributionsCollection.contributionCalendar.weeks,
    languages: [...languageMap.values()].sort((a, b) => b.size - a.size),
  });
}

function mockWeeks() {
  const weeks = [];
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 364);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  for (let week = 0; week < 53; week++) {
    const days = [];
    for (let day = 0; day < 7; day++) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + week * 7 + day);
      const count = (week * 7 + day) % 9 === 0 ? 0 : (week * 3 + day * 5) % 13;
      days.push({ date: date.toISOString().slice(0, 10), contributionCount: count });
    }
    weeks.push({ contributionDays: days });
  }
  return weeks;
}

function mockData() {
  const weeks = mockWeeks();
  const totalContributions = weeks
    .flatMap((week) => week.contributionDays)
    .reduce((sum, day) => sum + day.contributionCount, 0);

  return buildDerived({
    login: OWNER,
    name: "Khurram Iqbal",
    memberSince: 2023,
    followers: 11,
    following: 16,
    repos: 32,
    stars: 9,
    forks: 3,
    commits: 1168,
    prs: 0,
    issues: 1,
    totalContributions,
    weeks,
    languages: [
      { name: "JavaScript", color: "#f1e05a", size: 7486674 },
      { name: "HTML", color: "#e34c26", size: 1716620 },
      { name: "CSS", color: "#563d7c", size: 1124149 },
      { name: "Dart", color: "#00b4ab", size: 689641 },
      { name: "SCSS", color: "#c6538c", size: 584440 },
      { name: "C#", color: "#178600", size: 261234 },
    ],
  });
}

async function fetchData() {
  const token = process.env.GITHUB_TOKEN || process.env.METRICS_TOKEN;
  if (!token) throw new Error("Missing GITHUB_TOKEN or METRICS_TOKEN env var.");

  const response = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "khurram-profile-metrics",
    },
    body: JSON.stringify({ query: QUERY, variables: { login: OWNER } }),
  });

  if (!response.ok) throw new Error(`GitHub API ${response.status} ${response.statusText}`);
  const json = await response.json();
  if (json.errors?.length) throw new Error(json.errors.map((error) => error.message).join("; "));
  if (!json.data?.user) throw new Error(`No user data returned for ${OWNER}`);

  return normalize(json.data.user);
}

function shell({ w, h, theme, title, subtitle, titleText, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONT}" role="img">
  <title>${esc(titleText)}</title>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="14" fill="${theme.bg}" stroke="${theme.border}"/>
  <text x="20" y="30" font-size="11" font-weight="700" letter-spacing="1.4" fill="${theme.muted}">${title}</text>
  ${subtitle ? `<text x="${w - 20}" y="30" text-anchor="end" font-size="10" fill="${theme.faint}">${subtitle}</text>` : ""}
  ${body}
</svg>`;
}

function renderOverview(data, theme) {
  const W = 480;
  const H = 250;
  const stats = [
    { label: "REPOSITORIES", value: fmt(data.repos) },
    { label: "CONTRIBUTIONS", value: fmt(data.totalContributions) },
    { label: "COMMITS", value: fmt(data.commits) },
    { label: "FOLLOWERS", value: fmt(data.followers) },
  ];
  const positions = [
    { x: 20, y: 78 },
    { x: 250, y: 78 },
    { x: 20, y: 148 },
    { x: 250, y: 148 },
  ];

  const body = `${stats
    .map((stat, index) => {
      const position = positions[index];
      return `<text x="${position.x}" y="${position.y}" font-size="30" font-weight="800" fill="${theme.text}">${stat.value}</text>
  <text x="${position.x}" y="${position.y + 18}" font-size="10" font-weight="600" letter-spacing="1" fill="${theme.muted}">${stat.label}</text>`;
    })
    .join("\n  ")}
  <line x1="20" y1="196" x2="${W - 20}" y2="196" stroke="${theme.border}"/>
  <text x="20" y="222" font-size="10" fill="${theme.faint}">${fmt(data.stars)} stars · member since ${data.memberSince}</text>`;

  return shell({
    w: W,
    h: H,
    theme,
    title: "GITHUB OVERVIEW",
    subtitle: `@${data.login}`,
    titleText: `GitHub overview: ${data.repos} public repositories, ${data.totalContributions} contributions, ${data.commits} commits, ${data.followers} followers`,
    body,
  });
}

function renderLanguages(data, theme) {
  const W = 480;
  const H = 250;
  const barX = 20;
  const barY = 48;
  const barW = W - 40;
  const barH = 10;

  const top = data.languages.slice(0, 5).map((language) => ({
    ...language,
    pct: (language.size / data.languageTotal) * 100,
  }));
  const otherSize = data.languages.slice(5).reduce((sum, language) => sum + language.size, 0);
  const items = [...top];
  if (otherSize > 0) {
    items.push({
      name: "Other",
      color: theme.faint,
      size: otherSize,
      pct: (otherSize / data.languageTotal) * 100,
    });
  }

  let offset = 0;
  const segments = items
    .map((language) => {
      const width = (language.pct / 100) * barW;
      const segment = `<rect x="${barX + offset}" y="${barY}" width="${width}" height="${barH}" fill="${language.color}"/>`;
      offset += width;
      return segment;
    })
    .join("");

  const list = items
    .slice(0, 6)
    .map((language, index) => {
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = 20 + column * 225;
      const y = 86 + row * 32;
      return `<circle cx="${x + 4}" cy="${y - 4}" r="4" fill="${language.color}"/>
  <text x="${x + 16}" y="${y}" font-size="11" fill="${theme.text}">${esc(language.name)}</text>
  <text x="${x + 205}" y="${y}" text-anchor="end" font-size="11" fill="${theme.muted}">${language.pct.toFixed(1)}%</text>`;
    })
    .join("\n  ");

  const body = `<defs><clipPath id="bar"><rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="5"/></clipPath></defs>
  <g clip-path="url(#bar)">${segments}</g>
  ${list}
  <line x1="20" y1="196" x2="${W - 20}" y2="196" stroke="${theme.border}"/>
  <text x="20" y="222" font-size="10" fill="${theme.faint}">${fmt(data.repos)} public repositories</text>`;

  return shell({
    w: W,
    h: H,
    theme,
    title: "LANGUAGES",
    subtitle: "top 5 + other",
    titleText: `Top languages: ${items.map((language) => `${language.name} ${language.pct.toFixed(1)}%`).join(", ")}`,
    body,
  });
}

function renderActivity(data, theme) {
  const W = 920;
  const H = 330;
  const cell = 13;
  const gap = 3;
  const step = cell + gap;
  const contentW = W - 60;
  const gridW = data.weeks.length * step;
  const x0 = 30 + Math.round((contentW - gridW) / 2);
  const y0 = 64;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  let lastMonth = -1;
  let lastLabelX = -100;
  const monthLabels = [];

  const cells = data.weeks
    .map((week, weekIndex) => {
      const first = week.contributionDays[0]?.date;
      if (first) {
        const month = new Date(`${first}T00:00:00Z`).getUTCMonth();
        const x = x0 + weekIndex * step;
        if (month !== lastMonth && x - lastLabelX >= 28) {
          monthLabels.push(`<text x="${x}" y="52" font-size="10" fill="${theme.faint}">${monthNames[month]}</text>`);
          lastLabelX = x;
        }
        lastMonth = month;
      }

      return week.contributionDays
        .map((day, dayIndex) => {
          const level = levelFor(day.contributionCount, data.thresholds);
          return `<rect x="${x0 + weekIndex * step}" y="${y0 + dayIndex * step}" width="${cell}" height="${cell}" rx="2.5" fill="${theme.levels[level]}"><title>${day.date}: ${day.contributionCount}</title></rect>`;
        })
        .join("");
    })
    .join("");

  const legend = [0, 1, 2, 3, 4]
    .map(
      (level, index) =>
        `<rect x="${62 + index * 17}" y="${295}" width="13" height="13" rx="2.5" fill="${theme.levels[level]}"/>`
    )
    .join("");

  const body = `${monthLabels.join("\n  ")}
  ${cells}
  <text x="30" y="222" font-size="34" font-weight="800" fill="${theme.text}">${fmt(data.totalContributions)}</text>
  <text x="30" y="242" font-size="10" font-weight="600" letter-spacing="1" fill="${theme.muted}">CONTRIBUTIONS IN THE LAST YEAR</text>
  <text x="380" y="222" font-size="34" font-weight="800" fill="${theme.text}">${plural(data.streaks.current)}</text>
  <text x="380" y="242" font-size="10" font-weight="600" letter-spacing="1" fill="${theme.muted}">CURRENT STREAK</text>
  <text x="690" y="222" font-size="34" font-weight="800" fill="${theme.text}">${plural(data.streaks.longest)}</text>
  <text x="690" y="242" font-size="10" font-weight="600" letter-spacing="1" fill="${theme.muted}">LONGEST STREAK</text>
  <line x1="30" y1="262" x2="${W - 30}" y2="262" stroke="${theme.border}"/>
  <text x="30" y="306" font-size="10" fill="${theme.faint}">Less</text>
  ${legend}
  <text x="152" y="306" font-size="10" fill="${theme.faint}">More</text>`;

  return shell({
    w: W,
    h: H,
    theme,
    title: "CONTRIBUTIONS",
    subtitle: "last 12 months",
    titleText: `Contribution activity: ${data.totalContributions} contributions in the last year, current streak ${plural(
      data.streaks.current
    )}, longest streak ${plural(data.streaks.longest)}`,
    body,
  });
}

const CARDS = [
  {
    name: "metrics-overview",
    render: renderOverview,
    alt: (data) =>
      `GitHub overview: ${data.repos} public repositories, ${data.totalContributions} contributions, ${data.commits} commits, ${data.followers} followers`,
  },
  {
    name: "metrics-languages",
    render: renderLanguages,
    alt: (data) =>
      `Top languages: ${data.languages
        .slice(0, 5)
        .map((language) => `${language.name} ${((language.size / data.languageTotal) * 100).toFixed(1)}%`)
        .join(", ")}`,
  },
  {
    name: "metrics-activity",
    render: renderActivity,
    alt: (data) =>
      `Contribution activity: ${data.totalContributions} contributions in the last year, current streak ${plural(
        data.streaks.current
      )}, longest streak ${plural(data.streaks.longest)}`,
  },
];

function renderAll(data) {
  const cards = {};
  for (const card of CARDS) {
    const dark = card.render(data, THEMES.dark);
    const light = card.render(data, THEMES.light);
    const hash = crypto.createHash("sha1").update(dark + light).digest("hex").slice(0, 8);
    cards[card.name] = { dark, light, hash, alt: card.alt(data) };
  }
  return cards;
}

function metricsBlock(cards) {
  const picture = (name, width) => {
    const card = cards[name];
    return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${ASSETS}/${name}-dark.svg?v=${card.hash}">
  <img src="${ASSETS}/${name}-light.svg?v=${card.hash}" alt="${esc(card.alt)}" width="${width}">
</picture>`;
  };

  return `<!-- METRICS_START -->
<div align="center">
${picture("metrics-overview", "48%")}
${picture("metrics-languages", "48%")}
<br/><br/>
${picture("metrics-activity", "100%")}
</div>
<!-- METRICS_END -->`;
}

function writeIfChanged(file, content) {
  const previous = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (previous === content) return false;
  fs.writeFileSync(file, content);
  return true;
}

function updateReadme(cards) {
  const readme = fs.readFileSync(README, "utf8");
  const marker = /<!-- METRICS_START -->[\s\S]*?<!-- METRICS_END -->/;
  if (!marker.test(readme)) throw new Error("METRICS_START/END markers not found in README.md");
  return writeIfChanged(README, readme.replace(marker, metricsBlock(cards)));
}

async function main() {
  const mock = process.argv.includes("--mock");
  const outIndex = process.argv.indexOf("--out");
  const outDir = outIndex >= 0 ? process.argv[outIndex + 1] : null;

  const data = mock ? mockData() : await fetchData();
  const cards = renderAll(data);

  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    for (const [name, card] of Object.entries(cards)) {
      fs.writeFileSync(path.join(outDir, `${name}-dark.svg`), card.dark);
      fs.writeFileSync(path.join(outDir, `${name}-light.svg`), card.light);
    }
    console.log(`Rendered ${Object.keys(cards).length} cards x 2 themes to ${outDir}`);
    return;
  }

  fs.mkdirSync(ASSETS, { recursive: true });
  let changed = false;
  for (const [name, card] of Object.entries(cards)) {
    changed = writeIfChanged(path.join(ASSETS, `${name}-dark.svg`), card.dark) || changed;
    changed = writeIfChanged(path.join(ASSETS, `${name}-light.svg`), card.light) || changed;
  }
  changed = updateReadme(cards) || changed;

  console.log(
    `Metrics: repos=${data.repos} contributions=${data.totalContributions} commits=${data.commits} changed=${changed}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
