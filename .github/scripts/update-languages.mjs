import { writeFile } from 'node:fs/promises';

const owner = process.env.GITHUB_REPOSITORY_OWNER;
const token = process.env.GITHUB_TOKEN;
const api = 'https://api.github.com';
const colors = ['#ff4858', '#ff7582', '#c95c91', '#af76e6', '#826cda', '#7194e3', '#715878'];

async function github(endpoint) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'profile-language-card',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response = await fetch(api + endpoint, { headers, signal: AbortSignal.timeout(15_000) });
  // An installation token can be scoped to this repository. The data is public.
  if (token && [403, 404].includes(response.status)) {
    await response.body?.cancel();
    delete headers.Authorization;
    response = await fetch(api + endpoint, { headers, signal: AbortSignal.timeout(15_000) });
  }
  if (!response.ok) throw new Error(`GitHub API returned ${response.status} for ${endpoint}`);
  return response.json();
}

async function languageTotals(account) {
  const totals = new Map();
  const repoList = `/users/${account}/repos?type=owner&per_page=100&sort=full_name`;

  for (let page = 1; ; page++) {
    const repositories = await github(`${repoList}&page=${page}`);
    for (const repository of repositories) {
      if (repository.fork || repository.private) continue;

      const name = encodeURIComponent(repository.name);
      const languages = await github(`/repos/${account}/${name}/languages`);
      for (const [language, bytes] of Object.entries(languages)) {
        if (!Number.isSafeInteger(bytes) || bytes < 0) {
          throw new Error(`Invalid byte count for ${language} in ${repository.name}`);
        }
        if (bytes > 0) totals.set(language, (totals.get(language) ?? 0) + bytes);
      }
    }
    if (repositories.length < 100) break;
  }

  return [...totals].sort(([a, bytesA], [b, bytesB]) => bytesB - bytesA || a.localeCompare(b, 'en'));
}

const escapeXml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function renderCard(languages) {
  const sumBytes = (entries) => entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  const totalBytes = sumBytes(languages);
  const percent = (bytes) => `${(bytes / totalBytes * 100).toFixed(1)}%`;
  const entries = languages.slice(0, 6);
  if (languages.length > 6) entries.push(['Other', sumBytes(languages.slice(6))]);

  let offset = 0;
  const bars = entries.map(([, bytes], index) => {
    const start = 30 + Math.round(offset / totalBytes * 70000) / 100;
    offset += bytes;
    const end = 30 + Math.round(offset / totalBytes * 70000) / 100;
    return `    <rect x="${start.toFixed(2)}" y="26" width="${(end - start).toFixed(2)}" height="10" fill="${colors[index]}"/>`;
  });

  const labels = entries.map(([name, bytes], index) => {
    const x = 30 + index % 2 * 358;
    const y = 62 + Math.floor(index / 2) * 29;
    const label = name.length > 23 ? name.slice(0, 22) + '…' : name;
    return `    <rect x="${x}" y="${y}" width="9" height="9" fill="${colors[index]}"/>
    <text x="${x + 21}" y="${y + 10}" fill="#ead9f4">${escapeXml(label)}</text>
    <text x="${x + 313}" y="${y + 10}" text-anchor="end" fill="#d5b5e9">${percent(bytes)}</text>`;
  });

  const description = entries.length
    ? entries.map(([name, bytes]) => `${name} ${percent(bytes)}`).join(', ') + '.'
    : 'No language data.';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="188" viewBox="0 0 760 188" role="img" aria-labelledby="title desc">
  <title id="title">Most Used Languages</title>
  <desc id="desc">${escapeXml(description)}</desc>
  <path d="M12 .5H748L759.5 12V176L748 187.5H12L.5 176V12Z" fill="#13101a" stroke="#583247"/>
  <path d="M.5 32V12L12 .5H80m679.5 155v20.5L748 187.5h-68" fill="none" stroke="#ff424d"/>
  <g>
${bars.join('\n')}
  </g>
  <g font-family="Consolas, SFMono-Regular, Liberation Mono, monospace" font-size="19">
${labels.length ? labels.join('\n') : '    <text x="30" y="76" fill="#ead9f4">No language data</text>'}
  </g>
</svg>
`;
}

if (!owner) throw new Error('Set GITHUB_REPOSITORY_OWNER to the profile owner.');
const languages = await languageTotals(encodeURIComponent(owner));
await writeFile('assets/github-languages.svg', renderCard(languages));
