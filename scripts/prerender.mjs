import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium as playwrightChromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');
const SITE = 'https://baakgroup.vercel.app';
const SUPABASE_URL = 'https://htykjqxwqdkwxvjchyvy.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0eWtqcXh3cWRrd3h2amNoeXZ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM4ODkxNTksImV4cCI6MjEwOTQ2NTE1OX0.FQ5lZeB8RyyYW9UsL_rgiShxHUz8FO___4_YHPXQ1Xo';
const CACHE_KEY = 'baak_master_db_v26';

async function readPublishedData() {
  const endpoint = `${SUPABASE_URL}/rest/v1/baak_site_data?select=payload,updated_at&id=eq.primary`;
  const response = await fetch(endpoint, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error(`Supabase returned HTTP ${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || !rows[0]?.payload) throw new Error('No published baak_site_data row was returned.');
  return rows[0].payload;
}

async function copyPublicFiles() {
  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(out, { recursive: true });
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['dist', 'node_modules', 'scripts', 'package.json', 'package-lock.json', 'PRERENDER-SETUP.md'].includes(entry.name)) continue;
    const from = path.join(root, entry.name);
    const to = path.join(out, entry.name);
    await fs.cp(from, to, { recursive: true });
  }
}

async function startLocalServer() {
  const server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let target = path.join(root, pathname.replace(/^\/+/, ''));
    if (!pathname || pathname === '/') target = path.join(root, 'index.html');
    try {
      const stat = await fs.stat(target);
      if (stat.isDirectory()) target = path.join(target, 'index.html');
      const body = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
      res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
      res.end(body);
    } catch {
      const body = await fs.readFile(path.join(root, 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function launchBrowser() {
  if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    return playwrightChromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, headless: true, args: ['--no-sandbox'] });
  }
  const chromium = (await import('@sparticuz/chromium')).default;
  return playwrightChromium.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
}

async function main() {
  let publishedData = null;
  try {
    publishedData = await readPublishedData();
    console.log('[BAAK prerender] Latest published Supabase content loaded.');
  } catch (error) {
    console.warn(`[BAAK prerender] Live content could not be fetched (${error.message}). Rendering built-in public defaults; deployment will continue.`);
  }

  await copyPublicFiles();
  const sitemap = await fs.readFile(path.join(root, 'sitemap.xml'), 'utf8');
  const sitemapUrls = [...sitemap.matchAll(/<loc>\s*(.*?)\s*<\/loc>/g)].map(match => match[1].trim());
  const routes = sitemapUrls.map(value => new URL(value).pathname);
  // Include every public company record from the same published dataset, so new
  // Admin-added companies are included automatically on the next deployment.
  for (const company of Object.values(publishedData?.companies || {})) {
    if (!company?.slug || ['builders', 'building-materials'].includes(company.slug)) continue;
    const route = `/company/${encodeURIComponent(company.slug)}`;
    if (!routes.includes(route)) routes.push(route);
  }
  if (!routes.includes('/')) routes.unshift('/');
  // Construction divisions are existing first-class routes in the current app.
  routes.push('/company/construction-materials/builders', '/company/construction-materials/building-materials');
  const uniqueRoutes = [...new Set(routes)];
  const sitemapSet = new Set(sitemapUrls);
  for (const route of uniqueRoutes) sitemapSet.add(`${SITE}${route === '/' ? '/' : route}`);
  const generatedSitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...sitemapSet].map(url => `  <url><loc>${url}</loc></url>`).join('\n')}\n</urlset>\n`;
  await fs.writeFile(path.join(out, 'sitemap.xml'), generatedSitemap, 'utf8');
  const llmsPath = path.join(out, 'llms.txt');
  const currentLlms = await fs.readFile(llmsPath, 'utf8').catch(() => '# BAAK GROUP\n');
  const dynamicCompanies = Object.values(publishedData?.companies || {}).filter(company => company?.slug && !['builders', 'building-materials'].includes(company.slug));
  if (dynamicCompanies.length) {
    const section = `\n\n## Current public company pages\n${dynamicCompanies.map(company => `- [${String(company.name || company.slug).replace(/[\[\]]/g, '')}](${SITE}/company/${encodeURIComponent(company.slug)})`).join('\n')}\n` ;
    await fs.writeFile(llmsPath, `${currentLlms.replace(/\n?## Current public company pages[\s\S]*$/m, '')}${section}`, 'utf8');
  }

  const { server, origin } = await startLocalServer();
  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.addInitScript(({ key, payload }) => {
      if (payload) localStorage.setItem(key, JSON.stringify(payload));
    }, { key: CACHE_KEY, payload: publishedData });
    // Keep prerender deterministic and independent of third-party CDNs. The live
    // site loads its normal scripts, fonts and images for visitors after deployment.
    await context.route('https://**/*', route => route.abort());

    let successful = 0;
    for (const routePath of uniqueRoutes) {
      const page = await context.newPage();
      await page.addInitScript(() => localStorage.removeItem('baak_intro_last_shown_v1'));
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const response = await page.goto(`${origin}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => {
        const app = document.querySelector('#app');
        return !!app && app.children.length > 0 && app.textContent.trim().length > 80;
      }, { timeout: 20000 });
      await page.waitForTimeout(250);
      const html = await page.content();
      const validation = await page.evaluate(() => {
        const canonical = document.querySelector('link[rel=\"canonical\"]')?.href || '';
        const robots = document.querySelector('meta[name=\"robots\"]')?.content || '';
        let graph = null;
        try { graph = JSON.parse(document.getElementById('baak-structured-data')?.textContent || '{}'); } catch {}
        return { title: document.title, canonical, robots, graph, text: document.querySelector('#app')?.innerText || '' };
      });
      const visibleText = validation.text;
      const expectedCanonical = `${SITE}${routePath === '/' ? '/' : routePath}`;
      if (!response?.ok() || visibleText.trim().length < 80) throw new Error(`Rendered page content is missing for ${routePath}`);
      if (!validation.title || validation.canonical !== expectedCanonical || /noindex/i.test(validation.robots)) throw new Error(`SEO metadata validation failed for ${routePath}`);
      if (!Array.isArray(validation.graph?.['@graph']) || !validation.graph['@graph'].some(item => item['@type'] === 'WebPage')) throw new Error(`Structured data validation failed for ${routePath}`);
      const destination = routePath === '/' ? path.join(out, 'index.html') : path.join(out, routePath.replace(/^\/+|\/+$/g, ''), 'index.html');
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, html, 'utf8');
      successful++;
      console.log(`[BAAK prerender] ${routePath} (${visibleText.trim().length} text characters)${errors.length ? ` [browser warnings: ${errors.length}]` : ''}`);
      await page.close();
    }
    if (successful !== uniqueRoutes.length) throw new Error(`Only ${successful}/${uniqueRoutes.length} routes were rendered.`);
    console.log(`[BAAK prerender] Complete: ${successful} public routes generated from the existing site templates.`);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error('[BAAK prerender] Build failed:', error);
  process.exitCode = 1;
});
